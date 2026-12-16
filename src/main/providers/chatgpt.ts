// Sign in with ChatGPT, "token sharing for open-source apps" route.
// Implemented from OpenAI's official docs (developers.openai.com/siwc, read 2026-12-01):
//   - OAuth 2 authorization code + PKCE (S256), public client, no secret
//   - first sign-in registers dynamically with client_id=dynamic_agent_client,
//     agent_name_hint and ext_agent_host_id; the callback returns the issued client_id
//   - loopback redirect http://127.0.0.1:<port>/auth/callback (never "localhost")
//   - scopes: openid profile email offline_access resource.invoke chatgpt.tokens.use.direct
//   - resource: https://api.openai.com/v1
//   - inference: POST https://api.openai.com/v1/responses with store=false, stream=true
// Usage is billed to the person's ChatGPT plan (Plus/Pro only, per OpenAI's help center).
// No undocumented endpoints, and no credentials borrowed from any other app.

import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Provider } from './types';
import { ProviderError } from './types';
import type { SecretStore } from '../secrets';
import type { BuiltPrompt } from '../../shared/prompt';
import { listModels, OPENAI_API_BASE, respond } from './responses';

const ISSUER = 'https://auth.openai.com';
// Pinned OpenID metadata from https://auth.openai.com/.well-known/openid-configuration.
// No network response may select the browser destination, key server or token recipient.
const endpoints = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/api/accounts/authorize`,
  token_endpoint: `${ISSUER}/api/accounts/oauth/token`,
  jwks_uri: `${ISSUER}/.well-known/jwks.json`,
  revocation_endpoint: ISSUER + '/api/accounts/oauth/revoke',
};
const SCOPES = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const RESOURCE = OPENAI_API_BASE;
const APP_NAME = 'Echo';
const PREFERRED_PORT = 1455;
const CALLBACK_PATH = '/auth/callback';

interface SessionRecord {
  email?: string;
  issuer: string;
  subject: string;
  client_id: string;
  ext_agent_host_id: string;
  id_token: string;
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  scopes: string[];
  saved_at: number;
}

const b64url = (b: Buffer) => b.toString('base64url');

function decodeJwtPart(s: string): any {
  return JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
}

export class ChatGPTProvider implements Provider {
  id = 'chatgpt' as const;
  remote = true;
  private signingIn = false;
  private refreshing: Promise<SessionRecord> | null = null;

  constructor(
    private secrets: SecretStore,
    private openExternal: (url: string) => Promise<void>,
    /** Sign in with ChatGPT terms: express consent before background use of the plan. */
    private consented: () => boolean = () => false,
  ) {}

  blocked() {
    return !this.consented();
  }

  private session(): SessionRecord | undefined {
    const raw = this.secrets.get('chatgpt-session');
    if (!raw) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  private save(rec: SessionRecord) {
    this.secrets.set('chatgpt-session', JSON.stringify(rec));
    this.secrets.set('chatgpt-client-id', rec.client_id);
  }
  private hostId(): string {
    let id = this.secrets.get('chatgpt-host-id');
    if (!id) {
      id = `urn:uuid:${crypto.randomUUID()}`;
      this.secrets.set('chatgpt-host-id', id);
    }
    return id;
  }
  async status() {
    const s = this.session();
    if (!s) return { id: this.id, ready: false, label: 'ChatGPT (Plus / Pro plan)', detail: 'not signed in' };
    const plan = s.scopes.includes(PLAN_SCOPE);
    return {
      id: this.id,
      ready: plan && this.consented(),
      label: 'ChatGPT (Plus / Pro plan)',
      account: s.email,
      detail: !plan ? 'signed in, but plan usage was not granted' : this.consented() ? 'signed in' : 'signed in · 等待你同意后台使用',
    };
  }

  /** Full interactive sign-in. Opens the system browser. */
  async signIn(approved: boolean): Promise<void> {
    if (approved !== true) throw new ProviderError('Explicit agreement required', 'consent');
    if (this.signingIn) throw new ProviderError('Sign-in already in progress', 'busy');
    this.signingIn = true;
    try { await this.authorize(); }
    finally { this.signingIn = false; }
  }

  private async authorize() {
    this.models = undefined;
    const ep = endpoints;
    const issued = this.secrets.get('chatgpt-client-id');
    const clientIdForAuthorize = issued ?? 'dynamic_agent_client';
    const hostId = this.hostId();
    const verifier = b64url(crypto.randomBytes(32));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(16));
    const nonce = b64url(crypto.randomBytes(16));

    const { server, port } = await listen();
    const redirectUri = `http://127.0.0.1:${port}${CALLBACK_PATH}`;
    try {
      const q = new URLSearchParams({
        client_id: clientIdForAuthorize,
        ext_agent_host_id: hostId,
        response_type: 'code',
        redirect_uri: redirectUri,
        scope: SCOPES,
        resource: RESOURCE,
        state,
        nonce,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      });
      if (!issued) q.set('agent_name_hint', APP_NAME);
      const prev = this.session();
      if (prev?.email) q.set('login_hint', prev.email);

      const [params] = await Promise.all([
        waitForCallback(server, state, 5 * 60_000),
        this.openExternal(ep.authorization_endpoint + '?' + q),
      ]);
      if (params.has('iss') && params.get('iss') !== ISSUER)
        throw new ProviderError('Invalid callback issuer', 'issuer');
      if (params.get('error')) throw new ProviderError(`Sign-in ${params.get('error')}`, params.get('error')!);
      const code = params.get('code');
      if (!code) throw new ProviderError('No authorization code returned', 'no-code');
      const clientId = params.get('client_id') ?? issued;
      if ((issued && clientId !== issued) || !clientId || clientId === 'dynamic_agent_client')
        throw new ProviderError('No issued client ID returned by registration', 'no-client-id');

      const tok = await this.tokenRequest(ep.token_endpoint, {
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        resource: RESOURCE,
      });
      const claims = await this.verifyIdToken(tok.id_token, clientId, nonce, ep);
      const scopes = String(tok.scope ?? params.get('scope') ?? '')
        .split(/[\s+]+/)
        .filter(Boolean);
      if (!scopes.includes(PLAN_SCOPE))
        throw new ProviderError('Signed in, but ChatGPT plan usage was not granted (Plus or Pro required).', 'no-plan-scope');
      this.models = undefined;
      this.save({
        email: claims.email,
        issuer: claims.iss,
        subject: claims.sub,
        client_id: clientId,
        ext_agent_host_id: hostId,
        id_token: tok.id_token,
        access_token: tok.access_token,
        refresh_token: tok.refresh_token,
        token_type: tok.token_type ?? 'Bearer',
        expires_in: Number(tok.expires_in ?? 3600),
        scopes,
        saved_at: Date.now(),
      });
    } finally {
      server.close();
      server.closeAllConnections();
    }
  }

  async signOut() {
    this.models = undefined;
    const s = this.session();
    this.secrets.delete('chatgpt-session');
    if (s) {
      const ep = endpoints;
      if (ep.revocation_endpoint) {
        try {
          await fetch(ep.revocation_endpoint, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token: s.refresh_token, token_type_hint: 'refresh_token', client_id: s.client_id }),
          });
        } catch {
          /* best effort */
        }
      }
    }
  }

  private async tokenRequest(url: string, form: Record<string, string>): Promise<any> {
    const r = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new ProviderError(j.error_description ?? j.error ?? `token HTTP ${r.status}`, j.error, r.status);
    if (!j?.access_token) throw new ProviderError('Missing access token', 'invalid-response');
    return j;
  }

  private async verifyIdToken(idToken: string, clientId: string, nonce: string, ep: typeof endpoints) {
    if (typeof idToken !== 'string' || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(idToken))
      throw new ProviderError('Malformed id_token', 'invalid-token');
    const [h, p, sig] = idToken.split('.');
    const header = decodeJwtPart(h);
    const claims = decodeJwtPart(p);
    const response = await fetch(ep.jwks_uri, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new ProviderError('Signing keys unavailable', 'jwks', response.status);
    const jwks: any = await response.json();
    const jwk = Array.isArray(jwks?.keys) && typeof header?.kid === 'string' &&
      jwks.keys.find((k: any) => k?.kid === header.kid && (!k.use || k.use === 'sig') &&
        (!k.alg || k.alg === header.alg) && (header.alg === 'RS256' ? k.kty === 'RSA' : k.kty === 'EC' && k.crv === 'P-256'));
    if (!jwk) throw new ProviderError('No matching signing key', 'jwks');
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const alg = header.alg === 'RS256' ? 'RSA-SHA256' : header.alg === 'ES256' ? 'SHA256' : null;
    if (!alg) throw new ProviderError(`Unsupported id_token alg ${header.alg}`, 'alg');
    const ok = crypto.verify(alg, Buffer.from(`${h}.${p}`), header.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key, Buffer.from(sig, 'base64url'));
    if (!ok) throw new ProviderError('id_token signature invalid', 'sig');
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!claims?.sub || typeof claims.sub !== 'string' || claims.iss !== ISSUER) throw new ProviderError('id_token issuer mismatch', 'iss');
    if (!aud.includes(clientId) || ((aud.length > 1 || claims.azp !== undefined) && claims.azp !== clientId)) throw new ProviderError('id_token audience mismatch', 'aud');
    if (!Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000) throw new ProviderError('id_token expired', 'exp');
    if (claims.nonce !== nonce) throw new ProviderError('id_token nonce mismatch', 'nonce');
    return claims;
  }

  /** Returns a valid access token, refreshing (serialized) when close to expiry. */
  private async accessToken(): Promise<string> {
    const s = this.session();
    if (!s) throw new ProviderError('Not signed in to ChatGPT', 'signed-out');
    if (!s.scopes.includes(PLAN_SCOPE)) throw new ProviderError('ChatGPT plan usage not granted', 'no-plan-scope');
    if (Date.now() < s.saved_at + (s.expires_in - 120) * 1000) return s.access_token;
    if (!s.refresh_token) throw new ProviderError('Please sign in again', 'signed-out');
    if (!this.refreshing) {
      this.refreshing = (async () => {
        const ep = endpoints;
        try {
          const tok = await this.tokenRequest(ep.token_endpoint, {
            grant_type: 'refresh_token',
            client_id: s.client_id,
            refresh_token: s.refresh_token,
            resource: RESOURCE,
          });
          const rec: SessionRecord = {
            ...s,
            access_token: tok.access_token,
            refresh_token: tok.refresh_token ?? s.refresh_token,
            id_token: tok.id_token ?? s.id_token,
            expires_in: Number(tok.expires_in ?? 3600),
            scopes: tok.scope ? String(tok.scope).split(/\s+/) : s.scopes,
            saved_at: Date.now(),
          };
          if (this.session()?.refresh_token !== s.refresh_token) throw new ProviderError('Session changed', 'signed-out');
          this.save(rec);
          return rec;
        } catch (e) {
          if (e instanceof ProviderError && (e.code === 'invalid_grant' || e.code === 'refresh_token_reused')) {
            if (this.session()?.refresh_token === s.refresh_token) this.secrets.delete('chatgpt-session');
            throw new ProviderError('ChatGPT session expired; please sign in again', 'signed-out');
          }
          throw e;
        } finally {
          this.refreshing = null;
        }
      })();
    }
    return (await this.refreshing).access_token;
  }

  private models?: { expires: number; request: ReturnType<typeof listModels> };

  private modelsForSession(token: string) {
    if (this.models && Date.now() < this.models.expires) return this.models.request;
    const request = listModels(token);
    this.models = { request, expires: Date.now() + 10 * 60_000 };
    const forget = () => { if (this.models?.request === request) this.models = undefined; };
    void request.then(rows => { if (!rows.length) forget(); }, forget);
    return request;
  }

  async listModels() {
    if (!this.consented() || !this.session()) return [];
    const token = await this.accessToken();
    if (!this.consented() || this.session()?.access_token !== token) return [];
    return this.modelsForSession(token);
  }

  async generate(prompt: BuiltPrompt, opts: { model: string; signal: AbortSignal }) {
    if (!this.consented()) throw new ProviderError('Background use of the ChatGPT plan has not been agreed to', 'consent');
    const token = await this.accessToken();
    opts.signal.throwIfAborted();
    let model = opts.model;
    if (!model) {
      const ms = await this.modelsForSession(token);
      if (!ms.length) throw new ProviderError('No models available for this ChatGPT account', 'no-models');
      model = ms[0].id;
    }
    try {
      if (!this.consented() || this.session()?.access_token !== token) throw new ProviderError('Session changed', 'signed-out');
      return await respond(token, prompt, model, opts.signal);
    } catch (error) {
      if (error instanceof ProviderError && (error.status === 404 || error.code === 'model_not_found'))
        this.models = undefined;
      throw error;
    }
  }
}

function listen(): Promise<{ server: http.Server; port: number }> {
  const tryPort = (port: number) =>
    new Promise<http.Server>((resolve, reject) => {
      const s = http.createServer();
      s.once('error', reject);
      s.listen(port, '127.0.0.1', () => resolve(s));
    });
  return tryPort(PREFERRED_PORT)
    .catch(() => tryPort(0))
    .then((server) => ({ server, port: (server.address() as AddressInfo).port }));
}

function waitForCallback(server: http.Server, state: string, timeoutMs: number): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new ProviderError('Sign-in timed out', 'timeout')), timeoutMs);
    server.once('close', () => clearTimeout(t));
    server.on('request', (req, res) => {
      const base = 'http://127.0.0.1';
      const url = URL.parse(req.url ?? '/', base);
      if (req.method !== 'GET' || !url || url.origin !== base || url.pathname !== CALLBACK_PATH ||
          url.searchParams.get('state') !== state ||
          !(url.searchParams.get('code') || url.searchParams.get('error'))) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><meta charset="utf-8"><title>Echo</title><body style="font:16px Georgia,serif;margin:20vh auto;max-width:28em;color:#444">You can close this tab and return to Echo.</body>',
      );
      clearTimeout(t);
      resolve(url.searchParams);
    });
  });
}

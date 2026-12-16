import { afterEach, expect, it, vi } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { ChatGPTProvider } from '../src/main/providers/chatgpt';
import type { SecretStore } from '../src/main/secrets';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const encode = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const issuer = 'https://auth.openai.com';
const request = fetch;
const localFetch = (url: URL, init?: RequestInit) => request(url, { ...init, headers: { Connection: 'close' } });
afterEach(() => vi.unstubAllGlobals());

function setup(exp: unknown, keyStatus = 200) {
  const saved = new Map<string, string>();
  const store = { get: saved.get.bind(saved), set: saved.set.bind(saved) } as unknown as SecretStore;
  let nonce: string | null;
  const browser = vi.fn(async (address: string) => {
    const url = new URL(address);
    expect(url.origin + url.pathname).toBe(issuer + '/api/accounts/authorize');
    nonce = url.searchParams.get('nonce');
    const redirect = new URL(url.searchParams.get('redirect_uri')!);
    expect(redirect.hostname).toBe('127.0.0.1');
    expect((await localFetch(redirect)).status).toBe(404);
    redirect.search = new URLSearchParams({ state: url.searchParams.get('state')!, client_id: 'fixture', code: 'sample' }).toString();
    expect((await localFetch(redirect, { method: 'POST' })).status).toBe(404);
    expect((await localFetch(redirect)).status).toBe(200);
  });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(init.redirect).toBe('error');
    if (url === issuer + '/.well-known/jwks.json') {
      return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'fixture' }] }, { status: keyStatus });
    }
    expect(url).toBe(issuer + '/api/accounts/oauth/token');
    const body = encode({ alg: 'RS256', kid: 'fixture' }) + '.' + encode({ iss: issuer, sub: 'subject', aud: 'fixture', nonce, exp });
    const id_token = body + '.' + sign('sha256', Buffer.from(body), privateKey).toString('base64url');
    return Response.json({ access_token: 'test', scope: 'chatgpt.tokens.use.direct', id_token });
  });
  return { provider: new ChatGPTProvider(store, browser), saved, browser };
}

it('requires explicit agreement and accepts a signed response after unrelated loopback traffic', async () => {
  const { provider, saved, browser } = setup(Date.now() / 1000 + 120);
  await expect(provider.signIn(false)).rejects.toMatchObject({ code: 'consent' });
  expect(browser).not.toHaveBeenCalled();
  await provider.signIn(true);
  expect(saved.has('chatgpt-session')).toBe(true);
  expect(await provider.listModels()).toEqual([]);
});
it.each([undefined, 'invalid', 0])('rejects invalid expiry %s before saving', async exp => {
  const { provider, saved } = setup(exp);
  await expect(provider.signIn(true)).rejects.toMatchObject({ code: 'exp' });
  expect(saved.has('chatgpt-session')).toBe(false);
});
it('rejects signing key HTTP failures even with a valid body', async () => {
  await expect(setup(Date.now() / 1000 + 120, 503).provider.signIn(true)).rejects.toMatchObject({ code: 'jwks' });
});

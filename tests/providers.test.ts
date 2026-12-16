import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompatProvider, chatModels, stripThinking } from '../src/main/providers/compat';
import { KEY_PROVIDERS, normalizeBaseURL } from '../src/shared/providers';
import { canPersist, type SecretStore } from '../src/main/secrets';

function secrets(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    persistent: true,
    get: (k: string) => m.get(k),
    set: (k: string, v: string) => void m.set(k, v),
    delete: (k: string) => void m.delete(k),
    map: m,
  } as unknown as SecretStore & { map: Map<string, string> };
}
const prompt = { instructions: 'rules', user: 'page' };

afterEach(() => vi.unstubAllGlobals());

it('only persists with usable OS encryption and a recognized Linux keyring', () => {
  const storage = (backend: string, available = true) => ({
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
  });
  expect(canPersist(storage('basic_text'), 'linux')).toBe(false);
  expect(canPersist(storage('unknown'), 'linux')).toBe(false);
  expect(canPersist(storage('gnome_libsecret'), 'linux')).toBe(true);
  expect(canPersist(storage('kwallet6'), 'linux')).toBe(true);
  expect(canPersist(storage('unknown'), 'win32')).toBe(true);
  expect(canPersist(storage('unknown', false), 'darwin')).toBe(false);
});

describe('API-key sources', () => {
  it('has unique ids and an endpoint for every compatible source except the custom one', () => {
    expect(new Set(KEY_PROVIDERS.map(p => p.id)).size).toBe(KEY_PROVIDERS.length);
    for (const p of KEY_PROVIDERS.filter(p => p.kind === 'compat' && p.id !== 'custom-key')) {
      expect(normalizeBaseURL(p.baseURL!)).toBe(p.baseURL);
    }
  });

  it('normalizes pasted endpoints and rejects other schemes', () => {
    expect(normalizeBaseURL(' https://x.ai/v1/chat/completions/ ')).toBe('https://x.ai/v1');
    expect(normalizeBaseURL('http://127.0.0.1:11434/v1')).toBe('http://127.0.0.1:11434/v1');
    expect(normalizeBaseURL('file:///etc/passwd')).toBe('');
    expect(normalizeBaseURL('not a url')).toBe('');
  });

  it('keeps only the answer from reasoning models and only chat models in the picker', () => {
    expect(stripThinking('<think>hmm</think>\nA quiet thought.')).toBe('A quiet thought.');
    expect(stripThinking('dangling</think> after')).toBe('after');
    expect(chatModels(['models/gemini-x-flash', 'text-embedding-4', 'qwen-plus', 'tts-1']).map(m => m.id)).toEqual(['gemini-x-flash', 'qwen-plus']);
  });

  it('never reuses unbound keys or credentials for another origin', async () => {
    const s = secrets({ 'qwen-api-key': 'legacy' });
    let url = 'https://one.example/v1';
    const p = new CompatProvider('qwen-key', s, () => url);
    const request = vi.fn(async () => Response.json({ data: [{ id: 'first' }] }));
    vi.stubGlobal('fetch', request);
    expect((await p.status()).ready).toBe(false);
    p.setKey(' sk-q ', url);
    expect((await p.listModels())[0].id).toBe('first');
    expect(request).toHaveBeenCalledWith(url + '/models', expect.objectContaining({
      redirect: 'error', headers: expect.objectContaining({ Authorization: 'Bearer sk-q' }),
    }));
    expect((await new CompatProvider('glm-key', s, () => url).status()).ready).toBe(false);
    for (url of ['https://two.example/v1', 'https://one.example:8443/v1']) {
      p.setEndpointChanged();
      expect(() => p.setKey('stale', 'https://one.example/v1')).toThrow();
      expect(await p.listModels()).toEqual([]);
      await expect(p.generate(prompt, { model: 'm', signal: AbortSignal.timeout(500) })).rejects.toMatchObject({ code: 'no-key' });
    }
    expect(request).toHaveBeenCalledTimes(1);
    url = 'https://one.example/v2';
    expect((await p.status()).ready).toBe(true);
    p.setKey('', url);
    expect((await p.status()).ready).toBe(false);
  });

  it.each(['http://example.org', 'http://localhost.example', 'https://user:pass@example.org',
    'https://example.org/?key=a', 'https://example.org/#fragment', 'http://192.168.1.2'])('rejects %s', url => {
    expect(normalizeBaseURL(url)).toBe('');
  });

  it('sends system + user to the chosen endpoint and returns the text', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '<think>x</think>Echo.' } }] })));
    vi.stubGlobal('fetch', fetch);
    const p = new CompatProvider('minimax-key', secrets(), () => 'https://api.minimax.io/v1/');
    p.setKey('k', 'https://api.minimax.io/v1');
    const out = await p.generate(prompt, { model: '', signal: new AbortController().signal });
    expect(out).toBe('Echo.');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.minimax.io/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k');
    const body = JSON.parse(String(init.body));
    expect(init.redirect).toBe('error');
    expect(body.max_tokens).toBe(2048);
    expect(body.model).toBe('MiniMax-M4');
    expect(body.messages).toEqual([{ role: 'system', content: 'rules' }, { role: 'user', content: 'page' }]);
  });

  it('reports API errors and refuses to run without a key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'bad key', code: 'invalid_api_key' } }), { status: 401 })));
    const p = new CompatProvider('deepseek-key', secrets(), () => undefined);
    p.setKey('k', p.info.baseURL);
    await expect(p.generate(prompt, { model: 'm', signal: new AbortController().signal })).rejects.toMatchObject({ message: 'bad key', status: 401 });
    const none = new CompatProvider('deepseek-key', secrets(), () => undefined);
    await expect(none.generate(prompt, { model: 'm', signal: new AbortController().signal })).rejects.toMatchObject({ code: 'no-key' });
    expect((await none.status()).ready).toBe(false);
  });

  it('lets a local server run without a key but not without an endpoint', async () => {
    const p = new CompatProvider('custom-key', secrets(), () => '');
    expect((await p.status()).ready).toBe(false);
    const q = new CompatProvider('custom-key', secrets(), () => 'http://127.0.0.1:11434/v1');
    expect((await q.status()).ready).toBe(true);
    const remote = new CompatProvider('custom-key', secrets(), () => 'https://example.org/v1');
    expect((await remote.status()).ready).toBe(false);
  });
});

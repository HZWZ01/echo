import { afterEach, expect, it, vi } from 'vitest';
import { ChatGPTProvider } from '../src/main/providers/chatgpt';
import { AnthropicProvider } from '../src/main/providers/anthropic';
import { CompatProvider } from '../src/main/providers/compat';
import { respond } from '../src/main/providers/responses';
import type { SecretStore } from '../src/main/secrets';

const prompt = { instructions: 'fixture', user: 'synthetic' };
const options = { model: 'test', signal: new AbortController().signal };
const store = () => {
  const m = new Map<string, string>();
  return { get: m.get.bind(m), set: m.set.bind(m), delete: m.delete.bind(m) } as unknown as SecretStore;
};
afterEach(() => vi.unstubAllGlobals());

it.each([400, 401, 429, 503])('does not replay an unrelated HTTP %i response', async status => {
  const fetch = vi.fn(async () => Response.json({ error: { message: 'failed' } }, { status }));
  vi.stubGlobal('fetch', fetch);
  await expect(respond('test', prompt, 'fixture', options.signal)).rejects.toMatchObject({ status });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('handles CRLF events and rejects a truncated stream', async () => {
  const partial = 'data: {"type":"response.output_text.delta","delta":"hello"}\r\n\r\n';
  const fetch = vi.fn().mockResolvedValueOnce(new Response(partial))
    .mockResolvedValueOnce(new Response(partial + 'data: {"type":"response.completed"}\r\n\r\n'));
  vi.stubGlobal('fetch', fetch);
  await expect(respond('test', prompt, 'fixture', options.signal)).rejects.toThrow(/without response.completed/);
  expect(await respond('test', prompt, 'fixture', options.signal)).toBe('hello');
  expect(JSON.parse(fetch.mock.calls[0][1].body).max_output_tokens).toBe(2048);
});

it.each([
  [{ choices: [{ finish_reason: 'length', message: { content: 'partial' } }] }, 'length'],
  [{ choices: [{ finish_reason: 'content_filter' }] }, 'refusal'],
  [{ choices: [{ message: { content: '<think>hidden</think>' } }] }, 'empty'],
  [{ base_resp: { status_code: 2049, status_msg: 'failed' } }, '2049'],
] as const)('rejects failed compatible responses %j', async (body, code) => {
  const p = new CompatProvider('custom-key', store(), () => 'http://localhost:8080');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(body)));
  await expect(p.generate(prompt, options)).rejects.toMatchObject({ code });
});

it('does not cache empty lists or turn an offline failure into a missing-model error', async () => {
  const p = new CompatProvider('custom-key', store(), () => 'http://localhost:8080');
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ data: [] })).mockRejectedValueOnce(new Error('offline'));
  vi.stubGlobal('fetch', fetch);
  expect(await p.listModels()).toEqual([]);
  await expect(p.generate(prompt, { ...options, model: '' })).rejects.toThrow('offline');
  expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
});

it('cannot restore a signed-out session during token refresh', async () => {
  const s = store();
  s.set('chatgpt-session', JSON.stringify({ access_token: 'old', refresh_token: 'refresh', saved_at: 0,
    expires_in: 1, scopes: ['chatgpt.tokens.use.direct'] }));
  const p = new ChatGPTProvider(s, async () => {}, () => true);
  let finish!: (response: Response) => void;
  const token = new Promise<Response>(resolve => { finish = resolve; });
  const fetch = vi.fn().mockReturnValueOnce(token).mockResolvedValueOnce(new Response());
  vi.stubGlobal('fetch', fetch);
  const request = p.listModels();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  await p.signOut();
  finish(Response.json({ access_token: 'new' }));
  await expect(request).rejects.toMatchObject({ code: 'signed-out' });
  expect(s.get('chatgpt-session')).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([['max_tokens', 'length'], ['refusal', 'refusal']])('rejects Anthropic %s', async (reason, code) => {
  const p = new AnthropicProvider(store());
  p.setKey('fixture');
  const fetch = vi.fn().mockResolvedValue(Response.json({
    stop_reason: reason, content: [{ type: 'text', text: 'partial' }],
  }));
  vi.stubGlobal('fetch', fetch);
  await expect(p.generate(prompt, options)).rejects.toMatchObject({ code });
  expect(JSON.parse(fetch.mock.calls[0][1].body).max_tokens).toBe(2048);
});

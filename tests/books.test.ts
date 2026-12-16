import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { bookURL, createBookVerifier, extractBook } from '../src/main/books';
import { Companion } from '../src/main/companion';
import { DEFAULT_SETTINGS, type Echo, type Settings } from '../src/shared/types';
import { parseReply } from '../src/shared/prompt';

const source = [
  'Title: Rain', 'Author: A. Writer', 'Translator: B. Reader', '[eBook #123]',
  'Not a line from the book', '*** START OF THE PROJECT GUTENBERG EBOOK RAIN ***',
  'Yesterday, a silent\nwindow opened. Today it rained.',
  '*** END OF THE PROJECT GUTENBERG EBOOK RAIN ***', 'Not in the book either',
].join('\n');
const passage = 'a silent window opened';
const quote = JSON.stringify({ kind: 'quotation', role: 'reader', text: passage, anchor: 'private', title: 'Rain' });

it('takes byline, translator and passage from the edition only', () => {
  expect(extractBook(source, 123, 'Rain', passage)).toMatchObject({
    text: passage, citation: { author: 'A. Writer', translator: 'B. Reader', context: 'Yesterday, a silent window opened. Today it rained.' },
  });
  for (const bad of ['a silent door opened', 'Not a line from the book', 'Not in the book either'])
    expect(extractBook(source, 123, 'Rain', bad)).toBeUndefined();
  expect(extractBook(source, 234, 'Rain', passage)).toBeUndefined();
  expect(extractBook(source, 123, 'Another', passage)).toBeUndefined();
  expect(() => bookURL(NaN)).toThrow();
});

it('matches Chinese across line wrapping without relaxing punctuation or English boundaries', () => {
  const wrapped = source.replace('a silent\nwindow opened', '道可道，非\r\n  常道。名可名，\n　非常名。');
  const match = (text: string) => extractBook(wrapped, 123, 'Rain', text);
  expect(match('道可道，非常道。名可名，非常名。')?.text).toBe('道可道，非常道。名可名，非常名。');
  expect(match('名可名，非常名')?.text).toBe('名可名，非常名');
  expect(match('名可名，非\n常名')?.citation.context).toContain('名可名，非常名');
  expect(match('名可名，非常道')).toBeUndefined();
  expect(match('名可名非常名')).toBeUndefined();
  expect(match('非常名')).toBeUndefined();
  expect(extractBook(source, 123, 'Rain', 'a silentwindow opened')).toBeUndefined();
});

it('rejects unattributed, misanchored and disguised reader replies', () => {
  expect(parseReply(quote, 'something else').silence).toBe(true);
  expect(parseReply(quote.replace('quotation', 'association'), 'private').silence).toBe(true);
  expect(parseReply(quote.replace('Rain', ''), 'private').silence).toBe(true);
});

function run(enabled: boolean, revoke = false, match = true) {
  const settings: Settings = { ...DEFAULT_SETTINGS, provider: 'openai-key', onlineQuotes: enabled };
  const echoes: Echo[] = [];
  const verify = vi.fn(async (title: string, text: string) => {
    if (revoke) settings.onlineQuotes = false;
    return match ? extractBook(source, 123, title, text) : undefined;
  });
  let now = 1e9;
  const generate = vi.fn(async () => quote);
  const c = new Companion({ settings: () => settings, now: () => now, verify,
    provider: () => ({ id: 'openai-key', remote: true, generate, listModels: async () => [],
      status: async () => ({ id: 'openai-key', ready: true, label: 'fixture' }) }),
    onEcho: e => echoes.push(e), onThinking: () => {}, recentEchoes: () => [] });
  const text = 'A private sentence. '.repeat(15) + '\n';
  c.snapshot({ docId: 'd', text: '', cursor: 0, lastInputAt: now });
  now += 90000;
  c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: now });
  return c.tick().then(() => ({ generate, verify, echoes }));
}

it('uses one model request and never surfaces unverified or revoked quotations', async () => {
  const off = await run(false);
  expect(off.verify).not.toHaveBeenCalled();
  expect(off.echoes).toHaveLength(0);
  expect((await run(true, true)).echoes).toHaveLength(0);
  expect((await run(true, false, false)).echoes).toHaveLength(0);
  const on = await run(true);
  expect(on.generate).toHaveBeenCalledTimes(1);
  expect(on.echoes[0]).toMatchObject({ kind: 'quotation', citation: { book: 123 }, perspective: { id: 'reader' } });
});

const csv = 'Text#,Type,Issued,Title,Language,Authors\n123,Text,2001-01-01,Rain,en,Writer\n';
const lookup = (books: ReturnType<typeof createBookVerifier>) =>
  books.verify('Rain', passage, new AbortController().signal, () => {});
const dirs: string[] = [];
async function tempDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'echo-books-'));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

it('keeps the catalog in flight past a quote deadline, shares it and reuses it after restart', async () => {
  const dir = await tempDir();
  const books = createBookVerifier(dir);
  const deadline = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal);
  let finish!: (res: Response) => void;
  const slow = new Promise<Response>(resolve => { finish = resolve; });
  const request = vi.fn(async (url: string, _opts: RequestInit) =>
    url.endsWith('.csv') ? slow : new Response(source));
  vi.stubGlobal('fetch', request);
  const first = lookup(books);
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
  deadline.abort(new Error('20s elapsed'));
  await expect(first).rejects.toThrow('20s elapsed');
  expect(request.mock.calls[0][1].signal?.aborted).toBe(false);
  const second = lookup(books);
  finish(new Response(csv));
  expect((await second)?.text).toBe(passage);
  expect((await lookup(createBookVerifier(dir)))?.text).toBe(passage);
  expect(request.mock.calls.map(([url]) => url.endsWith('.csv'))).toEqual([true, false, false]);
  expect(await readdir(dir)).toHaveLength(1);
});

it('distinguishes catalog, title, download and passage failures', async () => {
  const request = vi.fn().mockResolvedValueOnce(new Response(csv))
    .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response(source));
  vi.stubGlobal('fetch', request);
  const { verify } = createBookVerifier();
  let outcome = '';
  const probe = (title: string) => verify(title, 'a fictional line that never appeared',
    new AbortController().signal, () => {}, status => { outcome = status; });
  await probe('Missing');
  expect(outcome).toBe('title-missing');
  await expect(probe('Rain')).rejects.toThrow('offline');
  expect(outcome).toBe('book-error');
  await probe('Rain');
  expect(outcome).toBe('passage-missing');
});

it('backs off on invalid downloads and recovers on the next eligible lookup', async () => {
  const dir = await tempDir();
  const books = createBookVerifier(dir);
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  const request = vi.fn().mockResolvedValueOnce(new Response('<html>gateway</html>'))
    .mockResolvedValueOnce(new Response(csv)).mockResolvedValueOnce(new Response(source));
  vi.stubGlobal('fetch', request);
  await expect(lookup(books)).rejects.toThrow('Invalid catalog');
  await expect(lookup(books)).rejects.toThrow('cooldown');
  expect(request).toHaveBeenCalledOnce();
  expect(await readdir(dir)).toHaveLength(0);
  clock.mockReturnValue(now + 300_001);
  expect((await lookup(books))?.text).toBe(passage);
});

it('keeps a valid stale cache on failed refresh and repairs a damaged file', async () => {
  const dir = await tempDir();
  const request = vi.fn(async (url: string) => new Response(url.endsWith('.csv') ? csv : source));
  vi.stubGlobal('fetch', request);
  await lookup(createBookVerifier(dir));
  const file = path.join(dir, (await readdir(dir))[0]);
  const original = await readFile(file);
  await utimes(file, 1, 1);
  request.mockRejectedValueOnce(new Error('offline'));
  expect((await lookup(createBookVerifier(dir)))?.text).toBe(passage);
  expect(await readFile(file)).toEqual(original);
  const timeout = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(new AbortController().signal).mockReturnValueOnce(timeout.signal);
  request.mockImplementationOnce(async () => {
    timeout.abort(new Error('refresh timed out'));
    throw timeout.signal.reason;
  });
  expect((await lookup(createBookVerifier(dir)))?.text).toBe(passage);
  await writeFile(file, original.subarray(0, -4));
  expect((await lookup(createBookVerifier(dir)))?.text).toBe(passage);
  expect(await readFile(file)).toEqual(original);
});

it('stops the shared download when network permission is withdrawn', async () => {
  const books = createBookVerifier();
  const request = vi.fn((_url: string, { signal }: RequestInit) =>
    new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason))));
  vi.stubGlobal('fetch', request);
  const attempt = lookup(books);
  books.stop();
  await expect(attempt).rejects.toThrow();
  expect(request.mock.calls[0][1].signal?.aborted).toBe(true);
});

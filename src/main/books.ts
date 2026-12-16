import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Citation, QuoteStatus } from '../shared/types';

const ROOT = 'https://www.gutenberg.org/cache/epub/';
const CATALOG = ROOT + 'feeds/pg_catalog.csv';

export function bookURL(id: number) {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 999999) throw new Error('Invalid book number');
  return ROOT + `${id}/pg${id}.txt`;
}

async function download(url: string, signal: AbortSignal, limit: number) {
  const res = await fetch(url, { signal, redirect: 'error', credentials: 'omit' });
  if (!res.ok || !res.body) throw new Error('Book unavailable');
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let bytes = 0;
  const parts: string[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > limit) {
      await reader.cancel();
      throw new Error('Download limit');
    }
    parts.push(dec.decode(value, { stream: true }));
  }
  return parts.join('') + dec.decode();
}

const key = (s: string) => s.toLowerCase().replace(/[\s\p{P}]/gu, '');
// Collapse indentation and line wraps on both sides of the match. Keep Latin word breaks.
const hanGap = /(?<=[\p{Script=Han}，。、！？：；「」『』《》【】…（）]) (?=[\p{Script=Han}，。、！？：；「」『』《》【】…（）])/gu;
const flatten = (s: string) => s.replace(/\s+/g, ' ').trim().replace(hanGap, '');

export function extractBook(raw: string, book: number, title: string, candidate: string):
    { citation: Citation; text: string } | undefined {
  const start = /^\*{3} START OF THE PROJECT GUTENBERG EBOOK .*?\*{3}/m.exec(raw);
  const end = raw.search(/^\*{3} END OF THE PROJECT GUTENBERG EBOOK /m);
  if (!start || end <= start.index || start.index > 16000) return;
  const header = raw.slice(0, start.index);
  const actual = /^Title: (.+)/m.exec(header)?.[1].trim();
  const author = /^Author: (.+)/m.exec(header)?.[1].trim();
  const translator = /^Translator: (.+)/m.exec(header)?.[1].trim();
  if (!author || !actual || key(actual) !== key(title) || !header.includes('[eBook #' + book + ']')) return;
  const text = flatten(candidate);
  const meaningful = key(text);
  if (text.length > 240 || (Array.from(meaningful).length < 10 && !/^\p{Script=Han}{6,}$/u.test(meaningful))) return;
  const body = flatten(raw.slice(start.index + start[0].length, end));
  const at = body.indexOf(text);
  if (at < 0) return;
  const context = body.slice(Math.max(0, at - 200), at + text.length + 200);
  return { text: body.slice(at, at + text.length), citation: { book, title: actual, author, translator, context } };
}

// Resolve titles locally. Network requests contain only a fixed catalog URL or catalog book ID.
type Index = Map<string, number[]>;
const LIMIT = 40_000_000;
const RETRY_MS = 5 * 60_000;
const REFRESH_MS = 30 * 86400_000;

async function parseCatalog(csv: string, signal: AbortSignal) {
  if (!csv.startsWith('Text#,Type,Issued,Title,')) throw new Error('Invalid catalog header');
  const result = new Map<string, number[]>();
  // Read only simple, single-line Text records. Unsupported CSV shapes fail closed.
  const row = /^(\d{1,6}),Text,[\d-]+,(?:"((?:[^"\r\n]|"")*)"|([^",\r\n]+)),/gm;
  let i = 0;
  for (const m of csv.matchAll(row)) {
    const title = key(m[2] ?? m[3]);
    const ids = result.get(title) ?? [];
    if (ids.length < 3) ids.push(Number(m[1]));
    result.set(title, ids);
    if (++i % 3000 === 0) {
      await new Promise(resolve => setImmediate(resolve));
      signal.throwIfAborted();
    }
  }
  if (!result.size) throw new Error('No catalog records');
  return result;
}

const digest = (csv: string) => createHash('sha256').update(csv).digest('hex');

async function readCache(file: string, signal: AbortSignal) {
  const info = await stat(file);
  if (info.size > LIMIT + 65) throw new Error('Oversized cache');
  const data = await readFile(file, { encoding: 'utf8', signal });
  const csv = data.slice(65);
  if (data.slice(0, 64) !== digest(csv)) throw new Error('Damaged catalog');
  return { index: await parseCatalog(csv, signal), modified: info.mtimeMs };
}

async function saveCache(file: string, csv: string, signal: AbortSignal) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, digest(csv) + '\n' + csv, { signal });
    signal.throwIfAborted();
    await rename(tmp, file);
  } catch (error) {
    await unlink(tmp).catch(() => {});
    throw error;
  }
}

// A caller can leave without cancelling a shared download or waiting for its completion.
function waitForIndex(task: Promise<Index>, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<Index>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    task.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export function createBookVerifier(base?: string) {
  const file = base && path.join(base, 'gutenberg-catalog-v1.cache');
  let index: Index | undefined;
  let pending: Promise<Index> | undefined;
  let controller: AbortController | undefined;
  let retryAt = 0;

  async function load(signal: AbortSignal, log: (url: string) => void) {
    const cached = file ? await readCache(file, signal).catch(() => undefined) : undefined;
    signal.throwIfAborted();
    if (cached && Date.now() - cached.modified < REFRESH_MS) return cached.index;
    try {
      log(CATALOG);
      const csv = await download(CATALOG, signal, LIMIT);
      const result = await parseCatalog(csv, signal);
      if (file) await saveCache(file, csv, signal).catch(() => {}); // memory still works on read-only disks
      signal.throwIfAborted();
      return result;
    } catch (error) {
      // A refresh timeout can reuse the last good copy. Explicit revocation is checked by the owner.
      if (cached) return cached.index;
      throw error;
    }
  }

  function catalog(log: (url: string) => void) {
    if (index) return Promise.resolve(index);
    if (pending) return pending;
    if (Date.now() < retryAt) throw new Error('Catalog retry cooldown');
    const owner = controller = new AbortController();
    const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(600_000)]);
    pending = load(signal, log).then(result => {
      owner.signal.throwIfAborted();
      return index = result;
    }).catch(error => {
      if (!owner.signal.aborted) retryAt = Date.now() + RETRY_MS;
      throw error;
    }).finally(() => {
      if (owner === controller) pending = undefined;
    });
    return pending;
  }

  async function verify(title: string, text: string, cancel: AbortSignal, log: (url: string) => void,
      status?: (value: QuoteStatus) => void) {
    cancel.throwIfAborted();
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(20_000)]);
    status?.('catalog-error');
    const ids = (await waitForIndex(catalog(log), signal)).get(key(title)) ?? [];
    if (!ids.length) status?.('title-missing');
    for (const id of ids) {
      status?.('book-error');
      signal.throwIfAborted();
      const url = bookURL(id);
      log(url);
      const result = extractBook(await download(url, signal, 8_000_000), id, title, text);
      status?.(result ? 'verified' : 'passage-missing');
      if (result) return result;
    }
  }

  function stop() {
    controller?.abort();
    controller = undefined;
    pending = undefined;
  }

  return { verify, stop };
}

export const verifyBook = createBookVerifier().verify;

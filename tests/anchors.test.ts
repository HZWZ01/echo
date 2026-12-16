import { expect, it, vi } from 'vitest';
import { findSpan, originalOffset } from '../src/shared/anchors';
import { splitRegions } from '../src/shared/scheduler';
import { parseReply } from '../src/shared/prompt';
import { ChatGPTProvider } from '../src/main/providers/chatgpt';
import type { SecretStore } from '../src/main/secrets';

it('returns the full live span and maps across excluded drafts and blank lines', () => {
  const doc = 'rain falls\n\n\n  draft\n\n\nrain   falls';
  const regions = splitRegions(doc, doc.indexOf('draft'));
  const hit = findSpan(regions.settled, 'rain falls')!;
  const offset = originalOffset(doc, regions, hit.from, false);
  expect(offset).toBe(doc.lastIndexOf('rain'));
  expect(findSpan(doc, 'rain falls', offset)).toEqual({ from: offset, to: doc.length });
  expect(findSpan(doc, 'rain falls', 1)?.from).toBe(0);
  expect(originalOffset(doc, regions, 0, true)).toBe(doc.indexOf('draft'));
});

it('filters direct address anywhere except quotation candidates', () => {
  for (const text of ['也许你真正怕的是冬天。', 'It sounds like you wonder.', 'Some of your words']) {
    expect(parseReply(JSON.stringify({ kind: 'association', text }), 'winter')).toMatchObject({ reason: 'addressed-writer' });
  }
  expect(parseReply(JSON.stringify({ kind: 'quotation', title: 'Rain', text: 'You remember rain', anchor: 'rain' }), 'rain').silence).toBe(false);
});

it('shares concurrent model listings and retries after a failed listing', async () => {
  const secrets = { get: () => JSON.stringify({ access_token: 'fixture', expires_in: 3600, saved_at: Date.now(),
    scopes: ['chatgpt.tokens.use.direct'] }) } as unknown as SecretStore;
  const provider = new ChatGPTProvider(secrets, async () => {}, () => true);
  const request = vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ models: [{ slug: 'fixture' }] }));
  vi.stubGlobal('fetch', request);
  try {
    const blocked = new ChatGPTProvider(secrets, async () => {});
    expect(await blocked.listModels()).toEqual([]);
    expect(request).not.toHaveBeenCalled();
    await expect(provider.listModels()).rejects.toThrow('offline');
    await Promise.all([provider.listModels(), provider.listModels()]);
    expect((await provider.listModels())[0].id).toBe('fixture');
    expect(request).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});

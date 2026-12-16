import { expect, it } from 'vitest';
import { repetition } from '../src/shared/quality';
import { markFresh } from '../src/shared/prompt';

it('keeps an opening, recent context and intact new tags within budget', () => {
  const long = 'first' + 'x'.repeat(9000) + 'tail';
  const excerpt = markFresh(long, [], 6000);
  expect(excerpt).toHaveLength(6000);
  expect(excerpt.startsWith('first')).toBe(true);
  expect(excerpt.endsWith('tail')).toBe(true);
  const edited = markFresh(long, [long], 6000);
  expect(edited.length).toBeLessThanOrEqual(6000);
  expect(edited).toMatch(/^<new>….*tail<\/new>$/);
});

it('drops copied passages and recycled wording without blocking a changed claim or verified line', () => {
  const text = '在陌生的城市里，人们总是更愿意相信一张旧地图上的河流。';
  expect(repetition(text, [], text, false)).toBe('restatement');
  expect(repetition(text, [], text, true)).toBeUndefined();
  expect(repetition(text, [{ text: text.replace('。', '！') }], '', false)).toBe('duplicate');
  expect(repetition(text + '啊', [{ text }], '', false)).toBe('near-duplicate');
  expect(repetition(text.replace('相信', '不相信'), [{ text }], '', false)).toBeUndefined();
});

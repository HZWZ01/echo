import { expect, it } from 'vitest';
import { language, translator } from '../src/renderer/locale';
import { lenses, thinkers } from '../src/shared/roles';

it('follows system language unless an explicit choice is saved', () => {
  expect(language('system', 'zh-Hant-TW')).toBe('zh');
  expect(language('system', 'fr-CA')).toBe('en');
  expect(language('en', 'zh-CN')).toBe('en');
  expect(language('zh', 'en-US')).toBe('zh');
});

it('localizes built-in perspectives and old diagnostic labels without changing stored values', () => {
  const en = translator('en');
  for (const role of [...lenses, ...thinkers]) {
    expect(en(role.name) + en(role.lens)).not.toMatch(/[一-鿿]/);
  }
  expect(en('模拟 · 耗时均值 (ms)')).toBe('Demo · Average duration (ms)');
  expect(translator('zh')('读者')).toBe('读者');
});

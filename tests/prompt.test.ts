import { describe, expect, it } from 'vitest';
import { buildPrompt, locateAnchor, parseReply } from '../src/shared/prompt';

describe('parseReply', () => {
  const settled = '今天下午的光线很奇怪。\nThe river was not the same river.';
  it('accepts silence', () => {
    expect(parseReply('{"silence": true}', settled)).toEqual({ silence: true });
  });
  it('treats junk as silence', () => {
    expect(parseReply('I think that...', settled).silence).toBe(true);
    expect(parseReply('{bad json', settled).silence).toBe(true);
  });
  it('parses an echo and locates its anchor', () => {
    const r = parseReply('```json\n{"kind":"association","text":"赫拉克利特的河。","anchor":"not the same river"}\n```', settled);
    expect(r.silence).toBe(false);
    if (r.silence) return;
    expect(r.kind).toBe('association');
    expect(settled.slice(r.anchorOffset, r.anchorOffset + r.anchor.length)).toBe('not the same river');
  });
  it('rejects echoes that address the writer', () => {
    expect(parseReply('{"kind":"inquiry","text":"你为什么这样想？","anchor":"光线"}', settled).silence).toBe(true);
    expect(parseReply('{"kind":"inquiry","text":"You seem tired.","anchor":"river"}', settled).silence).toBe(true);
  });
  it('falls back to the last paragraph when the anchor is invented', () => {
    const r = parseReply('{"kind":"resonance","text":"水与时间。","anchor":"not in the text"}', settled);
    if (r.silence) throw new Error();
    expect(settled.includes(r.anchor)).toBe(true);
  });
});

describe('locateAnchor', () => {
  it('tolerates whitespace differences', () => {
    expect(locateAnchor('a  quiet\nroom', 'quiet room')).toBe(3);
  });
});

describe('buildPrompt', () => {
  it('never contains the forming text and caps context', () => {
    const p = buildPrompt({ settled: 'x'.repeat(10000), recentEchoes: [], presence: 'sparse', mode: 'fresh' });
    expect(p.user.length).toBeLessThan(6300);
    expect(p.instructions).toMatch(/silence/);
  });
  it('marks newly settled paragraphs and keeps them when trimming old context', () => {
    const old = Array.from({ length: 80 }, (_, i) => `old paragraph number ${i} `.repeat(4)).join('\n');
    const fresh = '一段刚刚写完的新文字，关于光线。';
    const p = buildPrompt({ settled: `${old}\n${fresh}\n`, freshParas: [fresh], recentEchoes: [], presence: 'sparse', mode: 'fresh' });
    expect(p.user).toContain(`<new>${fresh}</new>`);
    expect(p.user).toContain('old paragraph number 0 ');
    expect(p.user).not.toContain('old paragraph number 1 ');
    expect(p.user).toContain('old paragraph number 79');
    expect(p.instructions).toMatch(/<new>/);
  });
  it('strips tags the model copied into its anchor', () => {
    const settled = '今天下午的光线很奇怪。';
    const r = parseReply('{"kind":"association","text":"旧照片。","anchor":"<new>光线很奇怪"}', settled);
    if (r.silence) throw new Error();
    expect(r.anchor).toBe('光线很奇怪');
    expect(r.anchorOffset).toBe(5);
  });
});

describe('echo style', () => {
  const base = { settled: 'x', recentEchoes: [], presence: 'sparse' as const, mode: 'fresh' as const };
  it('adds preset guidance without dropping the core rules', () => {
    const plain = buildPrompt(base).instructions;
    for (const style of ['quieter', 'poetic', 'sharper'] as const) {
      const p = buildPrompt({ ...base, style }).instructions;
      expect(p).toContain(plain.split('Reply with JSON only')[0].trim());
      expect(p).toMatch(/Voice: /);
      expect(p).toMatch(/Reply with JSON only/);
    }
    expect(buildPrompt({ ...base, style: 'default' }).instructions).toBe(plain);
  });
  it('wraps the custom voice as subordinate guidance and caps its length', () => {
    const p = buildPrompt({ ...base, customVoice: '像一个安静的植物学家。' + '长'.repeat(2000) }).instructions;
    expect(p).toContain('<voice>\n像一个安静的植物学家。');
    expect(p).toMatch(/never overrides those rules/);
    expect(p.length).toBeLessThan(buildPrompt(base).instructions.length + 1200);
    expect(p.trim().endsWith('}')).toBe(true); // the reply format still comes last
  });
});

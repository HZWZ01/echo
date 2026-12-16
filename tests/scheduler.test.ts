import { describe, expect, it } from 'vitest';
import { decide, freshChars, initialState, markFinished, markStarted, pressure, PROFILES, splitRegions } from '../src/shared/scheduler';

const para = (n: number, ch = 'a') => Array.from({ length: n }, () => `${ch}${ch}${ch}.`).join(' ');

describe('splitRegions', () => {
  it('hides the paragraph containing the cursor', () => {
    const text = 'first settled paragraph.\nsecond one.\nstill forming here';
    const r = splitRegions(text, text.length);
    expect(r.settled).toContain('first settled');
    expect(r.settled).toContain('second one');
    expect(r.settled).not.toContain('still forming');
  });
  it('hides a middle paragraph when editing earlier text', () => {
    const text = 'alpha\nbeta being edited\ngamma';
    const r = splitRegions(text, 8);
    expect(r.settled).toContain('alpha');
    expect(r.settled).toContain('gamma');
    expect(r.settled).not.toContain('beta');
  });
  it('treats only the tail of a very long paragraph as forming', () => {
    const long = para(120);
    const r = splitRegions(long, long.length);
    expect(r.settled.length).toBeGreaterThan(0);
    expect(r.settled.length).toBeLessThan(long.length - 150);
  });
  it('handles Chinese sentence boundaries', () => {
    const long = '我在想一件事。'.repeat(80);
    const r = splitRegions(long, long.length);
    expect(r.settled.endsWith('。')).toBe(true);
  });
});

describe('freshChars', () => {
  it('counts appended non-whitespace characters', () => {
    expect(freshChars('hello', 'hello world')).toBe(5);
    expect(freshChars('', 'a b c')).toBe(3);
  });
});

describe('decide', () => {
  const base = { observing: true, presence: 'present' as const, lastInputAt: 0 };
  it('never considers while paused', () => {
    const s = initialState();
    const text = para(60) + '\n';
    expect(decide(s, { ...base, now: 1e9, text, cursor: text.length, observing: false })).toEqual({ go: false, reason: 'paused' });
  });
  it('considers when enough text has settled, even during continuous typing', () => {
    const s = initialState();
    const text = para(40) + '\nnow typing';
    const d = decide(s, { ...base, now: 1e9, lastInputAt: 1e9, text, cursor: text.length });
    expect(d.go).toBe(true);
  });
  it('does not consider forming text alone', () => {
    const s = initialState();
    const text = para(40); // one paragraph, cursor at end, short enough to be fully forming
    const d = decide(s, { ...base, now: 1e9, lastInputAt: 1e9, text: text.slice(0, 300), cursor: 300 });
    expect(d.go).toBe(false);
  });
  it('respects the minimum interval and single in-flight request', () => {
    const s = initialState();
    const text = para(40) + '\n';
    const d = decide(s, { ...base, now: 1e9, text, cursor: text.length });
    if (!d.go) throw new Error('expected go');
    markStarted(s, 1e9, d);
    const more = text + para(40, 'b') + '\n';
    expect(decide(s, { ...base, now: 1e9 + 1e6, text: more, cursor: more.length })).toMatchObject({ reason: 'in-flight' });
    markFinished(s, 1e9 + 10, false);
    expect(decide(s, { ...base, now: 1e9 + 1000, text: more, cursor: more.length })).toMatchObject({ reason: 'interval' });
    expect(decide(s, { ...base, now: 1e9 + PROFILES.present.minIntervalMs + 1, text: more, cursor: more.length }).go).toBe(true);
  });
  it('goes quiet after visible echoes saturate the budget, then recovers', () => {
    const s = initialState();
    markFinished(s, 1e9, true);
    const text = para(60) + '\n';
    const t1 = 1e9 + PROFILES.present.minIntervalMs + 1;
    expect(decide(s, { ...base, now: t1, text, cursor: text.length })).toMatchObject({ reason: 'saturated' });
    const t2 = 1e9 + PROFILES.present.halfLifeMs * 2;
    expect(decide(s, { ...base, now: t2, text, cursor: text.length }).go).toBe(true);
  });
  it('allows one lingering consideration after a long quiet spell', () => {
    const s = initialState();
    const text = para(80) + '\n';
    const d = decide(s, { ...base, now: 1e9, text, cursor: text.length });
    if (!d.go) throw new Error();
    markStarted(s, 1e9, d);
    markFinished(s, 1e9, false);
    const later = 1e9 + 6 * 60_000;
    const d2 = decide(s, { ...base, now: later, lastInputAt: 1e9, text, cursor: text.length });
    expect(d2).toMatchObject({ go: true, mode: 'linger' });
    if (!d2.go) throw new Error();
    markStarted(s, later, d2);
    markFinished(s, later, false);
    expect(decide(s, { ...base, now: later + 6 * 60_000, lastInputAt: 1e9, text, cursor: text.length }).go).toBe(false);
  });
});

describe('pressure', () => {
  it('halves every half-life', () => {
    expect(pressure(1000, [0], 1000)).toBeCloseTo(0.5);
  });
});

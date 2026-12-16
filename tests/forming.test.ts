import { describe, expect, it } from 'vitest';
import { decide, FORMING_PAUSE_MS, initialState, markFinished, markStarted, stateForOpenedDoc } from '../src/shared/scheduler';
import { buildPrompt, isAllowedFormingEcho } from '../src/shared/prompt';

const settled = 'An earlier paragraph that has already been seen and considered by the other mind.';
const formingPara = 'Now I am in the middle of a long paragraph about the sea, the grey light over it, and the way it keeps';
const text = `${settled}\n${formingPara}`;
const base = { observing: true, presence: 'present' as const, cursor: text.length, text };

describe('experimental forming reactions', () => {
  const t0 = 1e9;
  const fresh = () => stateForOpenedDoc(settled, t0, []);

  it('is off unless the toggle is on', () => {
    const now = t0 + 10 * 60_000;
    expect(decide(fresh(), { ...base, now, lastInputAt: now - FORMING_PAUSE_MS - 1 }).go).toBe(false);
  });

  it('needs a pause and a paragraph of some length', () => {
    const now = t0 + 10 * 60_000;
    const s = fresh();
    expect(decide(s, { ...base, forming: true, now, lastInputAt: now - 1000 }).go).toBe(false);
    const short = `${settled}\nA few words`;
    expect(decide(s, { ...base, forming: true, text: short, cursor: short.length, now, lastInputAt: now - FORMING_PAUSE_MS - 1 }).go).toBe(false);
    const d = decide(s, { ...base, forming: true, now, lastInputAt: now - FORMING_PAUSE_MS - 1 });
    expect(d).toMatchObject({ go: true, mode: 'forming', formingText: formingPara });
  });

  it('does not react twice to the same paragraph, and leaves it new for later', () => {
    const now = t0 + 10 * 60_000;
    const s = fresh();
    const d = decide(s, { ...base, forming: true, now, lastInputAt: now - FORMING_PAUSE_MS - 1 });
    if (!d.go) throw new Error();
    markStarted(s, now, d);
    markFinished(s, now, false);
    const later = now + 10 * 60_000;
    expect(decide(s, { ...base, forming: true, now: later, lastInputAt: later - FORMING_PAUSE_MS - 1 }).go).toBe(false);
    // once the paragraph settles it still counts as fresh material
    const done = `${text} returning.\n`;
    expect(decide(s, { ...base, text: done, cursor: done.length, now: later, lastInputAt: later })).toMatchObject({ go: true, mode: 'fresh' });
  });

  it('never fires on a reopened page just because time passed', () => {
    const s = stateForOpenedDoc(text, t0, []);
    const now = t0 + 80_000;
    expect(decide(s, { ...base, forming: true, now, lastInputAt: t0 }).go).toBe(false);
    expect(decide(s, { ...base, forming: true, now, lastInputAt: t0 - 3_600_000 }).go).toBe(false);
    void initialState;
  });
});

describe('forming prompt and guard', () => {
  it('shows the forming paragraph only in forming mode, and restricts kinds', () => {
    const p = buildPrompt({ settled, recentEchoes: [], presence: 'sparse', mode: 'forming', formingText: formingPara });
    expect(p.user).toContain(`<forming>\n${formingPara}\n</forming>`);
    expect(p.instructions).toMatch(/Never complete, continue, or finish/);
    expect(p.instructions).toContain('<association|refraction>');
    const normal = buildPrompt({ settled, recentEchoes: [], presence: 'sparse', mode: 'fresh', formingText: formingPara });
    expect(normal.user).not.toContain(formingPara);
  });
  it('drops kinds and continuations that could steer an unfinished thought', () => {
    expect(isAllowedFormingEcho('association', 'Tides: never the same water.', formingPara)).toBe(true);
    expect(isAllowedFormingEcho('inquiry', 'What does the sea keep?', formingPara)).toBe(false);
    expect(isAllowedFormingEcho('refraction', '…coming back, always.', formingPara)).toBe(false);
    expect(isAllowedFormingEcho('association', 'the way it keeps returning', formingPara)).toBe(false);
  });
});

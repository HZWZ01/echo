import { describe, expect, it } from 'vitest';
import { changedChars, fingerprints, isMinorEdit, isRewritten, novelty, paragraphsOf } from '../src/shared/paragraphs';
import { decide, initialState, markFinished, markStarted, PROFILES, stateForOpenedDoc } from '../src/shared/scheduler';

const seenOf = (...ps: string[]) => new Set(fingerprints(ps));

describe('paragraph fingerprints', () => {
  const old = 'The river was not the same river, and the man was not the same man either.';
  it('ignores typo-level edits', () => {
    expect(isMinorEdit(old, old.replace('river,', 'rivr,'))).toBe(true);
    expect(novelty(old.replace('same man', 'sme man'), seenOf(old))).toBe(0);
    const zh = '今天下午的光线很奇怪，像是从很远的地方照过来的，带着一点旧照片的颜色。';
    expect(novelty(zh.replace('奇怪', '奇特'), seenOf(zh))).toBe(0);
  });
  it('counts an addition to an old paragraph as the added material', () => {
    const grown = old + ' Perhaps nothing is ever the same twice, only similar enough to name.';
    const n = novelty(grown, seenOf(old));
    expect(n).toBeGreaterThan(40);
    expect(n).toBeLessThan(grown.length - 30);
  });
  it('counts a wholly new paragraph in full', () => {
    expect(novelty('Something else entirely.', seenOf(old))).toBe('Somethingelseentirely.'.length);
  });
  it('measures a single localized change', () => {
    expect(changedChars('abcdef', 'abXYef')).toBe(2);
  });
  it('splits paragraphs on newlines', () => {
    expect(paragraphsOf(' a \n\n b\n')).toEqual(['a', 'b']);
  });
});

describe('scheduler with fingerprints', () => {
  const base = { observing: true, presence: 'present' as const, lastInputAt: 0 };
  const p1 = 'An old paragraph about light in the afternoon and the color of old photographs, written yesterday.';
  const p2 = 'A second old paragraph about rivers, about water that keeps returning but is never the same water.';
  const text = `${p1}\n${p2}\n`;
  const later = 1e9 + PROFILES.present.minIntervalMs * 10;

  it('an old paragraph the cursor passes through does not become new', () => {
    const s = stateForOpenedDoc(text, 1e9, []);
    // cursor sits in the first paragraph, then leaves it
    expect(decide(s, { ...base, now: later, text, cursor: 3 }).go).toBe(false);
    expect(decide(s, { ...base, now: later, text, cursor: text.length }).go).toBe(false);
  });

  it('a typo fix in an old paragraph is not new material', () => {
    const s = stateForOpenedDoc(text, 1e9, []);
    const fixed = text.replace('afternoon', 'afternon');
    expect(decide(s, { ...base, now: later, text: fixed, cursor: fixed.length }).go).toBe(false);
  });

  it('a substantial addition to an old paragraph counts once the cursor leaves it', () => {
    const s = stateForOpenedDoc(text, 1e9, []);
    const add = ' Later the light turned blue, and every object in the room seemed to forget its own weight and its own name.';
    const grown = `${p1}${add}\n${p2}\n`;
    const inside = p1.length + add.length; // cursor at the end of the grown paragraph
    expect(decide(s, { ...base, now: later, text: grown, cursor: inside })).toMatchObject({ go: false });
    const d = decide(s, { ...base, now: later, text: grown, cursor: grown.length });
    expect(d).toMatchObject({ go: true, mode: 'fresh' });
    if (!d.go) throw new Error();
    expect(d.freshParas).toEqual([`${p1}${add}`]);
    // once considered, it is seen
    markStarted(s, later, d);
    markFinished(s, later, false);
    expect(decide(s, { ...base, now: later * 2, text: grown, cursor: grown.length }).go).toBe(false);
  });

  it('remembers paragraphs it saw even after the cursor moves into them', () => {
    const s = initialState();
    const d = decide(s, { ...base, now: 1e9, text, cursor: text.length });
    if (!d.go) throw new Error('expected go');
    markStarted(s, 1e9, d);
    markFinished(s, 1e9, false);
    // edit something new while the cursor is in p1, then leave p1 again
    const more = `${text}A new third paragraph with enough material to be worth considering on its own merits.\n`;
    const d2 = decide(s, { ...base, now: later, text: more, cursor: 3 });
    if (!d2.go) throw new Error('expected go');
    markStarted(s, later, d2);
    markFinished(s, later, false);
    expect(decide(s, { ...base, now: later * 2, lastInputAt: later * 2, text: more, cursor: more.length }).go).toBe(false);
  });
});

describe('isRewritten', () => {
  const para = 'The house by the sea had a blue door that nobody ever opened in winter.';
  it('is false while the anchor is still there or the paragraph only had small edits', () => {
    expect(isRewritten(para, true, [])).toBe(false);
    expect(isRewritten(para, false, [para.replace('blue door', 'blue dor')])).toBe(false);
    expect(isRewritten(para, false, [para + ' In summer it stood open all day.'])).toBe(false);
  });
  it('is true when the paragraph was substantially rewritten or removed', () => {
    expect(isRewritten(para, false, ['Mountains, not the sea. A red gate, always locked, all year round.'])).toBe(true);
    expect(isRewritten(para, false, [])).toBe(true);
  });
});

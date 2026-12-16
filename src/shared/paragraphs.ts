// Paragraph fingerprints: how the scheduler tells genuinely new writing from text it
// has already seen, including edits to old paragraphs. Pure functions, no I/O.
//
// A paragraph is "seen" once the other mind has considered it (or it was already on
// the page when the page was opened). A settled paragraph that matches nothing seen is
// new. One that differs from a seen version only by a typo-level edit is not new. One
// that has grown or been rewritten contributes the changed characters as fresh material.

/** Non-empty, trimmed, newline-delimited paragraphs. */
export function paragraphsOf(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

const squash = (s: string) => s.replace(/\s+/g, '');

/** Meaningful (non-whitespace) length. */
export function meaningfulLength(s: string): number {
  return squash(s).length;
}

/**
 * How many characters differ between two versions, treating the edit as one region
 * between a common prefix and suffix. Overestimates scattered edits, which the
 * similarity check in `isMinorEdit` covers.
 */
export function changedChars(a: string, b: string): number {
  const x = squash(a);
  const y = squash(b);
  const n = Math.min(x.length, y.length);
  let p = 0;
  while (p < n && x.charCodeAt(p) === y.charCodeAt(p)) p++;
  let s = 0;
  while (s < n - p && x.charCodeAt(x.length - 1 - s) === y.charCodeAt(y.length - 1 - s)) s++;
  return Math.max(x.length, y.length) - p - s;
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Sørensen–Dice similarity of character bigrams, 0..1. */
export function similarity(a: string, b: string): number {
  const x = squash(a);
  const y = squash(b);
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const bx = bigrams(x);
  const by = bigrams(y);
  let inter = 0;
  for (const [g, c] of bx) inter += Math.min(c, by.get(g) ?? 0);
  return (2 * inter) / (x.length - 1 + (y.length - 1));
}

/** The largest edit that still counts as fixing a typo rather than writing something. */
export function typoLimit(len: number): number {
  return Math.max(3, Math.round(len * 0.06));
}

/** True when `b` is `a` with only typo-level changes. */
export function isMinorEdit(a: string, b: string): boolean {
  const len = Math.max(meaningfulLength(a), meaningfulLength(b));
  const limit = typoLimit(len);
  if (changedChars(a, b) <= limit) return true;
  // several scattered small fixes: nearly identical and about the same length
  return Math.abs(meaningfulLength(a) - meaningfulLength(b)) <= limit && similarity(a, b) >= 0.9;
}

/**
 * Fresh material in one paragraph relative to everything seen: 0 when it (or a
 * typo-level variant of it) has been seen, otherwise the characters that changed
 * relative to its closest seen version, or its whole length if it is entirely new.
 */
export function novelty(para: string, seen: ReadonlySet<string>): number {
  const key = squash(para);
  if (!key || seen.has(key)) return 0;
  let best = key.length;
  for (const s of seen) {
    // cheap pre-filter: a paragraph cannot be a close version of one wildly different in size
    if (Math.abs(s.length - key.length) > best) continue;
    if (isMinorEdit(s, key)) return 0;
    best = Math.min(best, changedChars(s, key));
  }
  return best;
}

/** Fingerprint keys for a set of paragraphs. */
export function fingerprints(paras: string[]): string[] {
  return paras.map(squash).filter(Boolean);
}

/**
 * Has the paragraph an echo grew out of been substantially rewritten (or removed)?
 * Typo fixes and additions do not count; losing the anchor and more than half of the
 * paragraph does.
 */
export function isRewritten(anchorPara: string, anchorFound: boolean, current: string[]): boolean {
  if (anchorFound || !anchorPara.trim()) return false;
  const len = meaningfulLength(anchorPara);
  for (const p of current) {
    if (changedChars(anchorPara, p) <= len * 0.5 || similarity(anchorPara, p) >= 0.6) return false;
  }
  return true;
}

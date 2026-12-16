export interface Span { from: number; to: number }

// Model anchors prefer the latest occurrence. Live edits prefer the nearest mapped one.
export function findSpan(doc: string, quote: string, hint = doc.length): Span | undefined {
  const target = quote.trim();
  if (!target) return;
  if (doc.startsWith(target, hint)) return { from: hint, to: hint + target.length };
  if (!/\s/.test(target)) {
    const a = doc.lastIndexOf(target, hint);
    const b = doc.indexOf(target, hint);
    const from = a < 0 || (b >= 0 && b - hint < hint - a) ? b : a;
    return from < 0 ? undefined : { from, to: from + target.length };
  }
  const pattern = target.split(/\s+/).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  let best: Span | undefined;
  for (const match of doc.matchAll(new RegExp(pattern, 'g'))) {
    const from = match.index;
    if (!best || Math.abs(from - hint) < Math.abs(best.from - hint))
      best = { from, to: from + match[0].length };
    if (from >= hint) break;
  }
  return best;
}

// splitRegions removes exactly one range. Trimming the forming excerpt also shifts its start.
export function originalOffset(doc: string, region: { formingStart: number; formingEnd: number }, offset: number, forming: boolean) {
  const { formingStart: start, formingEnd: end } = region;
  if (!forming) return offset < start ? offset : offset + end - start;
  const slice = doc.slice(start, end);
  return start + slice.length - slice.trimStart().length + offset;
}

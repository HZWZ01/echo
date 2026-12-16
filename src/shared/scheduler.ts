// The attention scheduler. Pure logic, no I/O, so it can be tested and tuned.
//
// Two separate questions:
//   1. Should the other mind *consider* the writing now?   (this file)
//   2. Having considered it, should anything *surface*?    (the model, plus parseEcho)
//
// Key ideas (see docs/DESIGN.md):
//   - Editing normally excludes unfinished text. The forming experiment and
//     rereading a saved page have separate eligibility rules.
//   - Consideration is driven by fresh settled material + elapsed time, not by
//     the writer stopping. Typing continuously still settles paragraphs.
//   - A "stimulation budget" decays over time. Each visible echo adds 1. While the
//     budget is above a ceiling, nothing is considered at all.
//   - After a long quiet spell, one "lingering" consideration may happen, which
//     lets an older passage receive a delayed association.

import type { Presence } from './types';
import { fingerprints, isMinorEdit, meaningfulLength, novelty, paragraphsOf } from './paragraphs';

export interface PresenceProfile {
  minIntervalMs: number;
  minFreshChars: number;
  halfLifeMs: number;
  pressureCeiling: number;
  /** Guidance to the model about how often silence is right. */
  silenceHint: string;
}

export const PROFILES: Record<Presence, PresenceProfile> = {
  sparse: {
    minIntervalMs: 75_000,
    minFreshChars: 120,
    halfLifeMs: 6 * 60_000,
    pressureCeiling: 0.5,
    silenceHint: 'Choose silence most of the time — roughly three out of four considerations.',
  },
  present: {
    minIntervalMs: 45_000,
    minFreshChars: 70,
    halfLifeMs: 4 * 60_000,
    pressureCeiling: 0.6,
    silenceHint: 'Choose silence often — about half of the time.',
  },
  lively: {
    minIntervalMs: 25_000,
    minFreshChars: 40,
    halfLifeMs: 150_000,
    pressureCeiling: 0.8,
    silenceHint: 'Silence is still welcome, but speak when something genuinely occurs to you.',
  },
};

export const LINGER_IDLE_MS = 3 * 60_000;
export const LINGER_MIN_GAP_MS = 5 * 60_000;
/** Experimental forming-paragraph reactions (off by default). */
export const FORMING_PAUSE_MS = 8_000;
export const FORMING_MIN_CHARS = 60;
export const FORMING_MIN_GAP_MS = 2 * 60_000;
const LONG_PARAGRAPH = 360;
const FORMING_TAIL = 160;

export interface Regions {
  /** Text the scheduler may consider, in document order, with the forming region removed. */
  settled: string;
  /** [start, end) of the forming region in the original text. */
  formingStart: number;
  formingEnd: number;
}

/**
 * Split the document into settled text and the region still being formed.
 * The forming region is the paragraph (newline-delimited) containing the cursor.
 * In a very long paragraph only the last sentence-ish tail near the cursor is forming.
 */
export function splitRegions(text: string, cursor: number): Regions {
  const c = Math.max(0, Math.min(cursor, text.length));
  let pStart = text.lastIndexOf('\n', c - 1) + 1;
  let pEnd = text.indexOf('\n', c);
  if (pEnd === -1) pEnd = text.length;

  let formingStart = pStart;
  if (c - pStart > LONG_PARAGRAPH) {
    // find the last sentence boundary at least FORMING_TAIL chars before the cursor
    const limit = c - FORMING_TAIL;
    const re = /[.!?。！？…]["”’」』)]?\s*/g;
    let m: RegExpExecArray | null;
    let boundary = -1;
    const para = text.slice(pStart, limit);
    while ((m = re.exec(para))) boundary = pStart + m.index + m[0].length;
    if (boundary > pStart) formingStart = boundary;
  }
  const settled = text.slice(0, formingStart) + text.slice(pEnd);
  return { settled, formingStart, formingEnd: pEnd };
}

/** Count meaningful characters (no whitespace) of fresh settled material. */
export function freshChars(prevSettled: string, settled: string): number {
  const seen = new Set(fingerprints(paragraphsOf(prevSettled)));
  return paragraphsOf(settled).reduce((n, p) => n + novelty(p, seen), 0);
}

/** Settled paragraphs that are new or substantially changed, with the fresh character count. */
export function freshParagraphs(seen: ReadonlySet<string>, settled: string): { paras: string[]; chars: number } {
  const paras: string[] = [];
  let chars = 0;
  for (const p of paragraphsOf(settled)) {
    const n = novelty(p, seen);
    if (n > 0) {
      paras.push(p);
      chars += n;
    }
  }
  return { paras, chars };
}

export interface SchedulerState {
  inFlight: boolean;
  lastConsiderAt: number;
  /** Fingerprints of every paragraph the other mind has already seen. */
  seen: Set<string>;
  /** Timestamps of echoes that became visible. */
  visibleEchoTimes: number[];
  lingeredSinceInput: boolean;
  /** Experimental forming-paragraph reactions: when the last one happened, and on what. */
  lastFormingAt: number;
  lastFormingText: string;
}

export function initialState(): SchedulerState {
  return {
    inFlight: false,
    lastConsiderAt: 0,
    seen: new Set(),
    visibleEchoTimes: [],
    lingeredSinceInput: false,
    lastFormingAt: 0,
    lastFormingText: '',
  };
}

/**
 * State for a page that has just been opened (or reopened). Everything already on the
 * page counts as seen, the stimulation budget is rebuilt from the page's own echoes,
 * the minimum interval starts now, and no lingering consideration may happen until the
 * writer actually types. Reading an unchanged page has a separate, rate-limited path.
 */
export function stateForOpenedDoc(text: string, now: number, echoTimes: number[]): SchedulerState {
  return {
    ...initialState(),
    lastConsiderAt: now,
    seen: new Set(fingerprints(paragraphsOf(text))),
    visibleEchoTimes: echoTimes.filter((t) => t <= now && now - t < 3_600_000),
    lingeredSinceInput: true,
  };
}

export function pressure(now: number, times: number[], halfLifeMs: number): number {
  let p = 0;
  for (const t of times) p += Math.pow(0.5, Math.max(0, now - t) / halfLifeMs);
  return p;
}

export type Decision =
  | { go: true; mode: 'fresh' | 'linger' | 'revisit'; regions: Regions; freshParas: string[] }
  | { go: true; mode: 'forming'; regions: Regions; freshParas: string[]; formingText: string }
  | { go: false; reason: string };

export interface DecideInput {
  now: number;
  text: string;
  cursor: number;
  lastInputAt: number;
  observing: boolean;
  presence: Presence;
  /** Experimental: may the paragraph being written be reacted to after a pause? */
  forming?: boolean;
  natural?: boolean;
  readingOnly?: boolean;
}

export function decide(state: SchedulerState, inp: DecideInput): Decision {
  if (!inp.observing) return { go: false, reason: 'paused' };
  if (state.inFlight) return { go: false, reason: 'in-flight' };
  const prof = PROFILES[inp.presence];
  const sinceLast = inp.now - state.lastConsiderAt;
  if (sinceLast < prof.minIntervalMs) return { go: false, reason: 'interval' };

  const p = pressure(inp.now, state.visibleEchoTimes, prof.halfLifeMs);
  if (p >= prof.pressureCeiling) return { go: false, reason: 'saturated' };

  if (inp.readingOnly) {
    // Only the unchanged, previously saved page can be treated as complete here.
    if (sinceLast < 60_000 || meaningfulLength(inp.text) < 14) return { go: false, reason: 'reading' };
    return { go: true, mode: 'revisit', freshParas: [],
      regions: { settled: inp.text, formingStart: inp.text.length, formingEnd: inp.text.length } };
  }
  const regions = splitRegions(inp.text, inp.cursor);
  const fresh = freshParagraphs(state.seen, regions.settled);
  // A short, complete thought can stand alone. During a burst, leave more room.
  const short = fresh.paras.length === 1 && /[。！？.!?…]$/.test(fresh.paras[0]);
  const threshold = !inp.natural ? prof.minFreshChars :
    short && sinceLast >= prof.minIntervalMs * 2 ? Math.min(14, prof.minFreshChars) :
    inp.now - inp.lastInputAt < 3000 && fresh.paras.length < 2 ? prof.minFreshChars * 1.5 : prof.minFreshChars;
  if (fresh.chars >= threshold) return { go: true, mode: 'fresh', regions, freshParas: fresh.paras };

  const idle = inp.now - inp.lastInputAt;
  const settledLen = regions.settled.replace(/\s+/g, '').length;
  if (
    idle >= LINGER_IDLE_MS &&
    sinceLast >= LINGER_MIN_GAP_MS &&
    !state.lingeredSinceInput &&
    settledLen >= prof.minFreshChars * 3
  ) {
    return { go: true, mode: 'linger', regions, freshParas: [] };
  }

  if (inp.forming) {
    // The experiment: after a real pause inside a paragraph of some length, the other
    // mind may set an association beside it. Rarer and more budget-shy than the rest.
    const formingText = inp.text.slice(regions.formingStart, regions.formingEnd).trim();
    if (
      idle >= FORMING_PAUSE_MS &&
      idle < LINGER_IDLE_MS &&
      meaningfulLength(formingText) >= FORMING_MIN_CHARS &&
      novelty(formingText, state.seen) > 0 &&
      inp.now - state.lastFormingAt >= Math.max(FORMING_MIN_GAP_MS, prof.minIntervalMs * 2) &&
      p < prof.pressureCeiling / 2 &&
      !(state.lastFormingText && isMinorEdit(state.lastFormingText, formingText))
    ) {
      return { go: true, mode: 'forming', regions, freshParas: [], formingText };
    }
  }
  return { go: false, reason: 'not-enough-new' };
}

/** Bookkeeping when a consideration starts. */
export function markStarted(state: SchedulerState, now: number, d: Extract<Decision, { go: true }>) {
  state.inFlight = true;
  state.lastConsiderAt = now;
  if (d.mode === 'forming') {
    // the forming paragraph is not "seen": it still counts as new once it settles
    state.lastFormingAt = now;
    state.lastFormingText = d.formingText;
    return;
  }
  for (const f of fingerprints(paragraphsOf(d.regions.settled))) state.seen.add(f);
  if (state.seen.size > 2000) state.seen = new Set([...state.seen].slice(-1500));
  if (d.mode === 'linger') state.lingeredSinceInput = true;
}

export function markFinished(state: SchedulerState, now: number, surfaced: boolean) {
  state.inFlight = false;
  if (surfaced) state.visibleEchoTimes = [...state.visibleEchoTimes.filter((t) => now - t < 3_600_000), now];
}

export function markInput(state: SchedulerState) {
  state.lingeredSinceInput = false;
}

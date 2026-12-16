// The other mind's loop: receives snapshots of the writing, asks the scheduler
// whether to consider, calls the provider off the UI thread, and emits echoes.
// Runs in the main process, so the editor (renderer) is never blocked by inference.

import { findSpan, originalOffset } from '../shared/anchors';
import { repetition } from '../shared/quality';
import { verifyBook } from './books';
import { activeRoles, effective } from '../shared/roles';
import { setTimeout as wait } from 'node:timers/promises';
import crypto from 'node:crypto';
import type { ConsiderationRecord, DocSnapshot, Echo, Settings } from '../shared/types';
import { decide, initialState, markFinished, markInput, markStarted, stateForOpenedDoc, type SchedulerState } from '../shared/scheduler';
import { buildPrompt, isAllowedFormingEcho, parseReply } from '../shared/prompt';
import type { Provider } from './providers/types';

export interface CompanionDeps {
  provider: () => Provider;
  settings: () => Settings;
  recentEchoes: (docId: string) => Echo[];
  onEcho: (e: Echo) => void;
  onRecord?: (r: ConsiderationRecord) => void;
  onThinking: (thinking: boolean) => void;
  now?: () => number;
  verify?: typeof verifyBook;
  delay?: (signal: AbortSignal) => Promise<void>;
  focused?: () => boolean;
}

export class Companion {
  private state: SchedulerState = initialState();
  private edited = false;
  private revisited = false;
  private lastRead = new Map<string, number>();
  private snap: DocSnapshot | null = null;
  private timer: NodeJS.Timeout | null = null;
  private abort: AbortController | null = null;
  readonly log: ConsiderationRecord[] = [];
  private now: () => number;

  constructor(private deps: CompanionDeps) {
    this.now = deps.now ?? Date.now;
  }

  start(intervalMs = 2000) {
    this.stop();
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.cancelInFlight();
  }

  snapshot(s: DocSnapshot) {
    if (!this.snap || this.snap.docId !== s.docId) {
      // a page was opened: what is already there has been seen
      this.snap = s;
      this.beginDoc();
      return;
    }
    if (this.snap.text !== s.text) {
      this.edited = true;
      markInput(this.state);
    }
    this.snap = s;
  }

  /** No page is open (home screen): nothing to observe. */
  leave(docId?: string) {
    if (docId !== undefined && docId !== this.snap?.docId) return;
    this.snap = null;
    this.resetForDoc();
  }

  /** Called when the provider changes or the doc changes. Never makes old text look new. */
  resetForDoc() {
    this.abort?.abort();
    this.abort = null;
    this.deps.onThinking(false);
    this.state = initialState();
    if (this.snap) {
      // Changing providers is not a new reading session.
      this.beginDoc();
      this.revisited = true;
    }
  }

  private beginDoc() {
    this.edited = false;
    this.revisited = false;
    const s = this.snap!;
    this.abort?.abort();
    this.abort = null;
    const times = this.deps.recentEchoes(s.docId).map((e) => e.createdAt);
    this.deps.onThinking(false);
    this.state = stateForOpenedDoc(s.text, this.now(), times);
  }
  cancelInFlight() {
    this.abort?.abort();
  }

  private record(r: ConsiderationRecord) {
    this.log.unshift(r);
    this.deps.onRecord?.(r);
    if (this.log.length > 20) this.log.pop();
  }

  /** One scheduling step. Exposed for tests. */
  async tick(): Promise<void> {
    const s = this.snap;
    if (!s) return;
    const state = this.state;
    const settings = effective(this.deps.settings());
    const roles = activeRoles(settings);
    if (!roles.length) return;
    if (this.deps.provider().blocked?.()) return;
    const now = this.now();
    const readingOnly = !this.edited;
    const last = state.visibleEchoTimes.reduce((t, ts) => Math.max(t, ts), this.lastRead.get(s.docId) ?? -Infinity);
    if (readingOnly && (!settings.revisit || this.revisited || now - last < 30 * 60_000 ||
        this.deps.focused?.() === false)) return;
    const d = decide(this.state, {
      now, readingOnly,
      text: s.text,
      cursor: s.cursor,
      lastInputAt: s.lastInputAt,
      observing: settings.observing,
      presence: settings.presence,
      forming: settings.formingEcho,
      natural: settings.mode === 'natural',
    });
    if (!d.go) return;
    const formingText = d.mode === 'forming' ? d.formingText : '';

    if (readingOnly) {
      this.revisited = true;
      this.lastRead.set(s.docId, now);
    }
    const provider = this.deps.provider();
    const quotes = settings.onlineQuotes && provider.remote && !formingText;
    const available = roles.filter(r => quotes || r.id !== 'reader');
    if (!available.length) return;
    markStarted(this.state, now, d);
    const recent = this.deps.recentEchoes(s.docId).slice(-5);
    const prompt = buildPrompt({
      roles: available, quotes, natural: settings.mode === 'natural',
      settled: d.regions.settled,
      freshParas: d.freshParas,
      recentEchoes: recent,
      presence: settings.presence,
      mode: d.mode,
      formingText,
      style: settings.echoStyle,
      customVoice: settings.customVoice,
    });
    const rec: ConsiderationRecord = {
      at: now, trigger: d.mode,
      provider: provider.id,
      sentChars: provider.remote ? prompt.instructions.length + prompt.user.length + 2 : 0,
      sentPreview: provider.remote ? [prompt.instructions, prompt.user].join('\n\n') : '(mock provider: nothing left this computer)',
      outcome: 'filtered',
    };
    const ac = new AbortController();
    this.abort = ac;
    const docId = s.docId;
    this.deps.onThinking(true);
    let surfaced = false;
    let revealStart: number | undefined;
    try {
      const raw = await provider.generate(prompt, { model: settings.model, signal: ac.signal });
      rec.modelMs = this.now() - now;
      if (ac.signal.aborted || (readingOnly && (this.edited || this.deps.focused?.() === false)) || this.snap?.docId !== docId || !this.deps.settings().observing) {
        rec.outcome = 'skipped';
        rec.detail = 'paused or switched document before reply';
      } else {
        const parsed = parseReply(raw, formingText || d.regions.settled);
        if (parsed.silence) {
          if (!parsed.reason) rec.outcome = 'silence';
          if (parsed.reason === 'invalid quotation') rec.quote = 'invalid';
          rec.detail = parsed.reason;
        } else if (formingText && !isAllowedFormingEcho(parsed.kind, parsed.text, formingText)) {
          rec.detail = 'forming-guard';
        } else {
          const role = available.find(r => r.id === parsed.role);
          rec.kind = parsed.kind;
          rec.role = role?.id;
          const paragraph = formingText || paragraphAt(d.regions.settled, parsed.anchorOffset);
          const repeat = repetition(parsed.text, recent, paragraph, parsed.kind === 'quotation');
          if (repeat) {
            rec.detail = repeat;
            return;
          }
          if (provider.remote && !role) {
            rec.detail = 'missing or inactive perspective';
            return;
          }
          let verified: Awaited<ReturnType<typeof verifyBook>>;
          if (parsed.kind === 'quotation') {
            if (!quotes || !parsed.title) {
              rec.quote = 'disabled';
              rec.detail = '未启用联网引文';
              return;
            }
            const verifyStart = this.now();
            try {
              verified = await (this.deps.verify ?? verifyBook)(parsed.title, parsed.text, ac.signal, url => {
                rec.sentPreview += '\n\nGET ' + url;
              }, status => { rec.quote = status; });
              rec.quote ??= verified ? 'verified' : 'passage-missing';
            } catch (error) {
              if (ac.signal.aborted) rec.quote = 'cancelled';
              else if (error instanceof Error && error.name === 'TimeoutError') rec.quote = 'timeout';
              rec.quote ??= 'book-error';
              rec.detail = '原文暂时不可用';
            } finally {
              rec.verifyMs = this.now() - verifyStart;
            }
            if (ac.signal.aborted || this.snap?.docId !== docId || !this.deps.settings().onlineQuotes ||
                !this.deps.settings().observing || !findSpan(this.snap.text, parsed.anchor) ||
                (readingOnly && (this.edited || this.deps.focused?.() === false))) {
              rec.outcome = 'skipped';
              return;
            }
            if (!verified || recent.some(e => e.text === verified?.text)) {
              rec.detail ??= '未找到匹配原文或引文已出现';
              return;
            }
          }
          const hint = originalOffset(s.text, d.regions, parsed.anchorOffset, !!formingText);
          const span = findSpan(s.text, parsed.anchor, hint);
          if (!span || span.from !== hint || (!formingText && span.from < d.regions.formingStart &&
              span.to > d.regions.formingStart && d.regions.formingEnd > d.regions.formingStart)) {
            rec.detail = 'unresolved anchor';
            return;
          }
          let earlier: Echo['earlier'];
          if (parsed.earlierAnchor && !formingText) {
            const end = d.regions.settled.lastIndexOf('\n', parsed.anchorOffset);
            const prior = end > 0 && findSpan(d.regions.settled.slice(0, end), parsed.earlierAnchor);
            if (prior) {
              const offset = originalOffset(s.text, d.regions, prior.from, false);
              const anchor = d.regions.settled.slice(prior.from, prior.to);
              if (s.text.startsWith(anchor, offset)) earlier = { anchor, offset };
            }
          }
          if (settings.delayedReveal) {
            revealStart = this.now();
            if (this.deps.delay) await this.deps.delay(ac.signal);
            else await wait(4000 + Math.random() * 8000, undefined, { signal: ac.signal });
            if (ac.signal.aborted || this.snap?.docId !== docId || !this.deps.settings().observing ||
                this.deps.focused?.() === false || (readingOnly && this.edited) ||
                (formingText && s.text !== this.snap.text) || !findSpan(this.snap.text, parsed.anchor, hint)) {
              rec.outcome = 'skipped';
              rec.detail = 'stale before reveal';
              return;
            }
          }
          const echo: Echo = {
            earlier,
            perspective: role && { id: role.id, name: role.name },
            id: crypto.randomUUID(),
            docId,
            createdAt: this.now(),
            kind: parsed.kind,
            text: verified?.text ?? parsed.text,
            citation: verified?.citation,
            anchor: s.text.slice(span.from, span.to),
            anchorOffset: span.from,
            anchorPara: paragraph,
            provider: provider.id,
            ...(formingText ? { forming: true } : {}),
          };
          this.deps.onEcho(echo);
          surfaced = true;
          rec.outcome = 'echo';
          rec.detail = echo.text;
        }
      }
    } catch (e: any) {
      rec.outcome = ac.signal.aborted ? 'skipped' : 'error';
      rec.detail = String(e?.message ?? e);
    } finally {
      if (this.abort === ac) {
        this.abort = null;
        this.deps.onThinking(false);
      }
      const end = this.now();
      rec.totalMs = end - now;
      rec.modelMs ??= rec.totalMs;
      if (revealStart !== undefined) rec.revealMs = end - revealStart;
      markFinished(state, end, surfaced);
      this.record(rec);
    }
  }
}

/** The (trimmed) newline-delimited paragraph containing `offset`. */
export function paragraphAt(text: string, offset: number): string {
  const o = Math.max(0, Math.min(offset, text.length));
  const start = text.lastIndexOf('\n', o - 1) + 1;
  let end = text.indexOf('\n', o);
  if (end === -1) end = text.length;
  return text.slice(start, end).trim();
}

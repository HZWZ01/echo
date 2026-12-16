import { describe, expect, it } from 'vitest';
import { Companion } from '../src/main/companion';
import { DEFAULT_SETTINGS, type Echo, type Settings } from '../src/shared/types';
import type { Provider } from '../src/main/providers/types';
import { PROFILES } from '../src/shared/scheduler';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const p = new Promise<T>((r) => (resolve = r));
  return { p, resolve };
}

const text = Array.from({ length: 40 }, () => 'Some settled thought.').join(' ') + '\nforming…';

function setup(reply: () => Promise<string>, delay?: (signal: AbortSignal) => Promise<void>) {
  let now = 1e9;
  const echoes: Echo[] = [];
  let calls = 0;
  const settings: Settings = { ...DEFAULT_SETTINGS, presence: 'present' };
  const provider: Provider = {
    id: 'mock',
    remote: false,
    status: async () => ({ id: 'mock', ready: true, label: 'm' }),
    listModels: async () => [],
    generate: async (_p, { signal }) => {
      calls++;
      const r = await reply();
      if (signal.aborted) throw new Error('aborted');
      return r;
    },
  };
  const c = new Companion({
    delay,
    provider: () => provider,
    settings: () => settings,
    recentEchoes: () => echoes,
    onEcho: (e) => echoes.push(e),
    onThinking: () => {},
    now: () => now,
  });
  // the page starts empty; everything after this is "typed"
  c.snapshot({ docId: 'd', text: '', cursor: 0, lastInputAt: now });
  now += PROFILES.present.minIntervalMs + 1;
  return { c, echoes, settings, provider, calls: () => calls, advance: (ms: number) => (now += ms), now: () => now };
}

describe('Companion', () => {
  it('ignores a delayed leave for the previous page', async () => {
    const t = setup(async () => 'null');
    t.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: t.now() });
    t.c.leave('previous');
    await t.c.tick();
    expect(t.calls()).toBe(1);
  });
  it('keeps distinct earlier and current offsets when a draft is excluded', async () => {
    const t = setup(async () => JSON.stringify({ kind: 'recollection', text: 'A second reading.',
      anchor: 'rain falls', earlierAnchor: 'sun shines' }));
    const writing = 'sun   shines\nunfinished\n\n\n' + 'a long paragraph '.repeat(15) + 'rain   falls';
    t.c.snapshot({ docId: 'd', text: writing, cursor: 16, lastInputAt: t.now() });
    await t.c.tick();
    expect(t.echoes[0]).toMatchObject({ earlier: { anchor: 'sun   shines', offset: 0 },
      anchor: 'rain   falls', anchorOffset: writing.lastIndexOf('rain') });
  });

  it('does not reveal a waiting echo after switching pages, or charge the next page', async () => {
    const pending = deferred<void>();
    const entered = deferred<void>();
    const t = setup(async () => '{"kind":"association","text":"One more angle.","anchor":"settled thought"}',
      () => { entered.resolve(); return pending.p; });
    t.settings.delayedReveal = true;
    t.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: t.now() });
    const tick = t.c.tick();
    await entered.p;
    expect(t.echoes).toHaveLength(0);
    t.c.leave();
    pending.resolve();
    await tick;
    expect(t.echoes).toHaveLength(0);
    expect(t.c.log[0].outcome).toBe('skipped');
  });

  it('keeps at most one request in flight while the writer keeps typing', async () => {
    const d = deferred<string>();
    const t = setup(() => d.p);
    t.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: t.now() });
    const first = t.c.tick();
    // writer keeps writing while inference is pending
    for (let i = 0; i < 5; i++) {
      t.advance(PROFILES.present.minIntervalMs + 1);
      const more = text + '\n' + 'more settled words here. '.repeat(10 * (i + 1)) + '\nx';
      t.c.snapshot({ docId: 'd', text: more, cursor: more.length, lastInputAt: t.now() });
      await t.c.tick();
    }
    expect(t.calls()).toBe(1);
    d.resolve('{"kind":"association","text":"A quiet thought.","anchor":"settled thought"}');
    await first;
    expect(t.echoes).toHaveLength(1);
    expect(t.c.log[0].outcome).toBe('echo');
  });

  it('drops a reply that arrives after observation was paused', async () => {
    const d = deferred<string>();
    const t = setup(() => d.p);
    t.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: t.now() });
    const p = t.c.tick();
    t.settings.observing = false;
    t.c.cancelInFlight();
    d.resolve('{"kind":"association","text":"late","anchor":"settled"}');
    await p;
    expect(t.echoes).toHaveLength(0);
    expect(t.c.log[0].outcome).toBe('skipped');
  });

  it('distinguishes filtering from deliberate silence and times actual delay', async () => {
    const bad = setup(async () => '{"kind":"association","text":"It sounds like you know."}');
    bad.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: bad.now() });
    await bad.c.tick();
    expect(bad.c.log[0]).toMatchObject({ outcome: 'filtered', detail: 'addressed-writer' });
    const t = setup(async () => '{"kind":"association","text":"One angle","anchor":"settled thought"}',
      async () => { t.advance(6000); });
    t.settings.delayedReveal = true;
    t.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: t.now() });
    await t.c.tick();
    expect(t.c.log[0]).toMatchObject({ outcome: 'echo', trigger: 'fresh', revealMs: 6000 });
    expect(t.echoes[0].createdAt).toBe(t.now());
  });

  it('records silence without surfacing anything', async () => {
    const t = setup(async () => '{"silence": true}');
    t.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: t.now() });
    await t.c.tick();
    expect(t.echoes).toHaveLength(0);
    expect(t.c.log[0].outcome).toBe('silence');
  });

  it('survives provider errors and keeps the editor usable', async () => {
    const t = setup(async () => {
      throw new Error('offline');
    });
    t.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: t.now() });
    await t.c.tick();
    expect(t.c.log[0]).toMatchObject({ outcome: 'error', detail: 'offline' });
  });

  it('does not turn a draft into a saved page when switching providers', async () => {
    const t = setup(async () => '{"silence": true}');
    t.settings.revisit = true;
    t.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: t.now() });
    t.c.resetForDoc();
    t.advance(90_000);
    await t.c.tick();
    expect(t.calls()).toBe(0);
  });

  it('never calls a source that is blocked (for example, consent not given yet)', async () => {
    const t = setup(async () => '{"silence": true}');
    t.provider.blocked = () => true;
    t.c.snapshot({ docId: 'd', text, cursor: text.length, lastInputAt: t.now() });
    t.advance(PROFILES.present.minIntervalMs * 3);
    await t.c.tick();
    expect(t.calls()).toBe(0);
    t.provider.blocked = () => false;
    await t.c.tick();
    expect(t.calls()).toBe(1);
  });

  it('does not reread without permission', async () => {
    const t = setup(async () => '{"silence": true}');
    t.settings.revisit = false;
    t.c.snapshot({ docId: 'e', text, cursor: text.length, lastInputAt: t.now() });
    t.advance(90_000);
    await t.c.tick();
    expect(t.calls()).toBe(0);
  });

  it('allows one different reading after dwelling, with a cooldown across quick reopens', async () => {
    const t = setup(async () => '{"kind":"association","role":"poet","text":"Another angle.","anchor":"saved"}');
    t.settings.revisit = true;
    const old = { docId: 'e', text: 'One saved paragraph from yesterday.', cursor: 35, lastInputAt: t.now() };
    t.c.snapshot(old);
    t.advance(59_000);
    await t.c.tick();
    expect(t.calls()).toBe(0);
    t.advance(2000);
    await t.c.tick();
    expect(t.echoes[0].perspective?.id).toBe('poet');
    t.advance(3600_000);
    await t.c.tick();
    expect(t.calls()).toBe(1);
    t.c.leave();
    t.c.snapshot(old);
    t.advance(61_000);
    await t.c.tick();
    expect(t.calls()).toBe(2);
    t.c.leave();
    t.c.snapshot(old);
    t.advance(600_000);
    await t.c.tick();
    expect(t.calls()).toBe(2);
  });

  it('does not revisit a page with a recent echo', async () => {
    const t = setup(async () => '{"kind":"association","text":"An old thought.","anchor":"settled thought"}');
    t.settings.revisit = true;
    t.c.leave();
    const old = 'An old settled thought from yesterday. '.repeat(30) + '\nAnother old paragraph that was written long ago. '.repeat(10);
    const echoTimes = [t.now() - 60_000];
    t.echoes.push({ id: 'old', docId: 'e', createdAt: echoTimes[0], kind: 'association', text: 'x', anchor: 'x', anchorOffset: 0, provider: 'mock' });
    // the writer last typed long ago: no lingering consideration on return either
    t.c.snapshot({ docId: 'e', text: old, cursor: old.length, lastInputAt: t.now() - 3_600_000 });
    for (let i = 0; i < 10; i++) {
      t.advance(PROFILES.present.minIntervalMs + 1);
      await t.c.tick();
    }
    // starting a new paragraph below the old ones does not make them new
    t.c.snapshot({ docId: 'e', text: old + '\n', cursor: old.length + 1, lastInputAt: t.now() });
    t.advance(PROFILES.present.minIntervalMs + 1);
    await t.c.tick();
    expect(t.calls()).toBe(0);
    // genuinely new writing still gets considered
    const more = old + '\n' + 'A completely new paragraph written today with fresh material. '.repeat(4) + '\nnext';
    t.c.snapshot({ docId: 'e', text: more, cursor: more.length, lastInputAt: t.now() });
    t.advance(PROFILES.present.halfLifeMs * 3);
    await t.c.tick();
    expect(t.calls()).toBe(1);
  });

  it('restores the stimulation budget from the existing echoes of the page', async () => {
    const t = setup(async () => '{"silence": true}');
    t.c.leave();
    t.echoes.push({ id: 'r', docId: 'e', createdAt: t.now() - 1000, kind: 'association', text: 'x', anchor: 'x', anchorOffset: 0, provider: 'mock' });
    t.c.snapshot({ docId: 'e', text: '', cursor: 0, lastInputAt: t.now() });
    t.advance(PROFILES.present.minIntervalMs + 1);
    t.c.snapshot({ docId: 'e', text, cursor: text.length, lastInputAt: t.now() });
    await t.c.tick();
    expect(t.calls()).toBe(0); // saturated by the recent echo
    t.advance(PROFILES.present.halfLifeMs * 3);
    await t.c.tick();
    expect(t.calls()).toBe(1);
  });
});

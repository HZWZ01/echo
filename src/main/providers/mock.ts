// A local stand-in mind. Nothing leaves the machine. Deliberately simple: it lets
// the rhythm, placement, and fading of echoes be felt without a network or account.

import type { Provider } from './types';
import type { BuiltPrompt } from '../../shared/prompt';

const ZH = {
  resonance: ['“{a}”——好像还有一半没有说出来。', '{a}，像是一个还没有名字的东西。'],
  association: ['{a}。想到潮汐：每天回来，但从不是同一片水。', '{a}——让人想起旧地图边缘那些空白。'],
  refraction: ['如果把“{a}”倒过来看，它也许是一种出口。', '换一个时间尺度，{a}会显得很小，或者很大。'],
  counterpoint: ['也可能恰好相反：{a}并不需要被解释。', '{a}，与它并存的另一种读法，同样站得住。'],
  inquiry: ['“{a}”在什么条件下会不再成立？', '{a}——它最早是从哪里来的？'],
  recollection: ['前面写过的“{b}”，和这里的“{a}”隔着一段距离互相看着。'],
};
const EN = {
  resonance: ['"{a}" — as if half of it is still unsaid.', '{a}: something that does not have a name yet.'],
  association: ['{a}. Tides come to mind: returning daily, never the same water.', '{a} — like the blank edges of old maps.'],
  refraction: ['Turned around, "{a}" might be a way out rather than in.', 'At a different time scale, {a} looks very small, or very large.'],
  counterpoint: ['Or the opposite: {a} may not need explaining at all.', 'Another reading of "{a}" stands just as well.'],
  inquiry: ['Under what conditions would "{a}" stop being true?', 'Where did {a} first come from?'],
  recollection: ['"{b}", written much earlier, and "{a}" here, looking at each other across the page.'],
};

function pick<T>(xs: T[]): T {
  return xs[Math.floor(Math.random() * xs.length)];
}

function extractWriting(user: string) {
  const m = user.match(/<writing>\n([\s\S]*?)\n<\/writing>/);
  const raw = (m?.[1] ?? '').replace(/^…/, '');
  const fresh = [...raw.matchAll(/<new>([\s\S]*?)<\/new>/g)].map((x) => x[1]).join('\n');
  return { all: raw.replace(/<\/?new>/g, ''), fresh };
}

function phrase(text: string, zh: boolean, fromStart = false): string {
  const parts = text
    .split(zh ? /[，。！？；、\n,.!?;]+/ : /[.!?;\n,]+/)
    .map((s) => s.trim())
    .filter((s) => (zh ? s.length >= 3 && s.length <= 18 : s.split(/\s+/).length >= 2 && s.split(/\s+/).length <= 8));
  if (!parts.length) return text.trim().slice(0, zh ? 8 : 30);
  const pool = fromStart ? parts.slice(0, Math.max(1, Math.ceil(parts.length / 3))) : parts.slice(-6);
  return pick(pool);
}

export class MockProvider implements Provider {
  id = 'mock' as const;
  remote = false;
  constructor(private silenceRate = 0.55, private latency: [number, number] = [1200, 4000]) {}
  async status() {
    return { id: this.id, ready: true, label: 'Mock (local, offline)' };
  }
  async listModels() {
    return [{ id: 'mock', label: 'mock' }];
  }
  async generate(prompt: BuiltPrompt, opts: { signal: AbortSignal }) {
    const [lo, hi] = this.latency;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, lo + Math.random() * (hi - lo));
      opts.signal.addEventListener('abort', () => {
        clearTimeout(t);
        reject(new Error('aborted'));
      });
    });
    if (Math.random() < this.silenceRate) return '{"silence": true}';
    const { all: writing, fresh } = extractWriting(prompt.user);
    const formingM = prompt.user.match(/<forming>\n([\s\S]*?)\n<\/forming>/);
    const zhSrc = writing + (formingM?.[1] ?? '');
    const zh = (zhSrc.match(/[一-鿿]/g)?.length ?? 0) > zhSrc.length * 0.2;
    const lib = zh ? ZH : EN;
    const linger = prompt.user.includes('quiet for a while');
    if (formingM) {
      // the experimental mode: only something set beside the unfinished paragraph
      const kind = pick(['association', 'refraction'] as const);
      const a = phrase(formingM[1], zh, true);
      return JSON.stringify({ kind, text: pick(lib[kind]).replace('{a}', a), anchor: a });
    }
    const kind = linger && writing.length > 400 ? 'recollection' : pick(Object.keys(lib).filter((k) => k !== 'recollection')) as keyof typeof lib;
    // grow from the new material, like the real instructions ask
    const a = phrase(fresh || writing, zh);
    const b = phrase(writing, zh, true);
    const text = pick(lib[kind]).replace('{a}', a).replace('{b}', b);
    return JSON.stringify({ kind, text, anchor: a });
  }
}

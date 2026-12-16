import { language, translator } from './locale';
import type { Text, ChangeSet } from '@codemirror/state';
import { findSpan, type Span } from '../shared/anchors';
import { writingStyle } from './Typography';
import { effective, lenses, thinkers } from '../shared/roles';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DocMeta, Echo, Settings } from '../shared/types';
import { Editor, type EditorHandle } from './Editor';
import { Drawer } from './Drawer';
import { Home } from './Home';
import { isRewritten, paragraphsOf } from '../shared/paragraphs';

const SAVE_INTERVAL = 500;
const SNAPSHOT_THROTTLE = 800;
/** An echo whose paragraph was substantially rewritten fades out over this long. */
const STALE_FADE_MS = 40_000;

function opacityOf(e: Echo, now: number, fadeMs: number, reviewing: boolean, staleAt?: number): number {
  if (e.dismissedAt) return reviewing ? 0.45 : 0;
  if (e.kept) return 0.9;
  let life = 1 - (now - e.createdAt) / fadeMs;
  if (staleAt !== undefined) life = Math.min(life, 1 - (now - staleAt) / STALE_FADE_MS);
  // experimental echoes beside the unfinished paragraph stay fainter
  const peak = e.forming ? 0.55 : 0.9;
  if (reviewing) return Math.max(0.45, life * peak);
  return life <= 0.05 ? 0 : peak * Math.min(1, life * 1.4);
}

export function App() {
  const [meta, setMeta] = useState<DocMeta | null>(null);
  const [initial, setInitial] = useState('');
  const [echoes, setEchoes] = useState<Echo[]>([]);
  const [system, setSystem] = useState(navigator.language);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [source, setSource] = useState<Echo | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [now, setNow] = useState(Date.now());
  const sides = useRef(new Map<string, number>());
  const spans = useRef(new Map<string, Span>());
  const activeId = useRef<string | null>(null);
  const frame = useRef(0);
  const layout = useRef<() => void>(() => {});
  const [hovered, setHovered] = useState<string | null>(null);

  const editor = useRef<EditorHandle>(null);
  const textRef = useRef<Text | string>('');
  const readText = () => textRef.current = textRef.current.toString();
  const cursorRef = useRef(0);
  const lastInputRef = useRef(Date.now());
  const [fileError, setFileError] = useState<'open' | 'save' | null>(null);
  const dirty = useRef(false);
  const navigating = useRef(false);
  const saveTimer = useRef<number | null>(null);
  const lastSnap = useRef(0);
  const snapTimer = useRef<number | null>(null);
  const marginRef = useRef<HTMLDivElement>(null);
  /** When each echo's paragraph was found to have been rewritten. */
  const [staleAt, setStaleAt] = useState<Record<string, number>>({});

  const load = useCallback(async (p: Promise<{ meta: DocMeta; text: string; echoes: Echo[] }>) => {
    const d = await p;
    if (dirty.current) return false;
    setFileError(null);
    sides.current.clear();
    spans.current.clear();
    setStaleAt({});
    setHovered(null);
    setNow(Date.now());
    textRef.current = d.text;
    cursorRef.current = d.text.length;
    lastInputRef.current = Date.now();
    activeId.current = d.meta.id;
    setMeta(d.meta);
    setInitial(d.text);
    setEchoes(d.echoes);
    return true;
  }, []);

  useEffect(() => {
    void Promise.all([window.echo.getSettings(), window.echo.systemLanguage()]).then(([s, preferred]) => {
      setSystem(preferred || navigator.language);
      setSettings(s);
      applyTheme(s.theme);
    });
    const offEcho = window.echo.onEcho((e) => {
      if (activeId.current !== e.docId) return;
      setNow(Date.now());
      setEchoes((xs) => [...xs, e]);
    });
    return () => {
      offEcho();
      cancelAnimationFrame(frame.current);
    };
  }, [load]);

  // --- saving & snapshots -------------------------------------------------
  const flushSave = useCallback(async () => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (!meta || !dirty.current) return true;
    const text = readText();
    try {
      await window.echo.saveDoc(meta.id, text);
      if (textRef.current === text) dirty.current = false;
      setFileError(null);
      return !dirty.current;
    } catch {
      setFileError('save');
      return false;
    }
  }, [meta]);

  const navigate = useCallback(async (target: 'home' | 'new' | 'open', id?: string) => {
    if (navigating.current || (target === 'home' && !meta)) return;
    navigating.current = true;
    try {
      if (meta) {
        if (!await flushSave()) return;
        if (snapTimer.current) clearTimeout(snapTimer.current);
        snapTimer.current = null;
      }
      setDrawer(false);
      setFileError(null);
      if (target === 'home') { activeId.current = null; setMeta(null); }
      else if (!await load(target === 'new' ? window.echo.newDoc() : window.echo.openDoc(id!))) return;
      // Only discard an empty page after its replacement has opened successfully.
      if (meta) await window.echo.leaveDoc(meta.id);
    } catch {
      setFileError('open');
    } finally {
      navigating.current = false;
    }
  }, [meta, flushSave, load]);
  const goHome = useCallback(() => navigate('home'), [navigate]);
  const openPage = useCallback((id: string) => navigate('open', id), [navigate]);
  const newPage = useCallback(() => navigate('new'), [navigate]);

  const sendSnapshot = useCallback(() => {
    if (!meta) return;
    lastSnap.current = Date.now();
    window.echo.snapshot({ docId: meta.id, text: readText(), cursor: cursorRef.current, lastInputAt: lastInputRef.current });
  }, [meta]);

  const scheduleSnapshot = useCallback(() => {
    const wait = SNAPSHOT_THROTTLE - (Date.now() - lastSnap.current);
    if (wait <= 0) sendSnapshot();
    else if (!snapTimer.current)
      snapTimer.current = window.setTimeout(() => {
        snapTimer.current = null;
        sendSnapshot();
      }, wait);
  }, [sendSnapshot]);

  useEffect(() => {
    if (meta) sendSnapshot();
  }, [meta, sendSnapshot]);

  useLayoutEffect(() => {
    const close = (event: BeforeUnloadEvent) => {
      if (!meta || !dirty.current) return;
      try {
        if (window.echo.saveBeforeClose(meta.id, readText())) return;
      } catch { /* IPC failed. Keep the text available to copy. */ }
      event.preventDefault();
      event.returnValue = false;
      setFileError('save');
    };
    const h = () => void flushSave();
    window.addEventListener('beforeunload', close);
    window.addEventListener('blur', h);
    return () => {
      window.removeEventListener('beforeunload', close);
      window.removeEventListener('blur', h);
    };
  }, [meta, flushSave]);

  const onChange = useCallback(
    (text: Text, cursor: number, changes: ChangeSet) => {
      for (const [id, span] of spans.current) {
        if (changes.touchesRange(span.from, span.to)) {
          spans.current.delete(id);
        } else {
          span.from = changes.mapPos(span.from, 1);
          span.to = changes.mapPos(span.to, -1);
        }
      }
      textRef.current = text;
      cursorRef.current = cursor;
      lastInputRef.current = Date.now();
      dirty.current = true;
      // Bound the unsaved interval even when typing never pauses.
      if (!saveTimer.current) saveTimer.current = window.setTimeout(flushSave, SAVE_INTERVAL);
      scheduleSnapshot();
    },
    [flushSave, scheduleSnapshot],
  );
  const onCursor = useCallback(
    (cursor: number) => {
      cursorRef.current = cursor;
      scheduleSnapshot();
    },
    [scheduleSnapshot],
  );
  useLayoutEffect(() => () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }, [meta?.id]);
  const onGeometry = useCallback(() => {
    if (frame.current || !marginRef.current?.childElementCount) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      layout.current();
    });
  }, []);

  // --- settings & shortcuts ----------------------------------------------
  const patchSettings = useCallback(async (p: Partial<Settings>) => {
    const s = await window.echo.setSettings(p);
    setSettings(s);
    if (p.theme) applyTheme(s.theme);
  }, []);

  useEffect(() => {
    // Match physical keys (e.code), not characters: with a Chinese IME active, e.key
    // can be a full-width "，" or "Process". Listen in the capture phase so the editor
    // can never swallow these.
    const h = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && (e.code === 'Period' || (e.shiftKey && e.code === 'KeyO'))) {
        e.preventDefault();
        if (settings) void patchSettings({ observing: !settings.observing });
      } else if (mod && e.code === 'KeyN') {
        e.preventDefault();
        void newPage();
      } else if (mod && e.code === 'KeyH') {
        e.preventDefault();
        void goHome();
      } else if (mod && (e.code === 'Comma' || (e.shiftKey && e.code === 'KeyM'))) {
        e.preventDefault();
        setDrawer((d) => !d);
      } else if (e.key === 'Escape' && source) {
        setSource(null);
      } else if (e.key === 'Escape' && drawer) {
        setDrawer(false);
        editor.current?.focus();
      }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [settings, patchSettings, newPage, goHome, drawer, source]);

  // --- margin layout -------------------------------------------------------
  const prefs = settings && effective(settings);
  useEffect(() => setSource(null), [meta?.id]);
  const fadeMs = (prefs?.fadeSeconds ?? 600) * 1000;
  const op = (e: Echo) => opacityOf(e, now, fadeMs, reviewing, staleAt[e.id]);
  const visible = echoes.filter((e) => e.docId === meta?.id && op(e) > 0);

  const fading = useRef(new Set<string>());
  useEffect(() => {
    // Count only observed transitions on an open page, never infer them from absence.
    if (!meta || reviewing) {
      fading.current.clear();
      return;
    }
    const active = new Set(visible.filter(e => !e.kept).map(e => e.id));
    for (const e of echoes) {
      if (fading.current.has(e.id) && !active.has(e.id) && !e.kept && !e.dismissedAt)
        window.echo.faded(staleAt[e.id] !== undefined);
    }
    fading.current = active;
  }, [meta, now, echoes, reviewing, fadeMs, staleAt]);
  const ticking = !!meta && !reviewing && visible.some(e => !e.kept);
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 3000);
    return () => clearInterval(timer);
  }, [ticking]);

  function range(id: string, anchor: string, hint: number) {
    const cached = spans.current.get(id);
    if (cached) return cached;
    const found = findSpan(readText(), anchor, hint);
    if (found) spans.current.set(id, found);
    return found;
  }

  // Echoes anchored to a paragraph that has since been substantially rewritten fade early.
  useEffect(() => {
    if (!meta || !ticking) return;
    let paras: string[] | undefined;
    setStaleAt((prev) => {
      let changed = false;
      const next: Record<string, number> = { ...prev };
      for (const e of visible) {
        if (e.kept || !e.anchorPara) continue;
        const stale = !range(e.id, e.anchor, e.anchorOffset) &&
          isRewritten(e.anchorPara, false, paras ??= paragraphsOf(readText()));
        if (stale) next[e.id] = prev[e.id] ?? Date.now();
        else delete next[e.id];
        if (stale !== (e.id in prev)) changed = true;
      }
      return changed ? next : prev;
    });
  }, [now, echoes, meta, ticking]);

  const place = () => {
    const view = editor.current?.view;
    const margin = marginRef.current;
    if (!view || !margin) return;
    const doc = view.state.doc;
    const marginTop = margin.getBoundingClientRect().top;
    const offsetTop = view.documentTop - marginTop;
    const items = Array.from(margin.querySelectorAll<HTMLElement>('[data-echo]'));
    const wide = window.matchMedia('(min-width: 961px)').matches;
    const byId = new Map(visible.map(e => [e.id, e]));
    const placed = items
      .flatMap((el) => {
        const e = byId.get(el.dataset.echo ?? '');
        if (!e || e.docId !== meta?.id) return [];
        const pos = range(e.id, e.anchor, e.anchorOffset)?.from ?? Math.min(e.anchorOffset, doc.length);
        // Position beside the wrapped visual line when CodeMirror has rendered it.
        const rect = view.coordsAtPos(pos);
        const y = rect ? (rect.top + rect.bottom) / 2 - marginTop - 10 :
          view.lineBlockAt(pos).top + offsetTop + 8;
        return { el, y, id: e.id, height: el.offsetHeight };
      })
      .sort((a, b) => a.y - b.y);
    const floors = [0, 0];
    for (const p of placed) {
      // Hold an existing side unless the other side prevents material displacement.
      const previous = sides.current.get(p.id);
      let lane = wide ? previous ?? (floors[1] < floors[0] ? 1 : 0) : 0;
      if (wide && floors[lane] > Math.max(p.y, floors[1 - lane]) + 24) lane = 1 - lane;
      if (wide) sides.current.set(p.id, lane);
      const top = Math.max(p.y, floors[lane]);
      p.el.classList.toggle('left', lane === 1);
      p.el.style.top = top + 'px';
      floors[lane] = top + p.height + 18;
    }
    margin.style.minHeight = Math.max(...floors) + 'px';
  };
  useLayoutEffect(() => { layout.current = place; });
  useLayoutEffect(() => {
    place();
  }, [visible.length, echoes, reviewing, prefs?.showRoles, settings?.writingFont, settings?.writingSize, settings?.language]);

  const hoverEcho = (e: Echo | null) => {
    setHovered(e?.id ?? null);
    if (!e) return editor.current?.clearHighlight();
    const hit = range(e.id, e.anchor, e.anchorOffset);
    const prior = e.earlier && range(e.id + ':prior', e.earlier.anchor, e.earlier.offset);
    const hits = hit ? [hit] : [];
    if (prior && (!hit || prior.to <= hit.from)) hits.push(prior);
    editor.current?.highlight(hits);
  };

  const toggleKeep = async (e: Echo, dismiss = false) => {
    const kept = !dismiss && !e.kept;
    await window.echo.keepEcho(e.docId, e.id, kept, dismiss);
    if (dismiss || !kept) hoverEcho(null);
    setNow(Date.now());
    setEchoes((xs) => xs.map((x) => (x.id === e.id ? { ...x, kept, dismissedAt: dismiss ? Date.now() : undefined } : x)));
  };

  const lang = language(settings?.language ?? 'system', system);
  const tr = translator(lang);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const perspectiveName = (role: NonNullable<Echo['perspective']>) =>
    [...lenses, ...thinkers].some(r => r.id === role.id) ? tr(role.name) : role.name;
  if (!settings) return <div className="app" />;

  const drawerEl = drawer && (
    <Drawer lang={lang}
      settings={settings}
      reviewing={reviewing}
      setReviewing={v => { setNow(Date.now()); setReviewing(v); }}
      onClose={() => {
        setDrawer(false);
        editor.current?.focus();
      }}
      patch={patchSettings}
    />
  );

  const topbar = (
    <div className="topbar">
      {meta && (
        <button className="ghost home-link" onClick={() => void goHome()} title={tr("回到首页 (Ctrl+H)", "Home (Ctrl+H)")}>
          Echo
        </button>
      )}
      <span className="spacer" />
      {fileError && <div className="file-error" role="alert">
        {fileError === 'save' ? <>
          {tr('未保存，请检查磁盘或复制正文。', 'Unsaved. Check storage or copy your writing.')}
          <button onClick={() => void flushSave()}>{tr('重试', 'Retry')}</button>
        </> : tr('无法打开或创建文稿，请检查文件权限。', 'Could not open or create a page. Check file permissions.')}
      </div>}
      <button className="ghost" onClick={() => setDrawer(true)} aria-label="Open menu" title={tr("菜单 (Ctrl+,)", "Menu (Ctrl+,)")}>
        ···
      </button>
    </div>
  );

  if (!meta)
    return (
      <div className="app">
        {topbar}
        <div className="scroller">
          <Home lang={lang} demo={settings.provider === 'mock' && settings.observing} open={(id) => void openPage(id)} create={() => void newPage()} />
        </div>
        {drawerEl}
      </div>
    );

  return (
    <div className="app">
      {topbar}

      <div className="scroller" onClick={(e) => e.target === e.currentTarget && editor.current?.focus()}>
        <div className="page" style={writingStyle(settings)}>
          <main className="writing" onClick={e => {
            if (!(e.target as Element).closest('.cm-editor')) editor.current?.focus();
          }}>
            <div className="dateline" aria-hidden="true">{meta.id.match(/^\d{4}-\d{2}-\d{2}/)?.[0].replaceAll('-', ' . ')}</div>
            <Editor hint={tr('写下任何东西。不必对谁说。', 'Write anything. No need to address anyone.')} ref={editor} docKey={meta.id} initial={initial} onChange={onChange} onCursor={onCursor} onGeometry={onGeometry} />
          </main>
          <aside className="margin" ref={marginRef} aria-label="Echoes" aria-live="off">
            {visible.map((e) => {
              return (
                <div
                  key={e.id}
                  data-echo={e.id}
                  className={`echo kind-${e.kind}${e.kept ? ' kept' : ''}${e.forming ? ' forming' : ''}`}
                  style={{ opacity: hovered === e.id ? 1 : op(e) }}
                  onMouseEnter={() => hoverEcho(e)}
                  onMouseLeave={() => hoverEcho(null)}
                  onClick={() => toggleKeep(e)}
                  onContextMenu={event => { event.preventDefault(); void toggleKeep(e, true); }}
                  title={(e.perspective ? tr("AI 视角 · ", "AI perspective · ") + perspectiveName(e.perspective) + '\n' : '') + (e.kept ? tr("已留下 · 点击让它褪去", "Kept · click to release") : tr("点击留下", "Click to keep")) + tr(" · 右键拂去", " · right-click to dismiss")}
                >
                  <span className="echo-text">{e.text}
                    {e.citation && <small className="byline">— {e.citation.author} · <button className="book"
                      onClick={event => { event.stopPropagation(); setSource(e); }}>{e.citation.title}</button></small>}
                    {prefs?.showRoles && e.perspective && <small className="byline">{tr("AI 视角 ·", "AI perspective ·")} {perspectiveName(e.perspective)}</small>}
                  </span>
                </div>
              );
            })}
          </aside>
        </div>
      </div>

      {source?.citation && <div className="drawer-backdrop" onMouseDown={event => {
        if (event.target === event.currentTarget) setSource(null);
      }}>
        <section className="drawer book-source" role="dialog" aria-label={tr("引文出处", "Source passage")}>
          <button className="ghost" autoFocus onClick={() => setSource(null)}>{tr("关闭", "Close")}</button>
          <h2>{source.citation.title}</h2>
          <p>{source.citation.author}</p>
          {source.citation.translator && <p>{tr("译者 ·", "Translated by ·")} {source.citation.translator}</p>}
          <h4>{tr("版本原文 · Project Gutenberg #", "Source text · Project Gutenberg #")}{source.citation.book}</h4>
          <p>…{source.citation.context.split(source.text).map((part, i) =>
            <span key={i}>{i > 0 && <strong>{source.text}</strong>}{part}</span>)}…</p>
          <button onClick={() => window.echo.openSource(source.docId, source.id)}>{tr("打开完整原文 ↗", "Open full text ↗")}</button>
        </section>
      </div>}
      <button
        className={`presence-dot ${settings.observing ? 'on' : 'off'}${prefs?.formingEcho ? ' experimental' : ''}`}
        onClick={() => patchSettings({ observing: !settings.observing })}
        title={
          (settings.observing ? tr("正在旁观 · 点击暂停", "Observing · click to pause") : tr("已暂停 · 点击继续", "Paused · click to resume")) +
          (prefs?.formingEcho ? tr("\n实验：停顿时也可能回应正在写的段落", "\nExperimental echoes on unfinished paragraphs are enabled") : '')
        }
        aria-label={settings.observing ? 'Pause observing' : 'Resume observing'}
      />

      {drawerEl}
    </div>
  );
}

function applyTheme(t: Settings['theme']) {
  document.documentElement.dataset.theme = t;
}

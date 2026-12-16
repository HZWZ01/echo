import { translator } from './locale';
import { useEffect, useState } from 'react';
import type { DocMeta, Group } from '../shared/types';

interface Props {
  lang: 'zh' | 'en';
  demo: boolean;
  open: (id: string) => void;
  create: () => void;
}

/** When a page was last changed, always with the time of day. */
export function when(t: number, nowMs = Date.now(), lang = 'zh'): string {
  const d = new Date(t);
  const now = new Date(nowMs);
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  if (d.toDateString() === now.toDateString()) return lang === 'en' ? `Today ${hm}` : `今天 ${hm}`;
  if (new Date(nowMs - 86_400_000).toDateString() === d.toDateString()) return lang === 'en' ? `Yesterday ${hm}` : `昨天 ${hm}`;
  const sameYear = d.getFullYear() === now.getFullYear();
  if (lang === 'en') return d.toLocaleDateString('en', { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' }) + ' ' + hm;
  return `${sameYear ? '' : `${d.getFullYear()}年`}${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

const UNGROUPED = '';

/**
 * The home page: every page laid out on its own, most recently changed first, in
 * groups the person made by hand. No counts, no streaks, no stats.
 */
export function Home({ open, create, lang, demo }: Props) {
  const tr = translator(lang);
  const [replay, setReplay] = useState(0);
  const [docs, setDocs] = useState<DocMeta[] | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [trashed, setTrashed] = useState<DocMeta | null>(null);
  /** Naming a new group (id null) or renaming one. */
  const [naming, setNaming] = useState<{ id: string | null; value: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);

  const refresh = async () => {
    const [d, g] = await Promise.all([window.echo.listDocs(), window.echo.listGroups()]);
    setDocs(d);
    setGroups(g);
  };
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    if (!trashed) return;
    const t = setTimeout(() => setTrashed(null), 8000);
    return () => clearTimeout(t);
  }, [trashed]);

  if (!docs) return <div className="home" />;

  const known = new Set(groups.map((g) => g.id));
  const sorted = [...docs].sort((a, b) => b.updatedAt - a.updatedAt);
  const inGroup = (gid: string) => sorted.filter((d) => (d.groupId && known.has(d.groupId) ? d.groupId : UNGROUPED) === gid);

  const move = async (docId: string, gid: string) => {
    await window.echo.setDocGroup(docId, gid || null);
    await refresh();
  };

  const commitName = async () => {
    if (!naming) return;
    const name = naming.value.trim();
    if (name) {
      if (naming.id) await window.echo.renameGroup(naming.id, name);
      else await window.echo.createGroup(name);
    }
    setNaming(null);
    await refresh();
  };

  const nameInput = (
    <input
      className="group-input"
      autoFocus
      maxLength={40}
      placeholder={tr("分组名称", "Group name")}
      value={naming?.value ?? ''}
      onChange={(e) => setNaming((n) => n && { ...n, value: e.target.value })}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void commitName();
        if (e.key === 'Escape') setNaming(null);
      }}
      onBlur={() => void commitName()}
    />
  );

  const sheet = (d: DocMeta) => (
    <li
      key={d.id}
      className={`sheet${dragging === d.id ? ' dragging' : ''}`}
      draggable={groups.length > 0}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/x-echo-doc', d.id);
        e.dataTransfer.effectAllowed = 'move';
        setDragging(d.id);
      }}
      onDragEnd={() => {
        setDragging(null);
        setDropOn(null);
      }}
    >
      <button className="sheet-body" onClick={() => open(d.id)}>
        <span className="sheet-title">{d.title === 'Untitled' ? tr("无题", "Untitled") : d.title}</span>
        {d.excerpt && <span className="sheet-excerpt">{d.excerpt}</span>}
        <span className="sheet-date" title={tr("最后修改", "Last modified")}>{when(d.updatedAt, Date.now(), lang)}</span>
      </button>
      {groups.length > 0 && (
        <select
          className="sheet-move"
          title={tr("移到分组", "Move to group")}
          aria-label="Move to group"
          value={d.groupId && known.has(d.groupId) ? d.groupId : UNGROUPED}
          onChange={(e) => void move(d.id, e.target.value)}
        >
          <option value={UNGROUPED}>{tr("未分组", "Ungrouped")}</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      )}
      <button
        className="sheet-trash"
        title={tr("移到回收站", "Move to trash")}
        aria-label="Move to trash"
        onClick={async () => {
          await window.echo.trashDoc(d.id);
          setTrashed(d);
          await refresh();
        }}
      >
        ×
      </button>
    </li>
  );

  const dropProps = (gid: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragging) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dropOn !== gid) setDropOn(gid);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOn((x) => (x === gid ? null : x));
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/x-echo-doc');
      setDropOn(null);
      setDragging(null);
      if (id) void move(id, gid);
    },
  });

  const ungrouped = inGroup(UNGROUPED);

  return (
    <div className="home">
      <header className="home-head">
        <h1><img src="./echo.svg" width="32" height="32" alt="" />Echo</h1>
        <span className="home-actions">
          {docs.length > 0 && (
            <button className="new-page" onClick={() => setNaming({ id: null, value: '' })} title={tr("新建一个分组", "Create group")}>
              {tr("+ 新分组", "+ New group")}
            </button>
          )}
          <button className="new-page" onClick={create} title={tr("新的一页 (Ctrl+N)", "New page (Ctrl+N)")}>
            {tr("+ 新的一页", "+ New page")} <kbd>Ctrl N</kbd>
          </button>
        </span>
      </header>

      {naming && naming.id === null && <div className="group-new">{nameInput}</div>}

      {docs.length === 0 ? (
        <section className="home-empty">
          {demo && <>
            <div className="first-page">
              <p>{tr('搬家的最后一天，', 'On our last day in the house,')}<br />
                {tr('我把门框上量身高的刻痕，', 'I copied the marks on the doorframe')}<br />
                {tr('一条条描在了纸上。', 'onto a long strip of paper.')}</p>
              <aside key={replay}>{tr('那张纸，和一个孩子一样高。', 'A piece of paper exactly as tall as a child.')}</aside>
            </div>
            <div className="sample-note">
              {tr('离线示例 · 偶尔，页边会浮现一句话。无需回复。', 'Offline example · A thought sometimes appears in the margin. No reply needed.')}
              <button className="link" onClick={() => setReplay(n => n + 1)}>{tr('重播', 'Replay')}</button>
            </div>
          </>}
          <button className="begin" onClick={create}>{tr('写下第一页', 'Write your first page')}　→</button>
          {demo && <small>{tr('本地模拟已开启，文字保存在本机。', 'Local demo is on. Your writing stays on this device.')}</small>}
        </section>
      ) : (
        <>
          {(ungrouped.length > 0 || groups.length === 0 || dragging) && (
            <section className={`group${dropOn === UNGROUPED ? ' drop' : ''}`} {...dropProps(UNGROUPED)}>
              {groups.length > 0 && (
                <h2 className="group-head">
                  <span className="group-name">{tr("未分组", "Ungrouped")}</span>
                </h2>
              )}
              {ungrouped.length > 0 ? <ul className="sheets">{ungrouped.map(sheet)}</ul> : <p className="group-empty">{tr("拖到这里，移出分组", "Drop here to remove from a group")}</p>}
            </section>
          )}
          {groups.map((g) => {
            const pages = inGroup(g.id);
            return (
              <section key={g.id} className={`group${dropOn === g.id ? ' drop' : ''}`} {...dropProps(g.id)}>
                <h2 className="group-head">
                  {naming?.id === g.id ? (
                    nameInput
                  ) : (
                    <span className="group-name" onDoubleClick={() => setNaming({ id: g.id, value: g.name })} title={tr("双击重命名", "Double-click to rename")}>
                      {g.name}
                    </span>
                  )}
                  <span className="group-tools">
                    <button className="link" onClick={() => setNaming({ id: g.id, value: g.name })}>
                      {tr("重命名", "Rename")}
                    </button>
                    <button
                      className="link"
                      title={tr("删除分组（其中的页面会回到未分组）", "Remove group and return its pages to Ungrouped")}
                      onClick={async () => {
                        await window.echo.deleteGroup(g.id);
                        await refresh();
                      }}
                    >
                      {tr("删除分组", "Remove group")}
                    </button>
                  </span>
                </h2>
                {pages.length > 0 ? <ul className="sheets">{pages.map(sheet)}</ul> : <p className="group-empty">{tr("把页面拖到这里，或用页面右下角的菜单移进来", "Drag pages here or use the menu on a page card")}</p>}
              </section>
            );
          })}
        </>
      )}

      {trashed && (
        <div className="toast">
          “{trashed.title === 'Untitled' ? tr("无题", "Untitled") : trashed.title}{tr("”已移到回收站", "” moved to trash")}
          <button
            className="link"
            onClick={async () => {
              await window.echo.restoreDoc(trashed.id);
              setTrashed(null);
              await refresh();
            }}
          >
            {tr("撤销", "Undo")}
          </button>
        </div>
      )}
    </div>
  );
}


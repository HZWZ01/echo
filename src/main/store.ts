// Local persistence. Writing is stored as plain UTF-8 Markdown files the person owns
// and can open with any editor; echoes live beside them as JSON Lines.
//
//   <base>/writing/2026-12-01-0412.md
//   <base>/echoes/2026-12-01-0412.jsonl
//   <base>/settings.json
//
// Replace snapshots via rename. Echo history also uses individual JSONL appends.

import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { count, summarize } from './diagnostics';
import type { ConsiderationRecord, Report, Interaction, DocMeta, Echo, Group, Settings } from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';

function atomicWrite(file: string, data: string) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  const manuscript = file.endsWith('.md');
  try {
    fs.writeFileSync(tmp, data, { encoding: 'utf8', flush: manuscript, flag: 'wx' });
    if (manuscript) {
      // Only fully written pages may be recovered. A torn .tmp is never promoted.
      fs.renameSync(tmp, file + '.pending');
      fs.renameSync(file + '.pending', file);
    } else fs.renameSync(tmp, file);
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* already moved or inaccessible */ }
  }
}

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function titleOf(text: string): string {
  const first = text.split('\n').find((l) => l.trim()) ?? '';
  return first.replace(/^#+\s*/, '').trim().slice(0, 60) || 'Untitled';
}

export function excerptOf(text: string): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.slice(1).join('  ').slice(0, 140);
}

export class Store {
  readonly writingDir: string;
  readonly echoDir: string;
  readonly trashDir: string;
  private settingsFile: string;
  private groupsFile: string;
  private metrics: Report = {};
  private metricsFile: string;

  constructor(public base: string) {
    this.metricsFile = path.join(base, 'diagnostics.json');
    try {
      const parsed = JSON.parse(fs.readFileSync(this.metricsFile, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
          Object.values(parsed).every(row => row && typeof row === 'object' &&
            Object.values(row).every(v => Number.isFinite(v)))) this.metrics = parsed;
    } catch { /* no usable report yet */ }
    this.writingDir = path.join(base, 'writing');
    this.echoDir = path.join(base, 'echoes');
    this.trashDir = path.join(base, 'trash');
    this.settingsFile = path.join(base, 'settings.json');
    this.groupsFile = path.join(base, 'groups.json');
    fs.mkdirSync(this.writingDir, { recursive: true });
    fs.mkdirSync(this.trashDir, { recursive: true });
    fs.mkdirSync(this.echoDir, { recursive: true });
    // Keep both versions after interruption, without guessing which one the writer wants.
    for (const file of fs.readdirSync(this.writingDir, { withFileTypes: true })) {
      const id = file.name.match(/^([\w-]+)\.md\.pending$/)?.[1];
      if (!id || !file.isFile()) continue;
      let recovered = id + '-recovered';
      while (fs.existsSync(this.docFile(recovered))) recovered += 'x';
      try { fs.renameSync(path.join(this.writingDir, file.name), this.docFile(recovered)); }
      catch { /* Leave the pending file intact for next launch. */ }
    }
  }

  record(entry: ConsiderationRecord | Interaction) {
    count(this.metrics, entry);
    try { atomicWrite(this.metricsFile, JSON.stringify(this.metrics)); }
    catch { /* A report write must never block writing or inference. */ }
  }

  report() { return summarize(this.metrics); }

  private docFile(id: string) {
    if (!/^[\w-]+$/.test(id)) throw new Error('bad doc id');
    return path.join(this.writingDir, `${id}.md`);
  }
  private echoFile(id: string) {
    if (!/^[\w-]+$/.test(id)) throw new Error('bad doc id');
    return path.join(this.echoDir, `${id}.jsonl`);
  }

  listDocs(): DocMeta[] {
    const { assign } = this.readGroups();
    return fs
      .readdirSync(this.writingDir)
      .filter((f) => /^[\w-]+\.md$/.test(f))
      .flatMap((f) => {
        const id = f.slice(0, -3);
        const full = path.join(this.writingDir, f);
        let st, head;
        try {
          st = fs.statSync(full);
          if (!st.isFile()) return [];
          head = fs.readFileSync(full, 'utf8').slice(0, 600);
        } catch { return []; } // An inaccessible page must not block the others or be deleted.
        return { id, title: titleOf(head), updatedAt: st.mtimeMs, excerpt: excerptOf(head), groupId: assign[id] };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  newDoc(): DocMeta {
    let id = stamp();
    while (fs.existsSync(this.docFile(id)) || fs.existsSync(this.docFile(id) + '.pending') ||
      fs.existsSync(path.join(this.trashDir, id + '.md'))) id += 'x';
    atomicWrite(this.docFile(id), '');
    return { id, title: 'Untitled', updatedAt: Date.now() };
  }

  readDoc(id: string): string {
    return fs.readFileSync(this.docFile(id), 'utf8');
  }

  /** Writes only when something changed, so merely opening a page keeps its modified time. */
  saveDoc(id: string, text: string) {
    const file = this.docFile(id);
    let previous: string | undefined;
    try { previous = fs.readFileSync(file, 'utf8'); }
    catch (error) {
      // A moved or deleted draft can be restored from the open editor.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (previous === text) {
      // The writer may have undone the failed edit.
      if (fs.existsSync(file + '.pending')) fs.unlinkSync(file + '.pending');
      return;
    }
    atomicWrite(file, text);
  }

  // --- groups (<base>/groups.json) -------------------------------------------
  private readGroups(): { groups: Group[]; assign: Record<string, string> } {
    try {
      const g = JSON.parse(fs.readFileSync(this.groupsFile, 'utf8'));
      return { groups: Array.isArray(g.groups) ? g.groups : [], assign: g.assign && typeof g.assign === 'object' ? g.assign : {} };
    } catch {
      return { groups: [], assign: {} };
    }
  }
  private writeGroups(g: { groups: Group[]; assign: Record<string, string> }) {
    atomicWrite(this.groupsFile, JSON.stringify(g, null, 2));
  }

  listGroups(): Group[] {
    return this.readGroups().groups;
  }

  createGroup(name: string): Group {
    const g = this.readGroups();
    const group = { id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: name.trim().slice(0, 40) || '新分组' };
    g.groups.push(group);
    this.writeGroups(g);
    return group;
  }

  renameGroup(id: string, name: string) {
    const g = this.readGroups();
    const group = g.groups.find((x) => x.id === id);
    if (!group || !name.trim()) return;
    group.name = name.trim().slice(0, 40);
    this.writeGroups(g);
  }

  deleteGroup(id: string) {
    const g = this.readGroups();
    g.groups = g.groups.filter((x) => x.id !== id);
    for (const [doc, gid] of Object.entries(g.assign)) if (gid === id) delete g.assign[doc];
    this.writeGroups(g);
  }

  setDocGroup(docId: string, groupId: string | null) {
    if (!/^[\w-]+$/.test(docId)) throw new Error('bad doc id');
    const g = this.readGroups();
    if (groupId && g.groups.some((x) => x.id === groupId)) g.assign[docId] = groupId;
    else delete g.assign[docId];
    this.writeGroups(g);
  }

  /** Move a page and its echoes to <base>/trash (recoverable by hand or restoreDoc). */
  trashDoc(id: string) {
    const moves: [string, string][] = [
      [this.docFile(id), path.join(this.trashDir, `${id}.md`)],
      [this.echoFile(id), path.join(this.trashDir, `${id}.jsonl`)],
    ];
    for (const [from, to] of moves) if (fs.existsSync(from)) fs.renameSync(from, to);
  }

  restoreDoc(id: string) {
    if (!/^[\w-]+$/.test(id)) throw new Error('bad doc id');
    const moves: [string, string][] = [
      [path.join(this.trashDir, `${id}.md`), this.docFile(id)],
      [path.join(this.trashDir, `${id}.jsonl`), this.echoFile(id)],
    ];
    for (const [from, to] of moves) if (fs.existsSync(from)) fs.renameSync(from, to);
  }

  /** A page nobody wrote anything on is not worth keeping. */
  discardIfEmpty(id: string): boolean {
    try {
      if (this.readDoc(id).trim() || fs.existsSync(this.docFile(id) + '.pending')) return false;
    } catch { return false; }
    for (const f of [this.docFile(id), this.echoFile(id)]) {
      try {
        fs.unlinkSync(f);
      } catch {
        /* ignore */
      }
    }
    return true;
  }

  readEchoes(id: string): Echo[] {
    try {
      return fs
        .readFileSync(this.echoFile(id), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          try {
            return JSON.parse(l) as Echo;
          } catch {
            return null;
          }
        })
        .filter((e): e is Echo => !!e);
    } catch {
      return [];
    }
  }

  appendEcho(e: Echo) {
    fs.appendFileSync(this.echoFile(e.docId), JSON.stringify(e) + '\n', 'utf8');
  }

  updateEcho(docId: string, echoId: string, patch: Partial<Echo>) {
    const all = this.readEchoes(docId).map((e) => (e.id === echoId ? { ...e, ...patch } : e));
    atomicWrite(this.echoFile(docId), all.map((e) => JSON.stringify(e)).join('\n') + '\n');
  }

  getSettings(): Settings {
    try {
      const saved = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8'));
      const cfg: Settings = { ...DEFAULT_SETTINGS, ...saved };
      if (!saved.mode && (cfg.presence !== 'sparse' || cfg.echoStyle !== 'default' ||
          cfg.customVoice || cfg.fadeSeconds !== 600 || cfg.formingEcho)) cfg.mode = 'custom';
      return cfg;
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  setSettings(patch: Partial<Settings>): Settings {
    const s = { ...this.getSettings(), ...patch };
    atomicWrite(this.settingsFile, JSON.stringify(s, null, 2));
    return s;
  }
}

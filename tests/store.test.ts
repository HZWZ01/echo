import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/main/store';
import { SecretStore } from '../src/main/secrets';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'echo-test-'));

describe('Store', () => {
  it('persists counts and mean latency without input, reply, custom identity, or errors', () => {
    const dir = tmp();
    const s = new Store(dir);
    const data = { at: 100, sentPreview: 'private words', sentChars: 13, role: 'private identity',
      detail: 'private response', provider: 'openai-key' as const, trigger: 'fresh' as const };
    s.record({ ...data, outcome: 'echo', kind: 'quotation', quote: 'verified', modelMs: 20, verifyMs: 100 });
    s.record({ ...data, outcome: 'error', detail: 'private error', modelMs: 40 });
    s.record({ ...data, outcome: 'filtered', quote: 'title-missing' });
    s.record('dismissed');
    const report = new Store(dir).report();
    expect(report['远程 · 考虑结果']).toEqual({ 已发出: 1, 出错: 1, 被过滤: 1 });
    expect(report['远程 · 耗时均值 (ms)']).toEqual({ 模型: 30, 核对: 100 });
    expect(report['远程 · 引文候选']).toEqual({ 核对成功: 1, 书名未匹配: 1 });
    expect(report['页边操作与消退']).toEqual({ 拂去: 1 });
    expect(fs.readFileSync(path.join(dir, 'diagnostics.json'), 'utf8')).not.toContain('private');
  });
  it('preserves a legacy voice without forcing new users to set a role', () => {
    const dir = tmp();
    const store = new Store(dir);
    expect(store.getSettings().mode).toBe('natural');
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ customVoice: 'Plain words' }));
    expect(store.getSettings().mode).toBe('custom');
    store.setSettings({ mode: 'natural' });
    expect(new Store(dir).getSettings()).toMatchObject({ mode: 'natural', customVoice: 'Plain words' });
  });
  it('persists writing as plain markdown and survives a new instance', () => {
    const dir = tmp();
    const s = new Store(dir);
    const d = s.newDoc();
    s.saveDoc(d.id, '# 标题\n一些想法');
    expect(fs.readFileSync(path.join(dir, 'writing', `${d.id}.md`), 'utf8')).toBe('# 标题\n一些想法');
    const s2 = new Store(dir);
    expect(s2.readDoc(d.id)).toBe('# 标题\n一些想法');
    expect(s2.listDocs()[0].title).toBe('标题');
  });
  it('appends and updates echoes', () => {
    const s = new Store(tmp());
    const d = s.newDoc();
    s.appendEcho({ id: 'e1', docId: d.id, createdAt: 1, kind: 'association', text: 't', anchor: 'a', anchorOffset: 0, provider: 'mock' });
    s.updateEcho(d.id, 'e1', { kept: true });
    expect(s.readEchoes(d.id)).toEqual([expect.objectContaining({ id: 'e1', kept: true })]);
  });
  it('does not touch a page that was opened but not changed', () => {
    const dir = tmp();
    const s = new Store(dir);
    const d = s.newDoc();
    s.saveDoc(d.id, 'hello');
    const file = path.join(dir, 'writing', `${d.id}.md`);
    const old = new Date(Date.now() - 86_400_000);
    fs.utimesSync(file, old, old);
    s.saveDoc(d.id, 'hello');
    expect(Math.abs(fs.statSync(file).mtimeMs - old.getTime())).toBeLessThan(2000);
  });
  it('keeps hand-made groups; deleting a group ungroups its pages', () => {
    const dir = tmp();
    const s = new Store(dir);
    const a = s.newDoc();
    s.saveDoc(a.id, 'a');
    const g = s.createGroup('  旅行  ');
    expect(g.name).toBe('旅行');
    s.setDocGroup(a.id, g.id);
    expect(new Store(dir).listDocs()[0].groupId).toBe(g.id);
    s.renameGroup(g.id, '远方');
    expect(s.listGroups()).toEqual([{ id: g.id, name: '远方' }]);
    s.setDocGroup(a.id, 'no-such-group');
    expect(s.listDocs()[0].groupId).toBeUndefined();
    s.setDocGroup(a.id, g.id);
    s.deleteGroup(g.id);
    expect(s.listGroups()).toEqual([]);
    expect(s.listDocs()[0].groupId).toBeUndefined();
  });
  it('restores a moved draft but propagates other read failures', () => {
    const store = new Store(tmp());
    const { id } = store.newDoc();
    const file = path.join(store.writingDir, id + '.md');
    store.saveDoc(id, 'original');
    fs.renameSync(file, file + '.moved');
    store.saveDoc(id, 'continued');
    expect(store.readDoc(id)).toBe('continued');
    expect(fs.readFileSync(file + '.moved', 'utf8')).toBe('original');
    fs.unlinkSync(file);
    fs.mkdirSync(file);
    expect(() => store.saveDoc(id, 'new')).toThrow();
    expect(fs.existsSync(file + '.pending')).toBe(false);
  });
  it('recovers a completed pending write separately and ignores torn temp files', () => {
    const dir = tmp(), store = new Store(dir);
    const { id } = store.newDoc();
    store.saveDoc(id, 'original');
    const file = path.join(store.writingDir, id + '.md');
    fs.writeFileSync(file + '.pending', 'newer 草稿');
    fs.writeFileSync(file + '.broken.tmp', 'partial');
    fs.writeFileSync(path.join(store.writingDir, id + '-recovered.md'), 'old copy');
    const restart = new Store(dir);
    expect(restart.readDoc(id)).toBe('original');
    expect(restart.readDoc(id + '-recovered')).toBe('old copy');
    expect(restart.readDoc(id + '-recoveredx')).toBe('newer 草稿');
    expect(new Store(dir).listDocs()).toHaveLength(3);
  });
  it('never treats failed reads as blank writing or deletes associated echoes', () => {
    const s = new Store(tmp());
    fs.mkdirSync(path.join(s.writingDir, 'locked.md'));
    const sidecar = path.join(s.echoDir, 'locked.jsonl');
    fs.writeFileSync(sidecar, 'preserve');
    expect(() => s.readDoc('locked')).toThrow();
    expect(() => s.saveDoc('locked', 'overwrite')).toThrow();
    expect(s.discardIfEmpty('locked')).toBe(false);
    expect(fs.readFileSync(sidecar, 'utf8')).toBe('preserve');
    expect(s.listDocs()).toEqual([]);
  });
  it('rejects path traversal in ids', () => {
    const s = new Store(tmp());
    expect(() => s.saveDoc('../evil', 'x')).toThrow();
  });
  it('merges settings with defaults', () => {
    const s = new Store(tmp());
    expect(s.setSettings({ presence: 'lively' })).toMatchObject({ presence: 'lively', observing: true });
  });
});

describe('SecretStore', () => {
  const fake = { available: () => true, encrypt: (s: string) => Buffer.from(s).reverse(), decrypt: (b: Buffer) => Buffer.from(b).reverse().toString() };
  it('round-trips and writes 0600 files, never plaintext', () => {
    const dir = tmp();
    new SecretStore(dir, fake).set('k', 'secret-value');
    const raw = fs.readFileSync(path.join(dir, 'k.bin'));
    expect(raw.toString()).not.toContain('secret-value');
    if (process.platform !== 'win32') expect(fs.statSync(path.join(dir, 'k.bin')).mode & 0o777).toBe(0o600);
    expect(new SecretStore(dir, fake).get('k')).toBe('secret-value');
  });
  it('keeps secrets in memory only when OS encryption is unavailable', () => {
    const dir = tmp();
    const s = new SecretStore(dir, { ...fake, available: () => false });
    s.set('k', 'v');
    expect(s.get('k')).toBe('v');
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});

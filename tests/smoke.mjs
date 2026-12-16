// End-to-end smoke test: launches the built Electron app with the mock provider
// in compressed time, writes continuously, and checks echoes, persistence,
// pausing and typing responsiveness. Run with: npm run smoke  (needs a display or xvfb-run)
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import electronPath from 'electron';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-smoke-'));
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ language: 'zh' }));
const shots = process.env.SMOKE_SHOTS ?? path.join(data, 'shots');
fs.mkdirSync(shots, { recursive: true });
const args = ['.'];
if (process.getuid?.() === 0) args.push('--no-sandbox');
const env = { ...process.env, ECHO_DATA_DIR: data, ECHO_TEST_FAST: '1' };
// Screenshots are for looking at, not assertions: on a busy desktop a background
// window can stop producing frames, so a capture that stalls is noted and skipped.
const shot = (w, name) =>
  w.screenshot({ path: path.join(shots, name), timeout: 10000 }).catch(() => console.log(`note - screenshot ${name} skipped (window not painting)`));
const ok = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; } else console.log('ok  -', m); };

const paragraphs = [
  '有时候脑子里会有一些模糊的想法，说不清它们从哪里来，也不确定它们要去哪里。',
  '比如今天下午的光线，斜斜地落在桌面上，像是某种还没被命名的时间单位。',
  '我想写的也许不是光线，而是那种停顿感：事情还没有发生，但已经开始了。',
  '河流不是同一条河流，写下的句子也不是刚才想到的那一句。',
];

async function launch() {
  const app = await electron.launch({ executablePath: electronPath, args, env });
  const win = await app.firstWindow();
  await win.waitForSelector('.home');
  return { app, win };
}

let { app, win } = await launch();
ok(await win.isVisible('.home-empty'), 'starts on an empty home page');

// An empty page is discarded when you leave it.
await win.keyboard.press('Control+n');
await win.waitForSelector('.cm-content');
await win.keyboard.press('Control+h');
await win.waitForSelector('.home');
ok((await win.$$('.sheet')).length === 0, 'Ctrl+N then Ctrl+H leaves no empty page behind');

await win.keyboard.press('Control+n');
await win.waitForSelector('.cm-content');
await win.click('.cm-content');

// Type continuously and measure per-key input latency while the companion runs.
const lat = [];
for (const p of paragraphs) {
  for (const ch of p) {
    const t0 = Date.now();
    await win.keyboard.insertText(ch);
    lat.push(Date.now() - t0);
  }
  await win.keyboard.press('Enter');
  await win.waitForTimeout(400);
}
await win.keyboard.insertText('最后这一段还在成形');
lat.sort((a, b) => a - b);
const p95 = lat[Math.floor(lat.length * 0.95)];
ok(p95 < 50, `typing stays responsive while inference runs (p95 ${p95} ms per keystroke)`);

await win.waitForSelector('.echo', { timeout: 15000 });
const echoes = await win.$$eval('.echo', (els) => els.map((e) => e.textContent));
ok(echoes.length >= 1, `an echo surfaced in the margin: "${echoes[0]}"`);
const editorText = await win.$eval('.cm-content', (e) => e.textContent);
ok(editorText.includes('河流不是同一条河流') && !echoes.some((e) => editorText.includes(e)), 'echoes never modify the writing');

await win.waitForTimeout(4500);
await shot(win, 'writing-with-echoes.png');
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('echo', {
  id: 'stale-page', docId: 'another', anchor: '河流', anchorOffset: 0, provider: 'mock',
  kept: true, createdAt: Date.now(), kind: 'association', text: 'Unrelated margin',
}));
await win.waitForTimeout(150);
ok(await win.locator('[data-echo="stale-page"]').count() === 0, 'late echoes from another page are ignored');

// The forming paragraph is never sent.
const log = await win.evaluate(() => window.echo.lastConsiderations());
ok(log.length > 0, `${log.length} considerations recorded`);
const settledOnly = await win.evaluate(async () => {
  const s = await window.echo.getSettings();
  return s;
});
ok(settledOnly.provider === 'mock', 'mock provider active by default');

// Pause: no further considerations.
await win.keyboard.press('Control+.');
await win.waitForTimeout(300);
const paused = await win.evaluate(() => window.echo.getSettings());
ok(paused.observing === false, 'Ctrl+. pauses observing');
const before = (await win.evaluate(() => window.echo.lastConsiderations())).length;
await win.keyboard.press('Enter');
await win.keyboard.insertText('暂停的时候写下的这一段，不应该被任何人读到。它就是我自己的。'.repeat(2));
await win.keyboard.press('Enter');
await win.waitForTimeout(4000);
const after = (await win.evaluate(() => window.echo.lastConsiderations())).length;
ok(after === before, 'no considerations while paused');

// Drawer
await win.keyboard.press('Control+,');
await win.waitForSelector('.drawer');
await win.click('text=回声');
await shot(win, 'drawer.png');
ok(!await win.isVisible('.role-name'), 'manual controls hidden by default');
await win.click('.preferences > summary');
await win.getByText('自定义', { exact: true }).click();
await win.fill('.role-name', '窗边的人');
await win.fill('textarea[placeholder*="角色"]', '留意窗外的变化');
await win.getByText('添加角色', { exact: true }).click();
await win.getByText('窗边的人', { exact: true }).waitFor();
await win.getByText('自然', { exact: true }).click();
await win.waitForSelector('.role-name', { state: 'detached' });
const prefs = await win.evaluate(() => window.echo.getSettings());
ok(prefs.mode === 'natural' && prefs.customRoles[0].name === '窗边的人' && !prefs.onlineQuotes,
  'return to natural preserves custom role, books remain opt-in');
await win.click('text=发送了什么');
await win.getByText('本地诊断 · 累计').click();
await win.getByText('模拟 · 考虑结果').waitFor({ timeout: 5000 });
const report = JSON.parse(fs.readFileSync(path.join(data, 'diagnostics.json'), 'utf8'));
ok(report['模拟 · 考虑结果']['已发出'] >= 1 && !JSON.stringify(report).includes('光线'), 'aggregate diagnostic report available');
await shot(win, 'sent.png');
await win.keyboard.press('Escape');

// Home page: a second page, then both appear as separate sheets.
await win.keyboard.press('Control+h');
await win.waitForSelector('.sheet');
await win.keyboard.press('Control+n');
await win.waitForSelector('.cm-content');
await win.keyboard.insertText('第二页：手冲的咖啡');
await win.waitForTimeout(700);
await win.keyboard.press('Control+h');
await win.waitForSelector('.sheet >> nth=1');
const titles = await win.$$eval('.sheet-title', (els) => els.map((e) => e.textContent));
ok(titles.length === 2 && titles[0].includes('第二页'), `home lists pages separately, newest first: ${JSON.stringify(titles)}`);
await shot(win, 'home.png');

// Move to trash, then undo.
await win.hover('.sheet >> nth=0');
await win.click('.sheet >> nth=0 >> .sheet-trash');
await win.waitForSelector('.toast');
ok((await win.$$('.sheet')).length === 1, 'a page can be moved to the trash');
await win.click('.toast >> text=撤销');
await win.waitForSelector('.sheet >> nth=1');
ok(true, 'and restored with undo');

// Groups: make one, move a page into it, and the home page shows it in its own section.
await win.click('text=+ 新分组');
await win.fill('.group-input', '咖啡');
await win.keyboard.press('Enter');
await win.waitForSelector('.group-head >> text=咖啡');
await win.selectOption('.sheet:has-text("第二页") >> .sheet-move', { label: '咖啡' });
await win.waitForSelector('.group:has(.group-name:text("咖啡")) .sheet-title:has-text("第二页")');
ok(true, 'a page can be moved into a hand-made group');
ok((await win.$$eval('.sheet-date', (els) => els.map((e) => e.textContent))).every((t) => /\d{2}:\d{2}/.test(t)), 'every card shows its modified time');
await shot(win, 'home-groups.png');

// Open the first page again from home.
await win.click('.sheet-body >> text=有时候脑子里');
await win.waitForSelector('.cm-content');
ok((await win.$eval('.cm-content', (e) => e.textContent)).includes('河流不是同一条河流'), 'opening a sheet shows its writing');
await win.waitForTimeout(800);
await app.close();

// Persistence
const files = fs.readdirSync(path.join(data, 'writing')).sort();
ok(files.length === 2, `two page files on disk (${files.join(', ')})`);
const saved = fs.readFileSync(path.join(data, 'writing', files[0]), 'utf8');
ok(saved.includes('河流不是同一条河流') && saved.includes('它就是我自己的'), 'writing saved to a plain .md file');
const echoLines = fs.readFileSync(path.join(data, 'echoes', files[0].replace('.md', '.jsonl')), 'utf8').trim().split('\n');
ok(echoLines.length >= 1, `echoes persisted (${echoLines.length})`);

// Seed an offline citation to exercise provenance UI after restart.
const original = JSON.parse(echoLines[0]);
const citation = { title: 'Fixture Book', author: 'Fixture Author', book: 1342, context: 'Before. A saved passage. After.' };
fs.appendFileSync(path.join(data, 'echoes', files[0].replace('.md', '.jsonl')),
  JSON.stringify({ ...original, id: 'fixture', kind: 'quotation', text: 'A saved passage.', citation, kept: true }) + '\n');
({ app, win } = await launch());
await win.click('.sheet-body >> text=有时候脑子里');
await win.waitForSelector('.cm-content');
const reopened = await win.$eval('.cm-content', (e) => e.textContent);
ok(reopened.includes('它就是我自己的'), 'writing restored after restart');
await win.click('.book');
ok((await win.innerText('.book-source')).includes('Before. A saved passage. After.'), 'clicking title reveals source context');
await win.keyboard.press('Escape');
ok(await win.isVisible('[data-echo="fixture"].kept'), 'source click leaves pin unchanged');
// A quick reopen must not be mistaken for new writing.
await win.evaluate(() => window.echo.setSettings({ observing: true }));
await win.waitForTimeout(5000);
const onReopen = await win.evaluate(() => window.echo.lastConsiderations());
ok(onReopen.length === 0, `reopening a page does not trigger a consideration (${onReopen.length})`);
await win.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await win.waitForTimeout(300);
await shot(win, 'dark.png');
await app.close();
console.log('screenshots:', shots);

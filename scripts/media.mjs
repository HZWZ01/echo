// Capture the real editor using a disposable profile, scripted writing and staged echo events.
// Run after npm run build, with FFmpeg on PATH. No provider or personal profile is used.
import { _electron as electron } from 'playwright-core';
import executablePath from 'electron';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-media-'));
const docId = '2026-12-16-1000';
const en = 'On our last day in the house, I took a pencil and a long strip of paper to the kitchen door.\n\nDad had marked our heights there every winter. The first line was just above the handle.\n\n';
const zh = '搬家的最后一天，我拿了一支铅笔和一条很长的纸，去厨房的门框上拓那些刻痕。\n\n每年冬天，爸爸都会叫我们脱掉鞋子，背靠门框站直。最早的一道线刚好越过门把手。\n\n从前总是盼着下一道线。今天才发现，每两道线之间，差不多正好放得下他的一个签名。';
const last = 'I used to count the inches between the lines.\nToday I noticed how his handwriting changed.';
const quote = 'I was a different person then.';
const citation = { book: 11, title: 'Alice’s Adventures in Wonderland', author: 'Lewis Carroll',
  context: 'but it’s no use going back to yesterday, because I was a different person then.”' };
const thought = 'A piece of paper exactly as tall as a child.';
const shots = 'docs/media';
fs.mkdirSync(shots, { recursive: true });
async function capture(language, movie) {
  const data = path.join(dir, movie ? 'film' : language);
  fs.mkdirSync(path.join(data, 'writing'), { recursive: true });
  const text = language === 'zh' ? zh : movie ? en : en + last;
  fs.writeFileSync(path.join(data, 'writing', docId + '.md'), text);
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
    language, mode: 'custom', observing: false, theme: 'light', writingSize: 24, fadeSeconds: movie ? 14 : 600,
  }));
  const app = await electron.launch({ executablePath, args: ['.', '--force-device-scale-factor=1'],
    env: { ...process.env, ECHO_DATA_DIR: data, VITE_DEV_SERVER_URL: '' } });
  try {
    const win = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1160, 720));
    await win.emulateMedia({ reducedMotion: movie ? 'no-preference' : 'reduce' });
    await win.click('.sheet-body');
    await win.waitForSelector('.cm-content');
    await win.mouse.move(2, 500);
    await win.evaluate(() => document.fonts.ready);
    await win.waitForTimeout(500);
    const send = (anchor, content, source) => app.evaluate(({ BrowserWindow }, record) =>
      BrowserWindow.getAllWindows()[0].webContents.send('echo', record), {
      id: anchor, anchor, docId, anchorOffset: text.indexOf(anchor), text: content, createdAt: Date.now(),
      kind: source ? 'quotation' : 'association', provider: 'mock', citation: source,
    });
    if (!movie) {
      await send(language === 'zh' ? '一条很长的纸' : 'strip of paper', language === 'zh' ? '那张纸，和一个孩子一样高。' : thought);
      await send(language === 'zh' ? '下一道线' : 'inches', quote, citation);
      await win.waitForSelector('.book');
      await win.waitForTimeout(700);
      await win.screenshot({ path: shots + '/page-' + language + '.png' });
      if (language === 'en') {
        await win.click('.book');
        await win.waitForSelector('.book-source');
        await win.screenshot({ path: shots + '/source.png' });
      }
      return;
    }
    await win.keyboard.press('Control+End');
    const start = Date.now();
    let pos = 0;
    for (let i = 0; i < 120; i++) {
      const end = Math.min(last.length, Math.max(0, i - 5));
      if (end > pos) await win.keyboard.insertText(last.slice(pos, end));
      pos = end;
      if (i === 22) await send('strip of paper', thought);
      await win.waitForTimeout(Math.max(0, start + i * 1000 / 6 - Date.now()));
      await win.screenshot({ path: path.join(dir, i + '.png'), timeout: 6000 });
    }
    console.log('Final frames:', await win.locator('.echo').count(), 'visible echoes');
  } finally { await app.close(); }
}

try {
  await capture('en', false);
  await capture('zh', false);
  await capture('en', true);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '6', '-i', path.join(dir, '%d.png'),
    '-filter_complex', 'split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none', '-loop', '0', shots + '/echo.gif']);
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}

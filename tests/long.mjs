// Run after npm run build. Uses an isolated writing folder and no inference.
import { _electron as electron } from 'playwright-core';
import electronPath from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-paper-'));

const docId = '2026-12-13-1050';
const rows = Array.from({ length: 800 }, (_, i) => '第' + i + '行。冬日的光线照在窗台上，' + '雨落下来的时候，鸟群飞过了桥。'.repeat(3));
const text = rows.join('\n');
const echoes = Array.from({ length: 40 }, (_, i) => {
  const anchor = rows[i * 20].slice(0, 10);
  return JSON.stringify({ id: String(i), docId, anchor, anchorOffset: text.indexOf(anchor),
    kind: 'association', kept: true, text: '窗台和桥。', createdAt: Date.now(), provider: 'mock' });
});
for (const dir of ['writing', 'echoes']) fs.mkdirSync(path.join(data, dir));
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ observing: false, theme: 'light' }));
fs.writeFileSync(path.join(data, 'writing', docId + '.md'), text);
fs.writeFileSync(path.join(data, 'echoes', docId + '.jsonl'), echoes.join('\n') + '\n');
const app = await electron.launch({ executablePath: electronPath, args: ['.'], env: { ...process.env, ECHO_DATA_DIR: data } });
try {
  const win = await app.firstWindow();
  await win.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  win.on('pageerror', e => errors.push(e.stack ?? String(e)));
  const rounds = Number(process.env.ECHO_ROUNDS ?? 1);
  assert.ok(Number.isInteger(rounds) && rounds > 0);
  for (let round = 0; round < rounds; round++) {
    fs.writeFileSync(path.join(data, 'writing', docId + '.md'), text);
    await win.click('.sheet-body');
    await win.waitForSelector('.echo');
    await win.evaluate(async () => {
      await document.fonts.ready;
      const el = document.querySelector('.scroller');
      el.scrollTop = el.scrollHeight / 2;
    });
    await win.waitForTimeout(100 + round % 5 * 100);
    await win.mouse.click(500, 400);
    const times = [];
    const addition = '此处是一段连续的输入记录。'.repeat(12);
    for (const ch of addition) {
      const t = performance.now();
      await win.keyboard.insertText(ch);
      times.push(performance.now() - t);
    }
    await win.keyboard.press('Control+h');
    await win.waitForSelector('.home');
    const saved = fs.readFileSync(path.join(data, 'writing', docId + '.md'), 'utf8');
    assert.equal(saved.replace(addition, '') === text, true);
    assert.ok(saved.indexOf(addition) > text.length * .3 && saved.indexOf(addition) < text.length * .7);
    assert.deepEqual(errors, []);
    times.sort((a, b) => a - b);
    console.log({ characters: text.length, echoes: echoes.length, keys: times.length, p95ms: times[Math.floor(times.length * .95)] });
  }
} finally {
  await app.close();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}

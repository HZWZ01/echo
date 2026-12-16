// Run after npm run build. Uses an isolated writing folder and no inference.
import { _electron as electron } from 'playwright-core';
import electronPath from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-paper-'));
console.log(data);
const docId = '2026-12-13-1050';
const paragraphs = [
  '写在冬天的第一场雪后',
  '',
  '醒来时，窗外的树枝比昨天低了一些。楼下的小路还没有人走过，只有一串鸟的足迹，从一棵树到另一棵树。',
  '我把水壶搁在炉子上，坐下来，想起去年冬天也是这样一个早晨。',
  '',
  '那时我一直在等一封信。如今已经想不起信里说了什么，倒还记得信封上那枚蓝色的邮票。',
  '',
  'Perhaps this is how a morning stays with us.',
  '',
  '水开了。窗外有人走过。',
];
const text = paragraphs.join('\n');
const echoes = [
  ['鸟的足迹', '在雪上，连最轻的脚步也有了形状。'],
  ['一封信', '留下来的，偏偏是那封信里唯一没有写下的东西。'],
  ['水开了', '水壶响起，时间又开始走了。'],
].map(([anchor, thought], i) => JSON.stringify({
  id: String(i), docId, anchor, anchorOffset: text.indexOf(anchor), kind: 'association',
  earlier: i === 0 ? { anchor: '冬天', offset: text.indexOf('冬天') } : undefined,
  text: thought, createdAt: Date.now(), provider: 'mock',
}));
for (const dir of ['writing', 'echoes']) fs.mkdirSync(path.join(data, dir));
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ language: 'zh', observing: false, theme: 'light' }));
fs.writeFileSync(path.join(data, 'writing', docId + '.md'), text);
fs.writeFileSync(path.join(data, 'echoes', docId + '.jsonl'), echoes.join('\n') + '\n');
const app = await electron.launch({ executablePath: electronPath, args: ['.'], env: { ...process.env, ECHO_DATA_DIR: data } });
try {
  const win = await app.firstWindow();
  await win.emulateMedia({ reducedMotion: 'reduce' });
  await win.click('.sheet-body');
  await win.waitForSelector('.echo');
  for (const [width, theme] of [[1180, 'light'], [720, 'dark'], [1050, 'light']]) {
    await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 820), width);
    await win.evaluate(async theme => {
      document.documentElement.dataset.theme = theme;
      await document.fonts.ready;
    }, theme);
    await win.waitForTimeout(500);
    const result = await win.evaluate(() => {
      const rect = e => e.getBoundingClientRect();
      const paper = rect(document.querySelector('.writing'));
      const notes = [...document.querySelectorAll('.echo')].map(rect);
      const lines = [...document.querySelectorAll('.cm-line')].map(rect);
      const step = parseFloat(getComputedStyle(document.querySelector('.cm-line')).lineHeight);
      return {
        fonts: ['LXGW WenKai', 'Caveat'].every(name => [...document.fonts].some(f => f.family.includes(name) && f.status === 'loaded')),
        ruled: lines.every(l => Math.abs(l.height / step - Math.round(l.height / step)) < .01),
        outside: notes.every(n => n.left >= 0 && n.right <= innerWidth && (n.right < paper.left || n.left > paper.right)),
        separate: notes.every((a,i) => notes.slice(i+1).every(b => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)),
        sides: notes.some(n => n.right < paper.left) === (innerWidth > 960),
      };
    });
    console.log(width, result);
    await win.screenshot({ scale: 'css', path: path.join(data, width + '.png'), timeout: 10000 });
    assert.ok(Object.values(result).every(Boolean));
  }
  await win.locator('.echo').first().hover();
  await win.waitForSelector('.cm-echo-anchor');
  assert.equal(await win.locator('.cm-echo-anchor').count(), 2);
  await win.locator('.echo').first().click();
  await win.waitForSelector('.echo.kept');
  await win.locator('[data-echo="1"]').click({ button: 'right' });
  await win.waitForSelector('[data-echo="1"]', { state: 'detached' });
  assert.ok(JSON.parse(fs.readFileSync(path.join(data, 'echoes', docId + '.jsonl'), 'utf8').split('\n')[1]).dismissedAt);
  await win.click('[aria-label="Open menu"]');
  await win.getByText('回看已褪去或拂去的回声').click();
  await win.keyboard.press('Escape');
  await win.locator('[data-echo="1"]').click();
  await win.waitForSelector('[data-echo="1"].kept');
  assert.equal((await win.evaluate(() => window.echo.diagnosticReport()))['页边操作与消退']['拂去'], 1);
  const style = () => win.evaluate(() => {
    const line = getComputedStyle(document.querySelector('.cm-line'));
    return [line.fontFamily, line.fontSize, line.lineHeight, getComputedStyle(document.querySelector('.echo')).fontSize];
  });
  const before = await style();
  await win.click('[aria-label="Open menu"]');
  await win.getByText('常规', { exact: true }).click();
  const font = win.getByLabel('正文字体', { exact: true });
  const size = win.getByLabel('正文字号', { exact: true });
  await font.selectOption('sans');
  await size.selectOption('30');
  await win.waitForFunction(() => getComputedStyle(document.querySelector('.cm-line')).fontSize === '30px');
  const after = await style();
  assert.notEqual(before[0], after[0]);
  assert.deepEqual(after.slice(1), ['30px', '54px', before[3]]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8')).writingSize, 30);
  await win.getByText('载入本机字体', { exact: true }).click();
  await win.waitForSelector('.typography optgroup, .typography input', { state: 'attached', timeout: 5000 });
  const count = await win.locator('.typography optgroup option').count();
  console.log('Local font choices:', count);
  if (count) {
    const local = await win.locator('.typography optgroup option').first().getAttribute('value');
    await font.selectOption(local);
  } else {
    await win.fill('.typography input', 'KaiTi');
    await win.getByText('应用', { exact: true }).click();
  }
  await win.waitForFunction(() => document.querySelector('.typography select').value.startsWith('local:'));
  await win.screenshot({ path: path.join(data, 'settings.png'), timeout: 10000 });
  await win.getByText('恢复默认字体和字号', { exact: true }).click();
  await win.waitForFunction(() => document.querySelector('.typography select').value === 'hand');
  assert.deepEqual(await style(), before);
  console.log('Typography preview, persistence and reset passed');
} finally {
  await app.close();
}

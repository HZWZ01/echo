// Exercise only a disposable profile. The forced exit targets the spawned test app.
import { _electron as electron } from 'playwright-core';
import executable from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-recovery-'));
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ language: 'en', observing: false }));
const binary = process.argv[2];
let app;
async function launch() {
  app = await electron.launch({ executablePath: binary || executable, args: binary ? [] : ['.'],
    env: { ...process.env, ECHO_DATA_DIR: data, VITE_DEV_SERVER_URL: '' } });
  const w = await app.firstWindow();
  // Electron handles beforeunload itself. Playwright's auto-accept races the native veto.
  w.on('dialog', dialog => {
    if (dialog.type() !== 'beforeunload') throw new Error('Unexpected dialog');
  });
  w.setDefaultTimeout(8000);
  await w.waitForSelector('.home-head');
  return w;
}
const closeWindow = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
try {
  let w = await launch();
  await w.keyboard.press('Control+n');
  await w.click('.cm-content');
  const [page] = await w.evaluate(() => window.echo.listDocs());
  const file = path.join(data, 'writing', page.id + '.md');
  const read = () => fs.readFileSync(file, 'utf8');
  let text = '';
  for (let i = 0; i < 12; i++) {
    await w.keyboard.insertText('字');
    text += '字';
    await w.waitForTimeout(90);
  }
  assert.ok(read().length > 0 && text.startsWith(read()), 'autosave during continuous input');
  await w.waitForTimeout(700);
  assert.equal(read(), text);
  const child = app.process();
  const exited = once(child, 'exit');
  // Playwright may expose a cmd wrapper on Windows. Target the Electron main PID itself.
  const pid = await app.evaluate(({ app }, expected) => {
    if (app.getPath('userData') !== expected) throw new Error('Wrong test profile');
    return process.pid;
  }, data);
  process.kill(pid, 'SIGKILL');
  await exited;
  app = undefined;
  w = await launch();
  await w.click('.sheet-body');
  assert.equal(await w.innerText('.cm-content'), text);
  fs.renameSync(file, file + '.moved');
  await w.keyboard.press('Control+End');
  await w.keyboard.insertText(' restored');
  await w.waitForTimeout(900);
  assert.equal(fs.readFileSync(file + '.moved', 'utf8'), text);
  text += ' restored';
  assert.equal(read(), text);
  fs.mkdirSync(file + '.pending');
  await w.keyboard.press('Control+End');
  await w.keyboard.insertText(' after');
  await w.waitForSelector('.file-error');
  await w.keyboard.press('Control+h');
  await w.waitForTimeout(200);
  assert.equal(await w.innerText('.cm-content'), text + ' after');
  assert.equal(read(), text);
  await closeWindow();
  await w.waitForTimeout(300);
  assert.ok(await w.isVisible('.file-error'), 'failed final write vetoed close');
  fs.rmdirSync(file + '.pending');
  await w.getByText('Retry', { exact: true }).click();
  await w.waitForSelector('.file-error', { state: 'hidden' });
  assert.equal(read(), text + ' after');
  await w.click('.cm-content');
  await w.keyboard.press('Control+End');
  await w.keyboard.insertText('!');
  const closed = w.waitForEvent('close');
  await closeWindow();
  await closed;
  assert.equal(read(), text + ' after!');
  console.log('Continuous autosave, forced exit, recovery, failed save, close veto, retry and immediate close passed.');
} finally {
  if (app && app.process().exitCode === null) {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await app.close().catch(() => {});
  }
  await fs.promises.rm(data, { recursive: true, force: true, maxRetries: 6 }).catch(e => console.warn(e.message));
}

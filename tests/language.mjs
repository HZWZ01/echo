import { _electron as electron } from 'playwright-core';
import executable from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-language-'));
const binary = process.argv[2];
async function launch() {
  return electron.launch({ executablePath: binary || executable, args: binary ? [] : ['.'],
    env: { ...process.env, ECHO_DATA_DIR: data, VITE_DEV_SERVER_URL: '' } });
}
let app;
try {
  app = await launch();
  const w = await app.firstWindow();
  w.setDefaultTimeout(8000);
  await w.waitForSelector('.first-page');
  const system = await w.evaluate(() => window.echo.systemLanguage());
  assert.equal(await w.locator('html').getAttribute('lang'), /^zh/i.test(system) ? 'zh' : 'en');
  await w.click('.sample-note button');
  assert.equal((await w.evaluate(() => window.echo.listDocs())).length, 0);
  await w.click('.begin');
  await w.click('.cm-content');
  await w.keyboard.insertText('An unfinished thought');
  await w.keyboard.press('Control+,');
  await w.locator('.tabs button').first().click();
  const picker = w.locator('select[aria-label^=Language]');
  for (const lang of ['zh', 'en']) {
    await picker.selectOption(lang);
    await w.waitForSelector('html[lang=' + lang + ']');
    await w.getByText(lang === 'zh' ? '快捷键' : 'Keyboard shortcuts', { exact: true }).waitFor();
    assert.equal(await w.locator('.cm-content').textContent(), 'An unfinished thought');
  }
  await w.keyboard.press('Escape');
  await w.click('.cm-content');
  await w.keyboard.press('Control+z');
  await w.waitForSelector('.cm-placeholder');
  assert.match(await w.innerText('.cm-placeholder'), /Write anything/);
  await app.close();
  app = await launch();
  const restarted = await app.firstWindow();
  await restarted.getByText('Replay', { exact: true }).waitFor({ timeout: 8000 });
  assert.equal(await restarted.evaluate(async () => (await window.echo.getSettings()).language), 'en');
  console.log('System locale, offline replay, language switching, undo and restart passed.');
} finally {
  await app?.close();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}

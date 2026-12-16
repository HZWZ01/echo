// Only synthetic writing in a fresh profile. Never import or refresh a personal session.
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';

const fixture = process.argv[2] === '--fixture';
const provider = fixture ? 'custom-key' : process.argv[2];
const key = fixture ? 'fixture-only' : process.env.ECHO_LIVE_API_KEY?.trim();
if (!fixture && (!/^[a-z]+-key$/.test(provider) || provider === 'custom-key' ||
    process.env.ECHO_ALLOW_LIVE !== '1' || !key)) {
  console.error('Use --fixture offline, or opt in with ECHO_ALLOW_LIVE=1, a dedicated ECHO_LIVE_API_KEY and a named API provider.');
  process.exit(2);
}
delete process.env.ECHO_LIVE_API_KEY;
delete process.env.VITE_DEV_SERVER_URL;
const { default: executablePath } = await import('electron');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-live-'));
let app, server;
try {
  const endpoints = {};
  const seen = new Set();
  if (fixture) {
    server = http.createServer((req, res) => {
      if (req.headers.authorization === 'Bearer fixture-only') seen.add(req.url);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(req.url === '/v1/models' ? { data: [{ id: 'fixture' }] }
        : { choices: [{ message: { content: '{"silence":true}' } }] }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    endpoints[provider] = 'http://127.0.0.1:' + server.address().port + '/v1';
  }
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
    language: 'zh', provider, endpoints, presence: 'lively', observing: true, onlineQuotes: false,
  }));
  const args = process.getuid?.() === 0 ? ['.', '--no-sandbox'] : ['.'];
  app = await electron.launch({ executablePath, args, env: { ...process.env, ECHO_DATA_DIR: data, ECHO_TEST_FAST: '1' } });
  const win = await app.firstWindow();
  await win.waitForSelector('.home');
  await win.keyboard.press('ControlOrMeta+n');
  await win.waitForSelector('.cm-content');
  await win.keyboard.press('ControlOrMeta+,');
  await win.waitForSelector('.drawer');
  if (await win.locator('.provider select').inputValue() !== provider) throw new Error('Unexpected provider');
  // Avoid including a real key in Playwright's fill action logs on failure.
  await win.locator('.provider input[type=password]').evaluate((input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, key);
  await win.locator('.provider').getByText('保存', { exact: true }).click();
  await win.locator('.provider small.ok').filter({ hasText: 'key …' }).waitFor();
  await win.keyboard.press('Escape');
  await win.click('.cm-content');
  await win.keyboard.insertText('比如今天下午的光线，斜斜地落在桌面上，像是某种还没被命名的时间单位。\n我想写的也许不是光线，而是那种停顿感。\n河流不是同一条河流，写下的句子也不是刚才想到的那一句。\n');
  let result;
  const deadline = Date.now() + 90000;
  while (!result && Date.now() < deadline) {
    await win.waitForTimeout(500);
    const log = await win.evaluate(() => window.echo.lastConsiderations());
    result = log.find(r => r.outcome !== 'skipped')?.outcome;
  }
  console.log(provider, result);
  if (result === 'error' || !result) throw new Error('Provider request failed');
  if (fixture && (result !== 'silence' || !seen.has('/v1/models') || !seen.has('/v1/chat/completions'))) {
    throw new Error('Expected authenticated discovery and generation');
  }
} finally {
  try {
    await app?.close();
  } finally {
    server?.close();
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  }
}

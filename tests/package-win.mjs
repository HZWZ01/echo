// Verify the actual archive in a fresh directory before launching its extracted executable.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const version = JSON.parse(fs.readFileSync('package.json')).version;
const zip = path.resolve('out', 'Echo-' + version + '-win-x64.zip');
const hash = createHash('sha256');
for await (const chunk of fs.createReadStream(zip)) hash.update(chunk);
const digest = hash.digest('hex');
assert.equal(fs.readFileSync(zip + '.sha256', 'utf8').trim(), digest + '  ' + path.basename(zip));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-verify-'));
try {
  execFileSync('tar.exe', ['-xf', zip, '-C', dir]);
  const root = path.join(dir, 'Echo');
  const app = path.join(root, 'resources/app');
  const meta = JSON.parse(fs.readFileSync(path.join(app, 'package.json')));
  assert.equal(meta.version, version);
  const html = fs.readFileSync(path.join(app, 'dist/renderer/index.html'), 'utf8');
  assert.match(html, /connect-src 'self'"/);
  assert.doesNotMatch(html, /ws:\/\/localhost/);
  assert.match(meta.author, /@users\.noreply\.github\.com>/);
  for (const name of ['LICENSE', 'LICENSES.chromium.html', 'LICENSE-Echo.txt', 'ThirdPartyNotices.txt', 'PRIVACY.md', 'CHANGELOG.md']) {
    assert.ok(fs.statSync(path.join(root, name)).size, name);
  }
  for (const f of fs.readdirSync('src/renderer/public/licenses')) {
    assert.deepEqual(fs.readFileSync(path.join(app, 'dist/renderer/licenses', f)), fs.readFileSync('src/renderer/public/licenses/' + f));
  }
  for (const item of fs.readdirSync(root, { recursive: true })) {
    assert.doesNotMatch(item, /(^|[\\/])(writing|credentials|echoes|trash|settings\.json|\.env|\.git)([\\/]|$)|\.(map|jsonl|log|pending)$/i);
  }
  for (const test of ['language', 'recovery']) {
    execFileSync(process.execPath, ['tests/' + test + '.mjs', path.join(root, 'Echo.exe')], { stdio: 'inherit', timeout: 120000 });
  }
  console.log('Verified', version, digest);
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}

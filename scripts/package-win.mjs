// Stage only the bundled application, runtime and notices. Never copy a user profile.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit';
import electron from 'electron';

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Build on Windows x64');
const { name, version, main, author, license } = JSON.parse(fs.readFileSync('package.json'));
const stem = 'Echo-' + version + '-win-x64';
fs.mkdirSync('out', { recursive: true });
const stage = fs.mkdtempSync(path.resolve('out/stage-'));
const root = path.join(stage, 'Echo');
const app = path.join(root, 'resources/app');
fs.cpSync(path.dirname(electron), root, {
  recursive: true, filter: src => !['electron.exe', 'default_app.asar'].includes(path.basename(src)),
});
fs.mkdirSync(app, { recursive: true });
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name, version, main, author, license }));
fs.cpSync('dist/renderer', path.join(app, 'dist/renderer'), { recursive: true });
fs.mkdirSync(path.join(app, 'dist/main'));
for (const file of ['main.js', 'preload.js']) fs.copyFileSync('dist/main/' + file, path.join(app, 'dist/main', file));
fs.copyFileSync('LICENSE', path.join(root, 'LICENSE-Echo.txt'));
for (const file of ['PRIVACY.md', 'CHANGELOG.md']) fs.copyFileSync(file, path.join(root, file));

const notices = [];
for (const [dir, item] of Object.entries(JSON.parse(fs.readFileSync('package-lock.json')).packages)) {
  if (!dir || item.dev) continue;
  const docs = fs.readdirSync(dir).filter(f => /^(license|licence|copying|notice)/i.test(f)).map(f => path.join(dir, f));
  if (dir === 'node_modules/standardwebhooks') docs.push('src/renderer/public/licenses/standardwebhooks.txt');
  if (!docs.length) throw new Error('Missing license for ' + dir);
  notices.push(dir.slice(13) + ' ' + item.version, ...docs.map(f => fs.readFileSync(f, 'utf8')));
}
fs.writeFileSync(path.join(root, 'ThirdPartyNotices.txt'), notices.join('\n\n'));

const exe = NtExecutable.from(fs.readFileSync(electron), { ignoreCert: true });
const resources = NtExecutableResource.from(exe);
const icons = Data.IconFile.from(fs.readFileSync('src/renderer/public/echo.ico')).icons.map(i => i.data);
const [group] = Resource.IconGroupEntry.fromEntries(resources.entries);
Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons);
const [info] = Resource.VersionInfo.fromEntries(resources.entries);
for (const translation of info.getAllLanguagesForStringValues()) {
  info.setFileVersion(version, translation.lang);
  info.setProductVersion(version, translation.lang);
  info.setStringValues(translation, {
    CompanyName: 'Felix Zhou', FileDescription: 'Echo', ProductName: 'Echo',
    OriginalFilename: 'Echo.exe', InternalName: 'Echo', LegalCopyright: 'Copyright 2026 Felix Zhou',
  });
}
info.outputToResourceEntries(resources.entries);
resources.outputResource(exe);
fs.writeFileSync(path.join(root, 'Echo.exe'), Buffer.from(exe.generate()));

const zip = path.resolve('out', stem + '.zip');
const pending = path.join(stage, stem + '.zip');
execFileSync('tar.exe', ['-a', '-cf', pending, '-C', stage, 'Echo']);
fs.renameSync(pending, zip);
const hash = createHash('sha256');
for await (const chunk of fs.createReadStream(zip)) hash.update(chunk);
fs.writeFileSync(zip + '.sha256', hash.digest('hex') + '  ' + path.basename(zip) + '\n');
fs.rmSync(stage, { recursive: true, force: true, maxRetries: 5 });
console.log('Unsigned Windows x64 preview:', zip);

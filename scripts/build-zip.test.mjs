// Checks build-zip.mjs. Usage: node scripts/build-zip.test.mjs
// Each test works on a throwaway copy of the repository, so nothing here touches extension/ or dist/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const repo = fileURLToPath(new URL('..', import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pointsave-zip-'));
after(() => fs.rmSync(temp, { recursive: true, force: true }));

let copies = 0;
function copy() {
  const dir = path.join(temp, `repo ${++copies}`); // the space is deliberate
  for (const item of ['extension', 'LICENSE', 'scripts/build-zip.mjs'])
    fs.cpSync(path.join(repo, item), path.join(dir, item), { recursive: true });
  return dir;
}
const build = (dir, ...args) => spawnSync(process.execPath, [path.join(dir, 'scripts', 'build-zip.mjs'), ...args], { encoding: 'utf8' });
function built(dir, ...args) {
  const r = build(dir, ...args);
  assert.equal(r.status, 0, r.stderr);
  return path.join(dir, r.stdout.split(':')[0]);
}

// Relative path (forward slashes) to contents, for every file under a folder.
function tree(dir, under = '', out = new Map()) {
  for (const item of fs.readdirSync(path.join(dir, under), { withFileTypes: true })) {
    const name = under ? `${under}/${item.name}` : item.name;
    if (item.isDirectory()) tree(dir, name, out);
    else out.set(name, fs.readFileSync(path.join(dir, name)));
  }
  return out;
}
const version = JSON.parse(fs.readFileSync(path.join(repo, 'extension', 'manifest.json'), 'utf8')).version;
const wanted = prefix => new Map([...tree(path.join(repo, 'extension')), ['LICENSE', fs.readFileSync(path.join(repo, 'LICENSE'))]]
  .map(([name, bytes]) => [prefix + name, bytes]));
function sameFiles(actual, expected) {
  assert.deepEqual([...actual.keys()].sort(), [...expected.keys()].sort());
  for (const [name, bytes] of expected) assert.ok(bytes.equals(actual.get(name)), `${name} differs from the source`);
}

// Unpacks with a tool that knows nothing about our script. A missing tool fails the test rather than skipping it.
function unpack(zip) {
  const out = fs.mkdtempSync(path.join(temp, 'unpacked-'));
  if (process.platform === 'win32') {
    const env = { ...process.env, ZIP: zip, OUT: out };
    delete env.PSModulePath; // one inherited from PowerShell 7 stops Windows PowerShell finding Expand-Archive
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath $env:ZIP -DestinationPath $env:OUT"], { encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stderr);
    return { out, tool: 'PowerShell Expand-Archive' };
  }
  for (const [tool, command, args] of [['unzip', 'unzip', ['-q', zip, '-d', out]], ['bsdtar', 'bsdtar', ['-xf', zip, '-C', out]],
    ['python3 zipfile', 'python3', ['-I', '-m', 'zipfile', '-e', zip, out]]]) {
    const r = spawnSync(command, args, { encoding: 'utf8' });
    if (r.error?.code === 'ENOENT') continue;
    assert.equal(r.status, 0, r.stderr);
    return { out, tool };
  }
  assert.fail('no tool to unpack with: install unzip, bsdtar or python3');
}

// The zip's own list of files, read straight from the bytes.
function listing(zip) {
  const b = fs.readFileSync(zip), end = b.length - 22, out = [];
  assert.equal(b.toString('latin1', end, end + 4), 'PK\x05\x06');
  for (let i = 0, at = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    const n = b.readUInt16LE(at + 28);
    out.push({ name: b.toString('utf8', at + 46, at + 46 + n), time: b.readUInt16LE(at + 12), date: b.readUInt16LE(at + 14) });
    at += 46 + n + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

test('store zip: named by version, manifest at the root, same bytes as the source', t => {
  const zip = built(copy());
  assert.equal(path.basename(zip), `PointSave-${version}.zip`);
  const { out, tool } = unpack(zip);
  t.diagnostic(`unpacked with ${tool}`);
  assert.ok(fs.existsSync(path.join(out, 'manifest.json')));
  sameFiles(tree(out), wanted(''));
});

test('--folder zip: PointSave.zip with everything inside PointSave/', () => {
  const zip = built(copy(), '--folder');
  assert.equal(path.basename(zip), 'PointSave.zip');
  const { out } = unpack(zip);
  assert.deepEqual(fs.readdirSync(out), ['PointSave']);
  sameFiles(tree(out), wanted('PointSave/'));
});

test('tar -tf lists the same files', { skip: process.platform === 'linux' && 'GNU tar cannot read zips' }, () => {
  const zip = built(copy());
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  const r = spawnSync(tar, ['-tf', zip], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || String(r.error));
  assert.deepEqual(r.stdout.split(/\r?\n/).filter(Boolean).sort(), [...wanted('').keys()].sort());
});

test('entries have forward slashes, a fixed date and a sorted order', () => {
  for (const args of [[], ['--folder']]) {
    const entries = listing(built(copy(), ...args)), names = entries.map(e => e.name);
    assert.ok(names.some(n => n.includes('icons/')));
    assert.ok(names.every(n => !n.includes('\\') && !n.startsWith('/')), names.join());
    assert.deepEqual(names, [...names].sort());
    assert.ok(entries.every(e => e.time === 0 && e.date === 0x21));
  }
});

test('same input, same bytes, whatever the folder or file times', () => {
  for (const args of [[], ['--folder']]) {
    const one = copy(), two = copy(), first = fs.readFileSync(built(one, ...args));
    assert.ok(first.equals(fs.readFileSync(built(one, ...args))), 'a second run differs');
    const then = new Date('2001-02-03T04:05:06Z');
    for (const name of tree(path.join(two, 'extension')).keys()) fs.utimesSync(path.join(two, 'extension', name), then, then);
    assert.ok(first.equals(fs.readFileSync(built(two, ...args))), 'another folder with other file times differs');
    fs.appendFileSync(path.join(two, 'extension', 'popup.js'), '\n');
    assert.ok(!first.equals(fs.readFileSync(built(two, ...args))), 'a changed file gave the same zip');
  }
});

// Each of these must stop the build, name the problem and write no zip.
const extension = (dir, name) => path.join(dir, 'extension', name);
const edit = (dir, name, from, to) => {
  const text = fs.readFileSync(extension(dir, name), 'utf8'), changed = text.replace(from, to);
  assert.notEqual(changed, text, `test setup: ${from} not found in ${name}`);
  fs.writeFileSync(extension(dir, name), changed);
};
const failures = [
  ['an unexpected file', d => fs.writeFileSync(extension(d, 'notes.txt'), 'x'), /unexpected in extension\/: notes\.txt/],
  ['a hidden file', d => fs.writeFileSync(extension(d, '.DS_Store'), 'x'), /unexpected in extension\/: \.DS_Store/],
  ['an unexpected folder', d => fs.mkdirSync(extension(d, '_metadata')), /unexpected in extension\/: _metadata\//],
  ['a missing file', d => fs.rmSync(extension(d, 'larger.js')), /missing from extension\/: larger\.js/],
  ['a missing icon', d => fs.rmSync(extension(d, 'icons/48.png')), /missing from extension\/: icons\/48\.png/],
  ['a manifest naming a file that is not there', d => edit(d, 'manifest.json', '"popup.html"', '"gone.html"'), /gone\.html \(in manifest\.json\)/],
  ['a mistyped popup ending', d => edit(d, 'manifest.json', '"popup.html"', '"popup.htlm"'), /popup\.htlm \(in manifest\.json\)/],
  ['a missing worker with a query', d => edit(d, 'offscreen.js', "'encoder.js'", "'gone.js?v=1'"), /gone\.js \(in offscreen\.js\)/],
  ['a name in the wrong case', d => edit(d, 'manifest.json', '"popup.html"', '"Popup.html"'), /Popup\.html \(in manifest\.json\)/],
  ['importScripts of a file that is not there', d => edit(d, 'background.js', "'larger.js'", "'gone.js'"), /gone\.js \(in background\.js\)/],
  ['a worker that is not there', d => edit(d, 'offscreen.js', "'encoder.js'", "'gone.js'"), /gone\.js \(in offscreen\.js\)/],
  ['an offscreen page that is not there', d => edit(d, 'background.js', "url: 'offscreen.html'", "url: 'gone.html'"), /gone\.html \(in background\.js\)/],
  ['a script tag naming a file that is not there', d => edit(d, 'popup.html', 'src="popup.js"', 'src=gone.js'), /gone\.js \(in popup\.html\)/],
  ['no LICENSE', d => fs.rmSync(path.join(d, 'LICENSE')), /LICENSE is missing/],
  ['a broken manifest', d => fs.writeFileSync(extension(d, 'manifest.json'), '{'), /not valid JSON/]
];
for (const [what, break_, message] of failures)
  test(`stops on ${what}`, () => {
    const dir = copy();
    break_(dir);
    const r = build(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, message);
    assert.ok(!fs.existsSync(path.join(dir, 'dist')), 'a zip was written anyway');
  });

test('stops on an unknown option', () => {
  const r = build(copy(), '--folders');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unknown argument/);
});

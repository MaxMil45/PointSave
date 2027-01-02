// Packs extension/ and LICENSE into a zip. No dependencies.
//   node scripts/build-zip.mjs            dist/PointSave-<version>.zip, manifest.json at the root (for the stores)
//   node scripts/build-zip.mjs --folder   dist/PointSave.zip, everything inside PointSave/ (for the GitHub release)
// Files are stored uncompressed with a fixed date and in a fixed order, so the same files always give the same bytes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Everything that ships from extension/. Add a new file here, or the build stops.
const EXPECTED = [
  'action.js', 'background.js', 'consent.js', 'content.js', 'encoder.js', 'fingerprint.js', 'larger.js', 'manifest.json', 'names.js',
  'offscreen.html', 'offscreen.js', 'options.html', 'options.js', 'popup.html', 'popup.js', 'welcome.html', 'welcome.js',
  'icons/128.png', 'icons/16.png', 'icons/32.png', 'icons/48.png'
];

const root = fileURLToPath(new URL('..', import.meta.url));
const source = path.join(root, 'extension');
const fail = message => { console.error(`build-zip: ${message}`); process.exit(1); };

const args = process.argv.slice(2);
if (args.some(a => a !== '--folder')) fail(`unknown argument: ${args.join(' ')}. The only option is --folder.`);
const folder = args.includes('--folder');

// Every file and folder under extension/, with forward slashes. Names are case sensitive, even on Windows.
const found = new Map(), extra = [];
(function walk(dir) {
  for (const item of fs.readdirSync(path.join(source, dir), { withFileTypes: true })) {
    const name = dir ? `${dir}/${item.name}` : item.name;
    if (item.isDirectory() && EXPECTED.some(f => f.startsWith(`${name}/`))) walk(name);
    else if (item.isFile() && EXPECTED.includes(name)) found.set(name, fs.readFileSync(path.join(source, name)));
    else extra.push(item.isDirectory() ? `${name}/` : name);
  }
})('');
const missing = EXPECTED.filter(f => !found.has(f));
if (extra.length || missing.length)
  fail([extra.length && `unexpected in extension/: ${extra.sort().join(', ')}`, missing.length && `missing from extension/: ${missing.join(', ')}`]
    .filter(Boolean).join('; ') + '. Fix extension/, or the EXPECTED list in scripts/build-zip.mjs.');

// Every packaged file that the manifest or the code names must be in the zip.
const FILE = /^(?:\.{0,2}\/|\/)?[\w@.-]+(?:\/[\w@.-]+)*\.(?:js|mjs|cjs|html?|css|json|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|wasm|mp3|ogg|wav)$/i;
const references = [];
const refer = (from, to) => references.push({ from, to });
let manifest;
try { manifest = JSON.parse(found.get('manifest.json').toString('utf8')); }
catch (e) { fail(`manifest.json is not valid JSON: ${e.message}`); }
(function strings(value) {
  if (typeof value === 'string') { if (FILE.test(value)) refer('manifest.json', value); }
  else if (value && typeof value === 'object') Object.values(value).forEach(strings);
})(manifest);
// These always name a packaged file, whatever the ending looks like. Catches a mistyped one.
for (const to of [manifest.background?.service_worker, manifest.action?.default_popup, manifest.options_page, ...Object.values(manifest.icons || {}),
  ...(manifest.content_scripts || []).flatMap(c => [...c.js || [], ...c.css || []])]) if (to) refer('manifest.json', to);
if (manifest.default_locale) refer('manifest.json', `_locales/${manifest.default_locale}/messages.json`);

for (const [name, bytes] of found) {
  if (!/\.(js|html|css)$/.test(name)) continue;
  const text = bytes.toString('utf8');
  // Quoted file names: importScripts('x.js'), new Worker('x.js'), { url: 'x.html' }, files: ['x.js'] and the like.
  for (const [, , to] of text.matchAll(/(['"`])([^'"`\n]+)\1/g)) { const file = to.split(/[?#]/)[0]; if (FILE.test(file)) refer(name, file); }
  // Addresses in markup and styles, quoted or not. Web addresses and #anchors are not packaged files.
  if (!name.endsWith('.js'))
    for (const m of text.matchAll(/\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))|url\(\s*["']?([^"')]+)/gi)) {
      const to = (m[1] ?? m[2] ?? m[3] ?? m[4]).split(/[?#]/)[0];
      if (to && !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(to)) refer(name, to);
    }
}
const broken = references.filter(({ from, to }) =>
  !found.has(to.startsWith('/') ? to.slice(1) : path.posix.join(path.posix.dirname(from), to)));
if (broken.length) fail(`files referred to but not packaged: ${[...new Set(broken.map(r => `${r.to} (in ${r.from})`))].join(', ')}`);

const version = manifest.version;
if (!/^\d+(\.\d+){0,3}$/.test(version)) fail(`manifest.json has no usable version: ${version}`);
let licence;
try { licence = fs.readFileSync(path.join(root, 'LICENSE')); }
catch { fail('LICENSE is missing from the repository root'); }

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc32 = bytes => (bytes.reduce((c, b) => CRC[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

function zip(entries) {
  const files = [], directory = [];
  let offset = 0;
  for (const [name, bytes] of entries) {
    const label = Buffer.from(name, 'utf8'), crc = crc32(bytes);
    // Version needed 2.0, no flags, stored, 00:00 on 1 January 1980, then CRC and the two sizes.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x21, 8);
    common.writeUInt32LE(crc, 10);
    common.writeUInt32LE(bytes.length, 14);
    common.writeUInt32LE(bytes.length, 18);
    common.writeUInt16LE(label.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, label, bytes]);
    const tail = Buffer.alloc(14); // no comment, disk 0, no attributes, then where the file starts
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), common, tail, label]));
    files.push(local);
    offset += local.length;
  }
  const index = Buffer.concat(directory), end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(directory.length, 8);
  end.writeUInt16LE(directory.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, index, end]);
}

const entries = [...found, ['LICENSE', licence]]
  .map(([name, bytes]) => [folder ? `PointSave/${name}` : name, bytes])
  .sort(([a], [b]) => (a < b ? -1 : 1));
const archive = zip(entries);
const out = path.join(root, 'dist', folder ? 'PointSave.zip' : `PointSave-${version}.zip`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, archive);
console.log(`${path.relative(root, out).split(path.sep).join('/')}: ${entries.length} files, ${archive.length} bytes`);
console.log(`sha256 ${crypto.createHash('sha256').update(archive).digest('hex')}`);

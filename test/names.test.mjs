// Unit tests for file name patterns.
// Usage: node test/names.test.mjs
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const read = name => fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');
const { makeName, clockParts, counterText, defaultFileName, cleanCoverName, cleanFolder, readFolders } = new Function(read('names.js') + '; return { makeName, clockParts, counterText, defaultFileName, cleanCoverName, cleanFolder, readFolders };')();

const values = { site: 'example.com', title: 'Red fox', name: 'IMG_2041', description: 'A fox', date: '2026-12-25', time: '09-05-07', counter: '007' };
const stem = (pattern, more = {}, prefix) => makeName(pattern, { ...values, ...more }, prefix).stem;

// What Windows, Chrome and Edge refuse anywhere in a name, at its ends, or as a whole name.
function assertSafe(name) {
  assert.doesNotMatch(name, /[<>:"/\\|?*~%\p{Cc}\p{Cf}\p{Cs}\p{Noncharacter_Code_Point}]/u, JSON.stringify(name));
  assert.doesNotMatch(name, /^[\s.]|[\s.]$/u, JSON.stringify(name));
  assert.doesNotMatch(name, /^(con|prn|aux|nul|clock\$|com\d|lpt\d)(\.|$)/i);
  assert.ok(name.length <= 120 && Buffer.byteLength(name) <= 200, `too long: ${name.length}`);
}

test('builds a name from the parts', () => {
  assert.equal(stem('{date} {site} {name}'), '2026-12-25 example.com IMG_2041');
  assert.equal(stem('{title} ({counter}) at {time}'), 'Red fox (007) at 09-05-07');
  assert.equal(stem('{description}_{date}'), 'A fox_2026-12-25');
  assert.equal(stem('holiday'), 'holiday');
  assert.equal(stem('{unknown} {date}'), '{unknown} 2026-12-25');
  assert.equal(stem('{title}', {}, 'Screenshot '), 'Screenshot Red fox');
});

test('leaves out empty parts with the separators and brackets that served them', () => {
  const gone = (pattern, ...empty) => stem(pattern, Object.fromEntries(empty.map(p => [p, ''])));
  assert.equal(gone('{title} - {date}', 'title'), '2026-12-25');
  assert.equal(gone('{site} - {title} - {date}', 'title'), 'example.com - 2026-12-25');
  assert.equal(gone('{site} - {counter}', 'counter'), 'example.com');
  assert.equal(gone('{site} ({counter}) {date}', 'counter'), 'example.com 2026-12-25');
  assert.equal(gone('({site}) {counter}', 'counter'), '(example.com)');
  assert.equal(gone('{date} [{title} {name}]', 'title', 'name'), '2026-12-25');
  assert.equal(gone('{site}_{title}_{date}', 'site', 'title'), '2026-12-25');
  assert.equal(gone('{title} - {name}', 'title', 'name'), '');
  assert.equal(gone('({counter})', 'counter'), '');
  assert.equal(stem(''), '');
  // Punctuation in a value is the value's own.
  assert.equal(stem('{title} {counter}', { title: 'Learn C++', counter: '' }), 'Learn C++');
});

test('a page title can never make a folder, leave it or change the file type', () => {
  for (const title of ['../../etc/passwd', '..\\..\\Windows\\System32', 'C:\\temp\\x', '/', '\\\\server\\share', 'a/b', '..', '.', '...hidden', 'trailing. . ',
    'CON', 'nul.txt', 'com1', 'LPT9 .x', 'clock$', 'what? <yes> "no" | * :', 'tab\there\r\nnew', '~temp~', '100%', 'evil\u202Egpj.exe', 'x.exe', 'a\u00ADb\u200Bc\uFEFF', 'bad\uFFFEchar\uD800']) {
    for (const pattern of ['{title}', '{title} {date}', '{date} {title}']) {
      const name = stem(pattern, { title });
      if (name) assertSafe(name);
    }
  }
  assert.equal(stem('{title}', { title: '../../etc/passwd' }), 'etc passwd');
  assert.equal(stem('{title}', { title: 'CON' }), '_CON');
  assert.equal(stem('{title}', { title: 'photo.exe' }), 'photo.exe'); // the picture's own ending is added after it
  assert.equal(stem('{title}', { title: '..' }), '');
  // The pattern itself can't make folders either.
  assert.equal(stem('a/b\\{site}'), 'a b example.com');
});

test('keeps right-to-left and emoji titles, without the hidden marks the browsers refuse', () => {
  assert.equal(stem('{title}', { title: '\u05E9\u05DC\u05D5\u05DD \u05E2\u05D5\u05DC\u05DD' }), '\u05E9\u05DC\u05D5\u05DD \u05E2\u05D5\u05DC\u05DD');
  assert.equal(stem('{title} {date}', { title: '\u200F\u0645\u0631\u062D\u0628\u0627\u200F' }), '\u0645\u0631\u062D\u0628\u0627 2026-12-25');
  assert.equal(stem('{title}', { title: 'Fox \u{1F98A} \u2764\uFE0F' }), 'Fox \u{1F98A} \u2764\uFE0F');
  assert.equal(stem('{title}', { title: '\u{1F469}\u200D\u{1F680}' }), '\u{1F469}\u{1F680}');
});

test('shortens very long texts without splitting a character or losing the date and counter', () => {
  for (const unit of ['x', '\u{1F98A}', '\u5C71', 'e\u0301', '\u{1F469}\u{1F3FD}']) {
    const long = unit.repeat(400);
    const name = stem('{site} {title} {description} {name} {date} {counter}', { site: long, title: long, description: long, name: long });
    assertSafe(name);
    assert.ok(name.endsWith(' 2026-12-25 007'), name);
    assert.ok(name.isWellFormed(), name);
    assertSafe(stem('{title}', { title: long }, 'Screenshot '));
  }
  assert.equal(stem('{title}', { title: 'x'.repeat(400) }), 'x'.repeat(60));
  assertSafe(stem(`${'long words '.repeat(40)}{date}`));
  // A single letter with hundreds of accents has nowhere safe to be cut.
  assert.equal(stem('{title}', { title: 'a' + '\u0301'.repeat(500) }), '');
});

test('says when a name holds text that shows where the picture came from', () => {
  const from = (pattern, more) => makeName(pattern, { ...values, ...more }).fromPage;
  for (const pattern of ['{site}', '{title}', '{name}', '{date} {title}']) assert.equal(from(pattern), true, pattern);
  for (const pattern of ['{date} {counter}', '{description}', 'holiday']) assert.equal(from(pattern), false, pattern);
  assert.equal(from('{title} {date}', { title: '' }), false);
});

test('writes the date, time and counter in file-safe forms', () => {
  assert.deepEqual(clockParts(new Date(2026, 0, 2, 3, 4, 5)), { date: '2026-01-02', time: '03-04-05' });
  assert.deepEqual([1, 42, 1234].map(counterText), ['001', '042', '1234']);
});

test('defaultFileName reuses the reserved-name guard and byte limit while keeping normal names exact', () => {
  for (const bad of ['clock$', 'CLOCK$', 'conin$', 'conout$', 'com1', 'com¹', 'lpt³', 'CON .x', 'nul.txt', 'aux']) {
    const res = defaultFileName(bad, 'Secret page', 'png');
    assert.ok(res.name.endsWith('.png'), bad);
    assertSafe(res.name.replace(/\.png$/, ''));
    assert.equal(res.fromTitle, false, bad);
  }
  const fromBadTitle = defaultFileName('', 'clock$', 'jpg');
  assert.equal(fromBadTitle.name, 'image clock$.jpg');
  assert.equal(fromBadTitle.fromTitle, true);

  // Normal names stay exactly as they were.
  assert.deepEqual(defaultFileName('Red: fox / den?', 'Test page', 'png'), { name: 'Red fox den.png', fromTitle: false });
  assert.deepEqual(defaultFileName('my_photo-1.png (600×400)', 'Test page', 'png'), { name: 'my_photo-1.png', fromTitle: false });
  assert.deepEqual(defaultFileName('a', 'Secret page title', 'png'), { name: 'Secret page title.png', fromTitle: true });
  assert.deepEqual(defaultFileName('image', 'Secret page title', 'webp'), { name: 'Secret page title.webp', fromTitle: true });
  assert.deepEqual(defaultFileName('', '', 'png'), { name: 'image.png', fromTitle: false });

  // Long emoji names fit the UTF-8 byte limit without splitting a character.
  for (const unit of ['\u{1F98A}', '\u5C71', 'e\u0301', '\u{1F469}\u{1F3FD}']) {
    const res = defaultFileName(unit.repeat(120), '', 'png');
    const base = res.name.replace(/\.png$/, '');
    assert.ok(base.isWellFormed(), unit);
    assert.ok(base.length <= 80 && Buffer.byteLength(base) <= 200, `${base.length} chars, ${Buffer.byteLength(base)} bytes`);
  }
});

test('cleanCoverName always returns one safe .png component and falls back when empty', () => {
  assert.equal(cleanCoverName(''), 'Covered image.png');
  assert.equal(cleanCoverName('   /\\..  '), 'Covered image.png');
  assert.equal(cleanCoverName('.png'), 'Covered image.png');
  assert.equal(cleanCoverName(null), 'Covered image.png');
  assert.equal(cleanCoverName('../../evil/CON: <a>.exe'), 'evil CON a .exe.png');
  assert.equal(cleanCoverName('clock$'), '_clock$.png');
  assert.equal(cleanCoverName('My sketch.png'), 'My sketch.png');
  const long = cleanCoverName('\u{1F98A}'.repeat(100));
  assert.ok(long.endsWith('.png'));
  assertSafe(long.replace(/\.png$/, ''));
});

test('a folder name is one safe folder, or refused', () => {
  for (const [raw, want] of [
    ['Trips', 'Trips'], ['  Trips 2026  ', 'Trips 2026'], ['Work. .', 'Work'], ['.hidden', 'hidden'], ['Rock & Roll', 'Rock & Roll'],
    ['a\u0000b\u202Ec', 'a bc'], ['100% <new>*', '100 new'], ['Été 日本', 'Été 日本'], ['_work_', '_work_'], ['console', 'console'],
    ['..', ''], ['...', ''], ['. .', ''], ['', ''], ['   ', ''], ['../up', ''], ['a/b', ''], ['a\\b', ''], ['C:', ''], ['C:\\Windows', ''], ['/etc', ''], ['\\\\server\\share', ''], ['D:notes', ''],
    ['con', ''], ['NUL.txt', ''], ['com1', ''], ['LPT9 .x', ''], ['com¹', ''], ['CON.', ''], ['.con', ''], ['*?', ''],
    ['a.lnk', ''], ['a.LOCAL', ''], ['desktop.ini', ''], ['x.{645FF040-5081-101B-9F08-00AA002F954E}', ''],
    [undefined, ''], [null, ''], [42, ''], [{}, '']
  ]) {
    const got = cleanFolder(raw);
    assert.equal(got, want, JSON.stringify(raw));
    if (got) { assertSafe(got); assert.equal(cleanFolder(got), got); }
  }
  for (const raw of ['x'.repeat(500), '\u{1F98A}'.repeat(100), 'a'.repeat(39) + ' . b', '日'.repeat(90)]) {
    const got = cleanFolder(raw);
    assert.ok(got && got.length <= 40 && Buffer.byteLength(got) <= 120, got);
    assertSafe(got);
    assert.equal(cleanFolder(got), got);
  }
});

test('stored folders are checked again before use', () => {
  assert.deepEqual(readFolders({}), { own: [], chosen: 'Saved Images' });
  assert.deepEqual(readFolders({ saveFolders: ['Trips', 'Work'], saveFolder: 'Work' }), { own: ['Trips', 'Work'], chosen: 'Work' });
  assert.deepEqual(readFolders({ saveFolders: ['Trips', '../up', 'trips', 'saved images', 7, 'a.', 'C:'], saveFolder: '../up' }), { own: ['Trips'], chosen: '' });
  assert.deepEqual(readFolders({ saveFolders: 'Trips', saveFolder: 'Trips' }), { own: [], chosen: '' });
  assert.equal(readFolders({ saveFolders: Array.from({ length: 20 }, (_, i) => 'f' + i) }).own.length, 8);
});

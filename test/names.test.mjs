// Unit tests for file name patterns.
// Usage: node test/names.test.mjs
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const read = name => fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');
const { makeName, clockParts, counterText } = new Function(read('names.js') + '; return { makeName, clockParts, counterText };')();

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

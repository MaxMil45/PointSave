// File name patterns and safe file and folder name helpers. Loaded by background.js, offscreen.html, the popup and the options page.
const NAME_PARTS = ['site', 'title', 'name', 'description', 'date', 'time', 'counter'];
const NAME_PART = new RegExp(`\\{(${NAME_PARTS.join('|')})\\}`, 'g');
const DEFAULT_PATTERN = '{date} {site} {name}';
// These say where a picture came from. A name holding one is left out of the repeat-alert list.
const FROM_PAGE = ['site', 'title', 'name'];
const MAX_NAME_BYTES = 200;
// Windows keeps these names for devices, whatever comes after the dot.
const RESERVED_NAME = /^(con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(\.|$)/i;
const DEFAULT_FOLDER = 'Saved Images', MAX_FOLDERS = 8;
const IMAGE_EXT = /\.(png|jpe?g|webp|avif|gif|svg|bmp)( \(\d+×\d+\))?$/i;
const GENERIC_NAME = /^(image|photo|picture|img|thumbnail|logo|avatar|icon)$/i;

// Text that is safe inside one Windows file name. Chrome and Edge also refuse "~" and invisible
// format characters, which include the marks that reverse text and the joiner inside some emoji.
const cleanName = text => String(text ?? '').normalize('NFC')
  .replace(/\p{Cf}/gu, '')
  .replace(/[\p{Cc}\p{Cs}\p{Co}\p{Noncharacter_Code_Point}<>:"/\\|?*~%]/gu, ' ')
  .replace(/\s+/g, ' ').trim();
const trimName = text => text.replace(/^[\s.,_-]+|[\s.,_-]+$/g, '');

// The start of the text, without splitting an emoji or a letter from its accent.
function cutName(text, length, bytes = Infinity) {
  const utf8 = new TextEncoder();
  let out = '', used = 0;
  for (const { segment } of new Intl.Segmenter().segment(text)) {
    used += utf8.encode(segment).length;
    if (out.length + segment.length > length || used > bytes) break;
    out += segment;
  }
  return out;
}

const counterText = n => String(n).padStart(3, '0');
function clockParts(at) {
  const two = n => String(n).padStart(2, '0');
  return { date: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`, time: `${two(at.getHours())}-${two(at.getMinutes())}-${two(at.getSeconds())}` };
}

// A part with nothing to show goes, with the brackets or separator that only served it.
// The values go in last, so their own punctuation is never touched.
const fillPattern = (pattern, values) => pattern
  .replace(NAME_PART, (all, part) => values[part] ? all : '\0')
  .replace(/[([]\s*\0[\s\0]*[)\]]/g, '\0')
  .replace(/[\s.,_+-]*\0/g, '')
  .replace(NAME_PART, (_, part) => values[part]);

// The name without its ending. Empty when there is nothing to show, so the usual name is used.
// The result is a single name: it can't make a folder or change the file type.
function makeName(pattern, values, prefix = '') {
  let clean, stem;
  // Shorten long texts first, so a long title doesn't push the date off the end.
  for (const limit of [60, 40, 25, 12]) {
    clean = Object.fromEntries(NAME_PARTS.map(p => [p, trimName(cutName(cleanName(values[p]), limit))]));
    stem = trimName(cleanName(fillPattern(String(pattern), clean)));
    if (cutName(prefix + stem, 120, MAX_NAME_BYTES) === prefix + stem) break;
  }
  if (!stem) return { stem: '', fromPage: false };
  let full = trimName(cutName(prefix + stem, 120, MAX_NAME_BYTES));
  if (RESERVED_NAME.test(full)) full = '_' + full;
  return { stem: full, fromPage: [...String(pattern).matchAll(NAME_PART)].some(([, p]) => FROM_PAGE.includes(p) && clean[p]) };
}

// Default file name when patterns are off. Reuses the same safe-character, byte-limit and reserved-name rules.
function defaultFileName(name, title, ext) {
  const clean = s => cutName(cleanName(s).replace(IMAGE_EXT, ''), 80, MAX_NAME_BYTES).replace(/^[. ]+|[. ]+$/g, '');
  const own = clean(name);
  const fallback = own.length < 3 || GENERIC_NAME.test(own) ? clean(title) : '';
  let n = fallback || own;
  if (n.length < 3 || RESERVED_NAME.test(n)) n = `image ${n}`.trim();
  return { name: `${n}.${ext}`, fromTitle: !!fallback };
}

// Single safe PNG file name for the cover/crop editor. Never trusts raw input.
function cleanCoverName(raw, fallback = 'Covered image') {
  const text = typeof raw === 'string' ? cleanName(raw) : '';
  const stem = trimName(cutName(text.replace(/\.png$/i, ''), 120, MAX_NAME_BYTES));
  if (!stem) return `${fallback}.png`;
  return `${RESERVED_NAME.test(stem) ? '_' + stem : stem}.png`;
}

// One folder name inside Downloads, or '' if the text can't be one. A path is refused, not repaired:
// "../Trips" or "C:\Trips" asks for a place the browser won't save to.
// The limit is short because the website folder and file name must fit in a Windows path too.
function cleanFolder(raw) {
  if (typeof raw !== 'string' || /[\\/:]/.test(raw)) return '';
  const trim = text => text.replace(/^[\s.]+|[\s.]+$/g, '');
  const name = trim(cutName(trim(cleanName(raw)), 40, 120));
  // Windows treats these endings and names specially, so browsers refuse them.
  return RESERVED_NAME.test(name) || /\.(lnk|local|scf|url|\{[^.]*)$|^(desktop\.ini|thumbs\.db)$/i.test(name) ? '' : name;
}
const isFolder = name => !!name && cleanFolder(name) === name;
const sameFolder = (a, b) => a.toLowerCase() === b.toLowerCase();

// The person's own folders and the chosen one, checked again after storage. chosen is '' if it can't be used.
function readFolders({ saveFolders, saveFolder = DEFAULT_FOLDER }) {
  const own = [];
  for (const name of Array.isArray(saveFolders) ? saveFolders : [])
    if (own.length < MAX_FOLDERS && isFolder(name) && ![DEFAULT_FOLDER, ...own].some(f => sameFolder(f, name))) own.push(name);
  return { own, chosen: [DEFAULT_FOLDER, ...own].includes(saveFolder) ? saveFolder : '' };
}

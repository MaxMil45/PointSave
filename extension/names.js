// File name patterns. Loaded by background.js and the options page.
const NAME_PARTS = ['site', 'title', 'name', 'description', 'date', 'time', 'counter'];
const NAME_PART = new RegExp(`\\{(${NAME_PARTS.join('|')})\\}`, 'g');
const DEFAULT_PATTERN = '{date} {site} {name}';
// These say where a picture came from. A name holding one is left out of the repeat-alert list.
const FROM_PAGE = ['site', 'title', 'name'];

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
    if (cutName(prefix + stem, 120, 200) === prefix + stem) break;
  }
  if (!stem) return { stem: '', fromPage: false };
  let full = trimName(cutName(prefix + stem, 120, 200));
  // Windows keeps these names for devices, whatever comes after the dot.
  if (/^(con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(\.|$)/i.test(full)) full = '_' + full;
  return { stem: full, fromPage: [...String(pattern).matchAll(NAME_PART)].some(([, p]) => FROM_PAGE.includes(p) && clean[p]) };
}

// Downloads candidates, checks them against the screen, prepares local files.
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.to !== 'offscreen' || sender.id !== chrome.runtime.id || sender.tab) return;
  if (m.op === 'convert' || m.op === 'preview' || m.op === 'crop') {
    prepare(m.op, m.file, m.rect, m.boxes).then(reply, () => reply(null));
    return true;
  }
  if (m.op === 'copy') {
    clipboardPng(m.file).then(reply, () => reply(null));
    return true;
  }
  if (m.op === 'fingerprint') {
    fingerprintBlobUrl(m.url, m.w, m.h).then(reply, () => reply(null));
    return true;
  }
  if (m.op !== 'process') return;
  processJob(m.job).then(reply, e => { console.error(e); reply({ status: 'none', error: String(e?.stack || e) }); });
  return true;
});

// Only on Copy. Bound decoded pixels and the base64 reply (extension messages use JSON).
async function clipboardPng({ url, w, h, bytes, animated }) {
  const limit = 16 * 1024 * 1024;
  if (!url.startsWith(`blob:${location.origin}/`)) return null;
  if (w * h > limit || bytes > limit) return { large: true };
  let blob = await (await fetch(url)).blob();
  if (animated || blob.type !== 'image/png') {
    // A bitmap gives us one frame, even when the file on disk is animated.
    if (blob.type === 'image/svg+xml') {
      const img = new Image(), c = canvas(w, h);
      img.src = url;
      await img.decode();
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      blob = await toPng(c);
    } else {
      const pic = await createImageBitmap(blob);
      try { blob = await toPng(pic); }
      finally { pic.close(); }
    }
  }
  if (blob.size > limit) return { large: true };
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ png: reader.result });
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// Computes a small visual fingerprint from an already-local blob: URL, capping decoded size.
async function fingerprintBlobUrl(url, origW, origH) {
  if (!url?.startsWith('blob:') || origW < FP_MIN_SIDE || origH < FP_MIN_SIDE || origW * origH < FP_MIN_AREA) return null;
  try {
    const blob = await (await fetch(url)).blob();
    const k = Math.min(1, FP_MAX_DIM / Math.max(origW, origH));
    const dw = Math.max(16, Math.round(origW * k)), dh = Math.max(16, Math.round(origH * k));
    const c = canvas(dw, dh), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    if (blob.type === 'image/svg+xml') {
      const img = new Image();
      img.src = URL.createObjectURL(blob);
      try { await img.decode(); g.drawImage(img, 0, 0, dw, dh); }
      finally { URL.revokeObjectURL(img.src); }
    } else {
      const pic = await createImageBitmap(blob, { resizeWidth: dw, resizeHeight: dh, resizeQuality: 'high' });
      try { g.drawImage(pic, 0, 0, dw, dh); }
      finally { pic.close(); }
    }
    return fingerprintFromRgba(g.getImageData(0, 0, dw, dh).data, dw, dh, origW, origH);
  } catch { return null; }
}

const N = 48, BLOCK = 8;
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// Trust the bytes, never the file name or the server's label.
function sniff(b) {
  const s = (a, n) => String.fromCharCode(...b.subarray(a, a + n));
  if (b[0] === 0x89 && s(1, 3) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (s(0, 4) === 'GIF8') return 'gif';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'webp';
  if (s(4, 4) === 'ftyp' && /avi[fs]/.test(s(8, 24))) return 'avif';
  if (s(0, 2) === 'BM') return 'bmp';
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'ico';
  const text = new TextDecoder().decode(b.subarray(0, 65536)).trimStart();
  return /^(<\?xml|<!--|<!doctype svg|<svg)/i.test(text) && /<svg[\s>]/i.test(text) ? 'svg' : null;
}

// Fast header check so still PNG/WebP/AVIF files skip decoding a second time with ImageDecoder.
function mayBeAnimated(b, type) {
  if (type === 'gif') return true;
  if (type === 'png') {
    let i = 8;
    while (i + 12 <= b.length) {
      const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
      const tag = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (tag === 'acTL') return true;
      if (tag === 'IDAT' || tag === 'IEND' || len > b.length - i - 12) return false;
      i += 12 + len;
    }
    return false;
  }
  if (type === 'webp')
    return b.length >= 21 && String.fromCharCode(b[12], b[13], b[14], b[15]) === 'VP8X' && (b[20] & 0x02) !== 0;
  if (type === 'avif') {
    if (b.length < 16) return false;
    const end = Math.min(b.length, ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0);
    for (let i = 8; i + 4 <= end; i += 4) {
      if (i === 12) continue;
      const brand = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
      if (brand === 'avis' || brand === 'msf1') return true;
    }
    return false;
  }
  return false;
}

// Animations: the screen may show any frame, so keep a spread of them to compare with.
async function sampleFrames(bytes, type) {
  let d;
  try {
    d = new ImageDecoder({ data: bytes, type });
    await d.tracks.ready; await d.completed;
    const n = d.tracks.selectedTrack.frameCount, out = [];
    if (n > 1) for (let i = 0; i < n; i += Math.ceil(n / 16)) out.push((await d.decode({ frameIndex: i })).image);
    return out;
  } catch (e) { console.warn('PointSave frames:', e); return []; }
  finally { try { d?.close(); } catch { /* already closed */ } }
}

async function load(url, failed, wait = 20000) {
  try {
    const res = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(wait),
      headers: /^http/.test(url) ? { Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8' } : {} });
    if (!res.ok) { failed.set(url.slice(0, 200), res.status); return null; }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const type = sniff(bytes);
    if (!type) return null; // a web page, or anything else that is not an image
    const mime = { jpg: 'image/jpeg', svg: 'image/svg+xml', ico: 'image/x-icon' }[type] || `image/${type}`;
    const blob = new Blob([bytes], { type: mime });
    if (type === 'svg') {
      const img = new Image(); img.src = URL.createObjectURL(blob);
      try { await img.decode(); } catch (e) { URL.revokeObjectURL(img.src); throw e; }
      const w = img.naturalWidth || 300, h = img.naturalHeight || 150, k = Math.max(1, 2048 / Math.max(w, h));
      const c = canvas(Math.round(w * k), Math.round(h * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      // Drawn large here, but the page lays it out at its own size, or fits it to the box if it has none.
      const root = /<svg\b[^>]*>/i.exec(new TextDecoder().decode(bytes))?.[0] || '';
      return { blob, type, pic: c, w: c.width, h: c.height, natural: { w, h, none: !/\s(width|height)\s*=\s*["']\s*[\d.]+\s*([a-z]+\s*)?["']/i.test(root) } };
    }
    const pic = await createImageBitmap(blob);
    if (pic.width <= 2 && pic.height <= 2) { pic.close(); return { spacer: true }; } // an invisible spacer, or a stand-in for a picture not loaded yet
    const frames = mayBeAnimated(bytes, type) ? await sampleFrames(bytes, mime) : [];
    return { blob, type, pic, w: pic.width, h: pic.height, animated: frames.length > 0, frames };
  } catch (e) { failed.set(url.slice(0, 200), String(e)); return null; }
}

// CSS lengths: "20px", "50%" or "calc(100% - 20px)".
const parts = text => text.match(/calc\([^)]*\)|\S+/g) || [];
const length = (text, full, k) => [...text.matchAll(/([+-]\s)?\s*(-?[\d.]+(?:e-?\d+)?)(%|px)?/g)]
  .reduce((sum, [, sign, n, unit]) => sum + (sign?.[0] === '-' ? -1 : 1) * n * (unit === '%' ? full / 100 : k), 0);

// Where the browser draws the whole image, given its box and CSS sizing.
function drawnRect(box, { w, h, none }, fit, clip) {
  let dw, dh;
  const cover = Math.max(box.w / w, box.h / h), contain = Math.min(box.w / w, box.h / h);
  const usual = none ? contain : box.k;
  const scale = s => { dw = w * s; dh = h * s; };
  if (fit.size === 'cover') scale(cover);
  else if (fit.size === 'contain') scale(contain);
  else if (fit.size === 'scale-down') scale(Math.min(usual, contain));
  else if (fit.size === 'none') scale(usual);
  else if (fit.mode === 'img') { dw = box.w; dh = box.h; }
  else {
    const [a, b = 'auto'] = parts(fit.size);
    const len = (v, full) => v === 'auto' ? null : length(v, full, box.k);
    dw = len(a, box.w); dh = len(b, box.h);
    if (dw == null && dh == null) scale(usual);
    else { dw ??= dh * w / h; dh ??= dw * h / w; }
  }
  const [px = '50%', py = '50%'] = parts(fit.pos);
  const at = { x: box.x + length(px, box.w - dw, box.k), y: box.y + length(py, box.h - dh, box.k), w: dw, h: dh };
  // Repeated: use the copy that shows most.
  const [rx, ry = rx] = (fit.repeat || 'no-repeat').replace('repeat-x', 'repeat no-repeat').replace('repeat-y', 'no-repeat repeat').split(' ');
  const move = (from, size, start, room) => { const i = Math.ceil((start - from) / size); return from + size * (from + (i + 1) * size <= start + room + 0.5 ? i : Math.max(i - 1, Math.round((start + room / 2 - from) / size - 0.5))); };
  if (rx === 'repeat') at.x = move(at.x, dw, clip.x, clip.w);
  if (ry === 'repeat') at.y = move(at.y, dh, clip.y, clip.h);
  return at;
}

const meet = (a, b) => {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
};

// Fully see-through: a protective layer or an unused canvas, not the picture.
function isClear(pic) {
  const g = canvas(N, N).getContext('2d', { willReadFrequently: true });
  g.drawImage(pic, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
  return true;
}

// Is this file only a smaller picture stretched by this factor? Shrinks parts of it and stretches them back:
// a stretched picture survives that almost unchanged, while real detail is lost.
// Given the smaller file itself, stretches that instead, which is a surer test.
// Returns how much is lost where the picture is busiest, or null if it is too plain to tell.
const TILE = 96;
const LIGHT_A = new Float32Array(TILE * TILE), LIGHT_B = new Float32Array(TILE * TILE);
function detailLost(pic, factor, smaller) {
  if (pic.width < TILE * 1.5 || pic.height < TILE * 1.5) return null;
  const s = Math.max(8, Math.round(TILE / factor)), tiles = [];
  const small = canvas(s, s).getContext('2d'), read = () => canvas(TILE, TILE).getContext('2d', { willReadFrequently: true });
  const light = (g, out) => { const d = g.getImageData(0, 0, TILE, TILE).data; for (let i = 0; i < TILE * TILE; i++) out[i] = 0.3 * d[4 * i] + 0.59 * d[4 * i + 1] + 0.11 * d[4 * i + 2]; return out; };
  small.imageSmoothingQuality = 'high';
  const a = read(), b = read();
  b.imageSmoothingQuality = 'high';
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
    for (const g of [a, b, small]) { g.fillStyle = '#fff'; g.fillRect(0, 0, TILE, TILE); }
    const left = Math.round((pic.width - TILE) * x / 6), top = Math.round((pic.height - TILE) * y / 6);
    a.drawImage(pic, left, top, TILE, TILE, 0, 0, TILE, TILE);
    if (smaller) {
      const kx = smaller.width / pic.width, ky = smaller.height / pic.height;
      b.drawImage(smaller, left * kx, top * ky, TILE * kx, TILE * ky, 0, 0, TILE, TILE);
    } else {
      small.drawImage(a.canvas, 0, 0, s, s);
      b.drawImage(small.canvas, 0, 0, TILE, TILE);
    }
    const one = light(a, LIGHT_A), two = light(b, LIGHT_B);
    let mean = 0;
    for (let i = 0; i < TILE * TILE; i++) mean += one[i];
    mean /= TILE * TILE;
    let spread = 0, lost = 0, n = 0;
    for (let j = 6; j < TILE - 6; j++) for (let i = 6; i < TILE - 6; i++) { const k = j * TILE + i; spread += (one[k] - mean) ** 2; lost += (one[k] - two[k]) ** 2; n++; }
    spread = Math.sqrt(spread / n); lost = Math.sqrt(lost / n);
    if (spread > 8) tiles.push(lost / spread);
  }
  return tiles.length < 3 ? null : tiles.sort((p, q) => q - p)[Math.floor(tiles.length / 10)];
}
// Measured on 70 real photos and stretched copies of them: every photo scored above these limits.
// Most copies stretched 3x or more score below; milder stretching often gets past.
const STRETCHED = 0.045;

function cells(pic, r, backdrop, flip, invert) {
  const c = canvas(N, N), g = c.getContext('2d', { willReadFrequently: true });
  if (backdrop) { g.fillStyle = backdrop; g.fillRect(0, 0, N, N); }
  if (invert) g.filter = 'invert(1)';
  g.imageSmoothingQuality = 'high';
  if (flip) { g.translate(flip.x ? N : 0, flip.y ? N : 0); g.scale(flip.x ? -1 : 1, flip.y ? -1 : 1); }
  g.drawImage(pic, r.x, r.y, r.w, r.h, 0, 0, N, N);
  return g.getImageData(0, 0, N, N).data;
}

// Same picture? Compares light and dark patterns overall, then block by block, because sites
// draw shading, captions and buttons over part of a picture.
// Given a mask, only looks where the file is solid: see-through parts show whatever is behind them.
function compare(a, b, mask) {
  const light = d => Array.from({ length: N * N }, (_, i) => 0.3 * d[4 * i] + 0.59 * d[4 * i + 1] + 0.11 * d[4 * i + 2]);
  const la = light(a), lb = light(b), all = la.map((_, i) => i).filter(i => !mask || mask[4 * i + 3] > 250);
  const stats = ids => {
    let ma = 0, mb = 0, ab = 0, aa = 0, bb = 0;
    for (const i of ids) { ma += la[i]; mb += lb[i]; }
    ma /= ids.length; mb /= ids.length;
    for (const i of ids) { const x = la[i] - ma, y = lb[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
    return { sa: Math.sqrt(aa / ids.length), sb: Math.sqrt(bb / ids.length), corr: ab / (Math.sqrt(aa * bb) || 1) };
  };
  let colour = 0;
  for (const i of all) for (let j = 0; j < 3; j++) colour += Math.abs(a[4 * i + j] - b[4 * i + j]);
  colour /= all.length * 3;
  const s = stats(all);
  let detailed = 0, agree = 0;
  for (let y = 0; y < N; y += BLOCK) for (let x = 0; x < N; x += BLOCK) {
    const block = all.filter(i => i % N >= x && i % N < x + BLOCK && i >= y * N && i < (y + BLOCK) * N);
    if (block.length < 16) continue;
    const b = stats(block);
    if (Math.max(b.sa, b.sb) < 4) continue; // nothing to compare in a plain block
    detailed++;
    if (b.corr > 0.75) agree++;
  }
  return { corr: s.corr, colour, plain: s.sa < 6 && s.sb < 6, detailed, agree, share: detailed ? agree / detailed : 0 };
}

function same(a, b, strict, mask) {
  const s = compare(a, b, mask), { detailed, share, colour } = s;
  if (s.plain) return colour < 12;
  // Smooth skies and flat colours have too little detail for the block check, but then the colours line up almost exactly.
  if (s.corr > 0.97 && colour < 4) return true;
  if (strict) return s.corr > 0.93 && colour < 15 && (detailed < 6 || share > 0.45);
  // Measured on real sites: wrong pictures scored 0.17 at most, right ones under captions about 0.3 and up.
  // Mostly dark or plain pictures have little to go on, so they need a stronger match.
  return detailed < 12 ? s.corr > 0.9 && colour < 40 && share > 0.5 : share > 0.5 || (share > 0.28 && s.agree >= 7);
}

const fileName = (job, ext) => defaultFileName(job.name, job.title, ext);

// The file's own name in its web address, if it has one.
function addressName(url) {
  if (!/^https?:/.test(url) || !URL.canParse(url)) return '';
  let last = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
  try { last = decodeURIComponent(last); } catch { /* keep it as written */ }
  return last.replace(/\.(png|jpe?g|webp|avif|gif|svg|bmp|ico)$/i, '');
}
// What a file name pattern can be built from. Nothing here is stored.
const nameParts = (job, url) => ({ site: job.site, title: job.pageTitle, name: url ? addressName(url) || addressName(job.from) : '', description: job.name });

function pack(blob, name, pic, extra) {
  const url = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(url), 180000);
  const k = Math.min(1, 112 / Math.max(pic.width, pic.height));
  const t = canvas(Math.max(1, Math.round(pic.width * k)), Math.max(1, Math.round(pic.height * k)));
  t.getContext('2d').drawImage(pic, 0, 0, t.width, t.height);
  return { url, name, bytes: blob.size, w: pic.width, h: pic.height, thumb: t.toDataURL(), ...extra };
}

const encoder = new Worker('encoder.js'), waiting = new Map();
let jobs = 0;
encoder.onmessage = ({ data }) => waiting.get(data.id)?.(data.blob);
encoder.onerror = () => { for (const done of waiting.values()) done(null); };
async function encode(pic, format) {
  const type = format === 'jpg' ? 'image/jpeg' : 'image/' + format;
  try {
    const copy = await createImageBitmap(pic), id = ++jobs;
    const blob = await new Promise(resolve => {
      const finish = blob => { clearTimeout(timer); waiting.delete(id); resolve(blob); };
      const timer = setTimeout(() => finish(null), 20000);
      waiting.set(id, finish);
      try { encoder.postMessage({ id, pic: copy, type }, [copy]); }
      catch { copy.close(); finish(null); }
    });
    // Canvas can silently substitute PNG for an unsupported format.
    if (blob?.type === type && sniff(new Uint8Array(await blob.slice(0, 16).arrayBuffer())) === format) return blob;
  } catch { /* try PNG below */ }
  return null;
}
async function toPng(pic) {
  const png = await encode(pic, 'png');
  if (png) return png;
  const c = canvas(pic.width, pic.height);
  c.getContext('2d').drawImage(pic, 0, 0);
  const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
  if (!blob || sniff(new Uint8Array(await blob.slice(0, 16).arrayBuffer())) !== 'png') throw new Error('PNG encoding failed');
  return blob;
}

// Wait for Save before making a lossy file. Copy always uses the unflattened source.
const conversion = format => format === 'jpg' || format === 'webp' ? format : null;
async function prepare(op, file, rect, boxes = []) {
  if (!file.url.startsWith(`blob:${location.origin}/`)) return null;
  const source = await (await fetch(file.url)).blob();
  let pic = await createImageBitmap(source);
  try {
    if (pic.width !== file.w || pic.height !== file.h) return null;
    if (op === 'convert') {
      const format = conversion(file.convert);
      if (!format) return null;
      const big = Math.max(pic.width, pic.height) > (format === 'webp' ? 16383 : 65500);
      const encoded = !big && await encode(pic, format);
      const label = format === 'jpg' ? 'JPG' : 'WebP';
      const fallback = encoded ? '' : (big ? `Too large for ${label}.` : `Couldn’t make a ${label} file.`) + ' Saved a PNG instead.';
      const blob = encoded || (source.type === 'image/png' ? source : await toPng(pic));
      return pack(blob, file.name.replace(/\.[^.]+$/, '.' + (encoded ? format : 'png')), pic,
        { screenshot: file.screenshot, cut: file.cut, fallback, parts: file.parts, fromTitle: file.fromTitle });
    }
    // Only the previously clipped picture is available here, never the full tab. Or a picture the user asked to cover.
    if (!file.screenshot && !file.cover) return null;
    if (op === 'preview') {
      const k = Math.min(1, 1200 / Math.max(file.w, file.h));
      const c = canvas(Math.max(1, Math.round(file.w * k)), Math.max(1, Math.round(file.h * k)));
      c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
      return c.toDataURL();
    }
    // Crop first, then paint solid black boxes directly on the cut canvas so nothing under them remains.
    // Avoids allocating a second full-resolution canvas and ImageBitmap before cropping.
    const part = redraw(pic, rect);
    if (boxes.length) {
      const rx = Math.round(rect.x), ry = Math.round(rect.y), g = part.getContext('2d');
      g.fillStyle = '#000';
      for (const b of boxes) g.fillRect(b.x - rx, b.y - ry, b.w, b.h);
    }
    // The new file is made from these pixels alone, so nothing else from the original comes along.
    return pack(await toPng(part), file.name, part, { screenshot: file.screenshot, convert: file.convert, fallback: file.fallback, parts: file.parts, fromTitle: file.fromTitle });
  } finally { pic.close(); }
}

// Cuts out one part, or fills the shape with the colour the page gives it.
function redraw(pic, r, tint) {
  const c = canvas(Math.max(1, Math.round(r.w)), Math.max(1, Math.round(r.h))), g = c.getContext('2d');
  g.drawImage(pic, Math.round(r.x), Math.round(r.y), c.width, c.height, 0, 0, c.width, c.height);
  if (tint) { g.globalCompositeOperation = 'source-in'; g.fillStyle = tint; g.fillRect(0, 0, c.width, c.height); }
  return c;
}

async function output(job, c) {
  let { blob, type } = c;
  const parts = nameParts(job, c.url);
  if (job.tint) {
    const pic = redraw(c.pic, { x: 0, y: 0, w: c.w, h: c.h }, job.tint);
    const { name, fromTitle } = fileName(job, 'png');
    return pack(await toPng(pic), name, pic, { cover: job.cover, source: type, convert: conversion(job.format), parts, fromTitle });
  }
  // To be covered: always a plain PNG of what was decoded, never the file itself. It keeps one frame of an animation.
  if (job.cover) {
    const { name, fromTitle } = fileName(job, 'png');
    return pack(await toPng(c.pic), name, c.pic, { cover: true, source: c.animated ? 'animated' : type, parts, fromTitle });
  }
  if (c.animated || job.format === 'original' || type === job.format) {
    const { name, fromTitle } = fileName(job, type);
    return pack(blob, name, c.pic, { animated: !!c.animated, parts, fromTitle });
  }
  const convert = conversion(job.format);
  if (!convert || type === 'svg') {
    blob = await toPng(c.pic);
    type = 'png';
  }
  const { name, fromTitle } = fileName(job, type);
  return pack(blob, name, c.pic, { convert, parts, fromTitle });
}

// The report says why each candidate was used or not. The tests read it; nothing is stored.
async function processJob(job) {
  const failed = new Map(), report = [], r = await choose(job, report, failed);
  return { ...r, report: [...report, ...[...failed].map(([url, why]) => ({ url, why }))] };
}

function samePicture(first, c, whole, job) {
  const target = first.w / first.h, shape = c.w / c.h, small = whole(first);
  if (Math.abs(shape / target - 1) < 0.03) return same(small, whole(c), true);
  // Many sites trim their previews. Where an address is known to be the untrimmed picture, look for the preview inside it.
  if (!job.originals.includes(c.url) && !job.guesses.includes(c.url)) return false;
  const w = shape > target ? c.h * target : c.w, h = shape > target ? c.h : c.w / target;
  if (w * h < c.w * c.h * 0.4) return false;
  for (let i = 0; i <= 20; i++)
    if (same(small, cells(c.pic, { x: (c.w - w) * i / 20, y: (c.h - h) * i / 20, w, h }, job.backdrop), true)) return true;
  return false;
}

async function choose(job, report, failed) {
  const opened = [];
  try { return await pick(job, report, failed, opened); }
  finally { for (const o of opened) for (const p of [o, ...o.frames || [], o.pic]) p?.close?.(); }
}

// Turns the snapshot back so a turned picture lies straight, and describes the picture as if it had never been turned.
function straighten(job, shot, px) {
  const { a, b, c, d, cx, cy, box } = job.turn, o = job.offset, k = o.k || 1;
  const s = Math.min(px * k * Math.sqrt(Math.abs(a * d - b * c)), 2000 / Math.max(box.w, box.h));
  const pic = canvas(Math.max(1, Math.round(box.w * s)), Math.max(1, Math.round(box.h * s))), g = pic.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const m = new DOMMatrix().scale(s).translate(-box.x, -box.y).multiply(new DOMMatrix([a, b, c, d, 0, 0]).inverse()).translate(-cx, -cy).scale(1 / k).translate(-o.x, -o.y).scale(1 / px);
  g.setTransform(m);
  g.drawImage(shot, 0, 0);
  const flat = { ...box, x: 0, y: 0 };
  // Positions on the snapshot no longer apply, so a turned picture under something unconfirmed can't be checked.
  return { shot: pic, px: s, job: { ...job, box: flat, clip: flat, offset: { x: 0, y: 0, k: 1 }, flip: { x: false, y: false }, shows: null, blocked: !!job.through?.length } };
}

async function pick(job, report, failed, opened) {
  let shot = job.shot && await createImageBitmap(await (await fetch(job.shot)).blob());
  if (shot) opened.push(shot);
  let px = shot && job.offset && job.viewWidth ? shot.width / job.viewWidth : 0;
  const flatShot = shot, flatJob = job, flatPx = px;
  if (job.turn && px) ({ shot, px, job } = straighten(job, shot, px));
  const o = job.offset, zoom = px * (o?.k || 1);
  const onShot = r => meet({ x: r.x * zoom + o.x * px, y: r.y * zoom + o.y * px, w: r.w * zoom, h: r.h * zoom },
    o.clip ? meet({ x: o.clip.x * px, y: o.clip.y * px, w: o.clip.w * px, h: o.clip.h * px }, { x: 0, y: 0, w: shot.width, h: shot.height }) : { x: 0, y: 0, w: shot.width, h: shot.height });
  // Swaps between where things are on screen and where they would be if the picture weren't mirrored.
  const { box, flip } = job;
  const mirror = r => ({ ...r, x: flip.x ? 2 * box.x + box.w - r.x - r.w : r.x, y: flip.y ? 2 * box.y + box.h - r.y - r.h : r.y });

  const get = wait => async u => { const c = await load(u, failed, wait); if (c) { c.url = u; opened.push(c); } return c; };
  const all = (await Promise.all([...job.urls.map(get(20000)), ...job.guesses.map(get(5000))])).filter(Boolean);
  const found = all.filter(c => c.pic && !isClear(c.pic)), clear = all.length > 0 && !found.length;
  // A guessed address proves nothing on its own: it is only ever compared with what the page itself uses.
  if (found[0] && job.guesses.includes(found[0].url)) found.length = 0;
  const first = found[0];
  const whole = c => cells(c.pic, { x: 0, y: 0, w: c.w, h: c.h }, job.backdrop);
  for (const c of found) {
    c.drawn = drawnRect(job.box, c.natural || c, job.fit, job.clip);
    const part = meet(c.drawn, mirror(job.clip));
    if (px && part.w >= 12 && part.h >= 12) {
      const seen = onShot(mirror(part));
      if (seen.w >= 12 && seen.h >= 12) {
        // Use exactly the area that is on the snapshot, mapped back onto the file.
        const areaOf = seen => { const vis = mirror({ x: (seen.x - o.x * px) / zoom, y: (seen.y - o.y * px) / zoom, w: seen.w / zoom, h: seen.h / zoom });
        const sx = c.w / c.drawn.w, sy = c.h / c.drawn.h;
          return { x: (vis.x - c.drawn.x) * sx, y: (vis.y - c.drawn.y) * sy, w: vis.w * sx, h: vis.h * sy }; };
        const area = areaOf(seen), onScreen = cells(shot, seen, '#fff');
        let mask = cells(c.pic, area, null, flip), solid = 0;
        for (let i = 3; i < mask.length; i += 4) if (mask[i] > 250) solid++;
        if (c.animated || solid < N * N * 0.05 || solid > N * N * 0.98) mask = null;
        const draw = (p, area) => cells(p, area, job.backdrop, flip, job.invert);
        // Leave out the parts that something solid is lying over.
        let open = null;
        if (job.shows) {
          const g = Math.sqrt(job.shows.length), q = onShot(job.clip);
          open = new Uint8Array(N * N * 4);
          for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
            const gx = Math.floor((seen.x + seen.w * (i + 0.5) / N - q.x) / q.w * g), gy = Math.floor((seen.y + seen.h * (j + 0.5) / N - q.y) / q.h * g);
            const at = 4 * (j * N + i) + 3;
            // Skip edges, where a covered part may reach in.
            const clear = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => gx + dx < 0 || gy + dy < 0 || gx + dx >= g || gy + dy >= g || job.shows[(gy + dy) * g + gx + dx]);
            if (clear && (!mask || mask[at] > 250)) open[at] = 255;
          }
          if (open.filter(v => v).length < 80) open = null;
        }
        // See-through files are tried both ways: solid parts only (right on busy backgrounds), and on the page's own
        // colour (right for thin lines, where the solid parts say little).
        c.match = false;
        if (job.tint) {
          // Only the shape is known, not the colours: it must line up with light and dark on screen.
          const shape = cells(c.pic, area, null, flip), solid = new Uint8ClampedArray(shape.length);
          for (let i = 0; i < shape.length; i += 4) solid[i] = solid[i + 1] = solid[i + 2] = shape[i + 3];
          c.score = compare(onScreen, solid);
          c.match = !c.score.plain && Math.abs(c.score.corr) > 0.9;
        } else if (!job.blocked) for (const m of new Set([mask, null, open])) {
          if (m === null && open === null && mask === null && c.score) continue;
          const score = compare(onScreen, draw(c.pic, area), m);
          c.score ||= score;
          // A plain or nearly plain area proves nothing about a picture that seems to be covered.
          if (job.guess && (score.plain || score.detailed < 6)) continue;
          if ([c.pic, ...c.frames || []].some(p => same(onScreen, draw(p, area), false, m))) { c.match = true; c.score = score; break; }
        }
        // Behind something that couldn't be confirmed, it must also be what shows in that spot and at the pointer.
        if (c.match) for (const q of job.through || []) {
          const spot = meet(seen, { x: q.x * px, y: q.y * px, w: q.w * px, h: q.h * px });
          if (spot.w < 8 || spot.h < 8) continue;
          const s = compare(cells(shot, spot, '#fff'), draw(c.pic, areaOf(spot)));
          c.through = s;
          if (s.plain ? s.colour > 12 : s.corr < 0.8 && s.share < 0.7) { c.match = false; break; }
        }
      }
    }
    // A bigger version must also be the same picture, same shape, as the one the page shows.
    if (c !== first && first.match) {
      c.strict = compare(whole(first), whole(c));
      c.match = samePicture(first, c, whole, job);
    }
    report.push({ url: c.url.slice(0, 200), w: c.w, h: c.h, match: c.match, score: c.score, strict: c.strict, through: c.through });
  }

  // Only offered when the real file can't be saved.
  const takeScreenshot = async () => {
    if (!flatPx) return null;
    const { offset: o, clip } = flatJob, k = o.k || 1, shot = flatShot, px = flatPx;
    const bounds = { x: 0, y: 0, w: shot.width, h: shot.height };
    const visible = o.clip ? meet(bounds, { x: o.clip.x * px, y: o.clip.y * px, w: o.clip.w * px, h: o.clip.h * px }) : bounds;
    const r = meet({ x: (o.x + clip.x * k) * px, y: (o.y + clip.y * k) * px, w: clip.w * k * px, h: clip.h * k * px }, visible);
    // Only whole pixels inside the picture. Don't sample a neighbour across a fractional edge.
    const x = Math.ceil(r.x), y = Math.ceil(r.y), w = Math.floor(r.x + r.w) - x, h = Math.floor(r.y + r.h) - y;
    if (w >= 12 && h >= 12) {
      const c = redraw(shot, { x, y, w, h });
      const ownShot = cleanName(job.name), titleShot = cleanName(job.title);
      const { name } = defaultFileName(`Screenshot ${ownShot || titleShot}`, '', 'png');
      return pack(await toPng(c), name, c,
        { screenshot: true, convert: conversion(job.format), parts: nameParts(flatJob), fromTitle: !ownShot && !!titleShot });
    }
    return null;
  };
  if (!found.length) return { status: 'none', clear, screenshot: clear && job.kind !== 'canvas' ? null : await takeScreenshot() };
  // A bigger file with nothing extra in it is just a stretched copy of a smaller one.
  const lost = (c, factor, smaller) => c.type === 'svg' || c.animated ? null : detailLost(c.pic, factor, smaller);
  const copyOf = (big, c) => {
    if (big.w < c.w * 1.3 || Math.abs(big.w / big.h / (c.w / c.h) - 1) > 0.03) return false;
    const extra = lost(big, 1, c.pic);
    return extra !== null && extra < STRETCHED * Math.min(4, big.w / c.w);
  };
  const matches = found.filter(c => c.match).sort((a, b) => b.w * b.h - a.w * a.h);
  if (!matches.length) {
    if (job.guess) return { status: 'none' };
    // Only files the page named, already decoded here. Compare small samples across layers and retries
    // so another address or resolution of one picture doesn't fill the chooser, while keeping the sharpest copy.
    const prior = job.previews || [], groups = [];
    for (const c of found) {
      if (job.guesses.includes(c.url)) continue;
      const sample = Array.from(cells(c.pic, { x: 0, y: 0, w: c.w, h: c.h }, '#888'));
      if (prior.some(other => same(sample, other, true))) continue;
      const group = groups.find(g => same(sample, g.sample, true));
      if (group) { group.items.push(c); continue; }
      if (prior.length + groups.length >= 3) continue;
      groups.push({ sample, items: [c] });
    }
    const options = [];
    for (const { sample, items } of groups) {
      items.sort((a, b) => b.w * b.h - a.w * a.h);
      const chosen = items.find((m, i) => !items.slice(i + 1).some(c => copyOf(m, c))) || items[0];
      const file = await output(job, chosen);
      prior.push(sample);
      options.push({ file, sample });
    }
    return { status: 'unsure', options, screenshot: await takeScreenshot() };
  }
  const best = matches.find((m, i) => !matches.slice(i + 1).some(c => copyOf(m, c)));
  const detail = lost(best, 1.3), soft = detail !== null && detail < STRETCHED;
  report.push({ chosen: best.url.slice(0, 200), detail });
  const low = soft || (best.type !== 'svg' && !job.crisp && (best.w < best.drawn.w * (o?.k || 1) * 0.9 || best.h < best.drawn.h * (o?.k || 1) * 0.9));
  // One icon out of a sheet of them: cut out just the part being pointed at.
  const shown = meet(best.drawn, box);
  if (job.kind === 'background' && box.w <= 100 && box.h <= 100 && shown.w * shown.h < best.drawn.w * best.drawn.h / 4)
{
    const sx = best.w / best.drawn.w, sy = best.h / best.drawn.h;
    const part = redraw(best.pic, { x: (shown.x - best.drawn.x) * sx, y: (shown.y - best.drawn.y) * sy, w: shown.w * sx, h: shown.h * sy });
    const { name, fromTitle } = fileName(job, 'png');
    return { status: 'ok', file: pack(await toPng(part), name, part, { cut: true, cover: job.cover, source: best.animated ? 'animated' : best.type, convert: conversion(job.format), parts: nameParts(job, best.url), fromTitle }) };
  }
  return { status: low ? 'low' : 'ok', soft, file: await output(job, best) };
}

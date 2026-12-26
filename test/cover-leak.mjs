// Metadata injection, container inspection, and end-to-end cover leak checks.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const body = Buffer.concat([tag, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

// Little-endian TIFF/EXIF with Orientation=1, ImageDescription, and IFD1 JPEG thumbnail.
export function buildExif(description, thumbJpeg) {
  const desc = Buffer.from(description + '\0', 'ascii');
  const head = Buffer.alloc(8);
  head.write('II', 0, 'ascii');
  head.writeUInt16LE(42, 2);
  head.writeUInt32LE(8, 4);

  const ifd0Count = 2;
  const ifd0Size = 2 + ifd0Count * 12 + 4;
  const ifd1Offset = 8 + ifd0Size;
  const ifd1Count = 3;
  const ifd1Size = 2 + ifd1Count * 12 + 4;
  const descOffset = ifd1Offset + ifd1Size;
  const thumbOffset = descOffset + desc.length;

  const entry = (buf, off, tag, type, count, value) => {
    buf.writeUInt16LE(tag, off);
    buf.writeUInt16LE(type, off + 2);
    buf.writeUInt32LE(count, off + 4);
    if (type === 3 && count === 1) buf.writeUInt16LE(value, off + 8);
    else buf.writeUInt32LE(value, off + 8);
  };

  const ifd0 = Buffer.alloc(ifd0Size);
  ifd0.writeUInt16LE(ifd0Count, 0);
  entry(ifd0, 2, 0x010e, 2, desc.length, descOffset); // ImageDescription
  entry(ifd0, 14, 0x0112, 3, 1, 1); // Orientation = top-left
  ifd0.writeUInt32LE(ifd1Offset, 2 + ifd0Count * 12);

  const ifd1 = Buffer.alloc(ifd1Size);
  ifd1.writeUInt16LE(ifd1Count, 0);
  entry(ifd1, 2, 0x0103, 3, 1, 6); // Compression = JPEG
  entry(ifd1, 14, 0x0201, 4, 1, thumbOffset); // JPEGInterchangeFormat
  entry(ifd1, 26, 0x0202, 4, 1, thumbJpeg.length); // JPEGInterchangeFormatLength
  ifd1.writeUInt32LE(0, 2 + ifd1Count * 12);

  return Buffer.concat([head, ifd0, ifd1, desc, thumbJpeg]);
}

export function injectPngMeta(pngBuf, { text, xmp, exif, trail }) {
  const sig = pngBuf.subarray(0, 8);
  const before = [], end = [];
  for (let i = 8; i < pngBuf.length;) {
    const len = pngBuf.readUInt32BE(i);
    const type = pngBuf.toString('ascii', i + 4, i + 8);
    const chunk = pngBuf.subarray(i, i + 12 + len);
    if (type === 'IEND') end.push(chunk);
    else before.push(chunk);
    i += 12 + len;
  }
  const extra = [];
  if (text) extra.push(pngChunk('tEXt', Buffer.from(`Comment\0${text}`, 'latin1')));
  if (xmp) extra.push(pngChunk('iTXt', Buffer.from(`XML:com.adobe.xmp\0\0\0\0\0${xmp}`, 'utf8')));
  if (exif) extra.push(pngChunk('eXIf', exif));
  return Buffer.concat([sig, ...before, ...extra, ...end, trail || Buffer.alloc(0)]);
}

export function injectJpegMeta(jpgBuf, { comment, xmp, exif, trail }) {
  const seg = (marker, payload) => {
    const hdr = Buffer.alloc(4);
    hdr[0] = 0xff; hdr[1] = marker; hdr.writeUInt16BE(payload.length + 2, 2);
    return Buffer.concat([hdr, payload]);
  };
  const parts = [jpgBuf.subarray(0, 2)];
  if (exif) parts.push(seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), exif])));
  if (xmp) parts.push(seg(0xe1, Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'utf8'), Buffer.from(xmp, 'utf8')])));
  if (comment) parts.push(seg(0xfe, Buffer.from(comment, 'utf8')));
  parts.push(jpgBuf.subarray(2));
  if (trail) parts.push(trail);
  return Buffer.concat(parts);
}

export function injectWebpMeta(webpBuf, { w, h, xmp, exif, trail, hasAlpha = false }) {
  const pad = b => b.length % 2 ? Buffer.concat([b, Buffer.from([0])]) : b;
  const chunk = (tag, data) => {
    const hdr = Buffer.alloc(8);
    hdr.write(tag, 0, 4, 'ascii');
    hdr.writeUInt32LE(data.length, 4);
    return Buffer.concat([hdr, pad(data)]);
  };
  const chunks = [];
  for (let i = 12; i < webpBuf.length;) {
    const tag = webpBuf.toString('ascii', i, i + 4);
    const len = webpBuf.readUInt32LE(i + 4);
    const next = i + 8 + len + (len & 1);
    if (tag !== 'VP8X') chunks.push(webpBuf.subarray(i, next));
    i = next;
  }
  const flags = (exif ? 0x08 : 0) | (xmp ? 0x04 : 0) | (hasAlpha ? 0x10 : 0);
  const vp8x = Buffer.alloc(10);
  vp8x[0] = flags;
  vp8x.writeUIntLE(w - 1, 4, 3);
  vp8x.writeUIntLE(h - 1, 7, 3);
  const all = [chunk('VP8X', vp8x), ...chunks];
  if (exif) all.push(chunk('EXIF', exif));
  if (xmp) all.push(chunk('XMP ', Buffer.from(xmp, 'utf8')));
  const body = Buffer.concat([Buffer.from('WEBP', 'ascii'), ...all]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 4, 'ascii');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body, trail || Buffer.alloc(0)]);
}

function findEmbeddedJpeg(buf) {
  for (let i = 0; i < buf.length - 3; i++) {
    if (buf[i] === 0xff && buf[i + 1] === 0xd8 && buf[i + 2] === 0xff) return true;
  }
  return false;
}

export function inspectFile(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    const chunks = [];
    let end = 8, hasEmbeddedPreview = false;
    for (let i = 8; i + 8 <= buf.length;) {
      const len = buf.readUInt32BE(i);
      const type = buf.toString('ascii', i + 4, i + 8);
      chunks.push(type);
      const payload = buf.subarray(i + 8, i + 8 + len);
      // Scan only non-IDAT chunks so random zlib bytes are not mistaken for a JPEG thumbnail.
      if (type !== 'IDAT' && findEmbeddedJpeg(payload)) hasEmbeddedPreview = true;
      const next = i + 12 + len;
      end = next;
      if (type === 'IEND') break;
      i = next;
    }
    const trailing = Math.max(0, buf.length - end);
    if (trailing > 0 && findEmbeddedJpeg(buf.subarray(end))) hasEmbeddedPreview = true;
    const metaChunks = chunks.filter(c => ['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME', 'iCCP'].includes(c));
    const unexpected = chunks.filter(c => !['IHDR', 'sRGB', 'gAMA', 'cHRM', 'pHYs', 'IDAT', 'IEND'].includes(c));
    return { format: 'png', chunks, trailing, metaChunks, unexpected, hasEmbeddedPreview };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    const markers = [], metaMarkers = [], iccMarkers = [];
    let hasEmbeddedPreview = false, eoiEnd = buf.length;
    for (let i = 2; i + 1 < buf.length;) {
      if (buf[i] !== 0xff) { i++; continue; }
      while (buf[i] === 0xff) i++;
      const m = buf[i++];
      if (m === 0xd9) { eoiEnd = i; markers.push('EOI'); break; }
      if (m === 0xda) { markers.push('SOS'); const eoi = buf.indexOf(Buffer.from([0xff, 0xd9]), i); eoiEnd = eoi >= 0 ? eoi + 2 : buf.length; break; }
      const len = buf.readUInt16BE(i);
      const payload = buf.subarray(i + 2, i + len);
      if (m === 0xe2 && payload.subarray(0, 12).toString('ascii') === 'ICC_PROFILE\0') {
        iccMarkers.push('0xe2');
        if (findEmbeddedJpeg(payload)) hasEmbeddedPreview = true;
      } else if (m === 0xfe || (m >= 0xe1 && m <= 0xef)) {
        metaMarkers.push(`0x${m.toString(16)}`);
        if (findEmbeddedJpeg(payload)) hasEmbeddedPreview = true;
      }
      markers.push(`0x${m.toString(16)}`);
      i += len;
    }
    return { format: 'jpg', markers, trailing: Math.max(0, buf.length - eoiEnd), metaMarkers, iccMarkers, hasEmbeddedPreview };
  }
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    const riffEnd = 8 + buf.readUInt32LE(4);
    const chunks = [];
    let hasEmbeddedPreview = false;
    for (let i = 12; i + 8 <= Math.min(buf.length, riffEnd);) {
      const tag = buf.toString('ascii', i, i + 4);
      const len = buf.readUInt32LE(i + 4);
      chunks.push(tag);
      if (['EXIF', 'XMP ', 'ICCP'].includes(tag) && findEmbeddedJpeg(buf.subarray(i + 8, i + 8 + len))) {
        hasEmbeddedPreview = true;
      }
      i += 8 + len + (len & 1);
    }
    // Chromium's canvas WebP encoder always emits a display color ICCP chunk; track it separately from EXIF/XMP.
    const metaChunks = chunks.filter(c => ['EXIF', 'XMP '].includes(c));
    const iccChunks = chunks.filter(c => c === 'ICCP');
    return { format: 'webp', chunks, trailing: Math.max(0, buf.length - riffEnd), metaChunks, iccChunks, hasEmbeddedPreview };
  }
  return { format: 'unknown', trailing: 0, metaChunks: [], hasEmbeddedPreview: false };
}

export function findSecrets(buf, secrets) {
  return secrets.filter(s => buf.includes(s));
}

export function hasMetaLeak(info) {
  if (info.trailing > 0 || info.hasEmbeddedPreview) return true;
  if (info.format === 'png') return info.metaChunks.length > 0 || info.unexpected.length > 0;
  if (info.format === 'jpg') return info.metaMarkers.length > 0;
  if (info.format === 'webp') return info.metaChunks.length > 0;
  return true;
}

export async function runCoverLeakTests({ name, page, sw, A, B, dir, files, pages, show, go, toastInfo, waitForToast, report, wait }) {
  const markersA = ['META_MARKER_A_9182', 'XMP_TAG_A_3341', 'EXIF_DESC_A_7750', 'TRAIL_TAG_A_4419'];
  const markersB = ['META_MARKER_B_2847', 'XMP_TAG_B_6629', 'EXIF_DESC_B_5501', 'TRAIL_TAG_B_8830'];
  const allMarkers = [...markersA, ...markersB];

  const makeThumb = async (r, g, b) => {
    const b64 = await page.evaluate((r, g, b) => {
      const c = document.createElement('canvas'); c.width = 24; c.height = 16;
      const x = c.getContext('2d');
      x.fillStyle = `rgb(${r},${g},${b})`; x.fillRect(0, 0, 24, 16);
      x.fillStyle = '#fff'; x.fillRect(6, 4, 12, 8);
      return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    }, r, g, b);
    return Buffer.from(b64, 'base64');
  };

  // Draw deterministic base image with distinct secret pattern inside `boxes`, plus optional transparency.
  const drawPair = async (w, h, mime, boxes, { transparent = false } = {}) => {
    const makeOne = variant => page.evaluate((w, h, mime, boxes, variant, transparent) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d');
      if (transparent) g.clearRect(0, 0, w, h);
      else {
        const gr = g.createLinearGradient(0, 0, w, h);
        gr.addColorStop(0, '#2a4a7a'); gr.addColorStop(0.5, '#d8c29d'); gr.addColorStop(1, '#3b6b52');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
      }
      // Busy deterministic shapes outside (and behind) so the extension recognizes the picture reliably.
      for (let i = 0; i < 28; i++) {
        const x = (i * 137 + 41) % w, y = (i * 97 + 23) % h;
        const r = Math.max(8, Math.round(Math.min(w, h) * (0.04 + (i % 5) * 0.02)));
        g.fillStyle = transparent
          ? `rgba(${(i * 53) % 256},${(i * 97) % 256},${(i * 179) % 256},${i % 3 === 0 ? 0.5 : 1})`
          : `hsl(${(i * 47) % 360} 65% ${35 + (i % 4) * 12}%)`;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
      if (transparent) {
        // Leave a clear transparent band across the covered area so we test black-over-transparent.
        for (const [bx, by, bw, bh] of boxes) g.clearRect(bx, by, bw, bh);
      }
      // Paint radically different high-contrast pixels strictly inside the covered boxes.
      for (const [bx, by, bw, bh] of boxes) {
        g.fillStyle = variant === 'A' ? 'rgba(255,0,40,1)' : 'rgba(0,255,220,1)';
        g.fillRect(bx, by, bw, bh);
        g.fillStyle = variant === 'A' ? 'rgba(255,255,0,1)' : 'rgba(40,0,255,1)';
        if (bw > 2 && bh > 2) g.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
      }
      return c.toDataURL(mime, mime === 'image/webp' ? 1 : 0.92).split(',')[1];
    }, w, h, mime, boxes, variant, transparent).then(b => Buffer.from(b, 'base64'));
    return [await makeOne('A'), await makeOne('B')];
  };

  // Decode two images in the browser and compare EVERY pixel (R, G, B, A).
  const comparePixels = (bufA, mimeA, bufB, mimeB, boxes = []) => page.evaluate(async (a64, mimeA, b64, mimeB, boxes) => {
    const read = async (b64, mime) => {
      const bin = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
      const pic = await createImageBitmap(new Blob([bin], { type: mime }));
      const g = new OffscreenCanvas(pic.width, pic.height).getContext('2d');
      g.drawImage(pic, 0, 0);
      const out = { w: pic.width, h: pic.height, d: g.getImageData(0, 0, pic.width, pic.height).data };
      pic.close();
      return out;
    };
    const a = await read(a64, mimeA), b = await read(b64, mimeB);
    if (a.w !== b.w || a.h !== b.h) return { sizeMismatch: [a.w, a.h, b.w, b.h], diffPixels: -1, diffInBox: -1, diffOutBox: -1, nonBlackInBox: -1, nonOpaqueInBox: -1 };
    let diffPixels = 0, diffInBox = 0, diffOutBox = 0, nonBlackInBox = 0, nonOpaqueInBox = 0;
    const inBox = (x, y) => boxes.some(([bx, by, bw, bh]) => x >= bx && x < bx + bw && y >= by && y < by + bh);
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const i = (y * a.w + x) * 4;
      const same = a.d[i] === b.d[i] && a.d[i + 1] === b.d[i + 1] && a.d[i + 2] === b.d[i + 2] && a.d[i + 3] === b.d[i + 3];
      const inside = inBox(x, y);
      if (!same) { diffPixels++; if (inside) diffInBox++; else diffOutBox++; }
      if (inside) {
        if (a.d[i] || a.d[i + 1] || a.d[i + 2] || b.d[i] || b.d[i + 1] || b.d[i + 2]) nonBlackInBox++;
        if (a.d[i + 3] !== 255 || b.d[i + 3] !== 255) nonOpaqueInBox++;
      }
    }
    return { w: a.w, h: a.h, diffPixels, diffInBox, diffOutBox, nonBlackInBox, nonOpaqueInBox };
  }, bufA.toString('base64'), mimeA, bufB.toString('base64'), mimeB, boxes);

  const mimeOf = filePath => filePath.endsWith('.jpg') ? 'image/jpeg' : filePath.endsWith('.webp') ? 'image/webp' : 'image/png';
  const dataUrlToBuf = url => Buffer.from(url.split(',')[1], 'base64');
  const editor = () => toastInfo('editor');
  const press = async (key, ...held) => { for (const h of held) await page.keyboard.down(h); await page.keyboard.press(key); for (const h of held) await page.keyboard.up(h); };
  const clickBtn = async label => page.mouse.click(...(await editor()).buttons[label]);
  const lastDownload = async () => sw.evaluate(async () => (await chrome.downloads.search({ state: 'complete', orderBy: ['-endTime'], limit: 1 }))[0]?.filename);
  const savedFile = async (wantTitle = 'Saved') => {
    await waitForToast(wantTitle);
    const f = await lastDownload();
    return { file: f, bytes: fs.readFileSync(f), text: (await toastInfo()).text };
  };
  const dragBox = async (e, x1, y1, x2, y2) => {
    await page.mouse.move(e.x + e.w * x1, e.y + e.h * y1);
    await page.mouse.down();
    await page.mouse.move(e.x + e.w * x2, e.y + e.h * y2, { steps: 1 });
    await page.mouse.up();
  };
  const dragPx = async (e, imgW, imgH, x1, y1, x2, y2) => {
    await dragBox(e, x1 / imgW, y1 / imgH, x2 / imgW, y2 / imgH);
  };
  const quickShow = async url => {
    await page.goto(url, { waitUntil: 'load' });
    await page.bringToFront();
    await page.mouse.move(5, 5); await page.mouse.move(170, 120, { steps: 1 });
    await wait(40);
  };
  const openCover = async pageKey => {
    await quickShow(`${A}/page?c=${pageKey}`);
    await go(false, true);
    for (let i = 0; i < 60; i++) { const e = await editor(); if (e.shot) return e; await wait(40); }
    return {};
  };
  const openShotCrop = async pageKey => {
    await quickShow(`${A}/page?c=${pageKey}`);
    await go(false, false);
    for (let i = 0; i < 30; i++) {
      const info = await toastInfo();
      if (info.labels?.includes('Crop')) {
        const cropIdx = info.labels.indexOf('Crop');
        const btnAt = await sw.evaluate(async idx => {
          const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          return (await chrome.scripting.executeScript({ target: { tabId: t.id }, args: [idx], func: idx => {
            const root = [...document.documentElement.children]
              .map(e => e instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(e)).find(r => r && r.querySelector('[role=status]'));
            const r = root?.querySelectorAll('button')[idx]?.getBoundingClientRect();
            return r && [r.x + r.width / 2, r.y + r.height / 2];
          } }))[0].result;
        }, cropIdx);
        await page.mouse.click(...btnAt);
        for (let j = 0; j < 60; j++) { const e = await editor(); if (e.shot) return e; await wait(40); }
      }
      await wait(40);
    }
    return {};
  };
  const resetClipboard = () => sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { globalThis.writtenData = null; globalThis.written = null; } });
  });
  const waitWritten = async () => {
    for (let i = 0; i < 40; i++) {
      const d = await toastInfo('written');
      if (d) return dataUrlToBuf(d);
      await wait(50);
    }
    throw new Error('clipboard write timed out');
  };
  const clickToastButton = async label => {
    const info = await toastInfo();
    const idx = info.labels.indexOf(label);
    if (idx < 0) throw new Error(`toast button not found: ${label} in ${JSON.stringify(info.labels)}`);
    const at = await sw.evaluate(async idx => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return (await chrome.scripting.executeScript({ target: { tabId: t.id }, args: [idx], func: idx => {
        const root = [...document.documentElement.children]
          .map(e => e instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(e)).find(r => r && r.querySelector('[role=status]'));
        const r = root?.querySelectorAll('button')[idx]?.getBoundingClientRect();
        return r && [r.x + r.width / 2, r.y + r.height / 2];
      } }))[0].result;
    }, idx);
    await page.mouse.click(...at);
  };
  const copyFromToast = async label => {
    await resetClipboard();
    await toastInfo('clipboard', -1);
    await clickToastButton(label);
    return waitWritten();
  };
  const toastThumb = () => sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return (await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => {
      const root = [...document.documentElement.children]
        .map(e => e instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(e)).find(r => r && r.querySelector('[role=status]'));
      return root?.querySelector('img')?.src || null;
    } }))[0].result;
  });
  // Convert editor's reported [w, h, x, y] boxes into our [x, y, w, h] format.
  const toXYWH = boxes => boxes.map(([bw, bh, bx, by]) => [bx, by, bw, bh]);
  const fullCheck = async (label, bufA, mimeA, bufB, mimeB, boxes = []) => {
    const px = await comparePixels(bufA, mimeA, bufB, mimeB, boxes);
    const sameBytes = bufA.length === bufB.length && sha(bufA) === sha(bufB);
    const infoA = inspectFile(bufA), infoB = inspectFile(bufB);
    const secA = findSecrets(bufA, allMarkers), secB = findSecrets(bufB, allMarkers);
    const metaBad = hasMetaLeak(infoA) || hasMetaLeak(infoB);
    // Lossy JPG/WebP DCT & chroma subsampling soften the black box edge against the outside image
    // (identical for A and B), so only lossless PNG requires strictly zero RGB inside the box.
    const lossy = mimeA === 'image/jpeg' || mimeA === 'image/webp';
    const boxBlackOk = lossy || px.nonBlackInBox === 0;
    const pass = px.diffPixels === 0 && boxBlackOk && px.nonOpaqueInBox === 0 && sameBytes && !metaBad && !secA.length && !secB.length;
    report(`coverLeak: ${label}`, pass, { px, sameBytes, lenA: bufA.length, lenB: bufB.length, infoA, infoB, secA, secB });
    return { pass, px, sameBytes, infoA, infoB };
  };

  // Build synthetic thumbnails + metadata-laden PNG, JPG, and WebP pairs (600x400, secret at [120, 80, 180, 120]).
  const W = 600, H = 400;
  const mainBox = [120, 80, 180, 120];
  const drawBox = [132, 92, 156, 96]; // drawn inside the 180x120 secret region? No, draw OVER the whole secret region:
  const coverDraw = [110, 70, 310, 210]; // covers [110..310, 70..210], so [120..300, 80..200] is strictly inside.
  const thumbA = await makeThumb(255, 0, 40), thumbB = await makeThumb(0, 255, 220);
  const exifA = buildExif(markersA[2], thumbA), exifB = buildExif(markersB[2], thumbB);
  const xmpA = `<x:xmpmeta>${markersA[0]} ${markersA[1]}</x:xmpmeta>`, xmpB = `<x:xmpmeta>${markersB[0]} ${markersB[1]}</x:xmpmeta>`;

  const [pngRawA, pngRawB] = await drawPair(W, H, 'image/png', [mainBox]);
  const [jpgRawA, jpgRawB] = await drawPair(W, H, 'image/jpeg', [mainBox]);
  const [webpRawA, webpRawB] = await drawPair(W, H, 'image/webp', [mainBox]);

  files['leak-a.png'] = injectPngMeta(pngRawA, { text: markersA[0], xmp: xmpA, exif: exifA, trail: Buffer.from(markersA[3]) });
  files['leak-b.png'] = injectPngMeta(pngRawB, { text: markersB[0], xmp: xmpB, exif: exifB, trail: Buffer.from(markersB[3]) });
  files['leak-a.jpg'] = injectJpegMeta(jpgRawA, { comment: markersA[0], xmp: xmpA, exif: exifA, trail: Buffer.from(markersA[3]) });
  files['leak-b.jpg'] = injectJpegMeta(jpgRawB, { comment: markersB[0], xmp: xmpB, exif: exifB, trail: Buffer.from(markersB[3]) });
  files['leak-a.webp'] = injectWebpMeta(webpRawA, { w: W, h: H, xmp: xmpA, exif: exifA, trail: Buffer.from(markersA[3]) });
  files['leak-b.webp'] = injectWebpMeta(webpRawB, { w: W, h: H, xmp: xmpB, exif: exifB, trail: Buffer.from(markersB[3]) });

  for (const [k, f] of [['pngA', 'leak-a.png'], ['pngB', 'leak-b.png'], ['jpgA', 'leak-a.jpg'], ['jpgB', 'leak-b.jpg'], ['webpA', 'leak-a.webp'], ['webpB', 'leak-b.webp']]) {
    pages[`leak_${k}`] = `<img id=t src="/${f}" width=300 height=200>`;
  }

  // Sanity: verify our fixture files REALLY contain distinct metadata, embedded preview, and trailing data,
  // AND that decoded pixels are strictly identical outside the cover box region.
  const coverBoxXYWH = [coverDraw[0], coverDraw[1], coverDraw[2] - coverDraw[0], coverDraw[3] - coverDraw[1]];
  for (const ext of ['png', 'jpg', 'webp']) {
    const ia = inspectFile(files[`leak-a.${ext}`]), ib = inspectFile(files[`leak-b.${ext}`]);
    const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const rawPx = await comparePixels(files[`leak-a.${ext}`], mime, files[`leak-b.${ext}`], mime, [coverBoxXYWH]);
    report(`coverLeak: fixture ${ext} carries metadata, embedded preview, and trailing bytes`,
      hasMetaLeak(ia) && ia.hasEmbeddedPreview && ia.trailing > 0 && findSecrets(files[`leak-a.${ext}`], markersA).length === 4 &&
      hasMetaLeak(ib) && ib.hasEmbeddedPreview && ib.trailing > 0 && findSecrets(files[`leak-b.${ext}`], markersB).length === 4 &&
      rawPx.diffInBox > 1000 && rawPx.diffOutBox === 0,
      { ia, ib, rawPx });
  }

  // Helper: cover a page with keyboard-safe or exact-px drag and save.
  const coverAndSave = async (pageKey, boxesToDraw, { imgW = W, imgH = H } = {}) => {
    const e = await openCover(pageKey);
    if (!e.shot) throw new Error(`openCover failed for ${pageKey}`);
    for (const [x1, y1, x2, y2] of boxesToDraw) await dragPx(e, imgW, imgH, x1, y1, x2, y2);
    const ready = await editor();
    await press('Enter');
    const s = await savedFile('Saved');
    return { ...s, boxes: toXYWH(ready.boxes) };
  };

  // --- CONTROLS ---
  // Control 1: export PNG/JPG/WebP WITHOUT a cover box (format=original) -> pixels, bytes, metadata, preview & trailing bytes MUST differ!
  await sw.evaluate(() => chrome.storage.local.set({ format: 'original' }));
  for (const ext of ['png', 'jpg', 'webp']) {
    await quickShow(`${A}/page?c=leak_${ext}A`); const rA = await go();
    await quickShow(`${A}/page?c=leak_${ext}B`); const rB = await go();
    const bA = fs.readFileSync(rA.path), bB = fs.readFileSync(rB.path);
    const px = await comparePixels(bA, mimeOf(rA.path), bB, mimeOf(rB.path), []);
    const sameBytes = sha(bA) === sha(bB);
    const ia = inspectFile(bA), ib = inspectFile(bB);
    report(`coverLeak: control without box (${ext}, original) differs in pixels, bytes, and metadata`,
      px.diffPixels > 1000 && !sameBytes && ia.hasEmbeddedPreview && ib.hasEmbeddedPreview && ia.trailing > 0 && ib.trailing > 0,
      { diffPixels: px.diffPixels, sameBytes, ia, ib });
  }

  // Control 2: shifted cover box missing part of the secret area MUST fail the comparison.
  await sw.evaluate(() => chrome.storage.local.set({ format: 'png' }));
  const shA = await coverAndSave('leak_pngA', [[200, 70, 310, 210]]);
  const shB = await coverAndSave('leak_pngB', [[200, 70, 310, 210]]);
  const shPx = await comparePixels(shA.bytes, 'image/png', shB.bytes, 'image/png', shA.boxes);
  const shSameBytes = sha(shA.bytes) === sha(shB.bytes);
  report('coverLeak: control shifted box missing secret part is caught',
    shPx.diffPixels > 0 && shPx.diffOutBox > 0 && !shSameBytes,
    { shPx, shSameBytes, boxes: shA.boxes });

  // --- PATH 1: cover-image (Alt+Shift+S) -> Save across ALL 4 format settings & 3 input formats ---
  // Cover every input format under format=original (where metadata/bytes pass through uncovered)
  // and every format setting (png, original, jpg, webp).
  const cases = [
    ['png', 'original'], ['jpg', 'original'], ['webp', 'original'],
    ['png', 'png'], ['jpg', 'jpg'], ['webp', 'webp'],
    ['jpg', 'png'], ['jpg', 'webp'],
  ];
  for (const [ext, fmt] of cases) {
    await sw.evaluate(f => chrome.storage.local.set({ format: f }), fmt);
    const sA = await coverAndSave(`leak_${ext}A`, [coverDraw]);
    const sB = await coverAndSave(`leak_${ext}B`, [coverDraw]);
    await fullCheck(`cover-image save (${ext} input, format=${fmt})`, sA.bytes, mimeOf(sA.file), sB.bytes, mimeOf(sB.file), sA.boxes);
    if (!sA.file.endsWith('.png') || !sB.file.endsWith('.png')) {
      report(`coverLeak: cover-image (${ext}, format=${fmt}) saves PNG`, false, [sA.file, sB.file]);
    }
  }
  await sw.evaluate(() => chrome.storage.local.set({ format: 'png' }));

  // --- PATH 2, 3, 4: cover-image -> Copy, Copy->Save, Save->Copy ---
  const copyRun = async (pageKey) => {
    const e = await openCover(pageKey);
    await dragPx(e, W, H, ...coverDraw);
    const ready = await editor();
    await resetClipboard();
    await toastInfo('clipboard', -1);
    await clickBtn('Copy picture');
    await waitForToast('Copied');
    const copied = await waitWritten();
    const copyThumb = dataUrlToBuf(await toastThumb());
    // Click Save on the Copied toast.
    await clickToastButton('Save');
    const s = await savedFile('Saved');
    const savedThumb = dataUrlToBuf(await toastThumb());
    // Click Copy on the Saved toast.
    const reCopied = await copyFromToast('Copy');
    const savedList = await sw.evaluate(async () => (await chrome.storage.local.get({ savedPictures: [] })).savedPictures);
    return { copied, copyThumb, saved: s.bytes, savedThumb, reCopied, boxes: toXYWH(ready.boxes), lastSaved: savedList.at(-1) };
  };
  const cpA = await copyRun('leak_jpgA');
  const cpB = await copyRun('leak_jpgB');
  await fullCheck('cover-image Copy (clipboard PNG, jpg input)', cpA.copied, 'image/png', cpB.copied, 'image/png', cpA.boxes);
  await fullCheck('cover-image Copy -> Save (jpg input)', cpA.saved, 'image/png', cpB.saved, 'image/png', cpA.boxes);
  await fullCheck('cover-image Save -> Copy (clipboard PNG, jpg input)', cpA.reCopied, 'image/png', cpB.reCopied, 'image/png', cpA.boxes);
  await fullCheck('cover-image Copied toast thumb (jpg input)', cpA.copyThumb, 'image/png', cpB.copyThumb, 'image/png', []);
  await fullCheck('cover-image Saved toast thumb (jpg input)', cpA.savedThumb, 'image/png', cpB.savedThumb, 'image/png', []);
  report('coverLeak: savedPictures entry has empty name and identical fingerprint',
    cpA.lastSaved?.name === '' && cpB.lastSaved?.name === '' &&
    JSON.stringify(cpA.lastSaved?.fp) === JSON.stringify(cpB.lastSaved?.fp),
    [cpA.lastSaved, cpB.lastSaved]);

  // --- PATH 5, 6, 7, 8, 9: Screenshot -> Crop -> Cover details (PNG, JPG, WebP) ---
  // Tainted canvas forces screenshot fallback so we can exercise lossy JPG & WebP encoding paths!
  // Put secret right on an 8x8 & 16x16 block boundary so lossy DCT/chroma bleeding would show if unmasked.
  const shotW = 300, shotH = 200;
  const shotSecret = [64, 48, 96, 64]; // exact 8/16px block boundary
  const [shotRawA, shotRawB] = await drawPair(shotW, shotH, 'image/png', [shotSecret]);
  files['shot-a.png'] = shotRawA;
  files['shot-b.png'] = shotRawB;
  const drawTainted = f => `<canvas id=t width=300 height=200></canvas><script>i=new Image;i.onload=()=>t.getContext('2d').drawImage(i,0,0,300,200);i.src='${B}/${f}'</script>`;
  pages.leak_shotA = drawTainted('shot-a.png');
  pages.leak_shotB = drawTainted('shot-b.png');

  // Control: screenshot Crop -> Save WITHOUT cover box in JPG & WebP must differ.
  for (const fmt of ['jpg', 'webp']) {
    await sw.evaluate(f => chrome.storage.local.set({ format: f }), fmt);
    const eA = await openShotCrop('leak_shotA'); await press('Enter'); const sA = await savedFile('Screenshot saved');
    const eB = await openShotCrop('leak_shotB'); await press('Enter'); const sB = await savedFile('Screenshot saved');
    const px = await comparePixels(sA.bytes, mimeOf(sA.file), sB.bytes, mimeOf(sB.file), []);
    report(`coverLeak: control screenshot without box (${fmt}) differs`,
      px.diffPixels > 1000 && sha(sA.bytes) !== sha(sB.bytes) && sA.file.endsWith('.' + fmt),
      { diffPixels: px.diffPixels, fileA: sA.file, fileB: sB.file });
  }

  // Screenshot -> Crop -> Cover details (exact edge box covering [64..160, 48..112] -> no margin!) in PNG, JPG, WebP
  for (const fmt of ['png', 'jpg', 'webp']) {
    await sw.evaluate(f => chrome.storage.local.set({ format: f }), fmt);
    const runShot = async key => {
      const e = await openShotCrop(key);
      await clickBtn('Cover details');
      await dragPx(e, shotW, shotH, 64, 48, 160, 112);
      const ready = await editor();
      await press('Enter');
      const s = await savedFile('Screenshot saved');
      // Also test Copy from the Saved toast!
      const reCopied = await copyFromToast('Copy');
      return { ...s, reCopied, boxes: toXYWH(ready.boxes) };
    };
    const sA = await runShot('leak_shotA');
    const sB = await runShot('leak_shotB');
    const wantExt = fmt === 'png' ? '.png' : '.' + fmt;
    await fullCheck(`screenshot Crop+Cover Save (${fmt})`, sA.bytes, mimeOf(sA.file), sB.bytes, mimeOf(sB.file), sA.boxes);
    await fullCheck(`screenshot Crop+Cover Save->Copy (${fmt})`, sA.reCopied, 'image/png', sB.reCopied, 'image/png', sA.boxes);
    report(`coverLeak: screenshot Crop+Cover (${fmt}) saved expected extension`,
      sA.file.endsWith(wantExt) && sB.file.endsWith(wantExt), [sA.file, sB.file]);
  }

  // Screenshot -> Crop -> Cover details -> Copy -> Save screenshot (format=webp), and Copy -> Crop -> Save
  await sw.evaluate(() => chrome.storage.local.set({ format: 'webp' }));
  const shotCopySave = async key => {
    const e = await openShotCrop(key);
    await clickBtn('Cover details');
    await dragPx(e, shotW, shotH, 64, 48, 160, 112);
    const ready = await editor();
    await resetClipboard();
    await toastInfo('clipboard', -1);
    await clickBtn('Copy screenshot');
    await waitForToast('Copied');
    const copied = await waitWritten();
    await clickToastButton('Save screenshot');
    const s = await savedFile('Screenshot saved');
    return { copied, saved: s.bytes, file: s.file, boxes: toXYWH(ready.boxes) };
  };
  const scA = await shotCopySave('leak_shotA');
  const scB = await shotCopySave('leak_shotB');
  await fullCheck('screenshot Crop+Cover Copy (clipboard PNG)', scA.copied, 'image/png', scB.copied, 'image/png', scA.boxes);
  await fullCheck('screenshot Crop+Cover Copy->Save (webp)', scA.saved, mimeOf(scA.file), scB.saved, mimeOf(scB.file), scA.boxes);

  // Copy -> Crop again -> Save (re-opens the already-covered PNG in the crop editor).
  const shotCopyReCrop = async key => {
    const e = await openShotCrop(key);
    await clickBtn('Cover details');
    await dragPx(e, shotW, shotH, 64, 48, 160, 112);
    const ready = await editor();
    await resetClipboard();
    await toastInfo('clipboard', -1);
    await clickBtn('Copy screenshot');
    await waitForToast('Copied');
    await waitWritten();
    await clickToastButton('Crop');
    for (let j = 0; j < 40; j++) { const e2 = await editor(); if (e2.shot) break; await wait(50); }
    await press('Enter');
    const s = await savedFile('Screenshot saved');
    return { saved: s.bytes, file: s.file, boxes: toXYWH(ready.boxes) };
  };
  const rcA = await shotCopyReCrop('leak_shotA');
  const rcB = await shotCopyReCrop('leak_shotB');
  await fullCheck('screenshot Crop+Cover Copy->Crop->Save (webp)', rcA.saved, mimeOf(rcA.file), rcB.saved, mimeOf(rcB.file), rcA.boxes);
  await sw.evaluate(() => chrome.storage.local.set({ format: 'png' }));

  // --- EDGE CASES ---
  // 1. Box at the picture's edge (top-left AND bottom-right corners).
  const edgeBoxes = [[0, 0, 50, 40], [W - 50, H - 40, 50, 40]];
  const [edgeA, edgeB] = await drawPair(W, H, 'image/png', edgeBoxes);
  files['edge-a.png'] = edgeA; files['edge-b.png'] = edgeB;
  pages.leak_edgeA = '<img id=t src="/edge-a.png" width=300 height=200>';
  pages.leak_edgeB = '<img id=t src="/edge-b.png" width=300 height=200>';
  const esA = await coverAndSave('leak_edgeA', [[0, 0, 60, 50], [W - 60, H - 50, W, H]]);
  const esB = await coverAndSave('leak_edgeB', [[0, 0, 60, 50], [W - 60, H - 50, W, H]]);
  await fullCheck('edge case: boxes touching top-left and bottom-right edges', esA.bytes, 'image/png', esB.bytes, 'image/png', esA.boxes);

  // 2. Box one pixel wide (drawn via keyboard B + Shift+ArrowLeft + Ctrl).
  // Default keyboard draft for 600x400: bw = Math.round(600/3)=200, bh = Math.round(400/6)=67, x=200, y=166.
  const onePxBox = [200, 166, 1, 67];
  const [oneA, oneB] = await drawPair(W, H, 'image/png', [onePxBox]);
  files['one-a.png'] = oneA; files['one-b.png'] = oneB;
  pages.leak_oneA = '<img id=t src="/one-a.png" width=300 height=200>';
  pages.leak_oneB = '<img id=t src="/one-b.png" width=300 height=200>';
  const runOnePx = async (key, shiftX = 0) => {
    const e = await openCover(key);
    await press('b');
    // Shrink width from 200 to 1 using Shift+ArrowLeft (step=ceil(600/100)=6) then Ctrl+Shift+ArrowLeft (step=1).
    for (let i = 0; i < 33; i++) await press('ArrowLeft', 'Shift');
    await press('ArrowLeft', 'Shift', 'Control');
    if (shiftX) await press('ArrowRight', 'Control');
    await press('Enter');
    const ready = await editor();
    await press('Enter');
    const s = await savedFile('Saved');
    return { ...s, boxes: toXYWH(ready.boxes) };
  };
  const oA = await runOnePx('leak_oneA'), oB = await runOnePx('leak_oneB');
  report('coverLeak: 1px-wide box actually has width 1', oA.boxes[0]?.[2] === 1, oA.boxes);
  await fullCheck('edge case: 1px-wide cover box', oA.bytes, 'image/png', oB.bytes, 'image/png', oA.boxes);
  const omA = await runOnePx('leak_oneA', 1), omB = await runOnePx('leak_oneB', 1);
  const omPx = await comparePixels(omA.bytes, 'image/png', omB.bytes, 'image/png', omA.boxes);
  report('coverLeak: control 1px-wide box shifted by 1px is caught', omPx.diffPixels > 0 && sha(omA.bytes) !== sha(omB.bytes), omPx);

  // 3. Two boxes covering two separate differing regions.
  const twoBoxes = [[80, 60, 70, 50], [360, 220, 90, 70]];
  const [twoA, twoB] = await drawPair(W, H, 'image/png', twoBoxes);
  files['two-a.png'] = twoA; files['two-b.png'] = twoB;
  pages.leak_twoA = '<img id=t src="/two-a.png" width=300 height=200>';
  pages.leak_twoB = '<img id=t src="/two-b.png" width=300 height=200>';
  const twA = await coverAndSave('leak_twoA', [[70, 50, 160, 120], [350, 210, 460, 300]]);
  const twB = await coverAndSave('leak_twoB', [[70, 50, 160, 120], [350, 210, 460, 300]]);
  report('coverLeak: two boxes placed', twA.boxes.length === 2 && twB.boxes.length === 2, [twA.boxes, twB.boxes]);
  await fullCheck('edge case: two cover boxes', twA.bytes, 'image/png', twB.bytes, 'image/png', twA.boxes);

  // 4. Cover plus crop (crop cuts straight through the cover box and original secret region).
  const runCoverCrop = async key => {
    const e = await openCover(key);
    await dragPx(e, W, H, ...coverDraw);
    await clickBtn('Cover details'); // leave cover mode to adjust crop
    // Drag the top-left (nw) handle to (150, 100), inside both coverDraw [110..310, 70..210] and mainBox [120..300, 80..200].
    await page.mouse.move(e.x, e.y);
    await page.mouse.down();
    await page.mouse.move(e.x + e.w * (150 / W), e.y + e.h * (100 / H), { steps: 1 });
    await page.mouse.up();
    const ready = await editor();
    const [cw, ch] = ready.size.match(/\d+/g).map(Number);
    const cropX = W - cw, cropY = H - ch;
    await press('Enter');
    const s = await savedFile('Saved');
    const shifted = toXYWH(ready.boxes).map(([bx, by, bw, bh]) => [bx - cropX, by - cropY, bw, bh]);
    return { ...s, size: ready.size, cw, ch, cropX, cropY, boxes: shifted };
  };
  const ccA = await runCoverCrop('leak_pngA'), ccB = await runCoverCrop('leak_pngB');
  report('coverLeak: cover plus crop cuts through the cover box',
    ccA.cw < W && ccA.ch < H && ccA.cropX > coverDraw[0] && ccA.cropX < coverDraw[2] && ccA.cropY > coverDraw[1] && ccA.cropY < coverDraw[3],
    [ccA.size, ccA.cropX, ccA.cropY]);
  await fullCheck('edge case: cover plus crop', ccA.bytes, 'image/png', ccB.bytes, 'image/png', ccA.boxes);

  // 5. Scaled preview (real 1600x1000 picture > 1200px preview cap, no mocking).
  const bigW = 1600, bigH = 1000;
  const bigSecret = [400, 260, 320, 200];
  const [bigA, bigB] = await drawPair(bigW, bigH, 'image/png', [bigSecret]);
  files['big-a.png'] = injectPngMeta(bigA, { text: markersA[0], trail: Buffer.from(markersA[3]) });
  files['big-b.png'] = injectPngMeta(bigB, { text: markersB[0], trail: Buffer.from(markersB[3]) });
  pages.leak_bigA = '<img id=t src="/big-a.png" width=320 height=200>';
  pages.leak_bigB = '<img id=t src="/big-b.png" width=320 height=200>';
  const bgA = await coverAndSave('leak_bigA', [[380, 240, 740, 480]], { imgW: bigW, imgH: bigH });
  const bgB = await coverAndSave('leak_bigB', [[380, 240, 740, 480]], { imgW: bigW, imgH: bigH });
  const bgInfo = await fullCheck('edge case: scaled preview (1600x1000 picture)', bgA.bytes, 'image/png', bgB.bytes, 'image/png', bgA.boxes);
  report('coverLeak: scaled preview preserves full 1600x1000 output', bgInfo.px.w === 1600 && bgInfo.px.h === 1000, bgInfo.px);

  // 6. Transparent PNG (must become fully opaque black inside the cover box).
  const [trA, trB] = await drawPair(W, H, 'image/png', [mainBox], { transparent: true });
  files['tr-a.png'] = injectPngMeta(trA, { text: markersA[0], trail: Buffer.from(markersA[3]) });
  files['tr-b.png'] = injectPngMeta(trB, { text: markersB[0], trail: Buffer.from(markersB[3]) });
  pages.leak_trA = '<img id=t src="/tr-a.png" width=300 height=200>';
  pages.leak_trB = '<img id=t src="/tr-b.png" width=300 height=200>';
  const tsA = await coverAndSave('leak_trA', [coverDraw]);
  const tsB = await coverAndSave('leak_trB', [coverDraw]);
  const trCheck = await fullCheck('edge case: transparent PNG (box is opaque black)', tsA.bytes, 'image/png', tsB.bytes, 'image/png', tsA.boxes);
  report('coverLeak: transparent PNG box has alpha=255 and rgb=0', trCheck.px.nonBlackInBox === 0 && trCheck.px.nonOpaqueInBox === 0, trCheck.px);

  // 7. Device scaling 125% and 200% (both direct cover-image and screenshot Crop+Cover).
  for (const dpr of [1.25, 2]) {
    await page.setViewport({ width: 1000, height: 800, deviceScaleFactor: dpr });
    const dA = await coverAndSave('leak_pngA', [coverDraw]);
    const dB = await coverAndSave('leak_pngB', [coverDraw]);
    await fullCheck(`edge case: cover-image at ${dpr * 100}% device scaling`, dA.bytes, 'image/png', dB.bytes, 'image/png', dA.boxes);

    const dsRun = async key => {
      const e = await openShotCrop(key);
      await clickBtn('Cover details');
      // Capture actual editor dimensions (may be scaled by dpr).
      const dims = await editor();
      const [ew, eh] = dims.size.match(/\d+/g).map(Number);
      // Cover the whole middle-left area where shotSecret [64..160, 48..112] sits (scaled proportionally to 300x200).
      await dragPx(e, 300, 200, 56, 40, 168, 120);
      const ready = await editor();
      await press('Enter');
      const s = await savedFile('Screenshot saved');
      return { ...s, ew, eh, boxes: toXYWH(ready.boxes) };
    };
    const dsA = await dsRun('leak_shotA'), dsB = await dsRun('leak_shotB');
    await fullCheck(`edge case: screenshot Crop+Cover at ${dpr * 100}% device scaling (${dsA.ew}x${dsA.eh})`,
      dsA.bytes, 'image/png', dsB.bytes, 'image/png', dsA.boxes);
  }
  await page.setViewport({ width: 1000, height: 800, deviceScaleFactor: 1 });
}

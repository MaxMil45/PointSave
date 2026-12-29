// Unit tests for perceptual fingerprinting and saved-picture duplicate alerts.
// Usage: node test/fingerprint.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const readExt = name => fs.readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');
const fp = new Function(readExt('fingerprint.js') + `; return {
  FP_MAX_STORED, fingerprintFromRgba, compareFingerprints, isSameFingerprint,
  formatSavedDate, formatDuplicateNotice, addSavedPicture, removeSavedPictureById
};`)();

// Deterministic synthetic RGBA scene generator (pure JS, no external dependencies).
function makeScene(seed, w = 160, h = 120, { shiftX = 0, shiftY = 0, mirrorX = false, mirrorY = false, recolour = null, badge = null, barTop = 0 } = {}) {
  const rgba = new Uint8Array(w * h * 4);
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const shapes = Array.from({ length: 18 }, () => ({
    x: rnd() * w, y: rnd() * h, rx: 10 + rnd() * 35, ry: 10 + rnd() * 30,
    r: Math.floor(rnd() * 255), g: Math.floor(rnd() * 255), b: Math.floor(rnd() * 255)
  }));
  const skyR = Math.floor(rnd() * 140) + 60, skyG = Math.floor(rnd() * 140) + 60, skyB = Math.floor(rnd() * 140) + 80;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = (mirrorX ? w - 1 - x : x) + shiftX;
      const sy = (mirrorY ? h - 1 - y : y) + shiftY;
      let r = Math.max(0, Math.min(255, skyR + (sy / h) * 60 - (sx / w) * 20));
      let g = Math.max(0, Math.min(255, skyG + (sy / h) * 40));
      let b = Math.max(0, Math.min(255, skyB - (sy / h) * 50));
      if (sy > h * 0.55 + Math.sin(sx * 0.05 + seed) * 14) { r = 40 + (seed % 70); g = 90 + (seed % 60); b = 55; }
      for (const sh of shapes) {
        const dx = (sx - sh.x) / sh.rx, dy = (sy - sh.y) / sh.ry;
        if (dx * dx + dy * dy <= 1) { r = sh.r; g = sh.g; b = sh.b; }
      }
      if (badge !== null) {
        // Shared rounded-frame template with different centre glyph
        const inFrame = x >= 12 && x < w - 12 && y >= 12 && y < h - 12;
        r = inFrame ? 45 : 245; g = inFrame ? 115 : 245; b = inFrame ? 215 : 248;
        const cx = x - w / 2, cy = y - h / 2;
        const hit = badge === 0 ? (Math.abs(cx) < 10 && Math.abs(cy) < 28) || (Math.abs(cy) < 10 && Math.abs(cx) < 28)
          : (Math.hypot(cx, cy) < 26 && Math.hypot(cx, cy) > 13);
        if (hit) { r = 255; g = 255; b = 255; }
      }
      if (barTop && y >= 6 && y < 22) {
        // Simulated caption blocks at top
        const cell = Math.floor((x + barTop * 19) / 14) % 3;
        if (cell === 0 && x > 14 && x < w - 14) { r = 255; g = 255; b = 255; }
        else if (cell === 1 && x > 14 && x < w - 14) { r = 10; g = 10; b = 10; }
      }
      if (recolour === 'gray') { const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b); r = g = b = lum; }
      else if (recolour === 'swap') { [r, b] = [b, r]; }
      else if (recolour === 'tint') { r = Math.min(255, r * 1.2 + 25); g *= 0.85; b *= 0.55; }
      const p = (y * w + x) * 4;
      rgba[p] = r; rgba[p + 1] = g; rgba[p + 2] = b; rgba[p + 3] = 255;
    }
  }
  return rgba;
}

function resizeRgba(src, sw, sh, dw, dh) {
  const out = new Uint8Array(dw * dh * 4);
  const sx = sw / dw, sy = sh / dh;
  for (let dy = 0; dy < dh; dy++) {
    const y0 = dy * sy, y1 = (dy + 1) * sy;
    const iy0 = Math.floor(y0), iy1 = Math.min(sh - 1, Math.floor(y1 - 1e-9));
    for (let dx = 0; dx < dw; dx++) {
      const x0 = dx * sx, x1 = (dx + 1) * sx;
      const ix0 = Math.floor(x0), ix1 = Math.min(sw - 1, Math.floor(x1 - 1e-9));
      let r = 0, g = 0, b = 0, a = 0, area = 0;
      for (let iy = iy0; iy <= iy1; iy++) {
        const wy = Math.min(iy + 1, y1) - Math.max(iy, y0);
        for (let ix = ix0; ix <= ix1; ix++) {
          const w = (Math.min(ix + 1, x1) - Math.max(ix, x0)) * wy;
          const p = (iy * sw + ix) * 4;
          r += src[p] * w; g += src[p + 1] * w; b += src[p + 2] * w; a += src[p + 3] * w; area += w;
        }
      }
      const o = (dy * dw + dx) * 4;
      out[o] = Math.round(r / area); out[o + 1] = Math.round(g / area);
      out[o + 2] = Math.round(b / area); out[o + 3] = Math.round(a / area);
    }
  }
  return out;
}

test('matches resized and mildly recompressed copies of the same picture', () => {
  const base = makeScene(42, 200, 150);
  const fBase = fp.fingerprintFromRgba(base, 200, 150);
  assert.ok(fBase);
  for (const [dw, dh] of [[50, 38], [100, 75], [300, 225], [400, 300]]) {
    const scaled = resizeRgba(base, 200, 150, dw, dh);
    const fScaled = fp.fingerprintFromRgba(scaled, dw, dh);
    assert.ok(fScaled, `${dw}x${dh} should fingerprint`);
    assert.ok(fp.isSameFingerprint(fBase, fScaled), `${dw}x${dh} should match`);
  }
  // Mild lossy-like pixel jitter (+/- 6)
  const noisy = Uint8Array.from(base, (v, i) => i % 4 === 3 ? v : Math.max(0, Math.min(255, v + ((i * 17) % 13) - 6)));
  assert.ok(fp.isSameFingerprint(fBase, fp.fingerprintFromRgba(noisy, 200, 150)));
});

test('makes no claim for flat, near-blank, smooth gradient, transparent or tiny pictures', () => {
  const solid = new Uint8Array(120 * 80 * 4).fill(255);
  assert.equal(fp.fingerprintFromRgba(solid, 120, 80), null);

  const clear = new Uint8Array(120 * 80 * 4);
  assert.equal(fp.fingerprintFromRgba(clear, 120, 80), null);

  const grad = new Uint8Array(120 * 80 * 4);
  for (let y = 0; y < 80; y++) for (let x = 0; x < 120; x++) {
    const p = (y * 120 + x) * 4, v = 30 + Math.round((y / 79) * 180);
    grad[p] = grad[p + 1] = grad[p + 2] = v; grad[p + 3] = 255;
  }
  assert.equal(fp.fingerprintFromRgba(grad, 120, 80), null);

  const tiny = makeScene(7, 24, 24);
  assert.equal(fp.fingerprintFromRgba(tiny, 24, 24), null);
  assert.equal(fp.fingerprintFromRgba(makeScene(7, 36, 36), 36, 36), null); // area 1296 < 1600
});

test('rejects hard near-misses: mirrored, recoloured, shifted scene, template icons and different captions', () => {
  const base = fp.fingerprintFromRgba(makeScene(101, 160, 120), 160, 120);
  assert.equal(fp.isSameFingerprint(base, fp.fingerprintFromRgba(makeScene(101, 160, 120, { mirrorX: true }), 160, 120)), false);
  assert.equal(fp.isSameFingerprint(base, fp.fingerprintFromRgba(makeScene(101, 160, 120, { mirrorY: true }), 160, 120)), false);
  assert.equal(fp.isSameFingerprint(base, fp.fingerprintFromRgba(makeScene(101, 160, 120, { recolour: 'gray' }), 160, 120)), false);
  assert.equal(fp.isSameFingerprint(base, fp.fingerprintFromRgba(makeScene(101, 160, 120, { recolour: 'swap' }), 160, 120)), false);
  assert.equal(fp.isSameFingerprint(base, fp.fingerprintFromRgba(makeScene(101, 160, 120, { recolour: 'tint' }), 160, 120)), false);
  assert.equal(fp.isSameFingerprint(base, fp.fingerprintFromRgba(makeScene(101, 160, 120, { shiftX: 16, shiftY: 8 }), 160, 120)), false);
  assert.equal(fp.isSameFingerprint(base, fp.fingerprintFromRgba(makeScene(101, 160, 120), 160, 120, 200, 120)), false);

  const iconA = fp.fingerprintFromRgba(makeScene(1, 128, 128, { badge: 0 }), 128, 128);
  const iconB = fp.fingerprintFromRgba(makeScene(1, 128, 128, { badge: 1 }), 128, 128);
  assert.ok(iconA && iconB);
  assert.equal(fp.isSameFingerprint(iconA, iconB), false);

  const memeA = fp.fingerprintFromRgba(makeScene(55, 160, 120, { barTop: 1 }), 160, 120);
  const memeB = fp.fingerprintFromRgba(makeScene(55, 160, 120, { barTop: 2 }), 160, 120);
  assert.ok(memeA && memeB);
  assert.equal(fp.isSameFingerprint(memeA, memeB), false);
});

test('cap drops oldest entries and undo removal drops only the target id', () => {
  let list = [];
  for (let i = 1; i <= 5; i++) list = fp.addSavedPicture(list, { id: i, name: `p${i}.png`, at: i * 1000, fp: {} }, 3);
  assert.deepEqual(list.map(e => e.id), [3, 4, 5]);
  assert.deepEqual(fp.removeSavedPictureById(list, 4).map(e => e.id), [3, 5]);
});

// Loads background.js in an isolated VM with stubbed chrome.* APIs to test store() and undo() end-to-end.
function loadBackground({ fpForUrl, downloadState = () => 'complete', rejected = new Set(), blocked = [] } = {}) {
  const storage = {};
  const downloads = new Map();
  let nextDl = 1;
  const toasts = [], listeners = [], menu = [], clicks = [], changes = [], installs = [];
  const chrome = {
    runtime: {
      id: 'ext-id',
      lastError: null,
      getURL: f => `chrome-extension://ext-id/${f}`,
      onInstalled: { addListener: fn => installs.push(fn) },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: fn => listeners.push(fn) },
      sendMessage: async m => m.to === 'offscreen' && m.op === 'fingerprint' ? fpForUrl(m.url) : null
    },
    contextMenus: { removeAll: async () => { menu.length = 0; }, create(item, done) { menu.push({ ...item }); setTimeout(done, 1); }, onClicked: { addListener: fn => clicks.push(fn) } },
    commands: { onCommand: { addListener() {} } },
    declarativeNetRequest: { getSessionRules: async () => [], updateSessionRules: async () => {} },
    offscreen: { hasDocument: async () => true, createDocument: async () => {} },
    action: { setBadgeText: async () => {}, setTitle: async () => {} },
    tabs: { get: async id => ({ id, incognito: id === 99 }), query: async () => [] },
    scripting: {
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async () => {},
      unregisterContentScripts: async () => {},
      executeScript: async ({ args }) => {
        if (args?.[0] === 'toast') toasts.push(args[1][0]);
        return [{ result: true }];
      }
    },
    storage: {
      onChanged: { addListener: fn => changes.push(fn) },
      local: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: storage[keys] };
          if (Array.isArray(keys)) return Object.fromEntries(keys.filter(k => k in storage).map(k => [k, structuredClone(storage[k])]));
          const out = {};
          for (const [k, def] of Object.entries(keys)) out[k] = k in storage ? structuredClone(storage[k]) : structuredClone(def);
          return out;
        },
        set: async obj => { Object.assign(storage, structuredClone(obj)); },
        remove: async k => { delete storage[k]; }
      }
    },
    downloads: {
      download: async ({ filename, url }) => {
        const state = downloadState();
        if (state === 'USER_CANCELED') throw new Error('USER_CANCELED');
        const id = nextDl++;
        if (rejected.has(filename)) throw new Error('Invalid filename');
        const stopped = blocked.some(b => filename.startsWith(b + '/'));
        downloads.set(id, { id, url, filename: `C:\\Downloads\\${filename.replaceAll('/', '\\')}`, state: stopped ? 'interrupted' : state, error: stopped ? 'FILE_FAILED' : undefined, fileSize: 1234, exists: true, byExtensionId: 'ext-id', endTime: new Date().toISOString() });
        return id;
      },
      search: async ({ id }) => downloads.has(id) ? [{ ...downloads.get(id) }] : [],
      removeFile: async id => { const d = downloads.get(id); if (d) d.exists = false; },
      erase: async ({ id }) => { downloads.delete(id); }
    }
  };
  const ctx = vm.createContext({
    chrome, console, crypto, setTimeout: (fn, ms) => { const timer = setTimeout(fn, ms); return ms >= 1000 ? timer.unref() : timer; }, clearTimeout, URL, TextEncoder, location: { origin: 'chrome-extension://ext-id' },
    importScripts: (...files) => { for (const f of files) vm.runInContext(readExt(f), ctx); }
  });
  vm.runInContext(readExt('background.js'), ctx);
  return { ctx, storage, downloads, toasts, listeners, menu, clicks, changes, installs };
}

test('right-click labels follow the chosen format', () => {
  const { ctx } = loadBackground();
  assert.deepEqual([undefined, 'png', 'original', 'jpg', 'webp'].map(ctx.menuTitle),
    ['Save image as PNG', 'Save image as PNG', 'Save original image', 'Save image as JPG', 'Save image as WebP']);
});

test('crop actions require a current token and document and intersect the picture bounds', async () => {
  const { ctx, storage, listeners } = loadBackground();
  storage.agreed = true;
  const tab = { id: 1, incognito: false }, file = { screenshot: true, w: 300, h: 200 };
  const offers = vm.runInContext('offers', ctx);
  const calls = [];
  ctx.offscreen = async m => { calls.push(m); return m.op === 'preview' ? 'preview' : null; };
  await ctx.toast(tab.id, { actions: [{ crop: file, label: 'Crop' }] });
  const send = (token, op, documentId = 'doc', frameId = 0) => new Promise(resolve => {
    const m = { to: 'background', index: 0, token, op, rect: { x: -12, y: 3, w: 90, h: 2000 } };
    if (!listeners.some(fn => fn(m, { tab, id: 'ext-id', frameId, documentId }, resolve))) resolve(null);
  });
  const token = offers.get(tab.id)[0].token;
  assert.equal(await send('wrong', 'openCrop'), null);
  assert.equal(await send(token, 'openCrop', 'doc', 1), null);
  const first = await send(token, 'openCrop');
  assert.ok(first.token);
  assert.equal(await send(token, 'openCrop'), null);
  const actions = offers.get(tab.id);
  const save = documentId => send(first.token, 'saveCrop', documentId);
  await save('another');
  assert.equal(calls.length, 1);
  actions[0].until = Date.now() - 1;
  await save('doc');
  assert.equal(calls.length, 1);
  actions[0].until = Date.now() + 10000;
  await Promise.all([save('doc'), save('doc')]);
  assert.equal(calls.length, 2);
  assert.deepEqual({ ...calls[1].rect }, { x: 0, y: 3, w: 78, h: 197 });
  for (const x of [Infinity, NaN, '1', 0.2, 300]) assert.equal(ctx.cropRect(file, { x, y: 0, w: 1, h: 1 }), null);
});

test('website folders use a safe hostname only and never apply in private tabs', async () => {
  const fingerprint = fp.fingerprintFromRgba(makeScene(12), 160, 120);
  const { ctx, storage, downloads } = loadBackground({ fpForUrl: () => fingerprint });
  for (const [page, folder] of [
    ['https://example.COM.:8443/path?q=1', 'example.com'], ['https://[2001:db8::1]/', '2001_db8__1'],
    ['https://con.example', '_con.example'], ['https://LPT1./', '_lpt1'], ['https://abc*def.test/', 'abc_def.test'],
    ['https://bücher.example/', 'xn--bcher-kva.example'], ['https://' + 'a'.repeat(63) + '.test', 'a'.repeat(63)],
    ['file:///C:/picture.png', ''], ['data:,x', ''], ['invalid', ''], [undefined, '']
  ]) assert.equal(ctx.siteFolder(page), folder, page);

  const file = { url: 'blob:1', name: 'fox.png', bytes: 1234, w: 160, h: 120 };
  const first = await ctx.store(1, file, false, { site: 'one.example' });
  const second = await ctx.store(2, file, false, { site: 'two.example' });
  assert.ok(first.path.endsWith('one.example\\fox.png'));
  assert.ok(second.path.endsWith('two.example\\fox.png'));
  assert.equal(second.duplicate.name, 'fox.png');
  assert.equal(storage.savedPictures.length, 2);
  assert.ok(!JSON.stringify(storage.savedPictures).includes('.example'));
  await ctx.undo(2, storage.savedPictures[1].id, false);
  assert.equal(downloads.size, 1);
  assert.equal(storage.savedPictures.length, 1);
  const privateSave = await ctx.store(99, file, true, { site: 'private.example' });
  assert.ok(privateSave.path.endsWith('Saved Images\\fox.png'));
  assert.equal(storage.savedPictures.length, 1);
});

test('store() notifies on repeat, skips gone files, respects incognito, off switch, Undo and silent errors', async () => {
  const f1 = fp.fingerprintFromRgba(makeScene(12, 160, 120), 160, 120);
  const f1Small = fp.fingerprintFromRgba(resizeRgba(makeScene(12, 160, 120), 160, 120, 80, 60), 80, 60);
  const map = new Map([['blob:1', f1], ['blob:2', f1Small]]);
  let failDownload = false;
  const { ctx, storage, downloads, toasts } = loadBackground({
    fpForUrl: u => { if (u === 'blob:boom') throw new Error('decode failed'); return map.get(u) ?? null; },
    downloadState: () => failDownload ? 'USER_CANCELED' : 'complete'
  });

  // 1. Failed save records nothing.
  failDownload = true;
  await ctx.store(1, { url: 'blob:1', name: 'fox.png', bytes: 1234, w: 160, h: 120 }, false);
  assert.equal(storage.savedPictures, undefined);
  failDownload = false;

  // 2. First real save succeeds, shows no repeat note, stores only fp/name/at/id (no URL).
  await ctx.store(1, { url: 'blob:1', name: 'fox.png', bytes: 1234, w: 160, h: 120 }, false);
  assert.equal(toasts.at(-1).note, '');
  assert.equal(storage.savedPictures.length, 1);
  assert.deepEqual(Object.keys(storage.savedPictures[0]).sort(), ['at', 'fp', 'id', 'name']);

  // 3. Incognito tab neither shows a repeat note nor stores anything.
  await ctx.store(99, { url: 'blob:2', name: 'fox-copy.png', bytes: 1234, w: 80, h: 60 }, true);
  assert.equal(toasts.at(-1).note, '');
  assert.equal(storage.savedPictures.length, 1);

  assert.equal(downloads.get(1).url, 'blob:1#saved');
  assert.equal(downloads.get(2).url, 'blob:2');

  // 4. Repeat save in normal tab still saves and adds "You already have this one" with earlier name and date.
  const res = await ctx.store(1, { url: 'blob:2', name: 'fox-small.png', bytes: 1234, w: 80, h: 60 }, false);
  assert.ok(res.path.endsWith('fox-small.png'));
  assert.match(toasts.at(-1).note, /^Looks like you already have this one, saved on .+ as fox\.png$/);
  assert.equal(storage.savedPictures.length, 2);

  // 5. Undo removes the second entry; erasing download record #1 leaves existence unknown -> says only that it was saved, not that it is still there.
  const secondId = storage.savedPictures[1].id;
  await ctx.undo(1, secondId, false);
  assert.equal(storage.savedPictures.length, 1);
  downloads.delete(storage.savedPictures[0].id);
  await ctx.store(1, { url: 'blob:2', name: 'fox-again.png', bytes: 1234, w: 80, h: 60 }, false);
  assert.match(toasts.at(-1).note, /^Looks like one you saved on .+ as fox\.png$/);

  // 6. Earlier files known to be gone (exists: false) -> says nothing.
  for (const e of storage.savedPictures) downloads.set(e.id, { id: e.id, byExtensionId: 'ext-id', exists: false, state: 'complete' });
  await ctx.store(1, { url: 'blob:1', name: 'fox-fresh.png', bytes: 1234, w: 160, h: 120 }, false);
  assert.equal(toasts.at(-1).note, '');

  // 7. Turning duplicates off stops both alerts and recording.
  storage.duplicates = false;
  const countBefore = storage.savedPictures.length;
  await ctx.store(1, { url: 'blob:1', name: 'fox-quiet.png', bytes: 1234, w: 160, h: 120 }, false);
  assert.equal(toasts.at(-1).note, '');
  assert.equal(storage.savedPictures.length, countBefore);
  storage.duplicates = true;

  // 8. Animated image makes no claim and is not recorded.
  await ctx.store(1, { url: 'blob:1', name: 'anim.gif', bytes: 1234, w: 160, h: 120, animated: true }, false);
  assert.equal(toasts.at(-1).note, '');
  assert.equal(storage.savedPictures.length, countBefore);

  // 9. Offscreen fingerprint failure fails silently to a normal save.
  const silent = await ctx.store(1, { url: 'blob:boom', name: 'safe.png', bytes: 1234, w: 160, h: 120 }, false);
  assert.ok(silent.path.endsWith('safe.png'));
  assert.equal(toasts.at(-1).title, 'Saved');
  assert.equal(toasts.at(-1).note, '');
});

const parts = { site: 'example.com', title: 'Secret page title', name: 'IMG_2041', description: 'A fox' };
const picture = () => ({ url: 'blob:1', name: 'A fox.png', bytes: 1234, w: 160, h: 120, parts });
const savedAs = r => r.path.split('\\').pop();

test('a name pattern is off by default and leaves the usual names alone', async () => {
  const fingerprint = fp.fingerprintFromRgba(makeScene(12), 160, 120);
  const { ctx, storage } = loadBackground({ fpForUrl: () => fingerprint });
  storage.namePattern = '{title} {counter}';
  assert.equal(savedAs(await ctx.store(1, picture(), false)), 'A fox.png');
  assert.equal(storage.nameCounter, undefined);
  assert.equal(storage.savedPictures[0].name, 'A fox.png');
});

test('a name pattern numbers saves and keeps site, title and original name out of the repeat list', async () => {
  const fingerprint = fp.fingerprintFromRgba(makeScene(12), 160, 120);
  const { ctx, storage, toasts } = loadBackground({ fpForUrl: () => fingerprint });
  Object.assign(storage, { naming: true, namePattern: '{title} {site} {name} {counter}' });
  const both = await Promise.all([ctx.store(1, picture(), false), ctx.store(2, picture(), false)]);
  assert.deepEqual(both.map(savedAs).sort(), ['Secret page title example.com IMG_2041 001.png', 'Secret page title example.com IMG_2041 002.png']);
  assert.equal(storage.nameCounter, 2);
  const third = await ctx.store(1, picture(), false);
  assert.equal(third.duplicate.name, '');
  assert.match(toasts.at(-1).note, /^Looks like you already have this one, saved on \d+ \w+ \d{4}$/);
  assert.doesNotMatch(JSON.stringify(storage.savedPictures), /Secret|example|IMG_2041/);
  // A pattern with none of those keeps the name, as before.
  storage.namePattern = 'fox {counter}';
  await ctx.store(1, picture(), false);
  assert.equal(storage.savedPictures.at(-1).name, 'fox 004.png');
  // A screenshot says so.
  assert.equal(savedAs(await ctx.store(1, { ...picture(), screenshot: true }, false)), 'Screenshot fox 005.png');
});

test('a private window uses the usual name and stores nothing', async () => {
  const { ctx, storage } = loadBackground({ fpForUrl: () => null });
  Object.assign(storage, { naming: true, namePattern: '{title} {counter}' });
  const before = structuredClone(storage);
  assert.equal(savedAs(await ctx.store(99, picture(), true)), 'A fox.png');
  assert.deepEqual(storage, before);
});

test('an empty result or a name the browser refuses falls back to the usual name', async () => {
  const rejected = new Set(['Saved Images/refused.png']);
  const { ctx, storage } = loadBackground({ fpForUrl: () => null, rejected });
  Object.assign(storage, { naming: true, namePattern: '({counter}) {title}' });
  assert.equal(savedAs(await ctx.store(1, { ...picture(), parts: {} }, false)), '(001).png');
  storage.namePattern = '{title}';
  assert.equal(savedAs(await ctx.store(1, { ...picture(), parts: {} }, false)), 'A fox.png');
  storage.namePattern = 'refused';
  assert.equal(savedAs(await ctx.store(1, picture(), false)), 'A fox.png');
});

test('retries once with image.<ext> when Chrome refuses the default name', async () => {
  const rejected = new Set(['Saved Images/bad-alt.png', 'Saved Images/bad-photo.jpg']);
  const { ctx } = loadBackground({ fpForUrl: () => null, rejected });
  assert.equal(savedAs(await ctx.store(1, { ...picture(), name: 'bad-alt.png' }, false)), 'image.png');
  assert.equal(savedAs(await ctx.store(1, { ...picture(), name: 'bad-photo.jpg' }, false)), 'image.jpg');
});

test('blanks savedPictures name when the default name came from the page title', async () => {
  const fingerprint = fp.fingerprintFromRgba(makeScene(12), 160, 120);
  const { ctx, storage } = loadBackground({ fpForUrl: () => fingerprint });
  await ctx.store(1, { ...picture(), name: 'Secret page title.png', fromTitle: true }, false);
  assert.equal(storage.savedPictures[0].name, '');
  assert.doesNotMatch(JSON.stringify(storage.savedPictures), /Secret/);

  // Falling back from a refused pattern name to a title-based default name also blanks it.
  Object.assign(storage, { naming: true, namePattern: 'refused' });
  const rejected = new Set(['Saved Images/refused.png']);
  const second = loadBackground({ fpForUrl: () => fingerprint, rejected });
  Object.assign(second.storage, { naming: true, namePattern: 'refused' });
  await second.ctx.store(1, { ...picture(), name: 'Private title.png', fromTitle: true }, false);
  assert.equal(second.storage.savedPictures[0].name, '');
  assert.doesNotMatch(JSON.stringify(second.storage.savedPictures), /Private/);
});

test('cover dialog previews the name, cleans returned names, and stores no name in savedPictures', async () => {
  const fingerprint = fp.fingerprintFromRgba(makeScene(12), 160, 120);
  const { ctx, storage, downloads, listeners } = loadBackground({ fpForUrl: () => fingerprint });
  storage.agreed = true;
  Object.assign(storage, { naming: true, namePattern: '{title} {counter}', nameCounter: 4 });
  const tab = { id: 1, incognito: false };
  const file = { url: 'blob:1', name: 'Private alt.png', bytes: 1234, w: 300, h: 200, cover: true, parts };
  const offers = vm.runInContext('offers', ctx);
  ctx.offscreen = async m => {
    if (m.op === 'preview') return 'preview';
    if (m.op === 'crop') return { url: 'blob:chrome-extension://ext-id/2', name: m.file.name, bytes: 1234, w: 300, h: 200, parts };
    if (m.op === 'copy') return { png: 'data:image/png;base64,' };
    if (m.op === 'fingerprint') return fingerprint;
    return null;
  };
  const send = (token, extra, index = 0) => new Promise(resolve => {
    const m = { to: 'background', index, token, rect: { x: 0, y: 0, w: 100, h: 100 }, boxes: [{ x: 1, y: 1, w: 10, h: 10 }], ...extra };
    if (!listeners.some(fn => fn(m, { tab, id: 'ext-id', frameId: 0, documentId: 'doc' }, resolve))) resolve(null);
  });

  // Opening previews the next counter without incrementing it.
  await ctx.toast(tab.id, { actions: [{ crop: file, covering: true, label: 'Cover details', folder: { base: 'Saved Images', site: 'example.com' } }] });
  const opened = await send(offers.get(tab.id)[0].token, { op: 'openCrop' });
  assert.equal(opened.fileStem, 'Secret page title 005');
  assert.equal(opened.fileExt, '.png');
  assert.equal(storage.nameCounter, 4);

  // Returning a hostile name is cleaned to one .png component, skips the counter, keeps the folder, and blanks savedPictures.
  const saved = await send(opened.token, { op: 'saveCrop', name: '../../evil/clock$.exe', nameEdited: true });
  assert.equal(saved, true);
  assert.equal(downloads.get(1).filename, 'C:\\Downloads\\Saved Images\\example.com\\evil clock$.exe.png');
  assert.equal(storage.nameCounter, 4);
  assert.equal(storage.savedPictures[0].name, '');

  // Empty name falls back to Covered image.png.
  await ctx.toast(tab.id, { actions: [{ crop: file, covering: true, label: 'Cover details', folder: { base: 'Saved Images', site: 'example.com' } }] });
  const opened2 = await send(offers.get(tab.id)[0].token, { op: 'openCrop' });
  await send(opened2.token, { op: 'saveCrop', name: '   ', nameEdited: true });
  assert.equal(downloads.get(2).filename, 'C:\\Downloads\\Saved Images\\example.com\\Covered image.png');
  assert.equal(storage.savedPictures[1].name, '');

  // Unedited name keeps the pattern and increments the counter once, still storing no name in savedPictures.
  await ctx.toast(tab.id, { actions: [{ crop: file, covering: true, label: 'Cover details', folder: { base: 'Saved Images', site: 'example.com' } }] });
  const opened3 = await send(offers.get(tab.id)[0].token, { op: 'openCrop' });
  await send(opened3.token, { op: 'saveCrop', name: opened3.fileStem, nameEdited: false });
  assert.equal(downloads.get(3).filename, 'C:\\Downloads\\Saved Images\\example.com\\Secret page title 005.png');
  assert.equal(storage.nameCounter, 5);
  assert.equal(storage.savedPictures[2].name, '');

  // Copy then Save keeps the cleaned name and blanks savedPictures.
  await ctx.toast(tab.id, { actions: [{ crop: file, covering: true, label: 'Cover details', folder: { base: 'Saved Images', site: 'example.com' } }] });
  const opened4 = await send(offers.get(tab.id)[0].token, { op: 'openCrop' });
  const copied = await send(opened4.token, { op: 'copyCrop', name: 'clock$', nameEdited: true });
  assert.ok(copied.done);
  await send(copied.done, { copied: true }, 1);
  await send(offers.get(tab.id)[0].token, {});
  assert.equal(downloads.get(4).filename, 'C:\\Downloads\\Saved Images\\example.com\\_clock$.png');
  assert.equal(storage.savedPictures[3].name, '');

  // Screenshot crop with cover boxes also blanks savedPictures.
  const shotFile = { url: 'blob:1', name: 'Screenshot Test.png', bytes: 1234, w: 300, h: 200, screenshot: true, parts };
  storage.naming = false;
  await ctx.toast(tab.id, { actions: [{ crop: shotFile, covering: false, label: 'Crop', folder: { base: 'Saved Images', site: '' } }] });
  const opened5 = await send(offers.get(tab.id)[0].token, { op: 'openCrop' });
  assert.equal(opened5.fileStem, 'Screenshot Test');
  await send(opened5.token, { op: 'saveCrop', name: 'Screenshot Test', nameEdited: false });
  assert.equal(downloads.get(5).filename, 'C:\\Downloads\\Saved Images\\Screenshot Test.png');
  assert.equal(storage.savedPictures[4].name, '');
});

const inDownloads = r => r.path.replace('C:\\Downloads\\', '');

test('a chosen folder holds the save, with the website folder inside it', async () => {
  const { ctx, toasts } = loadBackground({ fpForUrl: () => null });
  assert.equal(inDownloads(await ctx.store(1, picture(), false)), 'Saved Images\\A fox.png');
  assert.equal(toasts.at(-1).title, 'Saved');
  assert.equal(inDownloads(await ctx.store(1, picture(), false, { base: 'Trips' })), 'Trips\\A fox.png');
  assert.equal(toasts.at(-1).title, 'Saved to Trips');
  assert.equal(inDownloads(await ctx.store(1, { ...picture(), screenshot: true }, false, { base: 'Trips', site: 'example.com' })), 'Trips\\example.com\\A fox.png');
  assert.equal(toasts.at(-1).title, 'Screenshot saved to Trips');
  // A private window keeps the folder the person chose, but never the website.
  assert.equal(inDownloads(await ctx.store(99, picture(), true, { base: 'Trips', site: 'example.com' })), 'Trips\\A fox.png');
});

test('a folder that cannot be used never costs the picture', async () => {
  for (const base of ['', '..', '../up', 'C:', 'nul', 'Trips.', 'a/b', 7, null]) {
    const { ctx, toasts } = loadBackground({ fpForUrl: () => null });
    assert.equal(inDownloads(await ctx.store(1, picture(), false, { base, site: 'example.com' })), 'Saved Images\\example.com\\A fox.png');
    assert.equal(toasts.at(-1).title, 'Saved');
    assert.match(toasts.at(-1).note, /folder.*Saved Images/);
  }
  // The browser refuses every name in it.
  const refuses = loadBackground({ fpForUrl: () => null, rejected: new Set(['Trips/fox 001.png', 'Trips/A fox.png', 'Trips/image.png']) });
  Object.assign(refuses.storage, { naming: true, namePattern: 'fox {counter}' });
  assert.equal(inDownloads(await refuses.ctx.store(1, picture(), false, { base: 'Trips' })), 'Saved Images\\fox 001.png');
  assert.match(refuses.toasts.at(-1).note, /Trips.*Saved Images/);
  // The disk refuses it, for example because a file has that name.
  const blocked = loadBackground({ fpForUrl: () => null, blocked: ['Trips'] });
  assert.equal(inDownloads(await blocked.ctx.store(1, picture(), false, { base: 'Trips' })), 'Saved Images\\A fox.png');
  assert.match(blocked.toasts.at(-1).note, /Trips.*Saved Images/);
  // Cancelling is a choice, so it isn't tried again.
  const cancelled = loadBackground({ fpForUrl: () => null, downloadState: () => 'USER_CANCELED' });
  assert.equal((await cancelled.ctx.store(1, picture(), false, { base: 'Trips' })).status, 'error');
  assert.equal(cancelled.downloads.size, 0);
  // Saved Images itself failing is still reported.
  const all = loadBackground({ fpForUrl: () => null, blocked: ['Trips', 'Saved Images'] });
  assert.equal((await all.ctx.store(1, picture(), false, { base: 'Trips' })).status, 'error');
  assert.equal(all.toasts.at(-1).tone, 'bad');
});

test('the repeat check works across folders and keeps no folder name', async () => {
  const fingerprint = fp.fingerprintFromRgba(makeScene(12), 160, 120);
  const { ctx, storage } = loadBackground({ fpForUrl: () => fingerprint });
  await ctx.store(1, picture(), false);
  const again = await ctx.store(1, picture(), false, { base: 'Trips' });
  assert.equal(again.duplicate.name, 'A fox.png');
  assert.doesNotMatch(JSON.stringify(storage.savedPictures), /Trips/);
});

test('the right-click menu has Copy and Cover details, and gains folders only for people who add some', async () => {
  const { ctx, storage, menu, clicks, changes, installs } = loadBackground();
  ctx.onInstalled = async () => {};
  await installs[0]({ reason: 'update' });
  assert.deepEqual(menu.map(m => m.id), ['save', 'copy', 'cover']);
  assert.deepEqual(menu.map(m => m.title), ['Save image as PNG', 'Copy image as PNG', 'Cover details']);
  assert.deepEqual(Object.keys(storage), []);
  const change = async values => {
    Object.assign(storage, values);
    for (const fn of changes) fn(Object.fromEntries(Object.entries(values).map(([k, newValue]) => [k, { newValue }])), 'local');
  };
  // Two changes at once must not mix two menus.
  change({ saveFolders: ['Trips'] }); change({ saveFolders: ['Trips', 'Rock & Roll', '../up'] }); change({ format: 'jpg' });
  await vm.runInContext('menuQueue', ctx);
  assert.deepEqual(menu.map(m => m.id), ['save', 'copy', 'cover', 'folders', 'to:Saved Images', 'to:Trips', 'to:Rock & Roll']);
  assert.deepEqual(menu.filter(m => m.type !== 'separator').map(m => m.title),
    ['Save image as JPG', 'Copy image as PNG', 'Cover details', 'Save to Saved Images', 'Save to Trips', 'Save to Rock && Roll']);
  const calls = [];
  ctx.saveFromTab = (...args) => calls.push(args);
  const tab = { id: 1 };
  clicks[0]({ menuItemId: 'to:Rock & Roll' }, tab);
  clicks[0]({ menuItemId: 'save' }, tab);
  clicks[0]({ menuItemId: 'copy' }, tab);
  clicks[0]({ menuItemId: 'cover' }, tab);
  assert.deepEqual(calls.map(c => c.slice(1)), [
    [true, false, false, 'Rock & Roll'],
    [true, false, false, undefined],
    [true, true, false, undefined],
    [true, false, true, undefined]
  ]);
});

test('a pick at saving time is remembered, except from a private window', async () => {
  const { ctx, storage } = loadBackground();
  const own = { saveFolders: ['Trips', 'Work'] };
  Object.assign(storage, own);
  assert.equal(await ctx.pickFolder(undefined, false), 'Saved Images');
  assert.equal(storage.saveFolder, undefined);
  assert.equal(await ctx.pickFolder('Trips', false), 'Trips');
  assert.equal(await ctx.pickFolder(undefined, false), 'Trips');
  assert.equal(await ctx.pickFolder('Work', true), 'Work');
  assert.equal(await ctx.pickFolder(undefined, true), 'Trips');
  // A stored name that can't be used is reported once, then dropped.
  storage.saveFolder = '../up';
  assert.equal(await ctx.pickFolder(undefined, false), '');
  assert.equal(await ctx.pickFolder(undefined, false), 'Saved Images');
});

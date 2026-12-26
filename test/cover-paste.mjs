// Unmocked real OS clipboard paste leak test for Cover details in Chrome and Edge.
// Launches disposable headed browser profiles (never touching real profiles or Downloads),
// copies covered and uncovered synthetic pairs via the real clipboard, pastes via real Ctrl+V
// into a local paste target page, and inspects the pasted PNG pixels, bytes, chunks, and secrets.
// Usage: node cover-paste.mjs [chrome|edge|all]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import puppeteer from 'puppeteer-core';
import { agree } from './firstrun.test.mjs';
import {
  buildExif, injectPngMeta, injectJpegMeta,
  GIF_PALETTE, makeGifFrames, buildAnimatedGif, buildAnimatedWebp, buildApng, buildAvifPair,
  inspectFile, findSecrets, hasMetaLeak
} from './cover-leak.mjs';

const BROWSERS = {
  chrome: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  edge: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
};
const ext = path.resolve(import.meta.dirname, '../extension');
const wait = ms => new Promise(r => setTimeout(r, ms));
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const dataUrlToBuf = url => Buffer.from(url.split(',')[1], 'base64');

const PASTE_HTML = `<!doctype html>
<title>PointSave real paste target</title>
<style>body{margin:20px;font:14px sans-serif}#target{width:420px;height:180px;border:2px solid #2563eb;padding:10px}</style>
<div id="target" contenteditable="true" tabindex="0">Focus and press Ctrl+V</div>
<script>
  window.__lastPaste = null;
  const readBlob = blob => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = no;
    r.readAsDataURL(blob);
  });
  document.addEventListener('paste', async e => {
    const items = [...(e.clipboardData?.items || [])];
    const types = items.map(it => it.kind + ':' + it.type);
    const img = items.find(it => it.kind === 'file' && it.type.startsWith('image/'));
    if (!img) { window.__lastPaste = { types, error: 'no image file in clipboardData.items' }; return; }
    const file = img.getAsFile();
    if (!file) { window.__lastPaste = { types, error: 'getAsFile() returned null' }; return; }
    const dataUrl = await readBlob(file);
    window.__lastPaste = { types, mime: file.type, size: file.size, name: file.name, dataUrl };
  });
</script>`;

async function runBrowser(name, exe) {
  const files = {}, pages = {};
  const server = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x'), p = u.pathname.slice(1);
    const send = (type, body) => { s.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); s.end(body); };
    if (p === 'paste') return send('text/html', PASTE_HTML);
    if (p === 'page') return send('text/html', `<!doctype html><title>Cover paste test</title><style>body{margin:20px;background:#fff}</style>${pages[u.searchParams.get('c')] || ''}`);
    if (!files[p]) { s.writeHead(404); return s.end('not found'); }
    const extn = p.split('.').pop();
    send({ jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' }[extn] || 'application/octet-stream', files[p]);
  });
  await new Promise(r => server.listen(0, r));
  const A = `http://localhost:${server.address().port}`;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `imgsaver-paste-${name}-`));
  const dl = path.join(profile, 'dl'), dir = path.join(dl, 'Saved Images');
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(profile, 'Default/Preferences'), JSON.stringify({ download: { default_directory: dl, prompt_for_download: false } }));

  const browser = await puppeteer.launch({
    executablePath: exe,
    headless: false, // real desktop window so OS clipboard write + Ctrl+V paste are genuinely unmocked
    userDataDir: profile,
    pipe: true,
    enableExtensions: [ext],
    args: ['--no-first-run', '--window-size=1000,800'],
    defaultViewport: null,
    protocolTimeout: 30000
  });

  const results = [];
  const report = (category, label, pass, info) => {
    results.push({ category, label, pass });
    console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} [real-paste:${category}] ${label}${pass ? '' : `  ${JSON.stringify(info)}`}`);
  };

  try {
    const swTarget = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('background.js'), { timeout: 15000 });
    const sw = await swTarget.worker();
    await agree(browser);

    const page = await browser.newPage();
    await page.setViewport({ width: 1000, height: 800, deviceScaleFactor: 1 });
    const pastePage = await browser.newPage();
    await pastePage.setViewport({ width: 1000, height: 800, deviceScaleFactor: 1 });
    await pastePage.goto(`${A}/paste`, { waitUntil: 'load' });
    await page.goto(`${A}/paste`, { waitUntil: 'load' }); // localhost secure context for builders

    const markersA = ['PASTE_META_A_9182', 'PASTE_XMP_A_3341', 'PASTE_EXIF_A_7750', 'PASTE_TRAIL_A_4419'];
    const markersB = ['PASTE_META_B_2847', 'PASTE_XMP_B_6629', 'PASTE_EXIF_B_5501', 'PASTE_TRAIL_B_8830'];
    const allMarkers = [...markersA, ...markersB];

    const makeThumb = (r, g, b) => page.evaluate((r, g, b) => {
      const c = document.createElement('canvas'); c.width = 24; c.height = 16;
      const x = c.getContext('2d');
      x.fillStyle = `rgb(${r},${g},${b})`; x.fillRect(0, 0, 24, 16);
      x.fillStyle = '#fff'; x.fillRect(6, 4, 12, 8);
      return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    }, r, g, b).then(b => Buffer.from(b, 'base64'));

    const thumbA = await makeThumb(255, 0, 40), thumbB = await makeThumb(0, 255, 220);
    const exifA = buildExif(markersA[2], thumbA), exifB = buildExif(markersB[2], thumbB);
    const xmpA = `<x:xmpmeta>${markersA[0]} ${markersA[1]}</x:xmpmeta>`, xmpB = `<x:xmpmeta>${markersB[0]} ${markersB[1]}</x:xmpmeta>`;

    // Build static PNG and JPG pairs (600x400, secret [120, 80, 180, 120], coverDraw [110, 70, 310, 210]).
    const W = 600, H = 400;
    const staticSecret = [120, 80, 180, 120];
    const staticDraw = [110, 70, 310, 210];
    const drawStatic = (mime, variant) => page.evaluate((w, h, mime, box, variant) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, '#2a4a7a'); gr.addColorStop(0.5, '#d8c29d'); gr.addColorStop(1, '#3b6b52');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 28; i++) {
        g.fillStyle = `hsl(${(i * 47) % 360} 65% ${35 + (i % 4) * 12}%)`;
        g.beginPath(); g.arc((i * 137 + 41) % w, (i * 97 + 23) % h, Math.max(8, Math.round(Math.min(w, h) * (0.04 + (i % 5) * 0.02))), 0, Math.PI * 2); g.fill();
      }
      const [bx, by, bw, bh] = box;
      g.fillStyle = variant === 'A' ? 'rgba(255,0,40,1)' : 'rgba(0,255,220,1)';
      g.fillRect(bx, by, bw, bh);
      g.fillStyle = variant === 'A' ? 'rgba(255,255,0,1)' : 'rgba(40,0,255,1)';
      g.fillRect(bx + 2, by + 2, bw - 4, bh - 4);
      return c.toDataURL(mime, 0.92).split(',')[1];
    }, W, H, mime, staticSecret, variant).then(b => Buffer.from(b, 'base64'));

    files['p-a.png'] = injectPngMeta(await drawStatic('image/png', 'A'), { text: markersA[0], xmp: xmpA, exif: exifA, trail: Buffer.from(markersA[3]) });
    files['p-b.png'] = injectPngMeta(await drawStatic('image/png', 'B'), { text: markersB[0], xmp: xmpB, exif: exifB, trail: Buffer.from(markersB[3]) });
    files['p-a.jpg'] = injectJpegMeta(await drawStatic('image/jpeg', 'A'), { comment: markersA[0], xmp: xmpA, exif: exifA, trail: Buffer.from(markersA[3]) });
    files['p-b.jpg'] = injectJpegMeta(await drawStatic('image/jpeg', 'B'), { comment: markersB[0], xmp: xmpB, exif: exifB, trail: Buffer.from(markersB[3]) });

    // Build animated GIF, WebP, and APNG pairs (300x200, frame 0 differs in [60,40,90,60], frame 1 differs everywhere).
    const animW = 300, animH = 200;
    const animSecret = [60, 40, 90, 60];
    const animDraw = [54, 34, 156, 106];
    const drawAnimFrame = (mime, variant, frameIdx) => page.evaluate((w, h, mime, box, variant, frameIdx) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d');
      if (frameIdx === 1) {
        g.fillStyle = variant === 'A' ? '#ff00dd' : '#00ff44';
        g.fillRect(0, 0, w, h);
        g.fillStyle = variant === 'A' ? '#ffee00' : '#ff6600';
        for (let i = 0; i < w; i += 24) g.fillRect(i, 0, 12, h);
      } else {
        const gr = g.createLinearGradient(0, 0, w, h);
        gr.addColorStop(0, '#2a4a7a'); gr.addColorStop(0.5, '#d8c29d'); gr.addColorStop(1, '#3b6b52');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 20; i++) {
          g.fillStyle = `hsl(${(i * 47) % 360} 65% ${35 + (i % 4) * 12}%)`;
          g.beginPath(); g.arc((i * 73 + 20) % w, (i * 53 + 15) % h, 14 + (i % 4) * 5, 0, Math.PI * 2); g.fill();
        }
        const [bx, by, bw, bh] = box;
        g.fillStyle = variant === 'A' ? '#ff0028' : '#00ffdc';
        g.fillRect(bx, by, bw, bh);
        g.fillStyle = variant === 'A' ? '#ffff00' : '#2800ff';
        g.fillRect(bx + 6, by + 6, bw - 12, bh - 12);
      }
      return c.toDataURL(mime, 1).split(',')[1];
    }, animW, animH, mime, animSecret, variant, frameIdx).then(b => Buffer.from(b, 'base64'));

    files['p-a.gif'] = buildAnimatedGif(animW, animH, GIF_PALETTE, makeGifFrames(animW, animH, animSecret, 'A'), [300, 300],
      { comment: markersA[0], appMeta: xmpA, trail: Buffer.from(markersA[3]) });
    files['p-b.gif'] = buildAnimatedGif(animW, animH, GIF_PALETTE, makeGifFrames(animW, animH, animSecret, 'B'), [300, 300],
      { comment: markersB[0], appMeta: xmpB, trail: Buffer.from(markersB[3]) });
    files['p-a.webp'] = buildAnimatedWebp(animW, animH,
      [await drawAnimFrame('image/webp', 'A', 0), await drawAnimFrame('image/webp', 'A', 1)], [3000, 3000],
      { exif: exifA, xmp: xmpA, trail: Buffer.from(markersA[3]) });
    files['p-b.webp'] = buildAnimatedWebp(animW, animH,
      [await drawAnimFrame('image/webp', 'B', 0), await drawAnimFrame('image/webp', 'B', 1)], [3000, 3000],
      { exif: exifB, xmp: xmpB, trail: Buffer.from(markersB[3]) });
    files['p-apng-a.png'] = buildApng(
      [await drawAnimFrame('image/png', 'A', 0), await drawAnimFrame('image/png', 'A', 1)], [3000, 3000],
      { text: markersA[0], xmp: xmpA, exif: exifA, trail: Buffer.from(markersA[3]) });
    files['p-apng-b.png'] = buildApng(
      [await drawAnimFrame('image/png', 'B', 0), await drawAnimFrame('image/png', 'B', 1)], [3000, 3000],
      { text: markersB[0], xmp: xmpB, exif: exifB, trail: Buffer.from(markersB[3]) });

    // Build genuine tiled AVIF pair (600x400, secret tile [150..300, 100..200], coverDraw [140, 90, 310, 210]).
    const avifDraw = [140, 90, 310, 210];
    const avifPair = await buildAvifPair(page, {
      exifA, exifB, xmpA, xmpB,
      trailA: Buffer.from(`${markersA[0]} ${markersA[3]}`),
      trailB: Buffer.from(`${markersB[0]} ${markersB[3]}`)
    });
    if (avifPair) {
      files['p-a.avif'] = avifPair[0];
      files['p-b.avif'] = avifPair[1];
    }

    const pairs = [
      { key: 'png', label: 'static PNG', fileA: 'p-a.png', fileB: 'p-b.png', mime: 'image/png', w: W, h: H, draw: staticDraw, animated: false },
      { key: 'jpg', label: 'static JPG', fileA: 'p-a.jpg', fileB: 'p-b.jpg', mime: 'image/jpeg', w: W, h: H, draw: staticDraw, animated: false },
      { key: 'gif', label: 'animated GIF', fileA: 'p-a.gif', fileB: 'p-b.gif', mime: 'image/gif', w: animW, h: animH, draw: animDraw, animated: true },
      { key: 'awebp', label: 'animated WebP', fileA: 'p-a.webp', fileB: 'p-b.webp', mime: 'image/webp', w: animW, h: animH, draw: animDraw, animated: true },
      { key: 'apng', label: 'animated APNG', fileA: 'p-apng-a.png', fileB: 'p-apng-b.png', mime: 'image/png', w: animW, h: animH, draw: animDraw, animated: true },
      ...(avifPair ? [{ key: 'avif', label: 'AVIF', fileA: 'p-a.avif', fileB: 'p-b.avif', mime: 'image/avif', w: W, h: H, draw: avifDraw, animated: false }] : [])
    ];
    for (const pr of pairs) {
      pages[`${pr.key}A`] = `<img id=t src="/${pr.fileA}" width=300 height=200>`;
      pages[`${pr.key}B`] = `<img id=t src="/${pr.fileB}" width=300 height=200>`;
    }
    if (!avifPair) report('avif', 'AVIF WebCodecs encoder available', false, { browser: name });

    // Helpers to read closed shadow DOM UI (NEVER touching navigator.clipboard!).
    const inspectUi = () => sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return (await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => {
        const root = [...document.documentElement.children]
          .map(e => e instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(e))
          .find(r => r && r.querySelector('[role=status]'));
        if (!root) return {};
        const dialog = root.querySelector('dialog'), c = dialog?.querySelector('canvas');
        const middle = e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
        if (c) {
          const bounds = c.getBoundingClientRect();
          return {
            isEditor: true, x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height,
            text: root.textContent,
            buttons: Object.fromEntries([...dialog.querySelectorAll('button')].map(b => [b.textContent, middle(b)])),
            boxes: [...dialog.querySelectorAll('[aria-label^="Cover box"]')].map(e => e.getAttribute('aria-label').match(/\d+/g).slice(1).map(Number))
          };
        }
        const buttons = [...root.querySelectorAll('button')];
        return {
          isEditor: false, text: root.textContent,
          labels: buttons.map(b => b.textContent),
          buttons: Object.fromEntries(buttons.map(b => [b.textContent, middle(b)]))
        };
      } }))[0].result;
    });

    const waitToast = async (prefix, ms = 8000) => {
      for (const end = Date.now() + ms; Date.now() < end; await wait(60)) {
        const ui = await inspectUi();
        if (!ui.isEditor && ui.text?.startsWith(prefix)) return ui;
      }
      return inspectUi();
    };

    const showImage = async pageKey => {
      await page.bringToFront();
      await page.goto(`${A}/page?c=${pageKey}`, { waitUntil: 'load' });
      await page.bringToFront();
      await page.mouse.move(5, 5);
      await page.mouse.move(170, 120, { steps: 3 });
      await wait(120);
    };

    const runSaveFromTab = (copying, covering) => sw.evaluate(async (copying, covering) => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const r = await saveFromTab(t, false, copying, covering);
      return { status: r.status, path: r.path, error: r.error };
    }, copying, covering);

    // Focus the real paste target tab and press real Ctrl+V, reading event.clipboardData.items.
    const realPaste = async () => {
      await pastePage.bringToFront();
      await pastePage.evaluate(() => { window.__lastPaste = null; document.getElementById('target').focus(); });
      await pastePage.click('#target');
      await wait(60);
      await pastePage.keyboard.down('Control');
      await pastePage.keyboard.press('v');
      await pastePage.keyboard.up('Control');
      for (let i = 0; i < 60; i++) {
        const got = await pastePage.evaluate(() => window.__lastPaste);
        if (got) return got;
        await wait(50);
      }
      return { error: 'paste event timed out' };
    };

    const comparePixels = (bufA, mimeA, bufB, mimeB, boxes = []) => pastePage.evaluate(async (a64, mimeA, b64, mimeB, boxes) => {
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
      let diffPixels = 0, diffInBox = 0, diffOutBox = 0, nonBlackInBox = 0, nonOpaqueInBox = 0, coveredPixels = 0;
      const inBox = (x, y) => boxes.some(([bx, by, bw, bh]) => x >= bx && x < bx + bw && y >= by && y < by + bh);
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
        const i = (y * a.w + x) * 4;
        const same = a.d[i] === b.d[i] && a.d[i + 1] === b.d[i + 1] && a.d[i + 2] === b.d[i + 2] && a.d[i + 3] === b.d[i + 3];
        const inside = inBox(x, y);
        if (!same) { diffPixels++; if (inside) diffInBox++; else diffOutBox++; }
        if (inside) {
          coveredPixels++;
          if (a.d[i] || a.d[i + 1] || a.d[i + 2] || b.d[i] || b.d[i + 1] || b.d[i + 2]) nonBlackInBox++;
          if (a.d[i + 3] !== 255 || b.d[i + 3] !== 255) nonOpaqueInBox++;
        }
      }
      return { w: a.w, h: a.h, diffPixels, diffInBox, diffOutBox, nonBlackInBox, nonOpaqueInBox, coveredPixels };
    }, bufA.toString('base64'), mimeA, bufB.toString('base64'), mimeB, boxes);

    const frameCountOf = (buf, mime) => pastePage.evaluate(async (b64, mime) => {
      const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const d = new ImageDecoder({ data: bin, type: mime });
      await d.tracks.ready; await d.completed;
      const count = d.tracks.selectedTrack.frameCount;
      d.close();
      return count;
    }, buf.toString('base64'), mime);

    const toXYWH = boxes => boxes.map(([bw, bh, bx, by]) => [bx, by, bw, bh]);

    // Uncovered control: Save -> click Copy / Copy still on the Saved toast -> real OS clipboard -> real Ctrl+V paste.
    const copyUncoveredAndPaste = async pageKey => {
      await showImage(pageKey);
      const r = await runSaveFromTab(false, false);
      if (r.status !== 'ok') throw new Error(`uncovered save failed for ${pageKey}: ${JSON.stringify(r)}`);
      const savedToast = await waitToast('Saved');
      const copyAt = savedToast.buttons?.Copy || savedToast.buttons?.['Copy still'];
      if (!copyAt) throw new Error(`Saved toast missing Copy/Copy still button for ${pageKey}: ${JSON.stringify(savedToast)}`);
      await page.mouse.click(...copyAt);
      const copiedToast = await waitToast('Copied');
      if (!copiedToast.text?.startsWith('Copied')) throw new Error(`uncovered copy failed for ${pageKey}: ${JSON.stringify(copiedToast)}`);
      const pasted = await realPaste();
      if (!pasted.dataUrl) throw new Error(`uncovered paste failed for ${pageKey}: ${JSON.stringify(pasted)}`);
      return { pasted, bytes: dataUrlToBuf(pasted.dataUrl) };
    };

    // Cover details -> draw box -> Copy picture (or Save then Copy) -> real OS clipboard -> real Ctrl+V paste.
    const coverCopyAndPaste = async (pageKey, w, h, draw, viaSave = false) => {
      await showImage(pageKey);
      await runSaveFromTab(false, true);
      let ed = {};
      for (let i = 0; i < 80; i++) { ed = await inspectUi(); if (ed.isEditor) break; await wait(60); }
      if (!ed.isEditor) throw new Error(`editor did not open for ${pageKey}`);
      const [x1, y1, x2, y2] = draw;
      await page.mouse.move(ed.x + ed.w * (x1 / w), ed.y + ed.h * (y1 / h));
      await page.mouse.down();
      await page.mouse.move(ed.x + ed.w * (x2 / w), ed.y + ed.h * (y2 / h), { steps: 3 });
      await page.mouse.up();
      await wait(80);
      const ready = await inspectUi();
      const boxes = toXYWH(ready.boxes || []);
      if (viaSave) {
        await page.keyboard.press('Enter');
        const savedToast = await waitToast('Saved');
        if (!savedToast.buttons?.Copy) throw new Error(`Saved toast missing Copy button for ${pageKey}: ${JSON.stringify(savedToast)}`);
        await page.mouse.click(...savedToast.buttons.Copy);
        const copiedToast = await waitToast('Copied');
        if (!copiedToast.text?.startsWith('Copied')) throw new Error(`Save->Copy failed for ${pageKey}: ${JSON.stringify(copiedToast)}`);
      } else {
        await page.mouse.click(...ready.buttons['Copy picture']);
        const copiedToast = await waitToast('Copied');
        if (!copiedToast.text?.startsWith('Copied')) throw new Error(`Copy picture failed for ${pageKey}: ${JSON.stringify(copiedToast)}`);
      }
      const pasted = await realPaste();
      if (!pasted.dataUrl) throw new Error(`covered paste failed for ${pageKey}: ${JSON.stringify(pasted)}`);
      return { pasted, bytes: dataUrlToBuf(pasted.dataUrl), boxes, dialogText: ed.text };
    };

    const verifyCoveredPaste = async (pr, modeLabel, resA, resB) => {
      const px = await comparePixels(resA.bytes, 'image/png', resB.bytes, 'image/png', resA.boxes);
      const vsOrig = await comparePixels(resA.bytes, 'image/png', files[pr.fileA], pr.mime, resA.boxes);
      const sameBytes = resA.bytes.length === resB.bytes.length && sha(resA.bytes) === sha(resB.bytes);
      const infoA = inspectFile(resA.bytes), infoB = inspectFile(resB.bytes);
      const secA = findSecrets(resA.bytes, allMarkers), secB = findSecrets(resB.bytes, allMarkers);
      const fcA = await frameCountOf(resA.bytes, 'image/png');
      const fcB = await frameCountOf(resB.bytes, 'image/png');
      const noAnimChunks = !['acTL', 'fcTL', 'fdAT', 'ANIM', 'ANMF'].some(t => infoA.chunks?.includes(t) || infoB.chunks?.includes(t));
      const pass = resA.pasted.mime === 'image/png' && resB.pasted.mime === 'image/png' &&
        px.w === pr.w && px.h === pr.h && px.coveredPixels > 1000 &&
        px.diffPixels === 0 && px.nonBlackInBox === 0 && px.nonOpaqueInBox === 0 &&
        vsOrig.diffOutBox === 0 && sameBytes &&
        infoA.format === 'png' && infoB.format === 'png' &&
        !hasMetaLeak(infoA) && !hasMetaLeak(infoB) && noAnimChunks &&
        fcA === 1 && fcB === 1 && !secA.length && !secB.length;
      report(pr.key, `${pr.label} ${modeLabel} -> real Ctrl+V paste has zero diff, opaque black box, identical clean PNG bytes`, pass,
        { px, vsOrig, sameBytes, lenA: resA.bytes.length, lenB: resB.bytes.length, infoA, infoB, fcA, fcB, secA, secB, mimeA: resA.pasted.mime });
    };

    await sw.evaluate(() => chrome.storage.local.set({ format: 'original' }));
    for (const pr of pairs) {
      // 1. Uncovered control -> real OS clipboard -> real Ctrl+V paste (must differ!)
      const uA = await copyUncoveredAndPaste(`${pr.key}A`);
      const uB = await copyUncoveredAndPaste(`${pr.key}B`);
      const uPx = await comparePixels(uA.bytes, 'image/png', uB.bytes, 'image/png', []);
      report(pr.key, `control uncovered ${pr.label} Copy -> real Ctrl+V paste differs in pixels and bytes`,
        uA.pasted.mime === 'image/png' && uB.pasted.mime === 'image/png' &&
        uPx.diffPixels > 1000 && sha(uA.bytes) !== sha(uB.bytes),
        { uPx, shaA: sha(uA.bytes).slice(0, 12), shaB: sha(uB.bytes).slice(0, 12), mimeA: uA.pasted.mime });

      // 2. Covered Copy picture -> real OS clipboard -> real Ctrl+V paste (must be identical & clean!)
      const cA = await coverCopyAndPaste(`${pr.key}A`, pr.w, pr.h, pr.draw, false);
      const cB = await coverCopyAndPaste(`${pr.key}B`, pr.w, pr.h, pr.draw, false);
      await verifyCoveredPaste(pr, 'Cover -> Copy picture', cA, cB);

      // 3. Also test Cover -> Save -> Copy from toast -> real Ctrl+V paste on JPG and animated GIF
      if (pr.key === 'jpg' || pr.key === 'gif') {
        const sA = await coverCopyAndPaste(`${pr.key}A`, pr.w, pr.h, pr.draw, true);
        const sB = await coverCopyAndPaste(`${pr.key}B`, pr.w, pr.h, pr.draw, true);
        await verifyCoveredPaste(pr, 'Cover -> Save -> Copy', sA, sB);
      }
    }
  } finally {
    await browser.close().catch(() => {});
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* temp folder */ }
  }
  const passed = results.filter(r => r.pass).length;
  const failed = results.length - passed;
  return { name, passed, failed, total: results.length, results };
}

const pick = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : Object.keys(BROWSERS);
let totalFailed = 0;
const summaries = [];
for (const b of pick) {
  if (!BROWSERS[b]) { console.error(`Unknown browser: ${b} (expected chrome, edge, or all)`); process.exit(1); }
  if (!fs.existsSync(BROWSERS[b])) { console.error(`Browser not found for ${b}: ${BROWSERS[b]}`); process.exit(1); }
  const s = await runBrowser(b, BROWSERS[b]);
  summaries.push(s);
  totalFailed += s.failed;
}
console.log('\n--- Real OS clipboard paste summary ---');
for (const s of summaries) {
  const byCat = {};
  for (const r of s.results) {
    byCat[r.category] ||= { pass: 0, fail: 0 };
    byCat[r.category][r.pass ? 'pass' : 'fail']++;
  }
  console.log(`${s.name}: ${s.passed}/${s.total} passed (${s.failed} failed) | ` +
    Object.entries(byCat).map(([k, v]) => `${k}=${v.pass}/${v.pass + v.fail}`).join(', '));
}
console.log(totalFailed ? `${totalFailed} FAILED` : 'ALL PASSED');
process.exit(totalFailed ? 1 : 0);

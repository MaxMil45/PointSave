// Tries the real extension on public websites in a throwaway profile. Points only, never clicks.
// Usage: node live.mjs <chrome|edge> <output folder> [images per site] [site filter]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { agree } from './firstrun.test.mjs';

const exe = { chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe', edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' }[process.argv[2]];
const out = path.resolve(process.argv[3]), per = +(process.argv[4] || 8), filter = process.argv[5];
const SITES = [
  ['encyclopedia', 'https://en.wikipedia.org/wiki/Cat'], ['encyclopedia', 'https://commons.wikimedia.org/wiki/Commons:Featured_pictures/Animals/Mammals'],
  ['encyclopedia', 'https://en.wikipedia.org/wiki/Flags_of_the_World'], ['encyclopedia', 'https://www.nps.gov/yell/index.htm'],
  ['news', 'https://www.bbc.com/news'], ['news', 'https://www.nasa.gov/'],
  ['shopping', 'https://www.ikea.com/gb/en/cat/sofas-fu003/'], ['shopping', 'https://books.toscrape.com/'], ['shopping', 'https://www.apple.com/uk/'], ['gallery', 'https://www.deviantart.com/'], ['gallery', 'https://apod.nasa.gov/apod/astropix.html'], ['gallery', 'https://wallhaven.cc/toplist'], ['gallery', 'https://xkcd.com/'], ['gallery', 'https://openlibrary.org/'],
  ['search', 'https://www.bing.com/images/search?q=mountain+lake'], ['search', 'https://www.bing.com/images/search?q=running+shoes+product'],
  ['social', 'https://github.com/explore'], ['social', 'https://mastodon.social/explore'],
  ['gallery', 'https://wallpapers.com/wallpapers/black-clover-asta-mxc3z0kluniyl4kb.html'], ['gallery', 'https://www.flickr.com/explore'], ['gallery', 'https://unsplash.com/t/wallpapers'],
  ['gallery', 'https://www.artstation.com/?sort_by=trending'], ['gallery', 'https://www.pinterest.com/ideas/'], ['news', 'https://www.theguardian.com/international'], ['news', 'https://edition.cnn.com/'],
  ['shopping', 'https://www.allbirds.com/collections/mens'], ['shopping', 'https://store.steampowered.com/'], ['shopping', 'https://www.ebay.com/b/Cameras-Photo/625/bn_1865546'], ['shopping', 'https://www.amazon.com/s?k=desk+lamp'],
  ['video', 'https://www.youtube.com/results?search_query=blender+tutorial'], ['ads', 'https://www.allrecipes.com/'], ['ads', 'https://www.speedtest.net/'], ['ads', 'https://www.weather-forecast.com/']
].filter(s => !filter || s.join().includes(filter))
  .filter((_, i) => { const [k, n] = (process.env.SHARD || '0/1').split('/'); return i % n === +k; }); // several browsers can share the list
const wait = ms => new Promise(r => setTimeout(r, ms));
const limit = (p, ms) => Promise.race([p, wait(ms).then(() => { throw new Error('timed out'); })]);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'imgsaver-live-')), dl = path.join(out, 'dl');
fs.mkdirSync(path.join(profile, 'Default'), { recursive: true }); fs.mkdirSync(dl, { recursive: true });
fs.writeFileSync(path.join(profile, 'Default/Preferences'), JSON.stringify({ download: { default_directory: dl, prompt_for_download: false } }));
const browser = await puppeteer.launch({ executablePath: exe, headless: true, userDataDir: profile, pipe: true, enableExtensions: [path.resolve(import.meta.dirname, '../extension')],
  args: ['--no-first-run', '--window-size=1300,900'], defaultViewport: null });
const rows = [];
try {
  const page = await browser.newPage();
  page.on('dialog', d => d.dismiss().catch(() => {}));
  const target = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('background.js'), { timeout: 15000 });
  const sw = await target.worker();
  await agree(browser);
  console.log('shortcut:', await sw.evaluate(async () => (await chrome.commands.getAll()).map(c => `${c.name}=${c.shortcut}`).join()));
  for (const [group, url] of SITES) {
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { console.log('SKIP', url, e.message.slice(0, 60)); continue; }
    await wait(3000);
    let done = 0;
    for (let screen = 0; screen < 4 && done < per; screen++) {
      const spots = await limit(page.evaluate(() => {
        const list = [], seen = globalThis.__seen ||= new Set();
        const pictures = [...document.querySelectorAll('img, iframe'), ...[...document.querySelectorAll('body *')].filter(e => /url\(/.test(getComputedStyle(e).backgroundImage))];
        for (const el of pictures) {
          const r = el.getBoundingClientRect(), frame = el.tagName === 'IFRAME';
          if (r.width < (frame ? 200 : 80) || r.height < (frame ? 50 : 80)) continue;
          const x = r.x + r.width / 2, y = r.y + r.height / 2;
          if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
          let t = document.elementFromPoint(x, y), n = 0;
          while (t && t !== el && !t.contains(el) && n++ < 3) t = t.parentElement; // something unrelated is on top
          if (!t || t === document.body || t === document.documentElement || (t !== el && !t.contains(el))) continue;
          const src = el.currentSrc || el.src || getComputedStyle(el).backgroundImage;
          if (seen.has(src)) continue;
          seen.add(src);
          list.push({ x, y, frame, bg: !frame && el.tagName !== 'IMG', shown: Math.round(el.naturalWidth || 0), sx: scrollX, sy: scrollY, clip: { x: Math.max(0, r.x), y: Math.max(0, r.y), width: Math.min(r.right, innerWidth) - Math.max(0, r.x), height: Math.min(r.bottom, innerHeight) - Math.max(0, r.y) } });
        }
        return list;
      }), 10000).catch(() => []);
      for (const s of spots) {
        if (done >= per) break;
        done++;
        const row = { group, site: new URL(url).hostname, frame: s.frame, bg: s.bg, shown: s.shown };
        try {
          await page.mouse.move(3, 3); await page.mouse.move(s.x, s.y, { steps: 3 }); await wait(700);
          await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await call(t.id, 0, 'hideToast'); }).catch(() => {});
          row.seen = await limit(page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: { ...s.clip, x: s.clip.x + s.sx, y: s.clip.y + s.sy, scale: 1 }, captureBeyondViewport: false }), 10000);
          const start = Date.now();
          Object.assign(row, await limit(sw.evaluate(async () => {
            const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            const r = await saveFromTab(t);
            return { status: r.status, path: r.path, error: r.error, soft: r.soft, w: r.file?.w, h: r.file?.h, report: r.report, thumb: r.file?.thumb };
          }), 45000));
          row.ms = Date.now() - start;
        } catch (e) { row.status = 'crash'; row.error = e.message; }
        rows.push(row);
      }
      await page.evaluate(() => scrollBy(0, innerHeight * 0.85)).catch(() => {}); await wait(1500);
    }
    const mine = rows.filter(r => r.site === new URL(url).hostname);
    console.log(group.padEnd(12), new URL(url).hostname.padEnd(24), done, JSON.stringify(mine.reduce((a, r) => { const k = (r.frame ? 'frame-' : '') + r.status; a[k] = (a[k] || 0) + 1; return a; }, {})),
      [...new Set(mine.map(r => r.error).filter(Boolean))].join(' | ').slice(0, 200), done ? '' : `title: ${await page.title().catch(() => '?')}`);
  }
  // How often does the check mistake one picture for a different one? Try every wrong pairing.
  const src = fs.readFileSync(path.resolve(import.meta.dirname, '../extension/offscreen.js'), 'utf8');
  const lab = await browser.newPage();
  const pairs = rows.filter(r => !r.frame && r.seen && r.thumb).map(r => ({ seen: 'data:image/jpeg;base64,' + r.seen, thumb: r.thumb }));
  fs.writeFileSync(path.join(out, 'pairs.json'), JSON.stringify(pairs));
  console.log('pairing check', await lab.evaluate(async (src, pairs) => {
    const { cells, same } = new Function('chrome', 'Worker', src + ';return { cells, same }')({ runtime: { onMessage: { addListener() {} } } }, class {});
    const get = async u => { const i = new Image(); i.src = u; await i.decode(); return cells(i, { x: 0, y: 0, w: i.naturalWidth, h: i.naturalHeight }, '#fff'); };
    const a = [], b = [];
    for (const p of pairs) { a.push(await get(p.seen)); b.push(await get(p.thumb)); }
    let tried = 0; const mixed = [];
    for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (i !== j) { tried++; if (same(a[i], b[j])) mixed.push(i + '/' + j); }
    return JSON.stringify({ tried, accepted: mixed.length, mixed: mixed.slice(0, 20) });
  }, src, pairs));
  // Side-by-side sheets: what was on screen, and what was saved.
  const cells = rows.map((r, i) => `<div><p>${i} ${r.site.replace('www.', '')} <b class=${r.status}>${r.frame ? 'F ' : ''}${r.status}</b> ${r.w || ''}×${r.h || ''}</p>${r.seen ? `<img src="data:image/jpeg;base64,${r.seen}">` : ''}${r.thumb ? `<img src="${r.thumb}">` : ''}</div>`);
  const sheet = await browser.newPage();
  await sheet.setViewport({ width: 1500, height: 900 });
  for (let i = 0; i < cells.length; i += 48) {
    await sheet.setContent(`<style>body{margin:4px;display:grid;grid-template-columns:repeat(6,1fr);gap:4px;font:11px Arial;background:#fff}div{border:1px solid #aaa}p{margin:2px}img{width:49%;height:110px;object-fit:contain;background:#ddd}.unsure,.low{color:#b60}.none,.error,.crash{color:red}</style>${cells.slice(i, i + 48).join('')}`);
    await sheet.screenshot({ path: path.join(out, `sheet-${i / 48}.png`), fullPage: true });
  }
  fs.writeFileSync(path.join(out, 'rows.json'), JSON.stringify(rows.map(({ seen, thumb, ...r }) => r), null, 1));
  const files = fs.existsSync(path.join(dl, 'Saved Images')) ? fs.readdirSync(path.join(dl, 'Saved Images')) : [];
  const count = f => rows.filter(f).reduce((a, r) => (a[r.status] = (a[r.status] || 0) + 1, a), {});
  console.log('images', count(r => !r.frame), 'frames', count(r => r.frame), 'files', files.length, 'not png/gif/webp/avif:', files.filter(f => !/\.(png|gif|webp|avif)$/.test(f)));
} finally {
  await browser.close().catch(() => {});
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* temp folder */ }
}
process.exit(0);

// Tries the real extension on public websites in a throwaway profile. Points only, never clicks.
// Usage: node live.mjs <chrome|edge> <output folder> [images per page] [page filter,another]
// Visits every page twice: first to write down which pictures count (targets.json), then to try them.
// LIST=1 stops after the list. Pages that refuse, or are behind a notice or a login, are only recorded.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { outcomes } from './outcomes.mjs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { agree } from './firstrun.test.mjs';

const exe = { chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe', edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' }[process.argv[2]];
const runId = randomUUID();
const out = path.resolve(process.argv[3]), per = +(process.argv[4] || 8), filter = process.argv[5]?.split(',');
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
].filter(s => !filter || filter.some(f => s.join().includes(f)))
  .filter((_, i) => { const [k, n] = (process.env.SHARD || '0/1').split('/'); return i % n === +k; }); // several browsers can share the list
const wait = ms => new Promise(r => setTimeout(r, ms));
const limit = (p, ms) => Promise.race([p, wait(ms).then(() => { throw new Error('timed out'); })]);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'imgsaver-live-')), dl = path.join(out, 'dl');
fs.mkdirSync(path.join(profile, 'Default'), { recursive: true }); fs.mkdirSync(dl, { recursive: true });
fs.writeFileSync(path.join(profile, 'Default/Preferences'), JSON.stringify({ download: { default_directory: dl, prompt_for_download: false } }));
const browser = await puppeteer.launch({ executablePath: exe, headless: true, userDataDir: profile, pipe: true, enableExtensions: [path.resolve(import.meta.dirname, '../extension')],
  args: ['--no-first-run', '--window-size=1300,900'], defaultViewport: null });
const rows = [], targets = [], sites = [];
const write = (name, data) => fs.writeFileSync(path.join(out, name), JSON.stringify(data, null, 1));
const crop = async (page, s, file) => fs.writeFileSync(path.join(out, file), await limit(page.screenshot({ type: 'jpeg', quality: 80, clip: { ...s.clip, x: s.clip.x + s.sx, y: s.clip.y + s.sy, scale: 1 }, captureBeyondViewport: false }), 10000));

// Every picture of a useful size with its middle on screen, and why it can or can't be a target.
const look = () => {
  const list = [], pictures = [...document.querySelectorAll('img, iframe'), ...[...document.querySelectorAll('body *')].filter(e => /url\(/.test(getComputedStyle(e).backgroundImage))];
  for (const el of pictures) {
    const r = el.getBoundingClientRect(), frame = el.tagName === 'IFRAME';
    if (r.width < (frame ? 200 : 80) || r.height < (frame ? 50 : 80)) continue;
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    // A clear link or a title on the picture's own card is fine: people still see the picture and point at it.
    // A notice, a header, a panel or another picture over it is not.
    const stack = document.elementsFromPoint(x, y), at = stack.indexOf(el), pinned = e => { while (e && getComputedStyle(e).position !== 'fixed') e = e.parentElement; return e; };
    const over = stack.slice(0, Math.max(at, 0)).filter(e => !e.contains(el)).find(e => {
      const s = getComputedStyle(e), q = e.getBoundingClientRect(), a = /rgba\([^)]*, ([\d.]+)\)/.exec(s.backgroundColor), alpha = a ? +a[1] : 1, area = q.width * q.height / (r.width * r.height);
      return pinned(e) && !pinned(e).contains(el) || alpha > 0.9 || (area > 4 && (alpha > 0.05 || s.backgroundImage !== 'none')) || (area > 0.5 && /^(img|video|canvas|iframe)$/i.test(e.tagName));
    });
    let faint = 1;
    for (let p = el; p; p = p.parentElement) faint *= +getComputedStyle(p).opacity;
    const skip = getComputedStyle(el).visibility !== 'visible' || faint < 0.1 ? 'invisible' : el.tagName === 'IMG' && !(el.naturalWidth > 2) ? 'not loaded'
      : at < 0 || over ? 'covered by something else' : '';
    list.push({ x, y, frame, skip, src: el.currentSrc || el.src || getComputedStyle(el).backgroundImage, kind: frame ? 'frame' : el.tagName === 'IMG' ? 'image' : 'background',
      about: (el.alt || el.title || el.getAttribute('aria-label') || '').slice(0, 80), over: skip.startsWith('covered') && over ? `${over.tagName} ${over.id} ${over.getAttribute('class') || ''}`.slice(0, 80) : undefined,
      size: `${Math.round(r.width)}x${Math.round(r.height)}`, sx: scrollX, sy: scrollY,
      clip: { x: Math.max(0, r.x), y: Math.max(0, r.y), width: Math.min(r.right, innerWidth) - Math.max(0, r.x), height: Math.min(r.bottom, innerHeight) - Math.max(0, r.y) } });
  }
  return list;
};
const visit = async (page, url) => {
  try { const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); await wait(3000); return r && r.status() >= 400 ? `answered ${r.status()}` : ''; }
  catch (e) { return e.message.slice(0, 80); }
};
const bringUp = (src, bare) => {
  const of = e => e.currentSrc || e.src || getComputedStyle(e).backgroundImage, all = [...document.querySelectorAll('img, iframe, body *')];
  const el = all.find(e => of(e) === src) || all.find(e => /^https?:/.test(bare) && of(e).split('?')[0] === bare);
  el?.scrollIntoView({ block: 'center', behavior: 'instant' });
  return !!el;
};
// The same picture on a second visit. Some sites change the end of the address each time.
const bare = u => /^https?:/.test(u) ? u.split('?')[0] : u;

try {
  // A new tab for each page keeps the memory use down.
  let page;
  const newTab = async () => { const old = page; page = await browser.newPage(); page.on('dialog', d => d.dismiss().catch(() => {})); await old?.close().catch(() => {}); };
  await newTab();
  const target = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('background.js'), { timeout: 15000 });
  const sw = await target.worker();
  await agree(browser);
  console.log('shortcut:', await sw.evaluate(async () => (await chrome.commands.getAll()).map(c => `${c.name}=${c.shortcut}`).join()),
    'version:', await sw.evaluate(() => chrome.runtime.getManifest().version), await browser.version());

  // First visit: decide what counts, and write it down before any save is tried.
  for (const [group, url] of SITES) {
    await newTab();
    const site = { group, url, problem: await visit(page, url), eligible: 0, skipped: {} }, seen = new Set();
    sites.push(site);
    for (let screen = 0; screen < 4 && !site.problem; screen++) {
      if (screen) { await page.evaluate(() => scrollBy({ top: innerHeight * 0.85, behavior: 'instant' })).catch(() => {}); await wait(1500); }
      for (const s of await limit(page.evaluate(look), 15000).catch(() => [])) {
        if (seen.has(s.src)) continue; // counted once, on the first screen that shows it
        seen.add(s.src);
        if (s.frame && !s.skip) {
          const inside = await limit(Promise.all(page.frames().filter(f => f.url() === s.src).map(f => f.evaluate(() =>
            [...document.images].some(i => i.width >= 80 && i.height >= 50 && i.naturalWidth > 2)))), 5000).catch(() => []);
          if (!inside.some(Boolean)) s.skip = 'frame without a picture';
        }
        if (!s.skip && site.eligible >= per) s.skip = 'over the limit for one page';
        if (s.skip) site.skipped[s.skip] = (site.skipped[s.skip] || 0) + 1;
        else site.eligible++;
        const t = { runId, id: targets.length, group, site: new URL(url).hostname, url, screen, ...s, eligible: !s.skip, why: s.skip || 'its middle is on screen, loaded and not covered' };
        targets.push(t);
        if (t.eligible) await crop(page, t, `target-${t.id}.jpg`).catch(() => {});
      }
    }
    site.title = await page.title().catch(() => '?');
    if (!site.eligible) await page.screenshot({ path: path.join(out, `skipped-${sites.length - 1}.png`) }).catch(() => {});
    console.log('LIST', url.slice(0, 70).padEnd(70), site.problem || site.eligible, JSON.stringify(site.skipped), site.eligible ? '' : `title: ${site.title}`);
    write('targets.json', { written: new Date().toISOString(), sites, targets });
  }
  console.log('eligible', targets.filter(t => t.eligible).length, 'skipped', targets.filter(t => !t.eligible).length);
  if (process.env.LIST) throw new Error('stopped after the list, as asked');

  // Second visit: try each one.
  for (const { group, url } of sites.filter(s => s.eligible)) {
    await newTab();
    const mine = targets.filter(t => t.url === url && t.eligible), problem = await visit(page, url);
    let at = -1;
    for (const t of mine) {
      const row = { runId, id: t.id, group, site: t.site, frame: t.frame, bg: t.kind === 'background', about: t.about };
      rows.push(row);
      try {
        if (problem) throw new Error(problem);
        while (at < t.screen) { if (++at) { await page.evaluate(() => scrollBy({ top: innerHeight * 0.85, behavior: 'instant' })); await wait(1500); } }
        let now = [];
        // A banner can push the page down between visits, so look around first, then go where the picture is now.
        for (const move of [null, bringUp]) {
          if (move) { if (!await page.evaluate(move, t.src, bare(t.src))) break; await wait(1000); }
          const all = await limit(page.evaluate(look), 15000);
          now = all.filter(s => s.src === t.src);
          if (!now.length) now = all.filter(s => s.kind === t.kind && bare(s.src) === bare(t.src) && s.size === t.size);
          if (now.length) break;
        }
        const s = now.find(s => !s.skip);
        if (!s) { row.status = 'gone'; row.error = now.length ? `${now[0].skip} on the second visit` : 'not on the page on the second visit'; continue; }
        await page.mouse.move(3, 3); await page.mouse.move(s.x, s.y, { steps: 3 }); await wait(700);
        // Keep the words of every message, which sit where a page can't read them.
        await sw.evaluate(async () => {
          if (!globalThis.__said) { const show = toast; globalThis.__said = []; toast = (id, data, ...rest) => { __said.push([data.title, data.detail, data.note, (data.actions || []).map(a => a.label).join('/')].filter(Boolean).join(' | ')); return show(id, data, ...rest); }; }
          __said.length = 0;
          const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await call(t.id, 0, 'hideToast');
        }).catch(() => {});
        await crop(page, s, `seen-${t.id}.jpg`); row.crop = `seen-${t.id}.jpg`;
        row.seen = fs.readFileSync(path.join(out, row.crop)).toString('base64');
        const start = Date.now();
        Object.assign(row, await limit(sw.evaluate(async () => {
          const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          const r = await saveFromTab(t);
          return { status: r.status, path: r.path, error: r.error, soft: r.soft, w: r.file?.w, h: r.file?.h, report: r.report, thumb: r.file?.thumb, said: __said.at(-1) };
        }), 45000));
        row.ms = Date.now() - start;
        if (!row.path) { await wait(200); await page.screenshot({ path: path.join(out, `refused-${t.id}.png`) }); }
      } catch (e) { row.status = 'crash'; row.error = e.message; }
    }
    const got = rows.filter(r => mine.some(t => t.id === r.id));
    console.log(group.padEnd(12), url.slice(0, 60).padEnd(60), JSON.stringify(got.reduce((a, r) => { const k = (r.frame ? 'frame-' : '') + r.status; a[k] = (a[k] || 0) + 1; return a; }, {})),
      [...new Set(got.map(r => r.error).filter(Boolean))].join(' | ').slice(0, 200));
    write('rows.json', rows.map(({ seen, thumb, ...r }) => r));
  }
  write('review-template.json', {
    runId, verdicts: Object.fromEntries(rows.filter(r => r.path).map(r => [r.id, 'pending'])),
  });
  console.log('Before visual review', outcomes(rows));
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
  // Side-by-side sheets: what was on screen, and the file that was saved (or offered).
  const link = f => 'file:///' + f.replaceAll('\\', '/').split('/').map(encodeURIComponent).join('/').replace('%3A', ':');
  const cells = rows.map(r => `<div><p>${r.id} ${r.site.replace('www.', '')} <b class=${r.status}>${r.frame ? 'F ' : ''}${r.status}</b> ${r.w || ''}×${r.h || ''}</p>${r.crop ? `<img src="${r.crop}">` : ''}${r.path ? `<img src="${link(r.path)}">` : r.thumb ? `<img src="${r.thumb}">` : ''}${r.path ? '' : `<p>${(r.said || r.error || '').replace(/</g, '&lt;')}</p>`}</div>`);
  const sheet = await browser.newPage();
  await sheet.setViewport({ width: 1800, height: 1100 });
  for (let i = 0; i < cells.length; i += 20) {
    fs.writeFileSync(path.join(out, 'sheet.html'), `<meta charset=utf-8><style>body{margin:4px;display:grid;grid-template-columns:repeat(4,1fr);align-content:start;gap:4px;font:12px Arial;background:#fff}div{border:1px solid #aaa}p{margin:2px}img{width:49%;height:190px;object-fit:contain;background:#ddd}.unsure,.low{color:#b60}.none,.error,.crash,.gone{color:red}</style>${cells.slice(i, i + 20).join('')}`);
    await sheet.goto(link(path.join(out, 'sheet.html')), { waitUntil: 'load' });
    await sheet.screenshot({ path: path.join(out, `sheet-${i / 20}.png`), fullPage: true });
  }
  const files = fs.existsSync(path.join(dl, 'Saved Images')) ? fs.readdirSync(path.join(dl, 'Saved Images')) : [];
  const count = f => rows.filter(f).reduce((a, r) => (a[r.status] = (a[r.status] || 0) + 1, a), {});
  console.log('images', count(r => !r.frame), 'frames', count(r => r.frame), 'files', files.length, 'not png/gif/webp/avif:', files.filter(f => !/\.(png|gif|webp|avif)$/.test(f)));
} catch (e) { console.log(e.message); process.exitCode = process.env.LIST ? 0 : 1; }
finally {
  await browser.close().catch(() => {});
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* temp folder */ }
}
process.exit();

// Takes the store screenshots: the real extension, in a real browser window, on made-up pages drawn here.
// Usage (Windows, port 80 free): node screenshots.mjs [chrome|edge]
// A window opens on the main screen for about half a minute. Leave the mouse alone until it closes.
// Afterwards look at every picture: anything lying over the window would be in it.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { agree } from './firstrun.test.mjs';

const name = process.argv[2] || 'chrome';
const exe = { chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe', edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' }[name];
const out = path.resolve(import.meta.dirname, '../store/screenshots'), ext = path.resolve(import.meta.dirname, '../extension');
const wait = ms => new Promise(r => setTimeout(r, ms));
const SITE = 'http://ridgeline-prints.localhost', W = 1280, H = 800;

const ART = { // seed, sky top, sky bottom, hills
  'Amber ridge': [11, '#ffb067', '#ff7d86', '#54348c'], 'Glacier morning': [23, '#a6e6ff', '#6fb4ea', '#1b4f8c'], 'Desert dusk': [37, '#ffe09a', '#f6ab74', '#80303f'],
  'Fern valley': [41, '#c8f0c6', '#7cc8a4', '#1d524c'], 'Night over the pass': [59, '#2b2d5e', '#46407e', '#0d0f2c'], 'Violet hour': [67, '#ffd2e2', '#d79bf0', '#3f1775']
};
const files = {}, slug = n => n.toLowerCase().replaceAll(' ', '-');
const style = `<style>*{box-sizing:border-box}body{margin:0;background:#f6f4f0;font:17px "Segoe UI",sans-serif;color:#1c1f24}header{display:flex;gap:30px;align-items:center;height:68px;padding:0 42px;background:#fff;border-bottom:1px solid #e4e0d8}
header b{font:700 24px Georgia,serif}main{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;padding:28px 42px}figure{margin:0;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px #0001}
figure img{display:block;width:100%;height:260px;object-fit:cover}figcaption{padding:13px 18px;font-weight:600}.hero{position:relative;height:732px;background:url(/desert-dusk.webp) center/cover}
.hero i{position:absolute;inset:0}.hero h1{position:absolute;left:64px;top:52px;margin:0;font:700 52px Georgia,serif;color:#5d2230}</style><header><b>Ridgeline Prints</b><span>Landscapes</span><span>Artists</span><span>Framing</span></header>`;
const pages = {
  '/': `<title>Ridgeline Prints</title>${style}<main>${Object.keys(ART).map(n => `<figure><img alt="${n}" src="/${slug(n)}.webp"><figcaption>${n}</figcaption></figure>`).join('')}</main>`,
  // The picture is a background with an invisible layer over it, so right-click has no "Save image".
  '/desert': `<title>Desert dusk</title>${style}<div class="hero" id="hero"><h1>Desert dusk</h1><i></i></div>`
};
const server = http.createServer((q, s) => {
  const body = pages[q.url] || files[q.url.slice(1)];
  s.writeHead(body ? 200 : 404, { 'content-type': pages[q.url] ? 'text/html; charset=utf-8' : 'image/webp' }); s.end(body);
});
await new Promise((ok, no) => server.once('error', no).listen(80, '127.0.0.1', ok));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pointsave-shots-')), dl = path.join(profile, 'dl');
fs.mkdirSync(path.join(profile, 'Default'), { recursive: true }); fs.mkdirSync(dl);
fs.writeFileSync(path.join(profile, 'Default/Preferences'), JSON.stringify({ download: { default_directory: dl, prompt_for_download: false }, download_bubble: { partial_view_enabled: false } }));
const browser = await puppeteer.launch({ executablePath: exe, headless: false, userDataDir: profile, pipe: true, enableExtensions: [ext], ignoreDefaultArgs: ['--enable-automation'],
  args: ['--no-first-run', '--no-default-browser-check', '--force-device-scale-factor=1', '--window-position=40,40', '--window-size=1296,1000', '--hide-crash-restore-bubble', '--lang=en-GB'], defaultViewport: null });

// Copies part of the real screen. Menus and the popup are windows of their own, so a page capture leaves them out.
const screen = (file, x, y) => execFileSync('powershell', ['-NoProfile', '-Command', `
Add-Type -AssemblyName System.Drawing
Add-Type '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware();' -Name D -Namespace U
[void][U.D]::SetProcessDPIAware()
$b = New-Object System.Drawing.Bitmap ${W}, ${H}, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(${Math.round(x)}, ${Math.round(y)}, 0, 0, $b.Size)
$b.Save('${path.join(out, file)}', [System.Drawing.Imaging.ImageFormat]::Png)`]);

// Presses Escape, but only if our own browser window is the one in front.
const escape = () => execFileSync('powershell', ['-NoProfile', '-Command', `
Add-Type '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint p);' -Name F -Namespace U
$p = 0; [void][U.F]::GetWindowThreadProcessId([U.F]::GetForegroundWindow(), [ref]$p)
if ($p -ne ${browser.process().pid}) { throw 'another window is in front' }
Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')`]);

try {
  const sw = await (await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('background.js'), { timeout: 15000 })).worker();
  const page = await browser.newPage();
  await agree(browser);
  for (const [n, [seed, top, low, hill]] of Object.entries(ART)) {
    // One picture is only a thumbnail, stretched by the page: that is what the warning is for.
    const w = n === 'Night over the pass' ? 160 : 2400;
    files[`${slug(n)}.webp`] = Buffer.from(await page.evaluate((w, seed, top, low, hill) => {
      const c = document.createElement('canvas'); c.width = w; c.height = w / 1.5;
      const g = c.getContext('2d'); g.scale(w / 1200, w / 1200);
      let s = seed; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 9; i++) r();
      const sky = g.createLinearGradient(0, 0, 0, 520); sky.addColorStop(0, top); sky.addColorStop(1, low);
      g.fillStyle = sky; g.fillRect(0, 0, 1200, 800);
      if (seed === 59) for (let i = 0; i < 90; i++) { g.fillStyle = '#fff9'; g.fillRect(r() * 1200, r() * 420, 4, 4); }
      g.fillStyle = '#fff4dc'; g.beginPath(); g.arc(230 + r() * 500, 180 + r() * 80, 62 + r() * 22, 0, 7); g.fill();
      for (let k = 0; k < 5; k++) {
        g.globalAlpha = 0.28 + k * 0.16; g.fillStyle = hill; g.beginPath(); g.moveTo(0, 800);
        for (let x = 0; x <= 1300; x += 90 + r() * 70) g.lineTo(x, 330 + k * 85 + (r() - 0.5) * (150 - k * 22));
        g.lineTo(1300, 800); g.fill();
      }
      g.globalAlpha = 1; g.fillStyle = '#10142a';
      for (let i = 0; i < 60; i++) { const x = r() * 1200, h = 60 + r() * 90; g.beginPath(); g.moveTo(x - h / 5, 800); g.lineTo(x, 800 - h); g.lineTo(x + h / 5, 800); g.fill(); }
      return c.toDataURL('image/webp', 0.95).split(',')[1];
    }, w, seed, top, low, hill), 'base64');
  }

  const open = async url => { await page.goto(SITE + url, { waitUntil: 'networkidle0' }); await page.bringToFront(); await wait(500); };
  const point = async (x, y) => { await page.mouse.move(5, 5); await page.mouse.move(x, y, { steps: 5 }); await wait(400); };
  const save = () => sw.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return (await saveFromTab(t)).status; });
  // The browser leaves the mouse pointer out of a page capture, so one is drawn where the mouse is.
  const shot = async (file, x, y) => {
    await page.evaluate((x, y) => {
      const d = document.createElement('div'); d.style.cssText = `position:fixed;left:${x}px;top:${y}px;z-index:99;pointer-events:none;filter:drop-shadow(0 2px 3px #0008)`;
      d.innerHTML = '<svg width="26" height="36" viewBox="0 0 13 18"><path d="M1 1v13.5l3.3-3 2.1 5 2.3-1-2.1-4.9H11z" fill="#fff" stroke="#000" stroke-width="1.1"/></svg>'; document.body.append(d);
    }, x, y);
    await wait(200);
    await page.screenshot({ path: path.join(out, file), clip: { x: 0, y: 0, width: W, height: H } });
  };
  const is = (got, want) => { if (got !== want) throw new Error(`expected "${want}", got "${got}"`); };

  if (name === 'chrome') { // these show no browser parts, so one set does for both stores
    await page.setViewport({ width: W, height: H });
    await open('/'); await point(280, 240); is(await save(), 'ok'); await wait(300); await shot('1-saved.png', 280, 240);
    await open('/'); await point(660, 560); is(await save(), 'low'); await wait(300); await shot('2-low-quality.png', 660, 560);
    await open('/desert'); await point(700, 420); is(await save(), 'ok'); await wait(300); await shot('5-hidden-behind-a-layer.png', 700, 420);
    await page.setViewport(null);
  }

  // Parts the browser draws itself.
  for (const p of await browser.pages()) if (p !== page) await p.close();
  await open('/');
  // Make the page itself as wide as the picture, so nothing beside the window gets in.
  const inner = await page.evaluate(() => innerWidth);
  await sw.evaluate(async more => { const w = await chrome.windows.getLastFocused(); await chrome.windows.update(w.id, { width: w.width + more, focused: true }); }, W - inner);
  await wait(4000);
  if (name === 'edge') escape(); // its warning about extensions that didn't come from a store
  await wait(1000);
  if (await page.evaluate(() => innerWidth) !== W) throw new Error('the window is the wrong width');
  const { x, y, top } = await page.evaluate(() => { const side = (outerWidth - innerWidth) / 2; return { x: screenX + side, y: screenY + outerHeight - innerHeight - side, top: screenY }; });
  await sw.evaluate(() => chrome.action.openPopup());
  await wait(1500);
  screen(`4-popup-${name}.png`, x, top + 1);
  await (await browser.targets().find(t => t.url().endsWith('/popup.html')).asPage()).evaluate(() => close()).catch(() => {});
  await wait(700);
  await point(400, 210);
  page.mouse.click(400, 210, { button: 'right' }).catch(() => {}); // doesn't return until the menu closes
  await wait(1500);
  screen(`3-right-click-${name}.png`, x, y);
} finally { await browser.close().catch(() => {}); server.close(); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 }); }

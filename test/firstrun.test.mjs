// Proves in a real browser that PointSave does nothing to pages until the user agrees on the welcome page,
// works once they have, and stops when they turn it off.
// Runs as part of run.mjs (case name "firstrun"), or alone: node firstrun.test.mjs [chrome|edge]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const BROWSERS = { chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe', edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' };
const ext = path.resolve(import.meta.dirname, '../extension');
const wait = ms => new Promise(r => setTimeout(r, ms));

// Agrees the way a user does: with the button on the welcome page that opens on install.
export async function agree(browser) {
  const page = await (await browser.waitForTarget(t => t.url().endsWith('/welcome.html'), { timeout: 15000 })).page();
  await page.bringToFront();
  await (await page.waitForSelector('#agree', { visible: true })).click();
  await page.waitForSelector('#on', { visible: true });
  await page.close();
}

export async function firstrun(name, exe) {
  let picture;
  const server = http.createServer((q, s) => {
    const p = new URL(q.url, 'http://x').pathname;
    const type = p === '/a.png' ? 'image/png' : 'text/html';
    s.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    s.end(p === '/a.png' ? picture : p === '/frame' ? '<p>A frame</p>'
      : '<!doctype html><title>Test page</title><body style="margin:20px"><img id=t src="/a.png" width=300 height=200><br><iframe src="/frame"></iframe><iframe srcdoc="x"></iframe>');
  });
  await new Promise(r => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'imgsaver-first-')), dl = path.join(profile, 'dl'), dir = path.join(dl, 'Saved Images');
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true }); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(profile, 'Default/Preferences'), JSON.stringify({ download: { default_directory: dl, prompt_for_download: false } }));

  let browser, target, sw, bad = 0;
  const ok = (label, pass, info) => {
    if (!pass) bad++;
    console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} first run: ${label}${pass || info === undefined ? '' : `  ${JSON.stringify(info)}`}`);
  };
  const until = async (fn, ms = 8000) => {
    for (const end = Date.now() + ms; ; await wait(100)) {
      const v = await fn().catch(() => null);
      if (v || Date.now() > end) return v;
    }
  };
  const isWorker = t => t.type() === 'service_worker' && t.url().endsWith('background.js');
  // Workers from before a reload stay in the browser's list, but never answer.
  const used = new Set();
  const worker = async () => {
    target = await browser.waitForTarget(t => isWorker(t) && !used.has(t), { timeout: 15000 });
    used.add(target);
    sw = await target.worker();
    await until(() => sw.evaluate(() => typeof saveFromTab === 'function' && !!chrome.scripting));
  };
  const launch = async () => {
    browser = await puppeteer.launch({ executablePath: exe, headless: !process.env.HEADED, userDataDir: profile, pipe: true, enableExtensions: [ext],
      args: ['--no-first-run', '--window-size=1000,800'], defaultViewport: null });
    await worker();
    // Without developer mode the browser disables an unpacked extension when it reloads.
    const page = await browser.newPage();
    await page.goto('chrome://extensions');
    await page.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
    await page.close();
  };
  // As pressing reload on the extensions page does, which the browser treats as an update.
  const reload = async () => {
    sw.evaluate(() => chrome.runtime.reload()).catch(() => {});
    await wait(1000);
    await worker();
    await wait(1000);
  };

  const welcomeTabs = () => sw.evaluate(async () => (await chrome.tabs.query({}))
    .filter(t => (t.pendingUrl || t.url) === chrome.runtime.getURL('welcome.html')).map(t => t.active));
  const closeWelcome = () => sw.evaluate(async () => chrome.tabs.remove((await chrome.tabs.query({}))
    .filter(t => (t.pendingUrl || t.url) === chrome.runtime.getURL('welcome.html')).map(t => t.id)));
  const registered = () => sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()));
  const extensionPage = async file => {
    const page = await browser.newPage();
    await page.goto(await sw.evaluate(f => chrome.runtime.getURL(f), file));
    return page;
  };
  const open = async () => {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'networkidle0' });
    return page;
  };
  // For each frame of the tab in front: has our content script run there?
  const runsIn = async page => {
    await page.bringToFront();
    return sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return (await chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, func: () => !!globalThis.__imageSaver })).map(f => f.result);
    });
  };
  const hover = async page => {
    await page.bringToFront(); await wait(300);
    await page.mouse.move(5, 5); await page.mouse.move(170, 120, { steps: 4 }); await wait(500);
  };
  // What the shortcut and the right-click item call.
  const press = (menu = false) => sw.evaluate(async menu => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const r = await saveFromTab(t, menu);
    return { status: r.status, path: r.path, error: r.error };
  }, menu);
  const files = () => fs.readdirSync(dir).length;
  const saves = async (label, page) => {
    await hover(page);
    const before = files(), r = await press();
    ok(label, r.status === 'ok' && files() === before + 1, r);
  };
  const savesNothing = async (label, page) => {
    await closeWelcome();
    await hover(page);
    const before = files(), r = await press();
    const tabs = await welcomeTabs();
    ok(label, r.status === 'off' && files() === before && tabs.length === 1 && tabs[0], { r, tabs });
  };
  const button = async (page, selector) => {
    await page.bringToFront();
    await (await page.waitForSelector(selector, { visible: true, timeout: 5000 })).click();
  };

  try {
    await launch();
    const draw = await browser.newPage();
    picture = Buffer.from(await draw.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 600; c.height = 400;
      const g = c.getContext('2d');
      let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
      g.fillStyle = '#7a9'; g.fillRect(0, 0, 600, 400);
      for (let i = 0; i < 40; i++) { g.fillStyle = `hsl(${r() * 360} 80% ${r() * 90}%)`; g.beginPath(); g.arc(r() * 600, r() * 400, 15 + r() * 70, 0, 7); g.fill(); }
      return c.toDataURL('image/png').split(',')[1];
    }), 'base64');
    await draw.close();

    // Before agreement.
    const opened = await until(async () => (await welcomeTabs()).length);
    ok('the welcome page opens once on install', opened === 1, opened);
    const manifest = await sw.evaluate(() => chrome.runtime.getManifest());
    ok('the manifest declares no content script', !manifest.content_scripts, manifest.content_scripts);
    ok('no content script is registered', !(await registered()).length, await registered());
    const early = await open();
    const ran = await runsIn(early);
    ok('nothing runs on a page, or in its frames', ran.length > 1 && !ran.includes(true), ran);

    const welcome = await (await browser.waitForTarget(t => t.url().endsWith('/welcome.html'), { timeout: 5000 }).catch(() => null))?.page();
    const asks = welcome && await welcome.bringToFront().then(() => welcome.waitForSelector('#agree', { visible: true, timeout: 5000 })).then(() => welcome.evaluate(() => ({
      on: document.getElementById('on').checkVisibility(),
      updated: document.getElementById('updated').checkVisibility(),
      above: document.getElementById('disclosure').getBoundingClientRect().bottom <= document.getElementById('agree').getBoundingClientRect().top
    }))).catch(e => String(e));
    ok('the welcome page asks first, with what it handles above the button', asks?.above && !asks.on && !asks.updated, asks);

    await savesNothing('the shortcut before agreement opens the welcome page and saves nothing', early);
    await closeWelcome();
    await hover(early);
    const both = await Promise.all([press(true), press(true)]);
    const tabs = await welcomeTabs();
    ok('the right-click item does the same, and opens only one', tabs.length === 1 && !files() && both.every(r => r.status === 'off' || r.status === 'busy'), { both, tabs });
    ok('still nothing runs on the page', !(await runsIn(early)).includes(true));

    await closeWelcome();
    let popup = await extensionPage('popup.html');
    await popup.waitForSelector('#isoff', { visible: true, timeout: 5000 }).catch(() => {});
    const shown = await popup.evaluate(() => [...document.querySelectorAll('button, input, a')].filter(e => e.checkVisibility()).map(e => e.id));
    ok('the popup shows one button while off', shown.join() === 'setup', shown);
    await button(popup, '#setup').catch(() => {});
    ok('that button opens the welcome page', await until(async () => (await welcomeTabs()).length === 1));
    await popup.close().catch(() => {});

    // Agreeing.
    await closeWelcome();
    const page2 = await extensionPage('welcome.html');
    await button(page2, '#agree');
    await page2.waitForSelector('#on', { visible: true });
    const scripts = await registered(), s = scripts[0];
    ok('agreeing registers the content script with the old settings', scripts.length === 1 && s.allFrames && s.matchOriginAsFallback && s.runAt === 'document_start' && s.matches.join() === '<all_urls>' && s.js.join() === 'content.js', scripts);
    const [key, real] = [await page2.$eval('#key', e => e.textContent), await sw.evaluate(async () => (await chrome.commands.getAll()).find(c => c.name === 'save-image').shortcut)];
    ok('the welcome page then shows the real shortcut, or says there is none', real ? key === real : await page2.$eval('#nokey', e => e.checkVisibility()), { key, real });
    const moreKeys = await sw.evaluate(async () => {
      const commands = await chrome.commands.getAll();
      return Object.fromEntries(['save-image', 'copy-image', 'cover-image'].map(n => [n, commands.find(c => c.name === n)?.shortcut || '']));
    });
    const welcomeKeys = await page2.evaluate(() => ({
      coverShown: document.getElementById('coverTip').checkVisibility(),
      coverKey: document.getElementById('coverKey').textContent,
      missingShown: document.getElementById('missingKeys').checkVisibility(),
      missingText: document.getElementById('missingKeysText').textContent
    }));
    const expectMissing = !!moreKeys['save-image'] && (!moreKeys['copy-image'] || !moreKeys['cover-image']);
    ok('the welcome page shows Cover details and flags any unassigned shortcut',
      (moreKeys['cover-image'] ? welcomeKeys.coverShown && welcomeKeys.coverKey === moreKeys['cover-image'] : !welcomeKeys.coverShown) &&
      welcomeKeys.missingShown === expectMissing && (!expectMissing || /No shortcut is set/.test(welcomeKeys.missingText)),
      { moreKeys, welcomeKeys });
    const replies = await page2.evaluate(() => Promise.all([1, 2, 3].map(() => chrome.runtime.sendMessage({ to: 'background', op: 'turn-on' }))));
    ok('turning on again, several times at once, is harmless', replies.every(r => r === true) && (await registered()).length === 1, replies);
    await page2.close();

    await saves('a tab that was already open saves', early);
    const later = await open();
    const both2 = await runsIn(later);
    ok('a new tab has the script in every frame', both2.length > 2 && !both2.includes(false), both2);
    await saves('a new tab saves', later);

    // The agreement lasts.
    await browser.close();
    await launch();
    await wait(1500);
    ok('after a browser restart it is still on, without asking', (await registered()).length === 1 && !(await welcomeTabs()).length, await registered());
    await saves('after a browser restart a page saves', await open());

    const kept = await open();
    await reload();
    ok('after an extension reload it is still on, without asking', !!await until(async () => (await registered()).length === 1) && !(await welcomeTabs()).length);
    await saves('after a reload a tab that was already open saves', kept);
    const fresh = await open();
    await saves('after a reload a new tab saves', fresh);

    // Turning it off.
    await hover(fresh);
    // Keep hold of the running copy, to see that it no longer follows the mouse.
    const inPage = code => sw.evaluate(async code => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return (await chrome.scripting.executeScript({ target: { tabId: t.id }, args: [code], func: code => {
        if (code === 'keep') globalThis.__kept = globalThis.__imageSaver;
        const p = globalThis.__kept.pointer().p;
        return p && [p.x, p.y];
      } }))[0].result;
    }, code);
    const was = await inPage('keep');
    popup = await extensionPage('popup.html');
    await button(popup, '#turnoff');
    ok('the popup shows it is off', !!await popup.waitForSelector('#isoff', { visible: true, timeout: 5000 }).catch(() => null));
    await popup.close();
    ok('turning off unregisters the script', !!await until(async () => !(await registered()).length));
    ok('open tabs drop the script', !!await until(async () => !(await runsIn(fresh)).includes(true)));
    await fresh.mouse.move(200, 90, { steps: 4 }); await wait(300);
    const now = await inPage('read');
    ok('and forget the mouse, and stop following it', was?.length === 2 && now === null, { was, now });
    ok('a new tab gets nothing', !(await runsIn(await open())).includes(true));
    await savesNothing('the shortcut then saves nothing', fresh);

    await closeWelcome();
    const page3 = await extensionPage('welcome.html');
    await button(page3, '#agree');
    await page3.waitForSelector('#on', { visible: true });
    await page3.close();
    await saves('turned on again, the same tab saves', fresh);

    // Updating from a version that never asked: nothing stored.
    const forget = () => sw.evaluate(async () => { await chrome.storage.local.clear(); await chrome.scripting.unregisterContentScripts(); });
    await forget();
    await reload();
    ok('an update with no stored agreement opens the welcome page', !!await until(async () => (await welcomeTabs()).length === 1));
    const again = await (await browser.waitForTarget(t => t.url().endsWith('/welcome.html'), { timeout: 5000 })).page();
    ok('which says why it is off', !!await again.waitForSelector('#updated', { visible: true, timeout: 5000 }).catch(() => null));
    ok('and leaves it off', !(await registered()).length && !(await runsIn(await open())).includes(true));
    await closeWelcome();
    await reload();
    ok('the next update does not open it again', !(await welcomeTabs()).length);
  } catch (e) {
    ok('the test ran to the end', false, String(e.stack || e));
  } finally {
    await browser?.close().catch(() => {});
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* temp folder */ }
  }
  return bad;
}

if (path.resolve(process.argv[1]) === import.meta.filename) {
  let bad = 0;
  for (const b of process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : Object.keys(BROWSERS)) bad += await firstrun(b, BROWSERS[b]);
  console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
  process.exit(bad ? 1 : 0);
}

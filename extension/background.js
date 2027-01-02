importScripts('larger.js', 'consent.js', 'fingerprint.js', 'names.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const MENU_CONTEXTS = ['page', 'frame', 'link', 'image', 'video', 'audio', 'selection', 'editable'];
function menuTitle(format) {
  if (format === 'original') return 'Save original image';
  return 'Save image as ' + (format === 'jpg' ? 'JPG' : format === 'webp' ? 'WebP' : 'PNG');
}
// One menu at a time, so two quick changes can't mix.
let menuQueue = Promise.resolve();
const buildMenu = () => menuQueue = menuQueue.catch(() => {}).then(async () => {
  await chrome.contextMenus.removeAll();
  const stored = await chrome.storage.local.get(['format', 'saveFolders']), { own } = readFolders(stored);
  const add = item => new Promise(done => chrome.contextMenus.create({ ...item, contexts: MENU_CONTEXTS }, () => { void chrome.runtime.lastError; done(); }));
  await add({ id: 'save', title: menuTitle(stored.format) });
  await add({ id: 'copy', title: 'Copy image as PNG' });
  await add({ id: 'cover', title: 'Cover details' });
  // A single & marks an access key in a menu.
  if (own.length) {
    await add({ id: 'folders', type: 'separator' });
    for (const name of [DEFAULT_FOLDER, ...own]) await add({ id: `to:${name}`, title: `Save to ${name.replaceAll('&', '&&')}` });
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.format || changes.saveFolders || changes.agreed)) buildMenu();
});
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await buildMenu().catch(() => {});
  await onInstalled(reason);
});
chrome.runtime.onStartup?.addListener(() => {
  buildMenu().catch(() => {});
});
chrome.commands.onCommand.addListener((name, tab) => {
  if (tab && ['save-image', 'copy-image', 'cover-image'].includes(name)) saveFromTab(tab, false, name === 'copy-image', name === 'cover-image');
});
chrome.contextMenus.onClicked.addListener(({ menuItemId }, tab) => {
  if (!tab) return;
  const pick = /^to:(.+)/.exec(menuItemId)?.[1];
  if (menuItemId === 'save' || menuItemId === 'copy' || menuItemId === 'cover' || pick)
    saveFromTab(tab, true, menuItemId === 'copy', menuItemId === 'cover', pick);
});
// Only the top frame can use the actions on its current message. Never accept a file or URL from a tab.
const offers = new Map();
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.to !== 'background' || sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0) return;
  const tab = sender.tab, actions = offers.get(tab.id);
  if (!actions || !Number.isInteger(m.index) || typeof m.token !== 'string') return;
  const action = actions[m.index];
  if (!action || action.token !== m.token) return;
  handleAction(tab, actions, action, m, sender.documentId).then(reply, () => reply(null));
  return true;
});

function cropRect(file, rect) {
  if (!rect || ![rect.x, rect.y, rect.w, rect.h].every(Number.isSafeInteger) || rect.w < 1 || rect.h < 1) return null;
  const x = Math.max(0, rect.x), y = Math.max(0, rect.y);
  const w = Math.min(file.w, rect.x + rect.w) - x, h = Math.min(file.h, rect.y + rect.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

// Every box must make sense, or nothing is kept: a box quietly dropped would leave its detail showing.
function coverRects(file, boxes = []) {
  const out = Array.isArray(boxes) && boxes.map(b => cropRect(file, b));
  return out && out.every(Boolean) ? out : null;
}

// Keeps a crop editor's actions until it expires.
function hold(tabId, actions, until) {
  offers.set(tabId, actions);
  setTimeout(() => { if (offers.get(tabId) === actions) offers.delete(tabId); }, until - Date.now());
}

const cropButton = (file, folder, copying) => ({ label: 'Crop', crop: file, folder, copying });

// A covered picture is always a new PNG. Says so if that isn't the kind of file the user would otherwise get.
function coverNote({ source }, format) {
  if (source === 'animated') return 'This picture is animated. Covering keeps only its first frame, as a still PNG.';
  if (source === 'svg') return 'This picture is an SVG drawing. Covering turns it into a PNG.';
  return (format === 'original' ? source || 'png' : format) === 'png' ? '' : 'Covered pictures are PNG files, to keep their full quality.';
}
async function handleAction(tab, actions, action, m, documentId) {
  if (!await agreed() || actions !== offers.get(tab.id)) return null;
  if (action.crop) {
    const file = action.crop;
    if (!(file.screenshot || file.cover) || (action.documentId && (documentId !== action.documentId || Date.now() >= action.until))) return null;
    // Consume the token before any asynchronous work. A new shortcut supersedes a pending crop.
    const pending = [];
    offers.set(tab.id, pending);
    try {
      if (action.documentId) {
        if (m.op === 'saveCrop' || m.op === 'copyCrop') {
          const rect = cropRect(file, m.rect), boxes = coverRects(file, m.boxes);
          if (!rect || !boxes) return null;
          const part = await offscreen({ op: 'crop', file, rect, boxes });
          if (!part || !await agreed() || offers.get(tab.id) !== pending) return null;
          const isCovered = !!(file.cover || boxes.length);
          const custom = m.nameEdited === true || (typeof m.name === 'string' && m.name !== action.initialStem);
          if (custom) { part.name = cleanCoverName(m.name); part.keepName = true; }
          if (isCovered || custom) part.hideName = true;
          if (m.op === 'saveCrop') {
            offers.delete(tab.id);
            await store(tab.id, part, tab.incognito, action.folder);
            return true;
          }
          const copied = await offscreen({ op: 'copy', file: part });
          if (!copied || !await agreed() || offers.get(tab.id) !== pending) return null;
          // The editor stays usable in case the clipboard says no. The second action is for when it says yes.
          const editor = { ...action, token: crypto.randomUUID() };
          const done = { token: crypto.randomUUID(), copy: part, standalone: true, folder: action.folder };
          hold(tab.id, [editor, done], action.until);
          return { ...copied, token: editor.token, done: done.token };
        }
        if (m.op !== 'refreshCrop') return null;
      } else if (m.op !== 'openCrop' || !documentId) return null;
      const preview = action.documentId ? null : await offscreen({ op: 'preview', file });
      if ((!action.documentId && !preview) || !await agreed() || offers.get(tab.id) !== pending) return null;
      const token = crypto.randomUUID(), until = action.until || Date.now() + 120000;
      const fileName = file.name || 'image';
      const fileExt = file.cover ? '.png' : (file.convert ? `.${file.convert}` : (/\.[^.]+$/.exec(fileName)?.[0] || '.png'));
      const initialStem = action.documentId ? action.initialStem
        : ((await patternName(file, tab.incognito, true))?.name || fileName).replace(/\.[^.]+$/, '');
      hold(tab.id, [{ ...action, token, documentId, until, initialStem }], until);
      return { preview, w: file.w, h: file.h, token, copying: !!action.copying, covering: !!action.covering, screenshot: !!file.screenshot, about: file.fallback, fileStem: initialStem, fileExt };
    } finally { if (offers.get(tab.id) === pending) offers.delete(tab.id); }
  }
  if (action.standalone && m.copied === true) {
    const file = action.copy;
    return toast(tab.id, { tone: 'good', title: 'Copied', thumb: file.thumb,
      detail: `${file.animated ? 'Still PNG' : 'PNG'} · ${file.w} × ${file.h}. No file saved.`,
      actions: [{ label: file.screenshot ? 'Save screenshot' : 'Save', file, folder: action.folder },
        ...(file.screenshot ? [cropButton(file, action.folder, true)] : [])] });
  }
  if (action.copy) return offscreen({ op: 'copy', file: action.copy });
  offers.delete(tab.id);
  if (action.undo) await undo(tab.id, action.undo, tab.incognito);
  else if (action.file?.url?.startsWith(`blob:${location.origin}/`)) await store(tab.id, action.file, tab.incognito, action.folder);
  return null;
}

const LAZY_METHODS = new Set(['find', 'read', 'passDown', 'toast']);
const NEED_ACTION = '__pointsave_need_action__';
const call = async (tabId, frameId, method, ...args) => {
  const res = (await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] }, args: [method, args, LAZY_METHODS.has(method), NEED_ACTION],
    func: (method, args, needsAction, sentinel) => {
      const api = globalThis.__imageSaver;
      if (!api) return undefined;
      if (needsAction && !api.ready) return sentinel;
      return api[method](...args);
    }
  }))[0]?.result;
  if (res !== NEED_ACTION) return res;
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: ['action.js'] });
  return (await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] }, args: [method, args],
    func: (method, args) => globalThis.__imageSaver?.[method](...args)
  }))[0]?.result;
};
async function ensureActionAll(tabId) {
  const missing = (await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => !!(globalThis.__imageSaver && !globalThis.__imageSaver.ready)
  })).some(f => f.result);
  // Every frame, not a list: one ad frame closing in between would make a list fail. action.js does nothing where it isn't needed.
  if (missing) await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['action.js'] });
}
function toast(tabId, data, documentId) {
  offers.delete(tabId);
  if (data.actions?.length) {
    const offerMs = data.actions[0]?.undo ? 60000 : 20000;
    const actions = data.actions.map(a => ({ ...a, token: crypto.randomUUID() }));
    offers.set(tabId, actions);
    setTimeout(() => { if (offers.get(tabId) === actions) offers.delete(tabId); }, offerMs);
    data = { ...data, offerMs, actions: actions.map(({ label, token, copy, undo, crop, covering, preview, standalone }) =>
      ({ label, token, copy: !!copy, undo: !!undo, crop: !!crop, covering, preview, standalone })) };
  }
  // Don't send an automatic clipboard write into a different page after navigation.
  if (documentId) return (async () => {
    const need = (await chrome.scripting.executeScript({
      target: { tabId, documentIds: [documentId] },
      func: () => !!(globalThis.__imageSaver && !globalThis.__imageSaver.ready)
    }))[0]?.result;
    if (need) await chrome.scripting.executeScript({ target: { tabId, documentIds: [documentId] }, files: ['action.js'] });
    await chrome.scripting.executeScript({
      target: { tabId, documentIds: [documentId] }, args: [data], func: data => globalThis.__imageSaver?.toast?.(data)
    });
    return true;
  })().catch(() => false);
  return call(tabId, 0, 'toast', data).then(() => true, () => false);
}

let starting;
async function offscreen(message) {
  // The page counts as present before it is ready to listen, so wait for a start already under way.
  if (starting || !await chrome.offscreen.hasDocument())
    await (starting ||= chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Check and convert pictures' })
      .finally(() => { starting = null; }));
  return chrome.runtime.sendMessage({ to: 'offscreen', ...message });
}

// The browser snapshots whichever tab is in front. If that is no longer ours, there is nothing to compare with.
async function snapshot(tabId) {
  const inFront = async () => { const t = await chrome.tabs.get(tabId).catch(() => null); return t?.active ? t.windowId : null; };
  for (let i = 0; i < 3; i++) {
    const windowId = await inFront();
    if (windowId === null) return null;
    try {
      const shot = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
      return await inFront() === windowId ? shot : null;
    } catch { await sleep(600); }
  }
  return null;
}

// Many sites refuse images unless the request names the page it came from.
let ruleId = 0;
// Rules left behind if the browser stopped us halfway through a save.
const cleaned = chrome.declarativeNetRequest.getSessionRules()
  .then(rules => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map(r => r.id) })).catch(() => {});
async function withReferrer(page, urls, work) {
  const domains = [...new Set(urls.filter(u => /^https?:/.test(u) && URL.canParse(u)).map(u => new URL(u).hostname))];
  if (!domains.length || !/^https?:/.test(page)) return work();
  await cleaned;
  const rule = (priority, condition) => ({
    id: ruleId = ruleId % 100000 + 1, priority, condition: { ...condition, initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] },
    action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: new URL(page).origin + '/' }] }
  });
  // Two saves at once may need different referrers for the same site, so the exact address comes first.
  // The rule for the whole site catches redirects. In a filter, * stands for anything and ^ and | are special.
  const exact = [...new Set(urls.filter(u => /^https?:/.test(u) && u.length < 2000).map(u => u.split('#')[0].replace(/[\^|]/g, '*')))];
  const rules = [rule(1, { requestDomains: domains }), ...exact.map(u => rule(2, { urlFilter: `|${u}|`, isUrlFilterCaseSensitive: true }))], ids = rules.map(r => r.id);
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ids, addRules: rules }).catch(e => console.warn('PointSave referrer:', e));
  try { return await work(); }
  finally { chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ids }).catch(() => {}); }
}

// Holding or double-tapping the shortcut must not save the same picture twice.
const busy = new Set();
async function saveFromTab(tab, useMenu = false, copying = false, covering = false, pick = undefined) {
  if (busy.has(tab.id)) return { status: 'busy' };
  busy.add(tab.id);
  try {
    if (!await agreed()) { await openWelcome(); return { status: 'off' }; }
    chrome.action.setBadgeText({ text: '', tabId: tab.id }).catch(() => {});
    chrome.action.setTitle({ title: 'PointSave', tabId: tab.id }).catch(() => {});
    return await run(tab, useMenu, copying, covering, pick);
  } catch (e) {
    console.warn('PointSave:', e);
    await chrome.action.setBadgeText({ text: '!', tabId: tab.id }).catch(() => {});
    await chrome.action.setTitle({ title: "PointSave can't work on this page", tabId: tab.id }).catch(() => {});
    const shown = await toast(tab.id, {
      tone: 'bad',
      title: covering ? "Couldn't cover that image" : copying ? "Couldn't copy that image" : "Couldn't save that image",
      detail: `Something went wrong on this page. ${copying ? 'Nothing was copied.' : 'Nothing was saved.'}`
    });
    // On pages where the browser blocks extensions, a toast cannot appear; open the popup so it says why.
    if (!shown) await chrome.action.openPopup?.({ windowId: tab.windowId }).catch(() => {});
    return { status: 'error', error: String(e) };
  } finally { busy.delete(tab.id); }
}

const everyFrame = (tabId, method, code) => chrome.scripting.executeScript({ target: { tabId, allFrames: true }, args: [method, code],
  func: (method, code) => globalThis.__imageSaver?.[method](code) });

// Hands a position from one frame to another, and returns where it arrived.
async function handOver(tabId, frameId, method, ...args) {
  if (method === 'passUp') await ensureActionAll(tabId);
  const code = crypto.randomUUID();
  await everyFrame(tabId, 'arm', code);
  await call(tabId, frameId, method, code, ...args);
  for (let i = 0; i < 5; i++) {
    const found = (await everyFrame(tabId, 'passedOn', code)).find(f => f.result);
    if (found) return { frameId: found.frameId, point: found.result };
    await sleep(40);
  }
  return null;
}

// Every picture that could be the one pointed at, looking inside frames as they come up.
async function lookAt(tabId, frameId, point, depth = 0, guess = false) {
  const out = [];
  for (const hit of await call(tabId, frameId, 'find', point) || []) {
    if (hit.frame === undefined) { out.push({ ...hit, frameId, guess: guess || hit.guess }); continue; }
    const next = depth < 5 && await handOver(tabId, frameId, 'passDown', hit.frame);
    if (next) out.push(...await lookAt(tabId, next.frameId, next.point, depth + 1, guess || hit.guess));
  }
  return out;
}

async function noImage(tabId) {
  await toast(tabId, { tone: 'warn', title: 'No image there', detail: 'Put the mouse right on the picture and try again.' });
  return { status: 'none' };
}

// Only a single Windows path component from the top page. URL handles ports and international names.
function siteFolder(page) {
  try {
    let name = new URL(page).hostname.replace(/^\[|\]$/g, '').replace(/[^a-z0-9._-]/gi, '_')
      .replace(/^\.+/, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = '_' + name;
    return name.slice(0, 64).replace(/\.+$/, '');
  } catch { return ''; }
}

// The folder for this save, or '' if the stored one can't be used. A pick from the menu stays chosen,
// except in a private window, which leaves nothing behind.
async function pickFolder(pick, isPrivate) {
  const { own, chosen } = readFolders(await chrome.storage.local.get(['saveFolders', 'saveFolder']));
  const folder = [DEFAULT_FOLDER, ...own].includes(pick) ? pick : chosen;
  if (!isPrivate && folder !== chosen) await chrome.storage.local.set({ saveFolder: folder });
  // The save says so once. After that, Saved Images is the choice.
  if (!isPrivate && !folder) await chrome.storage.local.remove('saveFolder');
  return folder;
}

async function run(tab, useMenu, copying, covering, pick) {
  const tabId = tab.id;
  offers.delete(tabId);
  await call(tabId, 0, 'hideToast');
  const frames = (await chrome.scripting.executeScript({
    target: { tabId, allFrames: true }, args: [useMenu], func: m => globalThis.__imageSaver?.pointer(m)
  })).filter(f => f.result);
  const main = frames.find(f => f.frameId === 0), top = main?.result;
  // The frame that saw the mouse most recently is the one being pointed at.
  // A fast mouse can leave its mark in two frames at the same moment. Then go by which one it left.
  const seen = frames.filter(f => f.result.p), newest = Math.max(...seen.map(f => f.result.p.t));
  const at = seen.filter(f => newest - f.result.p.t < 100).sort(({ result: { p: a } }, { result: { p: b } }) => !!a.out - !!b.out || b.t - a.t || b.fine - a.fine)[0];
  if (!at) {
    await toast(tabId, { tone: 'warn', title: 'Move the mouse over the image first', detail: useMenu ? 'Then right-click the picture and try again.' : 'Then press the shortcut again.' });
    return { status: 'no-pointer' };
  }
  // Where each frame sits in the snapshot. The mouse may never have touched the main page, so ask the frames.
  const places = new Map([[0, { x: 0, y: 0, k: 1 }]]);
  const placeOf = async id => {
    if (!places.has(id)) places.set(id, (await handOver(tabId, id, 'passUp'))?.point || null);
    return places.get(id);
  };
  const search = async () => {
    const hits = await lookAt(tabId, at.frameId, at.result.p);
    if (hits.length || at.frameId === 0) return hits;
    // An empty frame can lie over a picture on the main page.
    const place = await placeOf(at.frameId), { x, y } = at.result.p;
    return place ? lookAt(tabId, 0, { x: place.x + x * place.k, y: place.y + y * place.k }) : [];
  };
  const look = () => Promise.all([search(), snapshot(tabId)]);
  const [hits, shot] = await look();
  if (!hits.length) return noImage(tabId);

  const { format, folders } = await chrome.storage.local.get({ format: 'png', folders: false });
  const site = siteFolder(tab.url);
  // Buttons on the message keep this folder, even if another is chosen meanwhile.
  const folder = { base: await pickFolder(pick, tab.incognito !== false), site: folders === true && tab.incognito === false ? site : '' };
  const choices = [], previews = [];
  // blob: addresses only exist inside their own page.
  const readInPage = async (hit, urls) => (await Promise.all(urls.map(u => call(tabId, hit.frameId, 'read', u)))).filter(Boolean);
  const isBlob = u => u.startsWith('blob:');
  // Position on the main page to position in the snapshot. They differ when zoomed in with a pinch.
  const shift = o => o && { ...o, x: o.x - (top?.left || 0), y: o.y - (top?.top || 0), clip: o.clip && { ...o.clip, x: o.clip.x - (top?.left || 0), y: o.clip.y - (top?.top || 0) } };
  const attempt = async (hit, shot, only) => {
    const urls = only || [...await readInPage(hit, hit.urls.filter(isBlob)), ...hit.urls.filter(u => !isBlob(u))].slice(0, 8);
    const guesses = only ? [] : larger(urls.find(u => /^https?:/.test(u))).filter(u => !urls.includes(u));
    // A retry from inside the page has no address of its own, so keep the one it came from.
    const from = only && hit.urls.find(u => /^https?:/.test(u));
    const job = { ...hit, urls, guesses, from, site, pageTitle: top?.title, title: hit.title || tab.title, shot, offset: shift(await placeOf(hit.frameId)), viewWidth: top?.width, format: covering ? 'png' : format, cover: covering, previews };
    const result = await withReferrer(/^https?:/.test(hit.page) ? hit.page : tab.url, [...urls, ...guesses], () => offscreen({ op: 'process', job }));
    if (result.status === 'unsure') {
      for (const { file, sample } of result.options) {
        choices.push(file);
        previews.push(sample);
      }
      return { status: 'unsure', file: choices[0], screenshot: result.screenshot, report: result.report };
    }
    return result;
  };

  const slow = setTimeout(() => toast(tabId, { tone: 'busy', title: 'Getting the image…' }), 700);
  let r = null, hit = null, latest = shot;
  // Areas that a picture further down must be visible in. Without this, a logo that can't be confirmed
  // would be passed over, and the banner behind it saved instead.
  const fronts = [];
  const areaOf = async h => { const o = shift(await placeOf(h.frameId)); return o && { x: o.x + h.clip.x * o.k, y: o.y + h.clip.y * o.k, w: h.clip.w * o.k, h: h.clip.h * o.k }; };
  try {
    const home = shift(await placeOf(at.frameId)), { x, y } = at.result.p;
    const near = home && { x: home.x + x * home.k - 24, y: home.y + y * home.k - 24, w: 48, h: 48 };
    for (const h of hits) {
      if (fronts.length) h.through = [...fronts, near].filter(Boolean);
      const next = await attempt(h, shot);
      if (!h.guess && !next.clear) fronts.push(await areaOf(h));
      // Guesses that aren't visible on screen really were covered.
      if (h.guess && !['ok', 'low'].includes(next.status)) continue;
      const rank = s => ['none', 'unsure', 'low', 'ok'].indexOf(s);
      if (!r || rank(next.status) > rank(r.status)) { r = next; hit = h; }
      if (r.status === 'ok') break;
    }
    if (!r) { clearTimeout(slow); return await noImage(tabId); }
    if (r.status === 'unsure') {
      // The page may have been moving or still drawing. Look once more before giving up.
      clearTimeout(slow);
      await call(tabId, 0, 'hideToast'); await sleep(600);
      places.clear(); places.set(0, { x: 0, y: 0, k: 1 });
      // Measure before and after the snapshot. If the picture moved in between, try places along the way.
      const before = await search(), shot2 = await snapshot(tabId), hits2 = await search();
      // A canvas or video that has redrawn has a new address, so go by its kind.
      const hit2 = hits2.find(h => h.urls[0] === hit.urls[0]) || hits2.find(h => h.kind === hit.kind && h.urls[0]?.startsWith('data:') && hit.urls[0]?.startsWith('data:'));
      if (hit2 && shot2) {
        const from = before.find(h => h.urls[0] === hit2.urls[0] && h.frameId === hit2.frameId);
        const moved = from && !hit2.turn && Math.hypot(from.box.x - hit2.box.x, from.box.y - hit2.box.y) > 1;
        const along = (a, b, t) => ({ ...b, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t, h: a.h + (b.h - a.h) * t });
        const through = hit.through;
        for (const t of moved ? [0.5, 0.25, 0.75, 0, 1] : [1]) {
          hit = { ...hit2, through, ...moved ? { box: along(from.box, hit2.box, t), clip: along(from.clip, hit2.clip, t), shows: null } : {} };
          latest = shot2;
          const r2 = await attempt(hit, shot2);
          if (r2.status !== 'none') r = r2;
          if (['ok', 'low'].includes(r2.status)) break;
        }
      }
    }
    if (r.status === 'none' || r.status === 'unsure') {
      const again = await readInPage(hit, hit.urls.filter(u => /^https?:/.test(u)).slice(0, 1));
      if (again.length) {
        const r2 = await attempt(hit, latest, again);
        if (r2.status !== 'none' && (r.status === 'none' || r2.status !== 'unsure')) r = r2;
      }
    }
  } finally { clearTimeout(slow); }

  const size = r.file && `${r.file.w} × ${r.file.h}`;
  const verb = covering ? 'Cover' : copying ? 'Copy' : 'Save';
  // When covering, every button leads to the editor. None of them saves the picture as it is.
  const offer = (file, label) => covering ? { label, crop: { ...file, fallback: coverNote(file, format) }, covering, folder }
    : copying ? { label, copy: file, standalone: true, folder } : { label, file, folder };
  const shotAction = r.screenshot ? [offer(r.screenshot, `${verb} screenshot`)] : [];
  if (r.screenshot && !covering) shotAction.push(cropButton(r.screenshot, folder, copying));
  if (r.status === 'ok' && covering) {
    if (!main) return { status: 'none' };
    await toast(tabId, { tone: 'busy', title: 'Opening the picture…', detail: size, thumb: r.file.thumb, autoOpen: true,
      actions: [offer(r.file, 'Cover details')] }, main.documentId);
  } else if (r.status === 'ok') {
    if (!copying) return { ...r, ...await store(tabId, r.file, tab.incognito, folder) };
    if (!main) return { status: 'none' };
    await toast(tabId, { tone: 'busy', title: 'Copying…', detail: size, thumb: r.file.thumb, autoCopy: true,
      actions: [offer(r.file, 'Copy'), { label: 'Save', file: r.file, folder }] }, main.documentId);
  } else if (r.status === 'low') await toast(tabId, { tone: 'warn', title: `Low quality. ${verb} anyway?`, thumb: r.file.thumb,
    detail: r.soft ? `It's ${size}, but looks like a smaller picture that was stretched. No sharper version was found.`
      : `Only ${size}, stretched to fill a bigger space. No bigger version was found.`, actions: [offer(r.file, `${verb} anyway`)] });
  else if (r.status === 'unsure' && choices.length > 1) {
    const pictures = choices.map(file => ({ ...offer(file, `${file.w} × ${file.h}`), preview: file.thumb }));
    await toast(tabId, { tone: 'warn', title: 'Which picture did you mean?',
      detail: copying ? 'Nothing copied yet. Choose a picture to copy it.' : `Nothing saved yet. Choose a picture to ${verb.toLowerCase()} it.`,
      actions: [...pictures, ...shotAction] });
  } else if (r.status === 'unsure') await toast(tabId, { tone: 'warn', title: copying ? 'Not copied. This may be the wrong picture' : 'Not saved. This may be the wrong picture', thumb: r.file.thumb,
    // Say what a screenshot keeps: it is cut from the screen, so text and panels over the picture stay in it.
    detail: `The picture found (${size}) looks different from what's on screen, so something may be covering it.`
      + (r.screenshot ? ' A screenshot has only the part you can see, with anything on top.' : ''), actions: [offer(r.file, `${verb} this one`), ...shotAction] });
  else if (hit.kind === 'video' && hit.unloaded) await toast(tabId, { tone: 'warn', title: "This video hasn't loaded yet",
    detail: `Play it, then try again. ${copying ? 'Nothing was copied.' : 'Nothing was saved.'}` });
  else await toast(tabId, { tone: 'bad', title: hit.kind === 'video' ? "That's a protected video" : "The site won't give up this image",
    detail: (copying ? 'Nothing was copied.' : 'Nothing was saved.') + (r.screenshot ? ` You can ${verb.toLowerCase()} a screenshot of it instead.` : ''), actions: shotAction });
  return r;
}

// Serializes writes to saved-picture memory so concurrent saves or Undo never overwrite each other.
let savedQueue = Promise.resolve();
const updateSaved = fn => savedQueue = savedQueue.catch(() => {}).then(async () => {
  const { duplicates = true, savedPictures = [] } = await chrome.storage.local.get({ duplicates: true, savedPictures: [] });
  const next = fn(Array.isArray(savedPictures) ? savedPictures : [], duplicates);
  if (next) await chrome.storage.local.set({ savedPictures: next });
});

// true: the file is still there, false: it is gone, null: the browser no longer knows.
async function stillThere(id, newPath) {
  if (!Number.isInteger(id)) return null;
  const look = async () => {
    const item = (await chrome.downloads.search({ id })).find(d => d.byExtensionId === chrome.runtime.id);
    // The same name can exist on two sites. Only a reused full path replaces the earlier file.
    if (item?.filename === newPath) return false;
    return item?.exists ?? null;
  };
  try {
    const first = await look();
    if (first !== true) return first;
    // The first answer can be out of date: asking is what makes the browser check the disk.
    await sleep(200);
    return await look();
  } catch { return null; }
}

async function fingerprint(file) {
  try {
    if (file.animated || file.w < FP_MIN_SIDE || file.h < FP_MIN_SIDE || file.w * file.h < FP_MIN_AREA) return null;
    const { duplicates } = await chrome.storage.local.get({ duplicates: true });
    if (!duplicates) return null;
    return await Promise.race([
      offscreen({ op: 'fingerprint', url: file.url, w: file.w, h: file.h }).catch(() => null),
      sleep(1500).then(() => null)
    ]);
  } catch { return null; }
}

// Finds an earlier save that looks the same. Called once the new file is on disk under newPath.
async function findEarlier(fp, newPath) {
  try {
    const { savedPictures } = await chrome.storage.local.get({ savedPictures: [] });
    const list = Array.isArray(savedPictures) ? savedPictures : [];
    const goneIds = [];
    let match = null;
    for (const entry of list) {
      if (!isSameFingerprint(fp, entry.fp)) continue;
      const there = await stillThere(entry.id, newPath);
      if (there === false) { goneIds.push(entry.id); continue; }
      match = { ...entry, there };
      break;
    }
    return { fp, match, goneIds };
  } catch { return null; }
}

// Only a save uses up a counter number, one save at a time.
let counting = Promise.resolve();
const nextNumber = () => counting = counting.catch(() => {}).then(async () => {
  const { nameCounter = 0 } = await chrome.storage.local.get('nameCounter');
  await chrome.storage.local.set({ nameCounter: nameCounter + 1 });
  return nameCounter + 1;
});

const peekNumber = async () => ((await chrome.storage.local.get('nameCounter')).nameCounter || 0) + 1;

// The name from the user's pattern, or null for the usual name. Private windows always use the usual one.
async function patternName(file, isPrivate, preview = false) {
  if (file.keepName) return null;
  const { naming, namePattern } = await chrome.storage.local.get({ naming: false, namePattern: DEFAULT_PATTERN });
  if (isPrivate || naming !== true) return null;
  const counter = namePattern.includes('{counter}') ? counterText(preview ? await peekNumber() : await nextNumber()) : '';
  const { stem, fromPage } = makeName(namePattern, { ...file.parts, ...clockParts(new Date()), counter }, file.screenshot ? 'Screenshot ' : '');
  return stem ? { name: stem + /\.[^.]+$/.exec(file.name)[0], fromPage } : null;
}

async function store(tabId, file, incognito, { base = DEFAULT_FOLDER, site = '' } = {}) {
  try {
    const source = file;
    if (file.convert) {
      const converted = await offscreen({ op: 'convert', file });
      if (!converted) throw new Error('Couldn’t make the requested file or a PNG.');
      file = { ...converted, keepName: file.keepName, hideName: file.hideName, cover: file.cover };
    }
    const isPrivate = incognito ?? ((await chrome.tabs.get(tabId).catch(() => null))?.incognito !== false);
    // A shared worker can start a normal-profile download even for a private tab.
    // Mark only known normal saves on the local blob URL so the popup can safely list them.
    const url = isPrivate ? file.url : file.url + '#saved';
    const pattern = await patternName(file, isPrivate);
    let named, place = isFolder(base) ? base : DEFAULT_FOLDER, moved = place === base ? '' : 'Your chosen folder can’t be used, so this is in Saved Images.';
    const start = name => chrome.downloads.download({ url, filename: `${place}/${!isPrivate && site ? site + '/' : ''}${name}`, conflictAction: 'uniquify', saveAs: false });
    const ext = /\.[^.]+$/.exec(file.name)?.[0] || '.png';
    const fallbackName = `image${ext}`;
    const retryDefault = e => {
      if (!/filename/i.test(e) || file.name === fallbackName) throw e;
      return start(fallbackName);
    };
    const download = async () => {
      named = pattern;
      const id = await start(named?.name || file.name).catch(e => {
        // A name the browser won't take must not cost the picture.
        if (!/filename/i.test(e)) throw e;
        if (named) {
          named = null;
          return start(file.name).catch(retryDefault);
        }
        return retryDefault(e);
      });
      let item;
      for (let i = 0; i < 600; i++) {
        [item] = await chrome.downloads.search({ id });
        if (!item || item.state !== 'in_progress') break;
        await sleep(50);
      }
      if (item?.state !== 'complete' || item.fileSize !== file.bytes) throw new Error(item?.error || 'incomplete');
      return item;
    };
    // Compute the fingerprint while the download runs, so saving is not delayed.
    const fpJob = isPrivate ? null : fingerprint(file);
    const item = await download().catch(e => {
      // Nor must a folder the browser or the disk won't take, such as one with a file in its place.
      if (place === DEFAULT_FOLDER || !/filename|FILE_/i.test(e)) throw e;
      moved = `Couldn’t save in ${place}, so this is in Saved Images.`;
      place = DEFAULT_FOLDER;
      return download();
    });
    const { id } = item;
    const savedName = item.filename.split(/[\\/]/).pop();
    const fp = await fpJob, dup = fp && await findEarlier(fp, item.filename);
    const small = !file.screenshot && Math.max(file.w, file.h) < 400;
    await toast(tabId, { tone: 'good', title: (file.screenshot ? 'Screenshot saved' : 'Saved') + (place === DEFAULT_FOLDER ? '' : ` to ${place}`), thumb: file.thumb,
      detail: `${savedName} · ${file.w} × ${file.h}${file.animated ? ' · kept animated' : ''}${file.cut ? ' · cut from a sheet of icons' : ''}${small ? '. Small preview: open the picture and save it there for a bigger one.' : ''}`,
      note: [moved, file.fallback, dup?.match && formatDuplicateNotice(dup.match)].filter(Boolean).join(' '),
      actions: [{ label: 'Undo', undo: id }, { label: file.animated ? 'Copy still' : 'Copy', copy: source }] });
    if (dup?.fp) {
      const gone = new Set(dup.goneIds);
      const hideName = !!(file.cover || file.hideName || named?.fromPage || (!named && file.fromTitle));
      await updateSaved((list, duplicates) => duplicates
        ? addSavedPicture(list.filter(e => !gone.has(e.id)), { fp: dup.fp, name: hideName ? '' : savedName, at: Date.now(), id })
        : null).catch(() => {});
    }
    return { path: item.filename, ...dup?.match ? { duplicate: { name: dup.match.name, at: dup.match.at } } : {} };
  } catch (e) {
    // The browser's own setting wins over ours, so all we can do is point at it.
    const asked = /USER_CANCELED/.test(e);
    await toast(tabId, asked ? { tone: 'warn', title: 'Not saved', detail: 'The save was cancelled. If your browser asks where to save every time, turn that off: click the PointSave icon, then Download settings.' }
      : { tone: 'bad', title: "The file didn't save", detail: String(e.message || e) });
    return { status: 'error', error: String(e) };
  }
}

// Deletes a picture we saved in the last few minutes, and nothing else.
async function undo(tabId, id, incognito) {
  try {
    const [item] = await chrome.downloads.search({ id });
    if (item?.byExtensionId !== chrome.runtime.id || item.state !== 'complete' || Date.now() - Date.parse(item.endTime) > 300000) throw new Error('not a recent save');
    await chrome.downloads.removeFile(id);
    await chrome.downloads.erase({ id });
    if (!incognito) await updateSaved(list => removeSavedPictureById(list, id)).catch(() => {});
    await toast(tabId, { tone: 'good', title: 'Deleted', detail: item.filename.split(/[\\/]/).pop() });
  } catch (e) {
    console.warn('PointSave undo:', e);
    await toast(tabId, { tone: 'bad', title: "Couldn't delete it", detail: 'The picture is still where it was saved, unless you moved it.' });
  }
}

// Nothing runs on any page until the user agrees on the welcome page. Loaded by background.js.
const SCRIPT = { id: 'content', matches: ['<all_urls>'], js: ['content.js'], runAt: 'document_start', allFrames: true, matchOriginAsFallback: true };
const agreed = async () => !!(await chrome.storage.local.get('agreed')).agreed;

// Makes the registration match the stored choice. Calls queue up, so events that race can't register twice.
let syncing = Promise.resolve();
const sync = () => syncing = syncing.catch(() => {}).then(async () => {
  const want = await agreed();
  const have = (await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT.id] })).length > 0;
  if (want && !have) await chrome.scripting.registerContentScripts([SCRIPT]);
  if (!want && have) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT.id] });
});

// Tabs that were already open don't get registered scripts until they reload.
async function injectOpenTabs() {
  for (const tab of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }))
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: SCRIPT.js }).catch(() => {});
}

// Shows the welcome page, without opening a second one.
let opening;
const openWelcome = () => opening ||= (async () => {
  const url = chrome.runtime.getURL('welcome.html');
  // Asks for our own page only, so no other tab's address is read before the user agrees.
  const [tab] = await chrome.tabs.query({ url });
  // An update can arrive while no window is open.
  if (!tab) return chrome.tabs.create({ url }).catch(() => chrome.windows.create({ url }));
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
})().finally(() => { opening = null; });

async function onInstalled(reason) {
  await sync(); // updates clear registered scripts
  if (await agreed()) return injectOpenTabs();
  // Ask on install, and once after updating from a version that never asked.
  const { welcomed } = await chrome.storage.local.get('welcomed');
  if (reason === 'install' || (reason === 'update' && !welcomed)) {
    await openWelcome();
    await chrome.storage.local.set({ welcomed: reason });
  }
}

const requests = {
  'turn-on': async () => { await chrome.storage.local.set({ agreed: true }); await sync(); await injectOpenTabs(); },
  // Scripts already running watch for this change, and stop themselves.
  'turn-off': async () => { await chrome.storage.local.set({ agreed: false }); await sync(); },
  welcome: openWelcome
};
// Only our own pages may ask.
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.to !== 'background' || !Object.hasOwn(requests, m.op) || !sender.url?.startsWith(chrome.runtime.getURL(''))) return;
  requests[m.op]().then(() => reply(true), e => { console.warn('PointSave:', e); reply(false); });
  return true;
});

sync().catch(e => console.warn('PointSave:', e));

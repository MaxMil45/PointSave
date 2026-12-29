(async () => {
  const { format, duplicates, folders } = await chrome.storage.local.get({ format: 'png', duplicates: true, folders: false });
  for (const r of document.querySelectorAll('[name=format]')) {
    r.checked = r.value === format;
    r.onchange = () => chrome.storage.local.set({ format: r.value });
  }
  const sites = document.getElementById('folders');
  sites.checked = folders === true;
  sites.onchange = () => chrome.storage.local.set({ folders: sites.checked });
  const saveTo = document.getElementById('saveTo');
  const listFolders = async () => {
    const { own, chosen } = readFolders(await chrome.storage.local.get(['saveFolders', 'saveFolder']));
    saveTo.replaceChildren(...[DEFAULT_FOLDER, ...own].map(name => new Option(name, name)));
    saveTo.value = chosen || DEFAULT_FOLDER;
  };
  await listFolders();
  saveTo.onchange = () => chrome.storage.local.set({ saveFolder: saveTo.value });
  document.getElementById('ownFolders').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('options.html#folders') });
  const dup = document.getElementById('duplicates');
  dup.checked = !!duplicates;
  dup.onchange = () => chrome.storage.local.set({ duplicates: dup.checked });
  document.getElementById('forget').onclick = async () => {
    await chrome.storage.local.remove('savedPictures');
    document.getElementById('forgotten').textContent = 'Forgotten';
  };
  const commands = await chrome.commands.getAll();
  const shortcut = name => commands.find(c => c.name === name)?.shortcut || '';
  const showKey = (id, name) => {
    const el = document.getElementById(id), key = shortcut(name);
    el.textContent = key || 'not set';
    el.classList.toggle('unset', !key);
    return !!key;
  };
  const allKeysSet = [showKey('key', 'save-image'), showKey('copyKey', 'copy-image'), showKey('coverKey', 'cover-image')].every(Boolean);
  document.getElementById('keys').classList.toggle('wanted', !allKeysSet);
  document.getElementById('keys').title = allKeysSet ? '' : 'Set the missing shortcut here';
  document.getElementById('folder').onclick = () => chrome.downloads.showDefaultFolder();
  document.getElementById('settings').onclick = () => chrome.tabs.create({ url: 'chrome://settings/downloads' });
  document.getElementById('keys').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  document.getElementById('names').onclick = () => chrome.runtime.openOptionsPage();

  const recent = document.getElementById('recent'), status = document.getElementById('recentStatus');
  let refresh = 0;
  async function listRecent() {
    const current = ++refresh;
    const search = () => chrome.downloads.search({
      urlRegex: `^blob:${location.origin}/[^#]+#saved$`, state: 'complete', exists: true, orderBy: ['-endTime'], limit: 12
    });
    try {
      // The first search asks the browser to check the disk. Wait for missing files to drop out.
      await search();
      await new Promise(resolve => setTimeout(resolve, 200));
      if (current !== refresh) return;
      const items = (await search()).filter(d => d.byExtensionId === chrome.runtime.id && !d.incognito && d.exists);
      if (current !== refresh) return;
      recent.replaceChildren();
      status.textContent = items.length ? '' : 'Pictures you save in normal windows will appear here.';
      for (const item of items.slice(0, 3)) {
        const row = document.createElement('li'), info = document.createElement('div');
        const name = document.createElement('b'), time = document.createElement('time'), button = document.createElement('button');
        name.textContent = name.title = item.filename.split(/[\\/]/).pop();
        time.dateTime = item.endTime;
        time.className = 'note';
        time.textContent = new Date(item.endTime).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
        button.textContent = 'Show in folder';
        button.setAttribute('aria-label', `Show in folder: ${name.textContent}`);
        button.onclick = () => chrome.downloads.show(item.id);
        info.append(name, time);
        row.dataset.id = item.id;
        row.append(info, button);
        recent.append(row);
      }
    } catch {
      if (current === refresh) status.textContent = 'Couldn’t load recent saves.';
    }
  }
  // Disk checks can finish after the list is painted.
  const changed = id => { if (recent.querySelector(`[data-id="${id}"]`)) listRecent(); };
  chrome.downloads.onChanged.addListener(delta => { if (delta.exists?.current === false) changed(delta.id); });
  chrome.downloads.onErased.addListener(changed);
  const show = async () => {
    const { agreed } = await chrome.storage.local.get('agreed');
    document.getElementById('ison').hidden = !agreed;
    document.getElementById('isoff').hidden = !!agreed;
    if (agreed) {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
      const failed = tab?.id != null && await chrome.action.getBadgeText({ tabId: tab.id }).catch(() => '') === '!';
      // The badge also marks a save that broke on an ordinary page, so ask the browser whether this one is off limits.
      const blocked = failed && !await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => true }).then(() => true, () => false);
      document.getElementById('pageBlocked').hidden = !blocked;
      listRecent();
    } else {
      document.getElementById('pageBlocked').hidden = true;
      refresh++; recent.replaceChildren(); status.textContent = '';
    }
  };
  const ask = async (op, trouble) => {
    const done = await chrome.runtime.sendMessage({ to: 'background', op }).catch(() => false);
    document.getElementById('problem').textContent = done ? '' : trouble;
    return done;
  };
  document.getElementById('setup').onclick = async () => { if (await ask('welcome', "The page didn't open. Try again.")) window.close(); };
  document.getElementById('turnoff').onclick = async () => {
    await ask('turn-off', "PointSave couldn't finish turning off. Restart your browser.");
    await show();
    document.getElementById('setup').focus();
  };
  chrome.storage.onChanged.addListener(changes => {
    if (changes.agreed) show();
    if (changes.format) for (const r of document.querySelectorAll('[name=format]')) r.checked = r.value === (changes.format.newValue || 'png');
    if (changes.folders) sites.checked = changes.folders.newValue === true;
    if (changes.saveFolder || changes.saveFolders) listFolders();
    if (changes.duplicates) dup.checked = changes.duplicates.newValue !== false;
  });
  await show();
})();

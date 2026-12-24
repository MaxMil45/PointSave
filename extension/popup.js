(async () => {
  const { format, duplicates } = await chrome.storage.local.get({ format: 'png', duplicates: true });
  for (const r of document.querySelectorAll('[name=format]')) {
    r.checked = r.value === format;
    r.onchange = () => chrome.storage.local.set({ format: r.value });
  }
  const dup = document.getElementById('duplicates');
  dup.checked = !!duplicates;
  dup.onchange = () => chrome.storage.local.set({ duplicates: dup.checked });
  document.getElementById('forget').onclick = async () => {
    await chrome.storage.local.remove('savedPictures');
    document.getElementById('forgotten').textContent = 'Forgotten';
  };
  const cmd = (await chrome.commands.getAll()).find(c => c.name === 'save-image');
  document.getElementById('key').textContent = cmd?.shortcut || 'no shortcut set';
  document.getElementById('folder').onclick = () => chrome.downloads.showDefaultFolder();
  document.getElementById('settings').onclick = () => chrome.tabs.create({ url: 'chrome://settings/downloads' });
  document.getElementById('keys').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });

  const show = async () => {
    const { agreed } = await chrome.storage.local.get('agreed');
    document.getElementById('ison').hidden = !agreed;
    document.getElementById('isoff').hidden = !!agreed;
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
    if (changes.duplicates) dup.checked = changes.duplicates.newValue !== false;
  });
  await show();
})();

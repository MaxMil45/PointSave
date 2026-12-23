(async () => {
  const { format } = await chrome.storage.local.get({ format: 'png' });
  for (const r of document.querySelectorAll('[name=format]')) {
    r.checked = r.value === format;
    r.onchange = () => chrome.storage.local.set({ format: r.value });
  }
  const cmd = (await chrome.commands.getAll()).find(c => c.name === 'save-image');
  document.getElementById('key').textContent = cmd?.shortcut || 'no shortcut set';
  document.getElementById('folder').onclick = () => chrome.downloads.showDefaultFolder();
  document.getElementById('settings').onclick = () => chrome.tabs.create({ url: 'chrome://settings/downloads' });
  document.getElementById('keys').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
})();

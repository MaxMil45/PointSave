const $ = id => document.getElementById(id);

async function show() {
  const { agreed, welcomed } = await chrome.storage.local.get(['agreed', 'welcomed']);
  const commands = await chrome.commands.getAll();
  const shortcut = commands.find(c => c.name === 'save-image')?.shortcut;
  const copy = commands.find(c => c.name === 'copy-image')?.shortcut;
  $('copyKey').textContent = copy || '';
  $('copyTip').hidden = !copy;
  $('key').textContent = shortcut || '';
  $('haskey').hidden = !shortcut; $('nokey').hidden = !!shortcut;
  $('updated').hidden = welcomed !== 'update';
  $('ask').hidden = !!agreed; $('on').hidden = !agreed;
}

$('agree').onclick = async () => {
  $('problem').textContent = '';
  if (!await chrome.runtime.sendMessage({ to: 'background', op: 'turn-on' }).catch(() => false)) {
    $('problem').textContent = "PointSave couldn't finish turning on. Close this page and restart your browser.";
    return;
  }
  await show();
  scrollTo(0, 0);
  document.querySelector('#on h1').focus(); // the button that had it is gone
};
$('keys').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
// Turned on or off somewhere else, or back from choosing a shortcut.
chrome.storage.onChanged.addListener(changes => { if (changes.agreed) show(); });
addEventListener('focus', show);
show();

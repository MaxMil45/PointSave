(async () => {
  const naming = document.getElementById('naming'), pattern = document.getElementById('pattern');
  const stored = await chrome.storage.local.get({ naming: false, namePattern: DEFAULT_PATTERN, nameCounter: 0 });
  let used = stored.nameCounter;
  naming.checked = stored.naming === true;
  pattern.value = stored.namePattern;

  // Made-up values, so the example shows every part.
  const sample = { site: 'example.com', title: 'Foxes in winter', name: 'IMG_2041', description: 'Red fox in the snow' };
  function show() {
    const { stem } = makeName(pattern.value, { ...sample, ...clockParts(new Date()), counter: counterText(used + 1) });
    const usual = `${sample.description}.png`;
    document.getElementById('state').textContent = !naming.checked ? 'Off. Names stay as usual, such as'
      : stem ? 'Example:' : 'Nothing to show, so the usual name is used, such as';
    document.getElementById('example').textContent = naming.checked && stem ? `${stem}.png` : usual;
    document.getElementById('count').textContent = `Next counter number: ${counterText(used + 1)}.`;
  }
  const keep = () => { show(); return chrome.storage.local.set({ naming: naming.checked, namePattern: pattern.value }); };
  naming.onchange = keep;
  pattern.oninput = keep;
  for (const button of document.querySelectorAll('[data-part]')) button.onclick = () => {
    const at = pattern.selectionStart, before = pattern.value.slice(0, at);
    const part = `${before && !/[\s._([-]$/.test(before) ? ' ' : ''}{${button.dataset.part}}`;
    pattern.setRangeText(part, at, pattern.selectionEnd, 'end');
    pattern.focus();
    keep();
  };
  document.getElementById('reset').onclick = () => chrome.storage.local.set({ nameCounter: 0 });
  chrome.storage.onChanged.addListener(changes => {
    if (changes.nameCounter) { used = changes.nameCounter.newValue || 0; show(); }
  });
  show();
})();

(async () => {
  const list = document.getElementById('folderList'), box = document.getElementById('newFolder'), status = document.getElementById('folderStatus');
  const read = async () => readFolders(await chrome.storage.local.get(['saveFolders', 'saveFolder']));
  async function show() {
    const { own, chosen } = await read(), names = [DEFAULT_FOLDER, ...own];
    // Keep the keyboard where it was when the list is drawn again.
    const at = list.contains(document.activeElement) && document.activeElement.type === 'radio' ? document.activeElement.value : null;
    list.replaceChildren(list.querySelector('legend'), ...names.map(name => {
      const row = document.createElement('div'), label = document.createElement('label'), radio = document.createElement('input');
      row.className = 'choice';
      radio.type = 'radio'; radio.name = 'saveFolder'; radio.value = name;
      radio.checked = name === (chosen || DEFAULT_FOLDER);
      radio.onchange = () => chrome.storage.local.set({ saveFolder: name });
      label.append(radio, ` ${name}`);
      row.append(label);
      if (name !== DEFAULT_FOLDER) {
        const button = document.createElement('button');
        button.type = 'button'; button.textContent = 'Remove';
        button.setAttribute('aria-label', `Remove ${name}`);
        button.onclick = () => remove(name);
        row.append(button);
      }
      return row;
    }));
    if (at) [...list.querySelectorAll('input')].find(r => r.value === at)?.focus();
  }
  async function remove(name) {
    const { own, chosen } = await read();
    await chrome.storage.local.set({ saveFolders: own.filter(f => f !== name), ...chosen === name ? { saveFolder: DEFAULT_FOLDER } : {} });
    status.textContent = `${name} removed from this list.${chosen === name ? ' Pictures now go to Saved Images.' : ''}`;
    box.focus();
  }
  document.getElementById('addFolder').onsubmit = async event => {
    event.preventDefault();
    const typed = box.value.trim(), name = cleanFolder(typed), { own } = await read();
    const same = [DEFAULT_FOLDER, ...own].find(f => sameFolder(f, name));
    const problem = !typed ? 'Type a folder name first.'
      : /[\\/:]/.test(typed) ? 'Use one name, without \\ / or :. Folders can only be inside Downloads.'
      : !name ? 'Windows or the browser won’t take that name. Try another.'
      : same ? `${same} is already in the list.`
      : own.length >= MAX_FOLDERS ? `You can have ${MAX_FOLDERS} folders of your own. Remove one first.` : '';
    box.setAttribute('aria-invalid', String(!!problem));
    box.focus();
    if (problem) { status.textContent = problem; return; }
    await chrome.storage.local.set({ saveFolders: [...own, name], saveFolder: name });
    box.value = '';
    status.textContent = name === typed ? `${name} added. Pictures will now save there.`
      : `Added as ${name}, so that it works as a folder name. Pictures will now save there.`;
  };
  chrome.storage.onChanged.addListener(changes => { if (changes.saveFolders || changes.saveFolder) show(); });
  await show();
  // The list is drawn after the page loads, so go to the section again.
  if (location.hash === '#folders') document.getElementById('folders').scrollIntoView();
})();

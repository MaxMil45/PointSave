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

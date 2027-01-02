// Runs in every frame at document_start: tracks the pointer and relays frame positions.
// Image finding and UI live in action.js and are injected only when the user saves, copies, or covers.
(() => {
  // A copy left behind by an update or reload can no longer reach the extension, so it is replaced.
  if (globalThis.__imageSaver?.alive?.()) return;
  globalThis.__imageSaver?.stop?.();
  let last = null, menu = null, action = null, code = null, passed = null;
  const lastRec = { t: 0, fine: 0, x: 0, y: 0, out: false };
  const menuRec = { t: 0, fine: 0, x: 0, y: 0, out: false };
  const listening = new AbortController(), how = { capture: true, passive: true, signal: listening.signal };

  const write = (r, e) => {
    r.t = Date.now();
    r.fine = performance.timeOrigin + e.timeStamp;
    r.x = e.clientX;
    r.y = e.clientY;
    r.out = false;
    return r;
  };
  const copy = r => r && { t: r.t, fine: r.fine, x: r.x, y: r.y, out: r.out };
  const seen = e => { if (e.isTrusted) last = write(lastRec, e); };
  const heard = [
    ['pointermove', seen],
    ['pointerover', seen],
    ['pointerdown', seen],
    // The mouse went into a frame, or out of this one.
    ['pointerout', e => { if (e.isTrusted && last && (!e.relatedTarget || e.relatedTarget instanceof HTMLIFrameElement)) last.out = true; }],
    ['contextmenu', e => { if (e.isTrusted) { menu = write(menuRec, e); last = write(lastRec, e); } }],
    ['message', e => {
      if (!code || e.data?.code !== code) return;
      e.stopImmediatePropagation();
      if (!e.data.up) { passed = { x: +e.data.x, y: +e.data.y }; return; }
      action?.passUpMessage?.(e, code);
    }],
    // A page brought back by the Back button may have missed being turned off.
    ['pageshow', e => { if (e.persisted) check().catch(() => {}); }]
  ];
  // Adding the same listener twice does nothing.
  const listen = () => { for (const [type, act] of heard) window.addEventListener(type, act, how); };
  listen();
  // Many ads are written into an empty frame with document.write(), which removes every listener. So add them again.
  const rewritten = new MutationObserver(listen);
  rewritten.observe(document, { childList: true });

  // Turning PointSave off stops everything here.
  function stop() {
    listening.abort(); rewritten.disconnect();
    action?.stop?.(); action = null;
    last = menu = null;
    chrome.storage?.onChanged.removeListener(changed);
    delete globalThis.__imageSaver;
  }
  const check = async () => { if (!(await chrome.storage.local.get('agreed')).agreed) stop(); };
  const changed = changes => { if (changes.agreed && !changes.agreed.newValue) stop(); };
  chrome.storage.onChanged.addListener(changed);

  globalThis.__imageSaver = {
    alive: () => !!chrome.runtime?.id, stop,
    // When zoomed in with a pinch, the snapshot shows only part of the window.
    pointer: useMenu => ({ p: copy(useMenu ? menu : last), width: innerWidth / visualViewport.scale, left: visualViewport.offsetLeft, top: visualViewport.offsetTop, title: document.title }),
    arm: c => { code = c; passed = null; },
    passedOn: c => (code === c ? passed : null),
    passUp: c => window.parent.postMessage({ code: c, up: true, x: 0, y: 0, k: 1 }, '*'),
    hideToast: () => action?.hideToast?.(),
    _attach: a => { action = a; },
    _setPassed: p => { passed = p; }
  };
  // It may have been turned off while this page was loading.
  check().catch(() => {});
})();

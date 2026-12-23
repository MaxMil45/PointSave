// Runs in every frame: remembers the pointer, finds the image under it, shows messages.
(() => {
  if (globalThis.__imageSaver) return;
  let last = null, menu = null, toastHost = null;

  const note = e => ({ t: Date.now(), x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY });
  for (const type of ['pointermove', 'pointerover', 'pointerdown'])
    window.addEventListener(type, e => { if (e.isTrusted) last = note(e); }, { capture: true, passive: true });
  window.addEventListener('contextmenu', e => { if (e.isTrusted) menu = last = note(e); }, { capture: true, passive: true });

  const shadowOf = el => {
    try { return el.shadowRoot || (el instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(el)); } catch { return null; }
  };

  // Some pictures are set to ignore the mouse. Switching that off for an instant lets us find them too.
  let reveal;
  function under(root, x, y, all) {
    if (!all) return root.elementsFromPoint(x, y);
    const before = [...root.adoptedStyleSheets];
    try {
      if (!reveal) { reveal = new CSSStyleSheet(); reveal.replaceSync('*{pointer-events:auto!important}'); }
      root.adoptedStyleSheets = [...before, reveal];
      return root.elementsFromPoint(x, y);
    } catch { return []; }
    finally { root.adoptedStyleSheets = before; }
  }

  function stackAt(root, x, y, all) {
    const out = [];
    for (const el of under(root, x, y, all)) {
      if (el.getRootNode() !== root || el === toastHost) continue;
      const shadow = shadowOf(el);
      if (shadow) out.push(...stackAt(shadow, x, y, all));
      out.push(el);
    }
    return out;
  }

  const abs = u => { try { return new URL(u, document.baseURI).href; } catch { return null; } };
  // Addresses can contain commas, so follow the browser's own rule: a comma ends an entry only after a space or size.
  const fromSrcset = s => [...(s || '').matchAll(/([^\s,]\S*[^\s,])(?:\s+([\d.]+)[wxh])?[^,]*(?:,|$)/g)]
    .map(m => ({ u: abs(m[1]), n: parseFloat(m[2]) || 1 })).sort((a, b) => b.n - a.n).map(p => p.u);

  // Splits "a, b(c, d), e" at the outer commas only.
  function splitList(text) {
    const out = [''];
    let depth = 0, quote = '';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '\\') { out[out.length - 1] += c + (text[++i] ?? ''); continue; }
      if (quote) { if (c === quote) quote = ''; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === ',' && !depth) { out.push(''); continue; }
      out[out.length - 1] += c;
    }
    return out.map(p => p.trim());
  }
  // Every address in one CSS image, sharpest first (image-set lists several).
  const cssUrls = text => [...text.matchAll(/url\((?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^)]*))\)\s*([\d.]*)/g)]
    .map(m => ({ u: abs((m[1] ?? m[2] ?? m[3]).replace(/\\(.)/g, '$1')), n: parseFloat(m[4]) || 1 }))
    .sort((a, b) => b.n - a.n).map(p => p.u);
  const LAZY = ['data-zoom-image', 'data-zoom', 'data-full', 'data-full-src', 'data-large', 'data-large-image', 'data-large-file', 'data-orig-file', 'data-old-hires',
    'data-original', 'data-hires', 'data-highres', 'data-src', 'data-lazy-src', 'data-lazy', 'data-image'];

  // Sites that say exactly where the full-size original is. Whatever comes back is still compared.
  function originals(img, src) {
    const thumb = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/([^?]+?)\/thumb\/([^?]+)\/[^/?]+(\?.*)?$/.exec(src);
    if (thumb) return [`https://upload.wikimedia.org/${thumb[1]}/${thumb[2]}`];
    if (/(^|\.)bing\.com$/.test(location.hostname)) {
      try {
        const u = JSON.parse(img.closest('[m]').getAttribute('m')).murl;
        if (/^https?:/.test(u)) return [u];
      } catch { /* not a search result */ }
    }
    const small = /^https:\/\/th\.wallhaven\.cc\/\w+\/(\w\w)\/(\w+)\.\w+$/.exec(src);
    if (small) return ['jpg', 'png'].map(e => `https://w.wallhaven.cc/full/${small[1]}/wallhaven-${small[2]}.${e}`);
    return [];
  }

  function imgUrls(img) {
    const list = [img.currentSrc || img.src];
    if (list[0]) list.push(...originals(img, list[0]));
    // Only the source the browser chose: other <source>s may be different crops.
    const sources = img.parentElement?.tagName === 'PICTURE' ? [...img.parentElement.querySelectorAll('source')] : [];
    const active = sources.find(s => fromSrcset(s.srcset).includes(img.currentSrc));
    list.push(...fromSrcset((active || img).getAttribute('srcset')).slice(0, 2));
    for (const a of LAZY) if (img.getAttribute(a)) list.push(abs(img.getAttribute(a)));
    for (const a of ['data-srcset', 'data-lazy-srcset']) list.push(...fromSrcset(img.getAttribute(a)).slice(0, 1));
    try { // Amazon: {"address": [width, height], ...}
      const sizes = Object.entries(JSON.parse(img.getAttribute('data-a-dynamic-image')) || {});
      list.push(...sizes.sort((a, b) => b[1][0] - a[1][0]).slice(0, 1).map(s => abs(s[0])));
    } catch { /* something else */ }
    // Only links that point straight at an image file, so ad links are never followed.
    const link = img.closest('a[href]')?.href;
    if (link && /^https?:[^?#]*\.(png|jpe?g|webp|avif|gif|bmp)([?#]|$)/i.test(link)) list.push(link);
    return list;
  }

  function boxOf(el, padding) {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    const k = el.offsetWidth ? r.width / el.offsetWidth : 1;
    const n = side => k * ((parseFloat(s[`border${side}Width`]) || 0) + (padding ? parseFloat(s[`padding${side}`]) || 0 : 0));
    return { x: r.x + n('Left'), y: r.y + n('Top'), w: r.width - n('Left') - n('Right'), h: r.height - n('Top') - n('Bottom'), k };
  }

  function visiblePart(el, box) {
    let { x, y } = box, r = x + box.w, b = y + box.h;
    const cut = q => { x = Math.max(x, q.left); y = Math.max(y, q.top); r = Math.min(r, q.right); b = Math.min(b, q.bottom); };
    cut({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    for (let p = el.parentNode; p; p = p.parentNode || p.host)
      if (p instanceof Element && p !== document.body && p !== document.documentElement && getComputedStyle(p).overflow !== 'visible')
        cut(p.getBoundingClientRect());
    return { x, y, w: Math.max(0, r - x), h: Math.max(0, b - y) };
  }

  const alpha = c => { const m = /rgba\(.*,\s*([\d.]+)\)/.exec(c); return m ? +m[1] : 1; };
  function backdrop(el) {
    for (let p = el; p; p = p.parentNode || p.host)
      if (p instanceof Element) { const c = getComputedStyle(p).backgroundColor; if (alpha(c) > 0.9) return c; }
    return '#fff';
  }

  // Mirrored pictures must be compared mirrored. The saved file stays the normal way round.
  function mirrored(el) {
    let m = new DOMMatrix();
    for (let p = el; p; p = p.parentNode || p.host) if (p instanceof Element) {
      const s = getComputedStyle(p);
      if (s.scale && s.scale !== 'none') { const [x, y = x] = s.scale.split(' ').map(Number); m = new DOMMatrix([x, 0, 0, y, 0, 0]).multiply(m); }
      if (s.transform !== 'none') { const t = new DOMMatrix(s.transform); m = new DOMMatrix([t.a, t.b, t.c, t.d, 0, 0]).multiply(m); }
    }
    const straight = Math.abs(m.b) + Math.abs(m.c) < 0.01;
    return { x: straight && m.a < 0, y: straight && m.d < 0 };
  }

  // A drawing made of page elements takes its colours and shared shapes from the page, so copy those in too.
  const PASSED_ON = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'clip-rule',
    'visibility', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'letter-spacing'];
  const OWN = { opacity: '1', display: 'inline', 'clip-path': 'none', mask: 'none', filter: 'none', 'stop-color': 'rgb(0, 0, 0)', 'stop-opacity': '1', 'dominant-baseline': 'auto' };
  function styledCopy(el) {
    const copy = el.cloneNode(true), from = [el, ...el.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll('*')];
    if (from.length < 4000) from.forEach((node, i) => {
      const s = getComputedStyle(node), up = i && getComputedStyle(node.parentElement);
      const set = (name, value) => { if (value) to[i].style.setProperty(name, value); };
      for (const name of PASSED_ON) {
        const v = s.getPropertyValue(name);
        // Leave inherited and "current colour" values open, so a shared shape takes on the colour of the place using it.
        if ((!i && el instanceof SVGSVGElement || up && v !== up.getPropertyValue(name)) && !/currentcolor/i.test(node.getAttribute(name) || '')) set(name, v);
      }
      for (const [name, usual] of Object.entries(OWN)) {
        const v = s.getPropertyValue(name);
        if (i && v !== usual && !(name === 'display' && v !== 'none')) set(name, v);
      }
    });
    return copy;
  }
  function svgText(el, box) {
    const copy = styledCopy(el), have = new Set([...copy.querySelectorAll('[id]')].map(n => n.id));
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    copy.append(defs);
    for (let round = 0; round < 5; round++) {
      const text = new XMLSerializer().serializeToString(copy);
      const missing = [...new Set([...text.matchAll(/(?:href="|url\((?:&quot;|["'])?)#([^"')&]+)/g)].map(m => m[1]))].filter(id => !have.has(id));
      if (!missing.length) break;
      for (const id of missing) {
        have.add(id);
        const part = el.getRootNode().getElementById?.(id) || document.getElementById(id);
        if (part instanceof SVGElement && !part.contains(el)) defs.append(styledCopy(part));
      }
    }
    copy.setAttribute('width', box.w); copy.setAttribute('height', box.h);
    copy.style.color = getComputedStyle(el).color;
    copy.style.transform = 'none'; copy.style.position = 'static'; copy.style.margin = '0';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  }

  // Everything this element shows, front to back.
  function describe(el) {
    const style = getComputedStyle(el);
    const make = (kind, urls, box, fit) => ({
      kind, urls: [...new Set(urls.filter(Boolean))], box, fit, clip: visiblePart(el, box), backdrop: backdrop(el), flip: mirrored(el),
      originals: el instanceof HTMLImageElement ? originals(el, el.currentSrc || el.src) : [],
      name: el.getAttribute('alt') || el.getAttribute('aria-label') || ''
    });
    if (el instanceof HTMLImageElement || (el instanceof HTMLInputElement && el.type === 'image')) {
      const urls = (el instanceof HTMLImageElement ? imgUrls(el) : [el.src]).filter(Boolean);
      const isBlank = el.naturalWidth <= 2 && el.naturalHeight <= 2 && urls.length < 2;
      if (urls.length && !isBlank)
        return [make('image', urls, boxOf(el, true), { mode: 'img', size: style.objectFit, pos: style.objectPosition })];
    }
    if (el instanceof HTMLObjectElement || el instanceof HTMLEmbedElement) {
      const src = el.data || el.src;
      if (/^image\//.test(el.type) || /^[^?#]*\.(png|jpe?g|webp|avif|gif|bmp|svg)([?#]|$)/i.test(src || ''))
        return [make('image', [src], boxOf(el, true), { mode: 'img', size: style.objectFit, pos: style.objectPosition })];
    }
    const plain = () => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, k: 1 }; };
    if (el instanceof SVGImageElement)
      return [make('image', [abs(el.href.baseVal)], plain(), { mode: 'img', size: 'contain', pos: '50% 50%' })];
    if (el instanceof HTMLCanvasElement || el instanceof HTMLVideoElement) {
      const box = boxOf(el, true), video = el instanceof HTMLVideoElement;
      let data = null;
      try {
        let c = el;
        if (video) { c = document.createElement('canvas'); c.width = el.videoWidth; c.height = el.videoHeight; c.getContext('2d').drawImage(el, 0, 0); }
        data = c.toDataURL('image/png');
      } catch { /* protected: only a screenshot is possible */ }
      const shown = make(video ? 'video' : 'canvas', [data], box, { mode: 'img', size: style.objectFit, pos: style.objectPosition });
      // Before a video is played, its cover picture is what you see.
      if (video && el.poster && !el.played.length)
        return [{ ...make('image', [el.poster], box, { mode: 'img', size: 'contain', pos: '50% 50%' }) }, ...data?.length > 10 ? [shown] : []];
      if (box.w >= 32 && box.h >= 32) return [shown];
    }
    if (el instanceof SVGSVGElement) {
      const box = plain();
      if (box.w >= 48 && box.h >= 48) return [{ ...make('image', [svgText(el, box)], box, { mode: 'img', size: 'contain', pos: '50% 50%' }), drawing: true }];
    }
    const out = [];
    for (const s of [getComputedStyle(el, '::before'), getComputedStyle(el, '::after'), style]) {
      const own = s === style;
      if (!own && s.content === 'none') continue;
      const drawn = cssUrls(s.content);
      if (drawn.length) out.push(make('image', drawn, boxOf(el, true), { mode: 'img', size: 'none', pos: '0% 0%' }));
      const sizes = splitList(s.backgroundSize), places = splitList(s.backgroundPosition);
      splitList(s.backgroundImage).forEach((layer, i) => {
        const urls = cssUrls(layer);
        if (urls.length) out.push({ ...make('background', urls, boxOf(el, false), { mode: 'bg', size: sizes[i % sizes.length], pos: places[i % places.length] }), own });
      });
    }
    return out;
  }

  // A click layer can sit on top of an ad's frame, so the frame never sees the mouse itself.
  // The page passes the position down, marked with a one-time code only our own scripts know.
  let below = [], code = null, passed = null;
  function* everyFrame(root) {
    yield* root.querySelectorAll('iframe');
    for (const el of root.querySelectorAll('*')) { const s = shadowOf(el); if (s) yield* everyFrame(s); }
  }
  window.addEventListener('message', e => {
    if (!code || e.data?.code !== code) return;
    e.stopImmediatePropagation();
    const { up, x, y, k } = e.data;
    if (!up) { passed = { x: +x, y: +y }; return; }
    // Going up: a frame asks where it sits, and each page adds the position of the frame inside itself.
    for (const el of everyFrame(document)) if (el.contentWindow === e.source) {
      const b = boxOf(el, true), at = { x: b.x + x * b.k, y: b.y + y * b.k, k: k * b.k };
      if (window === window.top) passed = at; else window.parent.postMessage({ code, up, ...at }, '*');
      return;
    }
  }, true);
  const arm = c => { code = c; passed = null; };
  const passedOn = c => (code === c ? passed : null);
  function passDown(c, i) { const b = below[i]; b?.el.contentWindow?.postMessage({ code: c, x: b.x, y: b.y }, '*'); }
  function passUp(c) { window.parent.postMessage({ code: c, up: true, x: 0, y: 0, k: 1 }, '*'); }

  const inside = (el, box) => {
    for (let n = el; n; n = n.assignedSlot || n.parentNode || n.host) if (n === box) return true;
    return false;
  };

  function scan(p, all) {
    // An element's background hides what is behind it, but never what is inside it. That matters because
    // an invisible ::before/::after layer makes the browser list the box in front of its own picture.
    const covers = [], found = { solid: [], behind: [], small: [], covered: [] };
    for (const el of stackAt(document, p.x, p.y, all)) {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const covered = covers.some(c => !inside(el, c));
      if (el instanceof HTMLIFrameElement) {
        const b = boxOf(el, true);
        if (!covered) { found.solid.push({ el, frame: { x: (p.x - b.x) / b.k, y: (p.y - b.y) / b.k } }); covers.push(el); }
        continue;
      }
      const hits = describe(el).map(h => ({ ...h, el }));
      const isBig = h => h.box.w >= 40 && h.box.h >= 40, big = hits.filter(isBig);
      if (covered) { found.covered.push(...big.map(h => ({ ...h, guess: true }))); continue; }
      found.solid.push(...big.filter(h => !h.own));
      found.behind.push(...big.filter(h => h.own)); // a picture inside this box is drawn over its background
      found.small.push(...hits.filter(h => !isBig(h)));
      if (big.length || (!hits.length && alpha(getComputedStyle(el).backgroundColor) > 0.9)) covers.push(el);
    }
    return found;
  }

  // Everything that could be the picture, most likely first. Ones that look covered are marked as guesses:
  // styling can fool us, so the comparison with the screen decides.
  function find(p) {
    const a = scan(p, false), b = scan(p, true);
    const seen = new Set(), fresh = h => { const key = h.frame ? h.el : `${h.kind} ${h.urls[0]}`; return !seen.has(key) && seen.add(key); };
    const list = [...a.solid, ...(a.solid.length ? [] : b.solid), ...a.behind, ...a.small, ...a.covered, ...b.solid, ...b.behind, ...b.covered].filter(fresh);
    // A play button or icon drawn on a much bigger picture: the picture is what's wanted.
    const area = h => h.box ? h.box.w * h.box.h : 0;
    if (list[0]?.drawing) {
      const i = list.findIndex(h => !h.drawing && area(h) > 6 * area(list[0]));
      if (i > 0) list.unshift(...list.splice(i, 1));
    }
    list.length = Math.min(list.length, 6);
    below = list.map(h => h.frame && { el: h.el, ...h.frame });
    return list.map(({ el, frame, ...h }, i) => frame ? { frame: i } : { ...h, title: document.title, page: location.href });
  }

  async function read(url) {
    try {
      const blob = await (await fetch(url, { credentials: 'same-origin' })).blob();
      return await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(blob); });
    } catch { return null; }
  }

  // Our own message must not end up in the snapshot.
  async function hideToast() {
    if (!toastHost) return;
    toastHost.remove(); toastHost = null;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }

  function toast({ tone, title, detail, thumb, actions = [] }) {
    toastHost?.remove();
    const css = (el, s) => { el.style.cssText = s; return el; };
    const host = toastHost = css(document.createElement('div'), 'all:initial;position:fixed;inset:auto 20px 20px auto;margin:0;padding:0;border:0;background:none;z-index:2147483647');
    const edge = { good: '#3fb950', warn: '#e3a008', bad: '#f05252', busy: '#7aa2f7' }[tone];
    const card = css(document.createElement('div'), `display:flex;gap:12px;align-items:center;max-width:380px;padding:12px 14px;border-radius:10px;background:#1c1f24;color:#fff;font:14px/1.4 "Segoe UI",sans-serif;box-shadow:0 6px 24px #0006;border-left:5px solid ${edge}`);
    card.setAttribute('role', 'status');
    if (thumb) {
      const i = css(new Image(), 'width:56px;height:56px;object-fit:contain;background:#fff2;border-radius:6px;flex:none');
      i.onerror = () => i.remove(); i.src = thumb; card.append(i);
    }
    const text = document.createElement('div');
    const h = css(document.createElement('div'), 'font-weight:600'); h.textContent = title;
    const d = css(document.createElement('div'), 'opacity:.8;font-size:13px;overflow-wrap:anywhere'); d.textContent = detail || '';
    text.append(h, d);
    for (const a of actions) {
      const b = css(document.createElement('button'), 'margin:8px 8px 0 0;padding:5px 10px;border:0;border-radius:6px;background:#2563eb;color:#fff;font:600 13px "Segoe UI",sans-serif;cursor:pointer');
      b.textContent = a.label;
      b.onclick = e => { if (e.isTrusted) { host.remove(); chrome.runtime.sendMessage({ to: 'background', op: 'store', file: a.file }); } };
      text.append(b);
    }
    card.append(text);
    host.attachShadow({ mode: 'closed' }).append(card);
    document.documentElement.append(host);
    try { host.popover = 'manual'; host.showPopover(); css(host, host.style.cssText + ';display:block'); } catch { /* still visible through z-index */ }
    setTimeout(() => host.remove(), actions.length ? 15000 : 4000);
  }

  globalThis.__imageSaver = {
    pointer: useMenu => ({ p: useMenu ? menu : last, width: innerWidth }),
    find, read, arm, passDown, passUp, passedOn, hideToast, toast
  };
})();

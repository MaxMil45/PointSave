// Runs in every frame: remembers the pointer, finds the image under it, shows messages.
(() => {
  // A copy left behind by an update or reload can no longer reach the extension, so it is replaced.
  if (globalThis.__imageSaver?.alive?.()) return;
  globalThis.__imageSaver?.stop?.();
  let last = null, menu = null, toastHost = null;
  const listening = new AbortController(), how = { capture: true, passive: true, signal: listening.signal };

  const note = e => ({ t: Date.now(), fine: performance.timeOrigin + e.timeStamp, x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY });
  const seen = e => { if (e.isTrusted) last = note(e); };
  const heard = {
    pointermove: seen, pointerover: seen, pointerdown: seen,
    // The mouse went into a frame, or out of this one.
    pointerout: e => { if (e.isTrusted && last && (!e.relatedTarget || e.relatedTarget instanceof HTMLIFrameElement)) last.out = true; },
    contextmenu: e => { if (e.isTrusted) menu = last = note(e); },
    message: e => passing(e),
    // A page brought back by the Back button may have missed being turned off.
    pageshow: e => { if (e.persisted) check().catch(() => {}); }
  };
  // Adding the same listener twice does nothing.
  const listen = () => { for (const [type, act] of Object.entries(heard)) window.addEventListener(type, act, how); };
  listen();
  // Many ads are written into an empty frame with document.write(), which removes every listener. So add them again.
  const rewritten = new MutationObserver(listen);
  rewritten.observe(document, { childList: true });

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
        if (/^https?:/.test(u) && abs(u)) return [abs(u)];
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
    const link = abs(img.closest('a[href]')?.getAttribute('href') || '#');
    const gallery = img.closest('[data-pswp-src]')?.getAttribute('data-pswp-src');
    if (gallery) list.push(abs(gallery));
    if (link && /^https?:[^?#]*\.(png|jpe?g|webp|avif|gif|bmp)([?#]|$)/i.test(link)) list.push(link);
    return list;
  }

  // The next element out, as drawn: through shadow roots and the slots their contents sit in.
  // The page can't see the slots of a closed shadow root, but we can look for ours in there.
  const closedSlot = p => {
    const box = p.parentNode;
    if (!(box instanceof HTMLElement) || box.shadowRoot) return null;
    return [...shadowOf(box)?.querySelectorAll('slot') || []].find(s => s.assignedNodes().includes(p));
  };
  const outer = p => p.assignedSlot || closedSlot(p) || p.parentNode || p.host;

  function boxOf(el, padding) {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    const k = el.offsetWidth ? r.width / el.offsetWidth : 1, ky = el.offsetHeight ? r.height / el.offsetHeight : k;
    const n = side => (/^[TB]/.test(side) ? ky : k) * ((parseFloat(s[`border${side}Width`]) || 0) + (padding ? parseFloat(s[`padding${side}`]) || 0 : 0));
    return { x: r.x + n('Left'), y: r.y + n('Top'), w: r.width - n('Left') - n('Right'), h: r.height - n('Top') - n('Bottom'), k };
  }

  function visiblePart(el, box) {
    let { x, y } = box, r = x + box.w, b = y + box.h;
    const cut = q => { x = Math.max(x, q.left); y = Math.max(y, q.top); r = Math.min(r, q.right); b = Math.min(b, q.bottom); };
    cut({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    // A box only cuts off what is positioned inside it: fixed and absolute pictures escape some of the boxes around them.
    const onTop = e => e.matches(':modal, :popover-open, :fullscreen');
    const trim = (e, s) => { // clip-path: inset(top right bottom left)
      const m = /^inset\(([^)]*?)(?: round .*)?\)/.exec(s.clipPath);
      if (!m) return;
      const q = e.getBoundingClientRect(), v = m[1].trim().split(/\s+/), [t, ri = t, bo = t, le = ri] = v;
      const len = (a, full) => (parseFloat(a) || 0) * (a.endsWith('%') ? full / 100 : 1);
      cut({ left: q.left + len(le, q.width), top: q.top + len(t, q.height), right: q.right - len(ri, q.width), bottom: q.bottom - len(bo, q.height) });
    };
    const own = getComputedStyle(el);
    let pos = own.position;
    trim(el, own);
    for (let p = onTop(el) ? null : outer(el); p; p = outer(p)) {
      if (!(p instanceof Element) || p === document.body || p === document.documentElement) continue;
      const s = getComputedStyle(p);
      trim(p, s);
      const holds = s.transform !== 'none' || s.filter !== 'none' || s.perspective !== 'none' || s.translate !== 'none' || s.scale !== 'none' || s.rotate !== 'none'
        || (s.backdropFilter || 'none') !== 'none' || /paint|layout|strict|content/.test(s.contain) || /transform|filter|perspective/.test(s.willChange);
      if (!holds && (pos === 'fixed' || (pos === 'absolute' && s.position === 'static'))) continue;
      const q = p.getBoundingClientRect(), all = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };
      if (s.overflowX !== 'visible') cut({ ...all, left: q.left, right: q.right });
      if (s.overflowY !== 'visible') cut({ ...all, top: q.top, bottom: q.bottom });
      pos = s.position;
      if (onTop(p)) break;
    }
    return { x, y, w: Math.max(0, r - x), h: Math.max(0, b - y) };
  }

  const alpha = c => { const m = /(?:rgba\([^)]*,|\/)\s*([\d.]+)(%?)\s*\)/.exec(c); return m ? m[1] / (m[2] ? 100 : 1) : 1; };
  function backdrop(el) {
    for (let p = el; p; p = outer(p))
      if (p instanceof Element) { const c = getComputedStyle(p).backgroundColor; if (alpha(c) > 0.9) return c; }
    return '#fff';
  }

  // Mirrored pictures must be compared mirrored. The saved file stays the normal way round.
  // Turned ones too: the snapshot gets turned back.
  function mirrored(el) {
    let m = new DOMMatrix();
    for (let p = el; p; p = outer(p)) if (p instanceof Element) {
      const s = getComputedStyle(p);
      // CSS applies translate, rotate, scale, then transform, so prepend in reverse order while walking up.
      if (s.transform !== 'none') { const t = new DOMMatrix(s.transform); m = new DOMMatrix([t.a, t.b, t.c, t.d, 0, 0]).multiply(m); }
      if (s.scale && s.scale !== 'none') { const [x, y = x] = s.scale.split(' ').map(Number); m = new DOMMatrix([x, 0, 0, y, 0, 0]).multiply(m); }
      if (s.rotate && s.rotate !== 'none') m = new DOMMatrix().rotate(parseFloat(s.rotate.split(' ').pop())).multiply(m);
    }
    const straight = Math.abs(m.b) + Math.abs(m.c) < 0.01;
    const flip = { x: straight && m.a < 0, y: straight && m.d < 0 };
    if (!straight && el.offsetWidth && Math.abs(m.a * m.d - m.b * m.c) > 0.01) flip.turn = { a: m.a, b: m.b, c: m.c, d: m.d };
    return flip;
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
    const w = el.width.baseVal.value, h = el.height.baseVal.value;
    if (!copy.hasAttribute('viewBox') && w && h) copy.setAttribute('viewBox', `0 0 ${w} ${h}`);
    copy.setAttribute('width', box.w); copy.setAttribute('height', box.h);
    copy.style.color = getComputedStyle(el).color;
    copy.style.transform = 'none'; copy.style.position = 'static'; copy.style.margin = '0';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  }

  // Dark modes often show pictures as negatives. Twice inverted is normal again.
  function inverted(el) {
    let odd = false;
    for (let p = el; p; p = outer(p)) if (p instanceof Element)
      for (const m of getComputedStyle(p).filter.matchAll(/invert\(([\d.]+)\)/g)) if (+m[1] > 0.5) odd = !odd;
    return odd;
  }

  // The picture's box as it was before turning, measured from its middle, which turning leaves where it is.
  function unturned(el, padding) {
    const s = getComputedStyle(el), r = el.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    const n = side => (parseFloat(s[`border${side}Width`]) || 0) + (padding ? parseFloat(s[`padding${side}`]) || 0 : 0);
    return { cx: r.x + r.width / 2, cy: r.y + r.height / 2, box: { x: n('Left') - w / 2, y: n('Top') - h / 2, w: w - n('Left') - n('Right'), h: h - n('Top') - n('Bottom'), k: 1 } };
  }

  const COLOR = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/i;
  // Effective opacity of `e` relative to `target` (stops at any shared ancestor).
  function relOpacity(e, target) {
    let op = 1;
    for (let p = e; p instanceof Element && (!target || !inside(target, p)); p = outer(p)) {
      const v = parseFloat(getComputedStyle(p).opacity);
      if (!Number.isNaN(v)) op *= v;
    }
    return op;
  }
  function fixedOutside(e, target) {
    for (let p = e; p instanceof Element && !inside(target, p); p = outer(p))
      if (getComputedStyle(p).position === 'fixed') return true;
    return false;
  }
  function linearAngle(head, w, h) {
    const clean = head.replace(/\bin\s+\S+(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?/i, '').trim();
    if (!clean) return null;
    const ang = /^(-?[\d.]+)(deg|rad|grad|turn)$/i.exec(clean);
    if (ang) {
      const k = { deg: Math.PI / 180, rad: 1, grad: Math.PI / 200, turn: Math.PI * 2 }[ang[2].toLowerCase()];
      const rad = parseFloat(ang[1]) * k;
      return [Math.sin(rad), -Math.cos(rad)];
    }
    if (/^to\s+/i.test(clean)) {
      const sx = /\bright\b/i.test(clean) ? 1 : /\bleft\b/i.test(clean) ? -1 : 0;
      const sy = /\bbottom\b/i.test(clean) ? 1 : /\btop\b/i.test(clean) ? -1 : 0;
      if (!sx && !sy) return null;
      const dx = sx && sy ? sx * h : sx, dy = sx && sy ? sy * w : sy, len = Math.hypot(dx, dy) || 1;
      return [dx / len, dy / len];
    }
    return null;
  }
  function stopPos(text, len) {
    const m = /^(-?[\d.]+)(%|px)$/.exec(text);
    return m ? parseFloat(m[1]) * (m[2] === '%' ? len / 100 : 1) : null;
  }
  // Alpha of a single CSS backgroundImage layer at (x, y). Real images or unknown syntax return 1 (opaque).
  // With `minOnly`, returns the lowest alpha anywhere in the layer (to tell if a gradient is opaque everywhere).
  function layerAlpha(layer, rect, x, y, bgSize, minOnly = false) {
    if (!layer || layer === 'none') return 0;
    const m = /^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/i.exec(layer);
    if (!m) return 1;
    const repeating = !!m[1], kind = m[2].toLowerCase(), args = splitList(m[3]);
    let start = 0, dir = [0, 1];
    if (kind === 'linear' && args.length > 1 && !COLOR.test(args[0])) {
      const parsed = linearAngle(args[0], rect.width, rect.height);
      if (parsed) { dir = parsed; start = 1; }
      else if (/^in\s+/i.test(args[0])) start = 1;
      else return 1;
    } else if (kind !== 'linear' && args.length > 1 && !COLOR.test(args[0])) {
      start = 1;
    }
    const stops = [], len = Math.abs(rect.width * dir[0]) + Math.abs(rect.height * dir[1]);
    let canInterpolate = kind === 'linear' && !minOnly && len > 0 && /^(auto|100%(\s+100%)?|cover|contain)$/i.test(bgSize.trim());
    for (const raw of args.slice(start)) {
      const cm = COLOR.exec(raw);
      if (!cm) continue; // colour hint
      const a = alpha(cm[0]);
      const rest = raw.slice(cm.index + cm[0].length).trim().split(/\s+/).filter(Boolean);
      if (!rest.length) { stops.push({ a, p: null }); continue; }
      for (const tok of rest) {
        const p = stopPos(tok, len);
        if (p === null) canInterpolate = false;
        stops.push({ a, p });
      }
    }
    if (!stops.length) return 1;
    if (minOnly) return Math.min(...stops.map(s => s.a));
    if (!canInterpolate) return Math.max(...stops.map(s => s.a));
    if (stops[0].p === null) stops[0].p = 0;
    if (stops[stops.length - 1].p === null) stops[stops.length - 1].p = len;
    let prev = stops[0].p;
    for (let i = 1; i < stops.length; i++) {
      if (stops[i].p !== null) {
        if (stops[i].p < prev) stops[i].p = prev;
        prev = stops[i].p;
      } else {
        let j = i + 1;
        while (j < stops.length && stops[j].p === null) j++;
        const end = Math.max(prev, stops[j].p);
        for (let k = i; k < j; k++) stops[k].p = prev + (end - prev) * (k - i + 1) / (j - i + 1);
        stops[j].p = end;
        prev = end;
        i = j;
      }
    }
    let pos = (x - (rect.left + rect.width / 2)) * dir[0] + (y - (rect.top + rect.height / 2)) * dir[1] + len / 2;
    if (repeating) {
      const first = stops[0].p, span = stops[stops.length - 1].p - first;
      if (span <= 0) return Math.max(...stops.map(s => s.a));
      pos = first + (((pos - first) % span) + span) % span;
    }
    if (pos <= stops[0].p) return stops[0].a;
    for (let i = 1; i < stops.length; i++) {
      if (pos <= stops[i].p) {
        const d = stops[i].p - stops[i - 1].p;
        return d > 0 ? stops[i - 1].a + (stops[i].a - stops[i - 1].a) * (pos - stops[i - 1].p) / d : stops[i].a;
      }
    }
    return stops[stops.length - 1].a;
  }
  function bgAlpha(e, s, x, y, minOnly = false) {
    let keep = 1 - alpha(s.backgroundColor);
    if (s.backgroundImage !== 'none' && keep > 0) {
      const rect = e.getBoundingClientRect(), sizes = splitList(s.backgroundSize);
      for (const [i, layer] of splitList(s.backgroundImage).entries())
        keep *= 1 - layerAlpha(layer, rect, x, y, sizes[i % sizes.length] || 'auto', minOnly);
    }
    return 1 - keep;
  }

  // Which parts of the picture nothing solid is lying over, as a grid. Lets a picture mostly hidden
  // by a header, headline or panel be checked on the parts that do show, while letting light see-through
  // scrims pass as long as the combined shading stays under 55%.
  const GRID = 16;
  function uncovered(el, clip) {
    const out = [];
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const x = clip.x + clip.w * (i + 0.5) / GRID, y = clip.y + clip.h * (j + 0.5) / GRID;
      const stack = stackAt(document, x, y), at = stack.indexOf(el);
      if (at < 0) { out.push(0); continue; }
      let keep = 1;
      for (const e of stack.slice(0, at)) {
        if (inside(e, el)) continue;
        if (/^(img|video|canvas|iframe|svg|object|embed)$/i.test(e.tagName)) { keep = 0; break; }
        if ([...e.childNodes].some(c => c.nodeType === 3 && c.data.trim())) { keep = 0; break; } // words
        if (inside(el, e)) {
          // An ancestor's own background sits behind its children; only its pseudo-elements can cover them.
          for (const pseudo of ['::before', '::after']) {
            const ps = getComputedStyle(e, pseudo);
            if (ps.content === 'none') continue;
            if (ps.backdropFilter && ps.backdropFilter !== 'none') { keep = 0; break; }
            const po = parseFloat(ps.opacity);
            keep *= 1 - bgAlpha(e, ps, x, y) * (Number.isNaN(po) ? 1 : po);
          }
          if (keep <= 0.45) break;
          continue;
        }
        const s = getComputedStyle(e);
        if (s.backdropFilter && s.backdropFilter !== 'none') { keep = 0; break; }
        const op = bgAlpha(e, s, x, y) * relOpacity(e, el);
        if (op >= 0.05 && fixedOutside(e, el)) { keep = 0; break; }
        keep *= 1 - op;
        if (keep <= 0.45) break;
      }
      out.push(keep > 0.45 ? 1 : 0);
    }
    const n = out.reduce((a, b) => a + b);
    return n > GRID * GRID * 0.04 && n < GRID * GRID ? out : null;
  }

  // Everything this element shows, front to back.
  function describe(el) {
    const style = getComputedStyle(el);
    const make = (kind, urls, box, fit) => ({
      kind, urls: [...new Set(urls.filter(Boolean))], box, fit, clip: visiblePart(el, box), backdrop: backdrop(el), flip: mirrored(el), invert: inverted(el), crisp: style.imageRendering === 'pixelated',
      originals: el instanceof HTMLImageElement ? originals(el, el.currentSrc || el.src) : [],
      name: el.getAttribute('alt') || el.getAttribute('aria-label') || ''
    });
    if (el instanceof HTMLImageElement || (el instanceof HTMLInputElement && el.type === 'image')) {
      const urls = (el instanceof HTMLImageElement ? imgUrls(el) : [el.src]).filter(Boolean);
      // A width of 0 means broken or still loading. That still counts: what's behind it isn't what was pointed at.
      const isBlank = el.naturalWidth > 0 && el.naturalWidth <= 2 && el.naturalHeight <= 2 && urls.length < 2;
      if (urls.length && !isBlank)
        return [make('image', urls, boxOf(el, true), { mode: 'img', size: style.objectFit, pos: style.objectPosition })];
    }
    if (el instanceof HTMLObjectElement || el instanceof HTMLEmbedElement) {
      const src = abs(el.data || el.src);
      if (/^image\//.test(el.type) || /^[^?#]*\.(png|jpe?g|webp|avif|gif|bmp|svg)([?#]|$)/i.test(src || ''))
        return [make('image', [src], boxOf(el, true), { mode: 'img', size: style.objectFit, pos: style.objectPosition })];
    }
    const svgFit = e => ({ mode: 'img', size: { none: 'fill', slice: 'cover' }[/none|slice/.exec(e.getAttribute('preserveAspectRatio'))?.[0]] || 'contain', pos: '50% 50%' });
    const plain = () => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, k: 1 }; };
    if (el instanceof SVGImageElement)
      return [make('image', [abs(el.href.baseVal)], plain(), svgFit(el))];
    if (el instanceof HTMLCanvasElement || el instanceof HTMLVideoElement) {
      const box = boxOf(el, true), video = el instanceof HTMLVideoElement;
      const unloaded = video && (el.readyState < 2 || !el.videoWidth || !el.videoHeight);
      let data = null;
      if (!unloaded) try {
        let c = el;
        if (video) { c = document.createElement('canvas'); c.width = el.videoWidth; c.height = el.videoHeight; c.getContext('2d').drawImage(el, 0, 0); }
        data = c.toDataURL('image/png');
      } catch { /* protected: only a screenshot is possible */ }
      const shown = { ...make(video ? 'video' : 'canvas', [data], box, { mode: 'img', size: style.objectFit, pos: style.objectPosition }), ...unloaded ? { unloaded: true } : {} };
      // Before a video is played, its cover picture is what you see.
      if (video && el.poster && !el.played.length)
        return [{ ...make('image', [el.poster], box, { mode: 'img', size: style.objectFit, pos: style.objectPosition }) }, ...data?.length > 10 ? [shown] : []];
      if (box.w >= 32 && box.h >= 32) return [shown];
    }
    if (el instanceof SVGSVGElement) {
      const box = plain();
      // An SVG opened on its own is a file already. The copy is only for when that can't be read.
      const own = el === document.documentElement ? [location.href] : [];
      if (box.w >= 48 && box.h >= 48) return [{ ...make('image', [...own, svgText(el, box)], box, { mode: 'img', size: 'contain', pos: '50% 50%' }), drawing: true },
        // A photo set inside a drawing, as many sites do for avatars and cut-out shapes.
        ...el.querySelectorAll('image').length === 1 ? [el.querySelector('image')].map(i => make('image', [abs(i.href.baseVal)], box, svgFit(i))) : []];
    }
    // An icon drawn by cutting its shape out of a plain colour.
    const cut = splitList(style.maskImage || '').map(cssUrls).find(u => u.length);
    if (cut && !cssUrls(style.backgroundImage).length && alpha(style.backgroundColor) > 0.1)
      return [{ ...make('image', cut, boxOf(el, false), { mode: 'bg', size: splitList(style.maskSize)[0], pos: splitList(style.maskPosition)[0] }), tint: style.backgroundColor }];
    const out = [], px = v => parseFloat(v) || 0;
    // Where a ::before or ::after sits. The browser doesn't say directly, so work it out from its styles.
    const layerBox = (s, last) => {
      const b = boxOf(el, false), w = parseFloat(s.width), h = parseFloat(s.height);
      if (!(w > 0 && h > 0)) return b;
      const extra = s.boxSizing === 'border-box' ? [0, 0] : [px(s.paddingLeft) + px(s.paddingRight), px(s.paddingTop) + px(s.paddingBottom)];
      const size = { w: (w + extra[0]) * b.k, h: (h + extra[1]) * b.k, k: b.k };
      if (s.position === 'absolute')
        return style.position === 'static' ? b : { x: b.x + (px(s.left) + px(s.marginLeft)) * b.k, y: b.y + (px(s.top) + px(s.marginTop)) * b.k, ...size };
      const c = boxOf(el, true);
      return s.position === 'fixed' ? b : { x: c.x, y: last ? c.y + c.h - size.h : c.y, ...size };
    };
    const after = getComputedStyle(el, '::after');
    for (const s of [getComputedStyle(el, '::before'), after, style]) {
      const own = s === style;
      if (!own && s.content === 'none') continue;
      const drawn = cssUrls(s.content);
      if (drawn.length) out.push(make('image', drawn, boxOf(el, true), own ? { mode: 'img', size: s.objectFit, pos: s.objectPosition } : { mode: 'img', size: 'none', pos: '0% 0%' }));
      const sizes = splitList(s.backgroundSize), places = splitList(s.backgroundPosition);
      splitList(s.backgroundImage).forEach((layer, i) => {
        const urls = cssUrls(layer);
        if (!urls.length) return;
        const whole = { x: 0, y: 0, w: innerWidth, h: innerHeight, k: 1 }, root = document.documentElement;
        // The page's own background covers the whole window, however short the page is.
        const page = own && (el === root || (el === document.body && getComputedStyle(root).backgroundImage === 'none'));
        const box = page ? boxOf(root, false) : own ? boxOf(el, false) : layerBox(s, s === after);
        // A fixed background is laid out on the window and only shows through the element.
        const fixed = splitList(s.backgroundAttachment);
        const place = { ...fixed[i % fixed.length] === 'fixed' ? { box: { ...whole, w: root.clientWidth }, clip: visiblePart(el, box) } : {}, ...page ? { clip: whole } : {} };
        const repeats = splitList(s.backgroundRepeat);
        out.push({ ...make('background', urls, box, { mode: 'bg', size: sizes[i % sizes.length], pos: places[i % places.length], repeat: repeats[i % repeats.length] }), ...place, own });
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
  function passing(e) {
    if (!code || e.data?.code !== code) return;
    e.stopImmediatePropagation();
    const { up, x, y, k, clip } = e.data;
    if (!up) { passed = { x: +x, y: +y }; return; }
    // Going up: a frame asks where it sits, and each page adds the position of the frame inside itself.
    for (const el of everyFrame(document)) if (el.contentWindow === e.source) {
      const b = boxOf(el, true), at = { x: b.x + x * b.k, y: b.y + y * b.k, k: k * b.k };
      // Only the part of the frame that this page shows counts.
      const v = at.clip = visiblePart(el, b);
      if (clip) {
        const l = Math.max(v.x, b.x + clip.x * b.k), t = Math.max(v.y, b.y + clip.y * b.k);
        at.clip = { x: l, y: t, w: Math.max(0, Math.min(v.x + v.w, b.x + (clip.x + clip.w) * b.k) - l), h: Math.max(0, Math.min(v.y + v.h, b.y + (clip.y + clip.h) * b.k) - t) };
      }
      if (window === window.top) passed = at; else window.parent.postMessage({ code, up, ...at }, '*');
      return;
    }
  }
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
      let keep = 1;
      for (const c of covers) if (!inside(el, c.el)) {
        keep *= c.solid ? 0 : 1 - c.bg * relOpacity(c.el, el);
        if (keep < 0.1) break;
      }
      const covered = keep < 0.1;
      if (el instanceof HTMLIFrameElement) {
        const b = boxOf(el, true);
        (covered ? found.covered : found.solid).push({ el, guess: covered, frame: { x: (p.x - b.x) / b.k, y: (p.y - b.y) / b.k } });
        if (!covered) covers.push({ el, solid: true });
        continue;
      }
      // Below a short page only <html> is under the pointer, but the body's background is still what shows.
      const bare = el === document.documentElement && document.body && !document.elementsFromPoint(p.x, p.y).includes(document.body);
      // A turned picture also needs its box from before the turn. Sizes are worked out from that.
      const hits = [...describe(el).map(h => h.flip.turn && !h.drawing ? { ...h, turn: { ...h.flip.turn, ...unturned(el, h.kind !== 'background' && !h.tint) } } : h), ...bare ? describe(document.body) : []].map(h => ({ ...h, el }));
      // Header logos and avatars are small, but they are still what is being pointed at.
      const isBig = ({ box: { w, h } }) => (w >= 40 && h >= 40) || (Math.min(w, h) >= 24 && (Math.max(w, h) >= 64 || el instanceof HTMLImageElement)), big = hits.filter(isBig);
      if (covered) { found.covered.push(...big.map(h => ({ ...h, guess: true }))); continue; }
      found.solid.push(...big.filter(h => !h.own));
      found.behind.push(...big.filter(h => h.own)); // a picture inside this box is drawn over its background
      found.small.push(...hits.filter(h => !isBig(h)));
      if (big.length) covers.push({ el, solid: true });
      else if (!hits.length) {
        const bg = bgAlpha(el, getComputedStyle(el), p.x, p.y, true);
        if (bg > 0.05) covers.push({ el, bg });
      }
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
    pictures = list.map(h => h.el);
    below = list.map(h => h.frame && { el: h.el, ...h.frame });
    return list.map(({ el, frame, ...h }, i) => frame ? { frame: i, guess: h.guess } : { shows: h.guess ? null : uncovered(el, h.clip), ...h, title: document.title, page: location.href });
  }

  // Sites often throw a blob: address away once the picture shows. The picture itself is still there to copy.
  function copyShown(url) {
    const img = pictures.find(el => el instanceof HTMLImageElement && el.currentSrc === url && el.naturalWidth);
    if (!img || !url.startsWith('blob:')) return null;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    try { c.getContext('2d').drawImage(img, 0, 0); return c.toDataURL('image/png'); } catch { return null; }
  }

  let pictures = [];
  async function read(url) {
    try {
      const blob = await (await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(10000) })).blob();
      return await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(blob); });
    } catch { return copyShown(url); }
  }

  // Our own message must not end up in the snapshot.
  async function hideToast() {
    if (!toastHost) return;
    toastHost.remove(); toastHost = null;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }

  async function copyPicture(ask, host, automatic) {
    if (!isSecureContext) return 'Copy needs a secure page (HTTPS).';
    if (!document.hasFocus()) return 'Focus this tab and try Copy again.';
    if (document.featurePolicy?.allowsFeature('clipboard-write') === false) return 'This page blocks clipboard access.';
    if (!navigator.clipboard?.write || !globalThis.ClipboardItem) return 'Copy is unavailable in this browser.';
    let problem;
    try {
      // Start the write immediately so a click still counts as a user gesture. Only the extension can open the temporary file.
      const png = ask().then(async result => {
        if (result?.large) problem = 'Too large to copy. Try saving the file.';
        if (!result?.png) throw new Error('No PNG');
        const blob = await (await fetch(result.png)).blob();
        if (!document.hasFocus()) problem = 'Focus this tab and try Copy again.';
        if (problem || !host.isConnected) throw new Error('Cancelled');
        return blob;
      });
      png.catch(() => {}); // The browser can refuse the write before asking for the data.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      return null;
    } catch (e) {
      if (!document.hasFocus()) return 'Focus this tab and try Copy again.';
      if (automatic && !problem) return 'Press Copy to put this picture on the clipboard.';
      return problem || (e.name === 'NotAllowedError' ? 'Clipboard access was blocked. Check site permissions.' : 'Couldn’t copy this picture.');
    }
  }

  const css = (el, s) => { el.style.cssText = s; return el; };
  const make = tag => document.createElementNS('http://www.w3.org/1999/xhtml', tag); // the page may be a bare SVG file

  // Adds our own element to the page, and removes all of it again.
  function attach(host) {
    const root = document.documentElement;
    if (!(root instanceof SVGElement)) return root.append(host);
    const holder = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    holder.setAttribute('width', '100%'); holder.setAttribute('height', '100%');
    holder.append(host); root.append(holder);
    host.remove = () => holder.remove(); // left behind, it would cover the picture next time
  }

  // Crops and covers a screenshot. With coverFirst, covers a picture, and is ready to draw boxes from the start.
  async function cropScreenshot(request, previous, coverFirst) {
    const failed = () => toast(coverFirst ? { tone: 'bad', title: "Couldn't cover that picture", detail: 'It may be too large, or two minutes passed. Nothing was saved.' }
      : { tone: 'warn', title: 'Crop expired', detail: 'Point at the picture and try again. Nothing was saved.' });
    const start = await chrome.runtime.sendMessage({ ...request, op: 'openCrop' }).catch(() => null);
    if (previous !== toastHost || !previous.isConnected) return;
    if (!start?.preview) return failed();
    // Draw the clipped preview inside the closed root. No page image URL or draggable image.
    const bitmap = await fetch(start.preview).then(r => r.blob()).then(blob => createImageBitmap(blob)).catch(() => null);
    if (previous !== toastHost || !previous.isConnected) { bitmap?.close(); return; }
    if (!bitmap) return failed();
    previous.remove();
    const host = toastHost = css(make('div'), 'all:initial!important');
    const root = host.attachShadow({ mode: 'closed' });
    // Keys typed here are not for the page, whose own shortcuts could act on them or swallow them.
    for (const type of ['keydown', 'keypress', 'keyup']) host.addEventListener(type, e => e.stopPropagation());
    const dialog = css(make('dialog'), 'padding:22px;border:0;border-radius:14px;background:#1c1f24;color:white;box-shadow:0 12px 60px #0007;font:14px/1.45 "Segoe UI",sans-serif;max-width:90vw;max-height:90vh;box-sizing:border-box');
    const title = coverFirst ? 'Cover details' : 'Crop screenshot', thing = start.screenshot ? 'screenshot' : 'picture';
    dialog.setAttribute('aria-label', title);
    const header = css(make('div'), 'display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:18px;font-weight:600;font-size:17px');
    const size = css(make('span'), 'font-size:14px;color:#bfd5ff;font-variant-numeric:tabular-nums');
    size.setAttribute('role', 'status');
    header.append(title, size);
    const { w, h, copying } = start;
    const stage = css(make('div'), `position:relative;margin:auto;width:min(76vw,760px,${52 * w / h}vh);aspect-ratio:${w}/${h};touch-action:none;user-select:none;cursor:crosshair`);
    const canvas = css(make('canvas'), 'display:block;width:100%;height:100%');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `${thing[0].toUpperCase()}${thing.slice(1)} preview`);
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();
    const clip = css(make('div'), 'position:absolute;inset:0;overflow:hidden;pointer-events:none');
    const shade = css(make('div'), 'position:absolute;box-shadow:0 0 0 2000px #0009');
    clip.append(shade);
    const box = css(make('div'), 'position:absolute;outline:2px solid white;box-shadow:0 0 0 3px #2464e4;cursor:move');
    box.tabIndex = 0;
    box.setAttribute('role', 'application');
    box.setAttribute('aria-label', coverFirst ? 'Selection. Press B to add a cover box. To crop, turn off Cover details, then arrows move and Shift and arrows resize.'
      : 'Selection. Arrows move, Shift and arrows resize. Press B to cover details.');
    for (const edge of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      const left = edge.includes('w') ? 0 : edge.includes('e') ? 100 : 50;
      const top = edge.includes('n') ? 0 : edge.includes('s') ? 100 : 50;
      const handle = css(make('div'), `position:absolute;left:${left}%;top:${top}%;transform:translate(-50%,-50%);width:12px;height:12px;border-radius:3px;border:2px solid #fff;background:#2563eb;cursor:${edge}-resize`);
      handle.dataset.edge = edge;
      box.append(handle);
    }
    // Cover boxes: what looks black here is painted black in the saved and copied picture.
    const covers = css(make('div'), 'position:absolute;inset:0;pointer-events:none');
    const draftBox = css(make('div'), 'position:absolute;background:#000;outline:2px dashed #fbbf24;display:none');
    draftBox.tabIndex = 0;
    draftBox.setAttribute('role', 'application');
    draftBox.setAttribute('aria-label', 'New cover box. Arrows move it, Shift and arrows resize it, Enter places it, Escape removes it.');
    stage.append(canvas, clip, covers, box, draftBox);
    const nameRow = css(make('div'), 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:14px 0 0;font-size:13px;color:#d0d5de');
    const nameLabel = css(make('label'), 'flex:none');
    nameLabel.textContent = 'File name';
    const nameWrap = css(make('div'), 'display:flex;align-items:center;gap:4px;flex:1 1 200px;min-width:0');
    const nameInput = css(make('input'), 'flex:1 1 auto;min-width:0;width:100%;box-sizing:border-box;border:1px solid #596273;border-radius:6px;background:#111418;color:white;padding:6px 10px;font:14px/1.3 "Segoe UI",sans-serif');
    nameInput.type = 'text';
    nameInput.id = 'pointsave-name';
    nameInput.value = start.fileStem || '';
    nameInput.maxLength = 120;
    nameInput.spellcheck = false;
    nameInput.autocomplete = 'off';
    nameLabel.htmlFor = nameInput.id;
    const nameExt = css(make('span'), 'flex:none;color:#bfd5ff;font-variant-numeric:tabular-nums');
    nameExt.id = 'pointsave-ext';
    const fileExt = start.fileExt || '.png';
    nameExt.textContent = fileExt;
    nameInput.setAttribute('aria-describedby', nameExt.id);
    nameWrap.append(nameInput, nameExt);
    const neutralName = 'Covered image';
    const neutral = css(make('button'), 'border:0;border-radius:6px;background:#424955;padding:7px 12px;font:600 13px "Segoe UI",sans-serif;color:white;cursor:pointer;flex:none');
    neutral.type = 'button';
    neutral.textContent = 'Use neutral name';
    nameRow.append(nameLabel, nameWrap, neutral);
    // Both texts share one cell, so the buttons don't move when cover mode is switched.
    // Neither text widens the dialog.
    const help = css(make('div'), 'display:grid;contain:inline-size;margin:12px 0 14px;color:#d0d5de;font-size:13px');
    const [cropHelp, coverHelp] = [`Drag a handle or move the box. Arrows move, Shift + arrows resize. Enter ${copying ? 'copies' : 'saves'}, Esc cancels. Press B to cover private details.`,
      coverFirst ? `Drag over each detail to hide it. With the keyboard: B adds a box, arrows move it, Shift + arrows resize, Enter places it. Then Enter ${copying ? 'copies' : 'saves'}, Esc cancels. Ctrl+Z undoes.`
        : 'Drag over each detail to hide it. With the keyboard: arrows move the new box, Shift + arrows resize, Enter places it, Esc goes back. Ctrl+Z undoes.'].map(text => {
      const line = css(make('div'), 'grid-area:1/1');
      line.textContent = text; help.append(line); return line;
    });
    coverHelp.style.visibility = 'hidden';
    const note = css(make('div'), 'contain:inline-size;min-height:20px;margin:-6px 0 10px;color:#fcd34d;font-size:13px');
    note.setAttribute('role', 'status');
    const buttons = css(make('div'), 'display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end');
    const button = (label, color) => {
      const b = css(make('button'), `border:0;border-radius:6px;background:${color};padding:8px 14px;font:600 14px "Segoe UI",sans-serif;color:white;cursor:pointer`);
      b.textContent = label; buttons.append(b); return b;
    };
    const cover = button('Cover details', '#424955'), undo = button('Undo box', '#424955'), clear = button('Clear boxes', '#424955');
    cover.setAttribute('aria-pressed', 'false');
    clear.style.marginRight = 'auto';
    const cancel = button('Cancel', '#424955');
    const copy = button(`Copy ${thing}`, copying ? '#2563eb' : '#424955'), save = button(`Save ${thing}`, copying ? '#424955' : '#2563eb');
    dialog.append(header, stage, nameRow, help, note, buttons);
    if (start.about) {
      const about = css(make('div'), 'contain:inline-size;margin:-10px 0 14px;font-size:13px');
      about.id = 'about'; about.textContent = start.about;
      dialog.setAttribute('aria-describedby', 'about');
      header.after(about);
    }
    root.append(dialog);
    attach(host);

    let rect = { x: 0, y: 0, w, h }, drag, covering = false, draft = null, busy = false, warned = false, nameEdited = false;
    const boxes = [];
    const covered = () => draft ? [...boxes, draft] : [...boxes];
    const place = (el, r) => Object.assign(el.style, { left: r.x / w * 100 + '%', top: r.y / h * 100 + '%', width: r.w / w * 100 + '%', height: r.h / h * 100 + '%' });
    const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
    const paint = () => {
      for (const el of [box, shade]) place(el, rect);
      covers.replaceChildren(...boxes.map((r, i) => {
        const el = css(make('div'), 'position:absolute;background:#000');
        place(el, r);
        el.setAttribute('role', 'img');
        el.setAttribute('aria-label', `Cover box ${i + 1}: ${r.w} × ${r.h} pixels at ${r.x}, ${r.y}`);
        return el;
      }));
      draftBox.style.display = draft ? 'block' : 'none';
      if (draft) place(draftBox, draft);
      for (const b of [undo, clear]) {
        b.disabled = !boxes.length;
        b.style.opacity = boxes.length ? 1 : 0.5;
      }
      size.textContent = `${rect.w} × ${rect.h} px`;
    };
    const spot = r => `New box ${r.w} × ${r.h} at ${r.x}, ${r.y}`;
    const add = r => { boxes.push(r); warned = false; paint(); note.textContent = `Cover box ${boxes.length} added.`; };
    const removeLast = () => {
      if (busy || !boxes.length) return;
      const onUndo = root.activeElement === undo;
      boxes.pop(); paint();
      note.textContent = `Cover box removed. ${boxes.length} left.`;
      if (onUndo && !boxes.length) box.focus();
    };
    const removeAll = () => {
      if (busy || !boxes.length) return;
      boxes.length = 0; paint();
      note.textContent = 'All cover boxes removed.';
      box.focus();
    };
    // Someone who asked to cover a picture may have forgotten to. Ask once.
    const nothingCovered = () => {
      if (!coverFirst || warned || covered().length) return false;
      warned = true;
      note.textContent = 'Nothing is covered yet. Save or copy again to keep the picture as it is.';
      return true;
    };
    // With the keyboard, a new box starts in the middle of the selection, ready to move.
    const setCovering = (on, keyboard) => {
      if (busy) return;
      covering = on; drag = null;
      const bw = Math.max(1, Math.round(rect.w / 3)), bh = Math.max(1, Math.round(rect.h / 6));
      draft = on && keyboard ? { x: rect.x + Math.floor((rect.w - bw) / 2), y: rect.y + Math.floor((rect.h - bh) / 2), w: bw, h: bh } : null;
      cover.setAttribute('aria-pressed', on);
      cover.style.background = on ? '#b45309' : '#424955';
      cropHelp.style.visibility = on ? 'hidden' : 'visible';
      coverHelp.style.visibility = on ? 'visible' : 'hidden';
      for (const handle of box.children) handle.style.display = on ? 'none' : 'block';
      box.style.cursor = on ? 'crosshair' : 'move';
      paint();
      (draft ? draftBox : box).focus();
      note.textContent = draft ? spot(draft) : '';
    };
    const active = e => e.isTrusted && host.isConnected && host === toastHost && dialog.open;
    const move = (r, dx, dy) => ({ ...r, x: clamp(r.x + dx, 0, w - r.w), y: clamp(r.y + dy, 0, h - r.h) });
    stage.onpointerdown = e => {
      if (!active(e) || e.button !== 0 || drag || busy) return;
      const edge = covering ? 'cover' : e.target.dataset.edge || (e.target === box ? 'move' : 'draw');
      if (covering) { draft = null; paint(); }
      drag = { id: e.pointerId, edge, x: e.clientX, y: e.clientY, r: rect };
      stage.setPointerCapture(e.pointerId);
      e.preventDefault(); box.focus();
    };
    stage.onpointermove = e => {
      if (!active(e) || drag?.id !== e.pointerId) return;
      const { r, edge } = drag, bounds = stage.getBoundingClientRect();
      const dx = Math.round((e.clientX - drag.x) * w / bounds.width), dy = Math.round((e.clientY - drag.y) * h / bounds.height);
      if (edge === 'cover') {
        // Round outwards, so nothing inside the drawn box is left showing.
        const at = (from, to, shown, full) => {
          const a = (Math.min(from, to)) * full / shown, b = (Math.max(from, to)) * full / shown;
          const start = clamp(Math.floor(a), 0, full - 1);
          return [start, clamp(Math.ceil(b), start + 1, full) - start];
        };
        const [x, bw] = at(drag.x - bounds.x, e.clientX - bounds.x, bounds.width, w), [y, bh] = at(drag.y - bounds.y, e.clientY - bounds.y, bounds.height, h);
        draft = Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3 ? { x, y, w: bw, h: bh } : null;
      }
      else if (edge === 'move') rect = move(r, dx, dy);
      else if (edge === 'draw') {
        const x = Math.round((drag.x - bounds.x) * w / bounds.width), y = Math.round((drag.y - bounds.y) * h / bounds.height);
        const left = clamp(Math.min(x, x + dx), 0, w - 1), top = clamp(Math.min(y, y + dy), 0, h - 1);
        rect = { x: left, y: top, w: clamp(Math.max(x, x + dx) - left, 1, w - left), h: clamp(Math.max(y, y + dy) - top, 1, h - top) };
      } else {
        const x = edge.includes('w') ? clamp(r.x + dx, 0, r.x + r.w - 1) : r.x;
        const y = edge.includes('n') ? clamp(r.y + dy, 0, r.y + r.h - 1) : r.y;
        rect = { x, y, w: edge.includes('e') ? clamp(r.w + dx, 1, w - x) : r.w + r.x - x,
          h: edge.includes('s') ? clamp(r.h + dy, 1, h - y) : r.h + r.y - y };
      }
      paint();
    };
    stage.onlostpointercapture = stage.onpointercancel = stage.onpointerup = e => {
      if (!active(e) || drag?.id !== e.pointerId) return;
      const drawn = drag.edge === 'cover' && draft;
      drag = null;
      if (drawn) { draft = null; add(drawn); }
    };

    // Rotate the one-use token while the editor is open, including during a long drag.
    let next = Promise.resolve(start.token), finished = false, timer;
    const send = op => {
      const what = { rect, boxes: covered(), ...(op === 'saveCrop' || op === 'copyCrop' ? { name: nameInput.value, nameEdited } : {}) };
      return next.then(token => token && chrome.runtime.sendMessage({ to: 'background', index: 0, token, op, ...what })).catch(() => null);
    };
    const keepOpen = () => timer = setInterval(() => {
      if (!host.isConnected || toastHost !== host) return clearInterval(timer);
      next = send('refreshCrop').then(result => {
        if (!result && !finished && toastHost === host) failed();
        return result?.token;
      });
    }, 18000);
    keepOpen();
    const finish = async keep => {
      if (finished || (keep && (busy || nothingCovered()))) return;
      finished = true; clearInterval(timer);
      dialog.close(); host.remove();
      const saved = await send(keep ? 'saveCrop' : 'cancelCrop');
      if (keep && !saved && toastHost === host) failed();
    };
    // The editor stays until the clipboard has the picture, so a refusal can still be saved instead.
    const copyCrop = async () => {
      if (finished || busy || nothingCovered()) return;
      busy = true; drag = null; clearInterval(timer);
      const reply = send('copyCrop');
      next = reply.then(result => result?.token);
      note.textContent = 'Copying…';
      const problem = await copyPicture(() => reply, host, false), result = await reply;
      busy = false;
      if (finished || toastHost !== host) return;
      if (!result) return failed();
      if (problem) { note.textContent = problem; keepOpen(); return; }
      finished = true;
      dialog.close(); host.remove();
      chrome.runtime.sendMessage({ to: 'background', index: 1, token: result.done, copied: true }).catch(() => {});
    };
    nameInput.oninput = () => { nameEdited = true; };
    neutral.onclick = e => {
      if (!active(e) || busy) return;
      nameInput.value = neutralName;
      nameEdited = true;
      note.textContent = `File name set to ${neutralName}${fileExt}.`;
    };
    cover.onclick = e => { if (active(e)) setCovering(!covering, e.detail === 0); };
    undo.onclick = e => { if (active(e)) removeLast(); };
    clear.onclick = e => { if (active(e)) removeAll(); };
    copy.onclick = e => { if (active(e)) copyCrop(); };
    cancel.onclick = e => { if (active(e)) finish(false); };
    save.onclick = e => { if (active(e)) finish(true); };
    // Goes back one step: the new box, then cover mode if it was switched on here, then the editor.
    const back = () => covering && (draft || !coverFirst) ? setCovering(!!coverFirst) : finish(false);
    dialog.oncancel = e => { e.preventDefault(); if (active(e)) back(); };
    dialog.onkeydown = e => {
      if (!active(e) || e.isComposing || e.altKey || e.metaKey) return;
      const key = e.key.toLowerCase(), arrow = key.startsWith('arrow');
      if (e.target === nameInput) {
        if (key === 'escape') { e.preventDefault(); e.stopPropagation(); return back(); }
        if (key === 'enter') {
          e.preventDefault(); e.stopPropagation();
          if (!busy && !e.repeat) return copying ? copyCrop() : finish(true);
        }
        return;
      }
      const undoKey = key === 'backspace' || key === 'delete' || (e.ctrlKey && key === 'z');
      if (e.ctrlKey && !undoKey && !(draft && arrow)) return;
      // These buttons answer Enter themselves.
      if (key === 'enter' && [cover, undo, clear, copy, neutral].includes(e.target)) return;
      if (!(arrow || undoKey || key === 'escape' || key === 'enter' || key === 'b')) return;
      e.preventDefault(); e.stopPropagation();
      if (key === 'escape') return back();
      // A held Enter must not place a box and save in one press.
      if (busy || (key === 'enter' && e.repeat)) return;
      if (undoKey) return removeLast();
      if (key === 'b') return coverFirst && draft ? undefined : setCovering(coverFirst || !covering, true);
      if (key === 'enter') {
        if (e.target === cancel || e.target === save) return finish(e.target === save);
        if (draft) { const placed = draft; setCovering(!!coverFirst); return add(placed); }
        return copying ? copyCrop() : finish(true);
      }
      const dx = Number(key === 'arrowright') - Number(key === 'arrowleft');
      const dy = Number(key === 'arrowdown') - Number(key === 'arrowup');
      const resize = (r, x, y) => ({ ...r, w: clamp(r.w + x, 1, w - r.x), h: clamp(r.h + y, 1, h - r.y) });
      if (draft) {
        // A hundredth of the picture at a time. Ctrl moves one pixel.
        const step = e.ctrlKey ? 1 : Math.ceil(Math.max(w, h) / 100);
        draft = (e.shiftKey ? resize : move)(draft, dx * step, dy * step);
        note.textContent = spot(draft);
        draftBox.focus();
      } else if (coverFirst && covering) note.textContent = 'Press B to add a box.';
      else rect = (e.shiftKey ? resize : move)(rect, dx, dy);
      paint();
    };
    paint(); dialog.showModal();
    if (coverFirst) setCovering(true); else box.focus();
  }

  function toast({ tone, title, detail, note, thumb, actions = [], autoCopy, autoOpen, offerMs }) {
    toastHost?.remove();
    const host = toastHost = css(make('div'), 'all:initial;position:fixed;inset:auto 20px 20px auto;margin:0;padding:0;border:0;background:none;z-index:2147483647');
    const edge = { good: '#3fb950', warn: '#e3a008', bad: '#f05252', busy: '#7aa2f7' }[tone];
    const card = css(make('div'), `display:flex;gap:12px;align-items:center;max-width:380px;padding:12px 14px;border-radius:10px;background:#1c1f24;color:#fff;font:14px/1.4 "Segoe UI",sans-serif;box-shadow:0 6px 24px #0006;border-left:5px solid ${edge}`);
    card.setAttribute('role', 'status');
    if (thumb) {
      const i = css(new Image(), 'width:56px;height:56px;object-fit:contain;background:#fff2;border-radius:6px;flex:none');
      i.draggable = false; i.onerror = () => i.remove(); i.src = thumb; card.append(i);
    }
    const text = make('div');
    const h = css(make('div'), 'font-weight:600'); h.textContent = title;
    const d = css(make('div'), 'opacity:.8;font-size:13px;overflow-wrap:anywhere'); d.textContent = detail || '';
    text.append(h, d);
    if (note) {
      const n = css(make('div'), 'margin-top:4px;font-size:13px;color:#fcd34d;overflow-wrap:anywhere');
      n.textContent = note;
      text.append(n);
    }
    const choices = actions.filter(a => a.preview);
    const gallery = css(make('div'), 'display:flex;gap:8px;margin-top:10px');
    if (choices.length) {
      gallery.setAttribute('role', 'group');
      gallery.setAttribute('aria-label', title);
      text.append(gallery);
      card.tabIndex = -1;
      card.onkeydown = e => {
        if (!e.isTrusted) return;
        if (e.key === 'Escape') { host.remove(); return; }
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        const buttons = [...gallery.querySelectorAll('button:enabled')];
        const i = buttons.indexOf(e.target), step = e.key === 'ArrowLeft' ? -1 : 1;
        buttons[i < 0 ? 0 : (i + buttons.length + step) % buttons.length]?.focus();
      };
    }
    let copying = false, leaveAfter = Date.now() + 4000;
    async function copy(index, automatic = false) {
      if (copying) return;
      copying = true;
      const a = actions[index], request = { to: 'background', index, token: a.token };
      h.textContent = 'Copying…';
      const error = await copyPicture(() => chrome.runtime.sendMessage(request), host, automatic);
      if (toastHost !== host || !host.isConnected) return;
      if (!error && a.standalone) {
        await chrome.runtime.sendMessage({ ...request, copied: true }).catch(() => {});
        if (host.isConnected) h.textContent = 'Copied';
      } else h.textContent = error || (a.label === 'Copy still' ? 'Copied a still PNG' : 'Copied as PNG');
      leaveAfter = Date.now() + 4000;
      copying = false;
    }
    for (const [index, a] of actions.entries()) {
      const b = css(make('button'), 'margin:8px 8px 0 0;padding:5px 10px;border:0;border-radius:6px;background:#2563eb;color:#fff;font:600 13px "Segoe UI",sans-serif;cursor:pointer');
      b.textContent = a.label;
      if (a.preview) {
        b.style.cssText += ';margin:0;padding:5px 5px 6px;background:#303640;border:1px solid #647084;font-size:12px;outline-offset:2px';
        b.setAttribute('aria-label', `${a.crop ? 'Cover' : a.copy ? 'Copy' : 'Save'} picture ${index + 1} of ${choices.length}, ${a.label} pixels`);
        const image = css(new Image(), 'display:block;width:min(98px,20vw);height:72px;object-fit:contain;border-radius:3px;margin-bottom:4px');
        image.alt = ''; image.draggable = false;
        image.onerror = () => { b.disabled = true; b.textContent = 'Unavailable'; };
        image.src = a.preview;
        b.prepend(image);
      }
      b.onclick = async e => {
        if (!e.isTrusted || !host.isConnected || toastHost !== host) return;
        if (a.copy) return copy(index);
        if (a.crop) {
          b.disabled = true;
          return cropScreenshot({ to: 'background', index, token: a.token }, host, a.covering);
        }
        host.remove();
        chrome.runtime.sendMessage({ to: 'background', index, token: a.token }).catch(() => {});
      };
      if (!autoOpen) (a.preview ? gallery : text).append(b);
    }
    card.append(text);
    host.attachShadow({ mode: 'closed' }).append(card);
    // "Saved" stays while hovered, focused, or copying, then leaves a few seconds later.
    // Always remove it before its offers expire in background.js.
    if (actions[0]?.undo) {
      let ended = false;
      const limit = Math.max(0, (offerMs || 20000) - 1000);
      const extend = () => { leaveAfter = Math.max(leaveAfter, Date.now() + 3000); };
      host.addEventListener('pointerleave', extend);
      host.addEventListener('focusout', extend);
      setTimeout(() => { ended = true; host.remove(); }, limit);
      setTimeout(function leave() {
        if (ended || !host.isConnected || toastHost !== host) return;
        // A button clicked with the mouse keeps the focus, but nobody is using it any more.
        if (copying || Date.now() < leaveAfter || host.matches(':hover') || card.querySelector(':focus-visible')) setTimeout(leave, 500);
        else host.remove();
      }, 4000);
    }
    attach(host);
    try { host.popover = 'manual'; host.showPopover(); css(host, host.style.cssText + ';display:block'); } catch { /* still visible through z-index */ }
    // Tab or the arrow keys reach the pictures. Don't focus a save button automatically.
    if (choices.length) card.focus({ preventScroll: true });
    // The next message replaces "Getting the image", so that one stays as long as a slow site may take.
    if (!actions[0]?.undo) setTimeout(() => host.remove(), actions.length ? 15000 : tone === 'busy' ? 40000 : 4000);
    if (autoCopy) return copy(0, true);
    if (autoOpen) return cropScreenshot({ to: 'background', index: 0, token: actions[0].token }, host, true);
  }

  // Turning PointSave off stops everything here.
  function stop() {
    listening.abort(); rewritten.disconnect(); toastHost?.remove(); toastHost = null;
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
    pointer: useMenu => ({ p: useMenu ? menu : last, width: innerWidth / visualViewport.scale, left: visualViewport.offsetLeft, top: visualViewport.offsetTop, title: document.title }),
    find, read, arm, passDown, passUp, passedOn, hideToast, toast
  };
  // It may have been turned off while this page was loading.
  check().catch(() => {});
})();

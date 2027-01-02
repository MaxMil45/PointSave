// Loads the real extension in a throwaway browser profile and saves images from a local test site.
// Usage: node run.mjs [chrome|edge|all] [case,case]
// With no case names, each browser's cases are dealt out to 4 copies of this script that run side by side.
// Set SHARDS to use more or fewer, or SHARD=0/4 to run just the first part.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import puppeteer from 'puppeteer-core';
import * as more from './cases.mjs';
import { agree, firstrun } from './firstrun.test.mjs';
import { runCoverLeakTests } from './cover-leak.mjs';

const BROWSERS = { chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe', edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' };
const ext = path.resolve(import.meta.dirname, '../extension');
const [shard, shards] = (process.env.SHARD || '0/1').split('/').map(Number);
const wait = ms => new Promise(r => setTimeout(r, ms));

function gif(w, h) { // tiny uncompressed two-frame GIF
  const frame = shift => {
    const bits = [], out = [], blocks = [];
    const put = v => { for (let i = 0; i < 3; i++) bits.push(v >> i & 1); };
    for (let i = 0; i < w * h; i++) { if (i % 2 === 0) put(4); put((((i % w) >> 4) + (Math.floor(i / w) >> 4) + shift) % 4); }
    put(5); while (bits.length % 8) bits.push(0);
    for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b, j) => a | b << j, 0));
    for (let i = 0; i < out.length; i += 255) { const s = out.slice(i, i + 255); blocks.push(s.length, ...s); }
    return [0x21, 0xf9, 4, 0, 200, 0, 0, 0, 0x2c, 0, 0, 0, 0, w, 0, h, 0, 0, 2, ...blocks, 0];
  };
  return Buffer.from([...Buffer.from('GIF89a'), w, 0, h, 0, 0x81, 0, 0, 0, 0, 0, 255, 0, 0, 0, 255, 0, 255, 255, 255,
    0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0, ...frame(0), ...frame(1), 0x3b]);
}

async function suite(name, exe) {
  const files = {}, hits = [];
  let rotate = 0, dynPhase = 1;
  const server = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x'), p = u.pathname.slice(1);
    hits.push(p);
    const send = (type, body, extra = {}) => { s.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', ...extra }); s.end(body); };
    const refuse = code => { s.writeHead(code, { 'content-type': 'text/html' }); s.end('<html>no</html>'); };
    if (p === 'page') for (const [k, v] of Object.entries(more.headers[u.searchParams.get('c')] || {})) s.setHeader(k, v);
    if (p === 'page') return send('text/html', `<!doctype html><title>Test page</title><style>body{margin:20px;background:#fff}</style>${pages[u.searchParams.get('c')]}`);
    if (p === 'frame') return send('text/html', more.frames[u.searchParams.get('i')]);
    if (p === 'ad') return send('text/html', '<body style="margin:0"><a href="/clicked" style="position:relative;display:block"><img src="/a.jpg" width=300 height=200><span style="position:absolute;inset:0"></span></a>');
    if (p === 'outer') return send('text/html', `<body style="margin:0"><iframe src="http://localhost:${port}/ad" width=300 height=200 style="border:0;margin:5px"></iframe>`);
    if (p === 'hotlink.webp') return /\/\/localhost:/.test(q.headers.referer || '') ? send('image/webp', files['a.webp']) : send('text/html', '<h1>No hotlinking</h1>');
    if (p === 'rotating') return send('image/png', files[rotate++ ? 'b.png' : 'a.png']);
    if (p === 'dyn.png') return send('image/png', files[dynPhase === 1 ? 'a.png' : 'b.png'], { 'cache-control': 'no-cache', etag: `"v${dynPhase}"` });
    if (p === 'once.png') return hits.filter(h => h === p).length > 1 ? refuse(403) : send('image/png', files['a.png']);
    if (p === 'direct') { s.writeHead(302, { location: '/a.jpg' }); return s.end(); }
    if (p === 'resize.jpg') return send('image/png', files[u.searchParams.has('w') ? 'small.png' : 'a.png']);
    if (p === 'clearframe') return send('text/html', '<html style="background:transparent"><body></body>');
    if (p === 'liar.png') return send('image/png', files['a.webp']);
    if (p === 'viewer.jpg') return send('text/html', '<h1>A page, not a picture</h1>');
    // Loads on the page, then never answers again.
    if (p === 'stuck.png' && hits.filter(h => h === p).length > 1) return;
    if (p === 'stuck.png') return send('image/png', files['a.png']);
    // Each picture only opens for the page it belongs to, and slowly enough that two saves overlap.
    if (p === 'owned.png') return setTimeout(() => q.headers.referer === u.searchParams.get('for') ? send('image/png', files['a.png']) : refuse(403), 500);
    if (!files[p]) return refuse(404);
    send({ svg: 'image/svg+xml', jpg: 'image/jpeg', webm: 'video/webm' }[p.split('.')[1]] || `image/${p.split('.')[1]}`, files[p]);
  });
  await new Promise(r => server.listen(0, r));
  const port = server.address().port, A = `http://localhost:${port}`, B = `http://127.0.0.1:${port}`;
  const at = (src, more = '') => `<img id=t src="${src}" width=300 height=200 ${more}>`;
  const draw = src => `<canvas id=t width=300 height=200></canvas><script>i=new Image;i.onload=()=>t.getContext('2d').drawImage(i,0,0,300,200);i.src='${src}'</script>`;
  const pages = {
    png: at('/a.png', 'alt="Red: fox / den?"'), jpg: at('/a.jpg'), webp: at(`${B}/a.webp`), gif: at('/anim.gif', 'style="width:192px;height:128px"'),
    svg: at('/v.svg'), liar: at('/liar.png'), hotlink: at(`${B}/hotlink.webp`),
    srcset: at('/small.png', 'srcset="/small.png 300w, /a.png 600w" sizes="100px"'),
    crop: at('/small.png', 'data-full="/b.png"'), linked: `<a href="/a.png">${at('/small.png')}</a>`,
    htmllink: `<a href="/photo-page.html">${at('/a.webp')}</a>`, fakelink: `<a href="/viewer.jpg">${at('/a.webp')}</a>`,
    overlay: `<div style="position:relative;width:300px">${at('/a.jpg')}<div style="position:absolute;inset:0"></div></div>`,
    caption: `<div style="position:relative;width:300px;height:200px">${at('/a.jpg')}<b style="position:absolute;left:0;right:0;bottom:0;height:24px;background:#000;color:#fff">Buy now</b></div>`,
    shaded: `<div id=t style="position:relative;width:300px;height:200px"><img src="/a.jpg" width=300 height=200><div style="position:absolute;inset:0;background:linear-gradient(#0000 30%,#000c)"><b style="position:absolute;left:10px;bottom:10px;color:#fff">Title 116 likes</b><i style="position:absolute;right:8px;top:8px;width:30px;height:30px;border-radius:15px;background:#fff"></i></div></div>`,
    hoverlayer: `<style>#t{position:relative;width:300px;height:200px;margin:0;background:#f3f4f6}#t img{display:block}#t::after{content:"";position:absolute;inset:0}</style><figure id=t><img src="/a.png" width=300 height=200></figure>`,
    placeholder: `<style>#t{position:relative;width:300px;height:200px;background:url(/tiny.png) 0 0/cover}#t img{display:block}#t::after{content:"";position:absolute;inset:0}</style><div id=t><img src="/a.png" width=300 height=200></div>`,
    slotted: `<div id=t style="display:block;width:300px;height:200px"><img src="/a.png" width=300 height=200 style="display:block"></div><script>t.attachShadow({mode:'closed'}).innerHTML='<div style="position:relative;background:#eee"><slot></slot><i style="position:absolute;inset:0"></i></div>'</script>`,
    bg: '<div id=t style="width:300px;height:200px;background:url(/a.webp) center/cover"></div>',
    before: '<style>#t::before{content:"";position:absolute;inset:0;background:url(/a.webp) center/cover}</style><div id=t style="position:relative;width:300px;height:200px"></div>',
    fit: at('/a.webp', 'style="width:200px;height:300px;object-fit:cover"'), noevents: at('/a.png', 'style="pointer-events:none"'),
    ad: `<div style="height:60px"></div><iframe id=t src="${B}/ad" width=300 height=200 style="border:0;margin-left:80px"></iframe>`,
    adlayer: `<div style="position:relative;width:300px;height:200px;margin:50px 0 0 90px"><iframe src="${B}/ad" width=300 height=200 style="border:0"></iframe><a id=t href="/clicked" style="position:absolute;inset:0"></a></div>`,
    adnested: `<div style="position:relative;width:320px;height:220px;margin:30px"><iframe src="${B}/outer" width=320 height=220 style="border:3px solid red"></iframe><a id=t href="/clicked" style="position:absolute;inset:0"></a></div>`,
    adsrcdoc: `<iframe id=t width=300 height=200 style="border:0" srcdoc='<body style="margin:0"><a href="/clicked"><div style="width:300px;height:200px;background:url(/a.webp) 0 0/100% 100%"></div></a>'></iframe>`,
    adempty: `<div style="position:relative;width:300px;height:200px"><iframe src="${B}/viewer.jpg" width=300 height=200></iframe><a id=t href="/clicked" style="position:absolute;inset:0"></a></div>`,
    shadow: `<div id=t style="width:300px;height:200px"></div><script>t.attachShadow({mode:'closed'}).innerHTML='<img src="/a.png" width=300 height=200>'</script>`,
    blob: `${at('')}<script>fetch('/a.webp').then(r=>r.blob()).then(b=>t.src=URL.createObjectURL(b))</script>`,
    canvas: draw('/a.png'), tainted: draw(`${B}/a.png`),
    fading: '<style>@keyframes f{0%,99%{opacity:0.01}100%{opacity:1}}</style>' + at('/a.png', 'style="animation:f 1.6s both"'),
    blurry: at('/tiny.png'), stuck: at('/stuck.png'), rotating: at('/rotating'), once: at('/once.png'),
    layers: '<div id=t style="width:300px;height:200px;background:linear-gradient(#0000,#0003) 0 0/20px 20px,url(/a.png) center/cover"></div>',
    imageset: '<div id=t style="width:300px;height:200px;background:image-set(url(/small.png) 1x,url(/a.png) 2x) center/cover"></div>',
    contenturl: '<style>#t::before{content:url(/small.png);display:block;height:200px}</style><div id=t style="width:300px;height:200px"></div>',
    poster: '<video id=t poster="/a.png" width=300 height=200></video>', object: '<object id=t data="/a.png" width=300 height=200></object>', embed: '<embed id=t src="/a.png" width=300 height=200>',
    spacer: `<div style="position:relative;width:300px">${at('/a.png')}<img src="/clear.png" style="position:absolute;inset:0;width:300px;height:200px"></div>`,
    snow: `${at('/a.png')}<canvas width=900 height=600 style="position:fixed;inset:0"></canvas>`,
    inframe: `<iframe src="${B}/ad" style="position:fixed;inset:0;width:100vw;height:100vh;border:0"></iframe><i id=t style="position:fixed;left:0;top:0;width:300px;height:200px;pointer-events:none"></i>`,
    emptyframe: `<div style="position:relative;width:300px;height:200px">${at('/a.png')}<iframe src="${B}/clearframe" style="position:absolute;inset:0;width:300px;height:200px;border:0"></iframe></div>`,
    noeventsbg: '<div id=t style="width:300px;height:200px;pointer-events:none;background:url(/a.png) center/cover"></div>',
    noeventsinbox: `<div style="width:300px;height:200px;background:url(/tiny.png) 0 0/cover">${at('/a.png', 'style="pointer-events:none"')}</div>`,
    compact: at('/small.png', 'srcset="/small.png 1x,/a.png 2x"'), flipped: at('/a.png', 'style="transform:scaleX(-1)"'),
    icon: '<style>.q{fill:#024}.r{fill:#fc0}</style><svg width=0 height=0 style="position:absolute"><symbol id=s viewBox="0 0 300 200"><rect class=r width=300 height=200 /><circle class=q cx=90 cy=90 r=60 /></symbol></svg><svg id=t width=300 height=200><use href="#s"/></svg>',
    viewbox: at('/vb.svg', 'style="height:150px;width:300px"'),
    guesspath: at('/photo-300x200.png'), guessquery: at('/resize.jpg?w=300'), guesswrong: at('/other-300x200.png'),
    fakebig: at('/small.png', 'data-full="/fake.png"'), stretched: at('/stretched.png'),
    lazy: at('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'data-src="/a.png"'),
    playbutton: `<div id=t style="position:relative;width:300px;height:200px;background:url(/a.png) center/cover"><svg viewBox="0 0 60 60" style="position:absolute;left:120px;top:70px;width:60px;height:60px"><circle cx=30 cy=30 r=30 fill=red /><path d="M22 16l24 14-24 14z" fill=#fff /></svg></div>`,
    text: '<p id=t style="width:300px;height:100px">Just words</p>',
    modal: `${at('/a.png')}<div style="position:fixed;inset:0;background:#fff">A box covering the picture</div>`,
    vstretch: '<img id=t src="/wide.png" width=300 height=300>',
    fakebig_with_sharp: at('/small.png', 'srcset="/small.png 300w, /a.png 600w" sizes="100px" data-full="/fake.png"'),
    dyn_xorigin: at(`${B}/dyn.png`),
    fixed_in_hidden: `<div style="overflow:hidden;width:100px;height:100px"><img id=t src="/a.png" style="position:fixed;left:250px;top:50px;width:300px;height:200px"></div>`,
    abs_in_hidden: `<div style="overflow:hidden;width:100px;height:100px"><img id=t src="/a.png" style="position:absolute;left:250px;top:50px;width:300px;height:200px"></div>`,
    overflow_x_clip: `<div style="overflow-x:clip;height:5px;width:400px">${at('/a.png')}</div>`,
    oklch_iframe: `<div style="position:relative;width:300px;height:200px"><iframe src="${B}/ad" width=300 height=200 style="border:0"></iframe><div id=t style="position:absolute;inset:0;background:oklch(0 0 0 / 0)"></div></div>`,
    spacer_iframe: `<div style="position:relative;width:300px;height:200px"><iframe src="${B}/ad" width=300 height=200 style="border:0"></iframe><img id=t src="/clear.png" style="position:absolute;inset:0;width:300px;height:200px"></div>`,
    smooth_grad: at('/grad.png'),
    bad_url_link: `<a href="http://[invalid/a.png">${at('/a.png')}</a>`,
    poster_cover: '<video id=t poster="/a.png" style="width:180px;height:300px;object-fit:cover"></video>',
    content_replaced: '<div id=t style="content:url(/a.png);width:300px;height:200px"></div>',
    before_offset: '<style>#t::before{content:"";position:absolute;left:100px;top:100px;width:300px;height:200px;background:url(/a.png) center/cover}</style><div id=t style="position:relative;width:600px;height:400px"></div>',
    bg_fixed: '<div style="height:250px"></div><div id=t style="width:300px;height:200px;background:url(/a.png) fixed center/cover"></div>',
    nonuniform_scale: '<img id=t src="/a.png" width=200 height=200 style="padding:40px 0;background:#000;transform:scale(2, 0.5);transform-origin:0 0">',
    clipped_iframe: `<div id=t style="width:70px;height:200px;overflow:hidden"><iframe src="${B}/ad" width=300 height=200 style="border:0"></iframe></div>`,
    slotted_flip: `<div id=t style="display:block;width:300px;height:200px"><img src="/a.png" width=300 height=200 style="display:block"></div><script>t.attachShadow({mode:'open'}).innerHTML='<div style="transform:scaleX(-1)"><slot></slot></div>'</script>`,
    svg_scaled: '<svg id=t width=300 height=200 style="transform:scale(0.5);transform-origin:0 0"><rect width=300 height=200 fill="#fc0"/><circle cx=200 cy=120 r=60 fill="#024"/></svg>'
  };
  // [status, file type, width, file it must match byte for byte]
  const want = {
    png: ['ok', 'png', 600, 'a.png'], jpg: ['ok', 'png', 600], webp: ['ok', 'png', 600], gif: ['ok', 'gif', 192, 'anim.gif'],
    svg: ['ok', 'png', 2048], liar: ['ok', 'png', 600], hotlink: ['ok', 'png', 600], srcset: ['ok', 'png', 600, 'a.png'],
    crop: ['ok', 'png', 300, 'small.png'], linked: ['ok', 'png', 600, 'a.png'], htmllink: ['ok', 'png', 600], fakelink: ['ok', 'png', 600],
    overlay: ['ok', 'png', 600], caption: ['ok', 'png', 600], shaded: ['ok', 'png', 600], hoverlayer: ['ok', 'png', 600, 'a.png'], placeholder: ['ok', 'png', 600, 'a.png'], slotted: ['ok', 'png', 600, 'a.png'], bg: ['ok', 'png', 600], before: ['ok', 'png', 600], fit: ['ok', 'png', 600],
    noevents: ['ok', 'png', 600, 'a.png'], ad: ['ok', 'png', 600], adlayer: ['ok', 'png', 600], adnested: ['ok', 'png', 600], adsrcdoc: ['ok', 'png', 600], adempty: ['none'], shadow: ['ok', 'png', 600, 'a.png'], blob: ['ok', 'png', 600],
    canvas: ['ok', 'png', 300], fading: ['ok', 'png', 600, 'a.png'], layers: ['ok', 'png', 600, 'a.png'], imageset: ['ok', 'png', 600, 'a.png'], contenturl: ['ok', 'png', 300, 'small.png'], poster: ['ok', 'png', 600, 'a.png'], object: ['ok', 'png', 600, 'a.png'], embed: ['ok', 'png', 600, 'a.png'],
    spacer: ['ok', 'png', 600, 'a.png'], snow: ['ok', 'png', 600, 'a.png'], inframe: ['ok', 'png', 600], emptyframe: ['ok', 'png', 600, 'a.png'], noeventsbg: ['ok', 'png', 600, 'a.png'], noeventsinbox: ['ok', 'png', 600, 'a.png'],
    compact: ['ok', 'png', 600, 'a.png'], flipped: ['ok', 'png', 600, 'a.png'], icon: ['ok', 'png', 2048], viewbox: ['ok', 'png', 2048],
    guesspath: ['ok', 'png', 600, 'a.png'], guessquery: ['ok', 'png', 600, 'a.png'], guesswrong: ['ok', 'png', 300, 'small.png'], fakebig: ['ok', 'png', 300, 'small.png'], stretched: ['low'], lazy: ['unsure'], direct: ['ok', 'png', 600],
    playbutton: ['ok', 'png', 600, 'a.png'], tainted: ['none'], blurry: ['low'], rotating: ['unsure'], once: ['none'], text: ['none'], modal: ['none'],
    vstretch: ['low'], fakebig_with_sharp: ['ok', 'png', 600, 'a.png'], dyn_xorigin: ['low', 'png', 1200],
    fixed_in_hidden: ['ok', 'png', 600, 'a.png'], abs_in_hidden: ['ok', 'png', 600, 'a.png'], overflow_x_clip: ['ok', 'png', 600, 'a.png'],
    oklch_iframe: ['ok', 'png', 600], spacer_iframe: ['ok', 'png', 600], smooth_grad: ['ok', 'png', 600, 'grad.png'],
    bad_url_link: ['ok', 'png', 600, 'a.png'], poster_cover: ['ok', 'png', 600, 'a.png'], content_replaced: ['ok', 'png', 600, 'a.png'],
    before_offset: ['ok', 'png', 600, 'a.png'], bg_fixed: ['low', 'png', 600], nonuniform_scale: ['ok', 'png', 600, 'a.png'],
    clipped_iframe: ['ok', 'png', 600], slotted_flip: ['ok', 'png', 600, 'a.png'], svg_scaled: ['ok', 'png', 2048]
  };

  const extra = more.make(at, A, B);
  Object.assign(pages, extra.pages); Object.assign(want, extra.want);

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'imgsaver-')), dl = path.join(profile, 'dl'), dir = path.join(dl, 'Saved Images');
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true }); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(profile, 'Default/Preferences'), JSON.stringify({ download: { default_directory: dl, prompt_for_download: !!process.env.ASK } }));
  const browser = await puppeteer.launch({ executablePath: exe, headless: !process.env.HEADED, userDataDir: profile, pipe: true, enableExtensions: [ext],
    args: ['--no-first-run', '--window-size=1000,800'], defaultViewport: null });
  let bad = 0;
  try {
    const page = await browser.newPage();
    // via: shrink to this width first, to make a file that is only a stretched small one
    const make = (w, h, type, seed, via) => page.evaluate((w, h, type, seed, via) => {
      const big = document.createElement('canvas'); big.width = 600; big.height = 400;
      const g = big.getContext('2d');
      let s = seed; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
      g.fillStyle = `hsl(${r() * 360} 60% 60%)`; g.fillRect(0, 0, 600, 400);
      if (!seed) g.clearRect(0, 0, 600, 400);
      else for (let i = 0; i < 40; i++) { g.fillStyle = `hsl(${r() * 360} 80% ${r() * 90}%)`; g.beginPath(); g.arc(r() * 600, r() * 400, 15 + r() * 70, 0, 7); g.fill(); }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const k = c.getContext('2d'); k.imageSmoothingQuality = 'high'; let from = big;
      if (via) { from = document.createElement('canvas'); from.width = via; from.height = via * 2 / 3; const v = from.getContext('2d'); v.imageSmoothingQuality = 'high'; v.drawImage(big, 0, 0, via, via * 2 / 3); }
      k.drawImage(from, 0, 0, w, h);
      return c.toDataURL(type, 0.9).split(',')[1];
    }, w, h, type, seed, via).then(b => Buffer.from(b, 'base64'));
    Object.assign(files, {
      'a.png': await make(600, 400, 'image/png', 7), 'a.jpg': await make(600, 400, 'image/jpeg', 7), 'a.webp': await make(600, 400, 'image/webp', 7),
      'b.png': await make(1200, 800, 'image/png', 99), 'small.png': await make(300, 200, 'image/png', 7), 'tiny.png': await make(60, 40, 'image/png', 7), 'anim.gif': gif(192, 128),
      'photo.png': await make(600, 400, 'image/png', 7), 'photo-300x200.png': await make(300, 200, 'image/png', 7), 'other.png': await make(1200, 800, 'image/png', 99), 'other-300x200.png': await make(300, 200, 'image/png', 7),
      'fake.png': await make(1200, 800, 'image/png', 7, 300), 'stretched.png': await make(600, 400, 'image/png', 7, 150), 'clear.png': await make(600, 400, 'image/png', 0),
      'wide.png': await make(600, 60, 'image/png', 7),
      'grad.png': await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 400); gr.addColorStop(0, '#606878'); gr.addColorStop(1, '#98a0b0'); g.fillStyle = gr; g.fillRect(0, 0, 600, 400); return c.toDataURL('image/png').split(',')[1]; }).then(b => Buffer.from(b, 'base64')),
      'vb.svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect width="400" height="200" fill="#fc0"/><circle cx="90" cy="90" r="60" fill="#024"/></svg>'),
      'v.svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#fc0"/><circle cx="90" cy="90" r="60" fill="#024"/></svg>')
    });
    Object.assign(files, await more.drawn(page));
    const target = await browser.waitForTarget(t => t.type() === 'service_worker' && t.url().endsWith('background.js'), { timeout: 15000 });
    const sw = await target.worker();
    await agree(browser);
    const go = (copying = false, covering = false) => sw.evaluate(async (copying, covering) => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const r = await saveFromTab(t, false, copying, covering);
      return { status: r.status, path: r.path, w: r.file?.w, h: r.file?.h, shot: !!r.screenshot, error: r.error, report: r.report };
    }, copying, covering);
    const sha = b => crypto.createHash('sha256').update(b).digest('hex');

    const check = async (label, c, zoom = 1) => {
      const [status, type, w, exact] = want[c];
      hits.length = 0; rotate = 0;
      if (c === 'dyn_xorigin') {
        dynPhase = 1;
        await page.goto(`${A}/page?c=${c}`, { waitUntil: 'networkidle0' });
        await page.bringToFront(); await wait(300);
        await page.mouse.move(5, 5); await page.mouse.move(170, 120, { steps: 4 }); await wait(300);
        await go();
        dynPhase = 2;
      }
      const before = fs.readdirSync(dir).length;
      await page.goto(c === 'direct' ? `${A}/direct` : c === 'svgdoc' ? `${A}/v.svg` : `${A}/page?c=${c}`, { waitUntil: 'networkidle0' });
      await page.bringToFront();
      await sw.evaluate(async z => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await chrome.tabs.setZoom(t.id, z); }, zoom);
      await wait(300);
      await more.act[c]?.(page);
      // data-px and data-py point somewhere other than the middle.
      const b = await page.evaluate(() => {
        const e = document.getElementById('t') || document.images?.[0] || document.documentElement, r = e.getBoundingClientRect(), d = e.dataset || {};
        return d.fixed ? d.fixed.split(',').map(Number) : [r.x + r.width * (d.px || 0.5), r.y + r.height * (d.py || 0.5)];
      });
      if (c === 'modal') { b[0] = 150; b[1] = 120; }
      await page.mouse.move(5, 5);
      await page.mouse.move(b[0] * zoom, b[1] * zoom, { steps: 4 });
      await wait(600);
      const t0 = Date.now(), r = await go(), why = []; const ms = Date.now() - t0;
      if (r.status !== status) why.push(`status ${r.status}`);
      const wrote = fs.readdirSync(dir).length - before;
      if (wrote !== (status === 'ok' ? 1 : 0)) why.push(`${wrote} files written`);
      if (status === 'low' && w && r.w !== w) why.push(`width ${r.w}`);
      if (r.path) {
        const data = fs.readFileSync(r.path);
        const magic = data.subarray(1, 4).toString() === 'PNG' ? 'png' : data.subarray(0, 3).toString() === 'GIF' ? 'gif' : '?';
        if (magic !== type || !r.path.endsWith('.' + type)) why.push(`type ${magic}`);
        if (r.w !== w) why.push(`width ${r.w}`);
        if (exact && sha(data) !== sha(files[exact])) why.push('bytes differ');
      }
      if (hits.includes('clicked') || hits.includes('photo-page.html')) why.push('followed a link');
      if (why.length) bad++;
      console.log(`${why.length ? 'FAIL' : 'ok  '} ${String(ms).padStart(5)} ms ${name} ${label}${why.length ? `  ${why.join('; ')} ${JSON.stringify(r)}` : ''}`);
    };

    const only = process.argv[3]?.split(',');
    // Every case asks this once, in the same order in every part, so each one belongs to exactly one part.
    let dealt = 0;
    const mine = c => only ? only.includes(c) : dealt++ % shards === shard;
    for (const c of Object.keys(want)) if (mine(c)) await check(c, c);
    if (mine('svgalone')) {
      // An SVG opened on its own, saved twice: our own message must not get in the way.
      await page.goto(`${A}/v.svg`, { waitUntil: 'networkidle0' });
      await page.bringToFront(); await wait(300);
      await page.mouse.move(5, 5); await page.mouse.move(150, 120, { steps: 4 }); await wait(600);
      await sw.evaluate(() => chrome.storage.local.set({ format: 'original' }));
      const one = await go(), two = await go();
      await sw.evaluate(() => chrome.storage.local.set({ format: 'png' }));
      const same = [one, two].map(r => !!r.path && sha(fs.readFileSync(r.path)) === sha(files['v.svg']));
      const pass = one.status === 'ok' && two.status === 'ok' && same.every(Boolean);
      if (!pass) bad++;
      console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} an SVG opened on its own saves twice, as the original file (${one.status}, ${two.status}, same bytes: ${same})`);
    }
    const zoomCases = ['webp', 'ad', 'adnested', 'fit', 'bg', 'shaded', 'overlay', 'flipped', 'nonuniform_scale', 'slotted_flip']
      .filter(mine);
    for (const c of zoomCases) await check(`${c} at 150% zoom`, c, 1.5);
    if (zoomCases.length) {
      // Reset the 150% site zoom before tests that use screen pixels and pointer coordinates.
      await sw.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        await chrome.tabs.setZoom(tab.id, 1);
      });
    }
    if (mine('twice')) {
      // Pressing twice quickly must save once.
      await page.goto(`${A}/page?c=png`, { waitUntil: 'networkidle0' });
      await page.mouse.move(5, 5); await page.mouse.move(120, 120, { steps: 3 }); await wait(700);
      const n = fs.readdirSync(dir).length;
      const twice = (await Promise.all([go(), go()])).map(r => r.status).sort().join();
      const ok = twice === 'busy,ok' && fs.readdirSync(dir).length === n + 1;
      if (!ok) bad++;
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} pressing twice saves once (${twice})`);
    }
    const report = (label, pass, info) => { if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} ${label}${pass ? '' : `  ${JSON.stringify(info)}`}`); };
    const show = async (p, url) => {
      await p.goto(url, { waitUntil: 'networkidle0' });
      await p.bringToFront(); await wait(300);
      await p.mouse.move(5, 5); await p.mouse.move(170, 120, { steps: 4 }); await wait(400);
    };
    // Inspect the closed shadow root in the extension's isolated world. Keep the system clipboard untouched.
    const toastInfo = (probe = null, index = 0) => sw.evaluate(async (probe, index) => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return (await chrome.scripting.executeScript({ target: { tabId: t.id }, args: [probe, index], func: (probe, index) => {
        // On a bare SVG page our element sits inside a foreignObject.
        const root = [...document.documentElement.children].map(e => e.localName === 'foreignObject' ? e.firstElementChild : e)
          .map(e => e instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(e)).find(r => r && r.querySelector('[role=status]'));
        const buttons = [...root?.querySelectorAll('button') || []], button = buttons[index];
        if (probe === 'reject') navigator.clipboard.write = async () => { throw new DOMException('Needs a click', 'NotAllowedError'); };
        if (probe === 'clipboard') navigator.clipboard.write = async ([item]) => {
          globalThis.written = 'writing';
          const blob = await item.getType('image/png'), pic = await createImageBitmap(blob);
          globalThis.writtenData = await new Promise(done => { const f = new FileReader(); f.onload = () => done(f.result); f.readAsDataURL(blob); });
          globalThis.written = [blob.type, pic.width, pic.height].join();
          pic.close();
        };
        if (probe === 'synthetic' || probe === 'clipboard') button?.click();
        if (probe === 'focus') button?.focus();
        if (probe === 'written') return globalThis.writtenData;
        if (probe === 'editor') {
          const dialog = root?.querySelector('dialog'), c = dialog?.querySelector('canvas');
          if (!c) return {};
          const bounds = c.getBoundingClientRect();
          const middle = e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
          const input = dialog.querySelector('input[type=text]');
          const extEl = input?.nextElementSibling;
          return { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height, shot: c.toDataURL(),
            fileStem: input?.value, fileExt: extEl?.textContent, inputAt: input && middle(input),
            overflow: dialog.scrollWidth > dialog.clientWidth + 1,
            buttons: Object.fromEntries([...dialog.querySelectorAll('button')].map(b => [b.textContent, middle(b)])),
            boxes: [...dialog.querySelectorAll('[aria-label^="Cover box"]')].map(e => e.getAttribute('aria-label').match(/\d+/g).slice(1).map(Number)),
            pressed: dialog.querySelector('[aria-pressed]').getAttribute('aria-pressed'), focus: root.activeElement?.getAttribute('aria-label') || root.activeElement?.textContent,
            note: [...dialog.querySelectorAll('[role=status]')][1].textContent, size: dialog.querySelector('[role=status]').textContent };
        }
        if (probe === 'crop') {
          const dialog = root?.querySelector('dialog'), c = dialog?.querySelector('canvas');
          if (!c) return {};
          for (const key of ['Enter', 'b']) dialog.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
          for (const b of dialog.querySelectorAll('button')) b.click();
          const corner = dialog.querySelector('[data-edge=se]').getBoundingClientRect();
          const bounds = c.getBoundingClientRect();
          return { width: c.width, height: c.height, pixels: c.getContext('2d').getImageData(0, 1, 199, 150).data.reduce((sum, b) => (sum * 31 + b) >>> 0, 0), size: dialog.querySelector('[role=status]').textContent,
            x: corner.x + corner.width / 2, y: corner.y + corner.height / 2, w: bounds.width, h: bounds.height };
        }
        const r = button?.getBoundingClientRect();
        return { text: root?.textContent, labels: buttons.map(b => b.textContent), pictures: buttons.filter(b => b.querySelector('img')).map(b => b.getAttribute('aria-label')), written: globalThis.written, at: r && [r.x + r.width / 2, r.y + r.height / 2] };
      } }))[0].result;
    }, probe, index);
    const popupPage = async () => {
      const popup = await browser.newPage();
      await popup.goto(await sw.evaluate(() => chrome.runtime.getURL('popup.html')));
      await popup.waitForFunction(() => document.querySelector('#recent li') || document.querySelector('#recentStatus').textContent, { timeout: 4000 });
      return popup;
    };
    const waitForToast = async prefix => {
      let info;
      for (let i = 0; i < 40; i++) {
        await wait(100);
        info = await toastInfo();
        if (info.text?.startsWith(prefix)) break;
      }
      return info;
    };
    if (mine('formats')) {
      const format = format => sw.evaluate(format => chrome.storage.local.set({ format }), format);
      await format('original');
      const popup = await popupPage();
      const selected = await popup.$eval('[name=format]:checked', el => el.value);
      await popup.click('[value=jpg]');
      await popup.waitForFunction(async () => (await chrome.storage.local.get('format')).format === 'jpg');
      report('the existing original setting carries over and JPG can be selected', selected === 'original', selected);
      if (process.env.POINTSAVE_SHOTS) await (await popup.$('body')).screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'formats.png') });
      await popup.close();
      const save = async c => {
        await show(page, `${A}/page?c=${c}`);
        const r = await go();
        return { ...r, bytes: r.path && fs.readFileSync(r.path) };
      };
      const jpg = await save('jpg'), anim = await save('gif');
      report('matching JPG and animated GIF stay byte for byte', jpg.bytes?.equals(files['a.jpg']) && anim.bytes?.equals(files['anim.gif']), [jpg.path, anim.path]);
      files['alpha.png'] = await page.evaluate(async data => {
        const pic = new Image(); pic.src = 'data:image/png;base64,' + data;
        await pic.decode();
        const c = document.createElement('canvas'); c.width = 600; c.height = 400;
        const g = c.getContext('2d'); g.drawImage(pic, 0, 0); g.clearRect(0, 0, 80, 80);
        return c.toDataURL().split(',')[1];
      }, files['a.png'].toString('base64')).then(b => Buffer.from(b, 'base64'));
      pages.alpha = at('/alpha.png');
      const flat = await save('alpha');
      const pixel = flat.bytes && await page.evaluate(async data => {
        const pic = new Image(); pic.src = 'data:image/jpeg;base64,' + data;
        await pic.decode();
        const g = document.createElement('canvas').getContext('2d'); g.drawImage(pic, 0, 0);
        return [...g.getImageData(5, 5, 1, 1).data];
      }, flat.bytes.toString('base64'));
      report('JPG has the right signature and a white background', flat.path?.endsWith('.jpg') && flat.bytes.readUInt16BE() === 0xffd8 && pixel.every(v => v >= 250), [flat.path, pixel]);
      await toastInfo('clipboard');
      await go(true);
      const copied = await toastInfo();
      report('the copy shortcut still writes a PNG with JPG selected', copied.written === 'image/png,600,400', copied);
      await format('webp');
      const webp = await save('webp'), converted = await save('png');
      report('WebP preserves existing bytes and converts PNG', webp.bytes?.equals(files['a.webp']) && converted.path?.endsWith('.webp') &&
        converted.bytes.toString('ascii', 0, 4) === 'RIFF' && converted.bytes.toString('ascii', 8, 12) === 'WEBP', [webp.path, converted.path]);
      files['wide-limit.png'] = await make(16384, 200, 'image/png', 7);
      pages.limit = at('/wide-limit.png');
      const limit = await save('limit'), msg = await toastInfo();
      report('the WebP size limit keeps the original PNG and tells you why', limit.path?.endsWith('.png') &&
        limit.bytes.equals(files['wide-limit.png']) && msg.text?.includes('Too large for WebP'), [limit.status, msg]);
      await format('png');
    }
    if (mine('cropShot')) {
      const count = () => fs.readdirSync(dir).length, before = count();
      const last = () => sw.evaluate(async () => (await chrome.downloads.search({ state: 'complete', orderBy: ['-endTime'], limit: 1 }))[0]?.filename);
      const size = async () => {
        const file = await last();
        if (!file) return [];
        const data = fs.readFileSync(file);
        return [data.readUInt32BE(16), data.readUInt32BE(20)];
      };
      const open = async () => {
        await show(page, `${A}/page?c=tainted`);
        await go();
        const offer = await toastInfo('synthetic', 1);
        if (offer.labels[1] !== 'Crop') return {};
        await page.mouse.click(...offer.at);
        for (let i = 0; i < 30; i++) {
          await wait(100);
          const editor = await toastInfo('crop');
          if (editor.width) return editor;
        }
        return {};
      };
      const first = await open();
      const hidden = await page.evaluate(() => !document.querySelector('dialog') && !document.documentElement.lastElementChild.shadowRoot);
      report('the closed editor starts at the picture bounds and ignores synthetic saves', first.width === 300 && first.height === 200 &&
        first.size === '300 × 200 px' && hidden && count() === before, first);
      await page.keyboard.press('Escape');
      await wait(150);
      report('Escape cancels the crop', !(await toastInfo('crop')).width && count() === before);
      const editor = await open();
      if (editor.width) {
        await page.mouse.move(editor.x, editor.y); await page.mouse.down();
        await page.mouse.move(editor.x - editor.w / 3, editor.y - editor.h / 4, { steps: 5 }); await page.mouse.up();
        const dragged = await toastInfo('crop');
        await page.keyboard.down('Shift'); await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Shift');
        await page.keyboard.press('ArrowDown');
        const adjusted = await toastInfo('crop');
        report('dragging a handle and resizing with Shift + arrows', dragged.size === '200 × 150 px' && adjusted.size === '199 × 150 px', { dragged, adjusted });
        if (process.env.POINTSAVE_SHOTS) await page.screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'crop.png') });
        await page.keyboard.press('Enter');
        const saved = await waitForToast('Screenshot saved');
        const pixels = count() === before + 1 && await page.evaluate(async data => {
          const img = new Image(); img.src = 'data:image/png;base64,' + data;
          await img.decode();
          const g = document.createElement('canvas').getContext('2d');
          g.drawImage(img, 0, 0);
          return g.getImageData(0, 0, 199, 150).data.reduce((sum, b) => (sum * 31 + b) >>> 0, 0);
        }, fs.readFileSync(await last()).toString('base64'));
        report('Enter saves exactly the pixels moved into the box', pixels === editor.pixels && (await size()).join() === '199,150', saved);
      }
      await show(page, `${A}/page?c=tainted`);
      await go();
      const direct = await toastInfo();
      if (direct.at) await page.mouse.click(...direct.at);
      const done = await waitForToast('Screenshot saved');
      report('Save screenshot still takes one click', count() === before + 2 && (await size()).join() === '300,200', done);
    }
    if (mine('cover')) {
      const count = () => fs.readdirSync(dir).length;
      const records = () => sw.evaluate(async () => (await chrome.downloads.search({})).length);
      const last = () => sw.evaluate(async () => (await chrome.downloads.search({ state: 'complete', orderBy: ['-endTime'], limit: 1 }))[0]?.filename);
      const editor = () => toastInfo('editor');
      const open = async (copying = false, c = 'tainted') => {
        await show(page, `${A}/page?c=${c}`);
        await go(copying);
        const offer = await toastInfo('synthetic', 1);
        if (offer.labels?.[1] !== 'Crop') return {};
        await page.mouse.click(...offer.at);
        for (let i = 0; i < 30; i++) {
          await wait(100);
          const e = await editor();
          if (e.shot) return e;
        }
        return {};
      };
      // Drags over the preview, from and to fractions of its width and height.
      const drag = async (e, x1, y1, x2, y2) => {
        await page.mouse.move(e.x + e.w * x1, e.y + e.h * y1); await page.mouse.down();
        await page.mouse.move(e.x + e.w * x2, e.y + e.h * y2, { steps: 4 }); await page.mouse.up();
      };
      // Every pixel: black inside a box, and exactly the screenshot's own everywhere else.
      const pixels = (shot, result, boxes, crop = [0, 0]) => page.evaluate(async (shot, result, boxes, crop) => {
        const read = async url => {
          const img = new Image(); img.src = url; await img.decode();
          const g = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
          g.drawImage(img, 0, 0);
          return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
        };
        const a = await read(shot), b = await read(result), out = { size: [b.w, b.h], covered: 0, showing: 0, changed: 0 };
        for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
          const i = 4 * (y * b.w + x), j = 4 * ((y + crop[1]) * a.w + x + crop[0]);
          if (boxes.some(([w, h, left, top]) => x + crop[0] >= left && x + crop[0] < left + w && y + crop[1] >= top && y + crop[1] < top + h)) {
            out.covered++;
            if (b.d[i] || b.d[i + 1] || b.d[i + 2] || b.d[i + 3] !== 255) out.showing++;
          } else if (b.d[i] !== a.d[j] || b.d[i + 1] !== a.d[j + 1] || b.d[i + 2] !== a.d[j + 2]) out.changed++;
        }
        return out;
      }, shot, result, boxes, crop);
      // JPEG softens the edges of anything, so compare with a JPG made from a picture that was black there to begin with.
      // If nothing under a box reached the file, the two decode to the same pixels.
      const jpegDiffers = (shot, result, boxes) => page.evaluate(async (shot, result, boxes) => {
        const load = async url => { const img = new Image(); img.src = url; await img.decode(); return img; };
        const draw = img => { const g = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d'); g.drawImage(img, 0, 0); return g; };
        const expected = draw(await load(shot));
        for (const [w, h, x, y] of boxes) expected.fillRect(x, y, w, h);
        const read = async url => { const g = draw(await load(url)); return g.getImageData(0, 0, g.canvas.width, g.canvas.height).data; };
        const a = await read(expected.canvas.toDataURL('image/jpeg', 0.92)), b = await read(result);
        return a.length === b.length ? a.reduce((n, v, i) => n + (v !== b[i]), 0) : -1;
      }, shot, result, boxes);
      const area = boxes => boxes.reduce((n, [w, h]) => n + w * h, 0);
      const file = async () => { const f = await last(); return `data:image/${f.endsWith('.jpg') ? 'jpeg' : 'png'};base64,${fs.readFileSync(f).toString('base64')}`; };
      // Where a button is now.
      const click = async label => page.mouse.click(...(await editor()).buttons[label]);
      const press = async (key, ...held) => { for (const h of held) await page.keyboard.down(h); await page.keyboard.press(key); for (const h of held) await page.keyboard.up(h); };

      // Mouse and keyboard boxes, an undone one, then a smaller crop.
      let before = count();
      const start = await open();
      if (start.shot) {
        await click('Cover details');
        await drag(start, 0.1, 0.1, 0.4, 0.3);
        await drag(start, 0.6, 0.6, 0.7, 0.9);
        await press('z', 'Control');
        const undone = await editor();
        report('a dragged box is added, and Ctrl+Z takes the last one back', undone.pressed === 'true' && undone.boxes.length === 1 && undone.note === 'Cover box removed. 1 left.', undone.boxes);
        await press('Escape');
        const left = await editor();
        report('Escape leaves cover mode and keeps the editor and its box', left.pressed === 'false' && left.boxes?.length === 1, left.pressed);
        await press('b');
        const draft = await editor();
        if (process.env.POINTSAVE_SHOTS) await page.screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'cover-keyboard.png') });
        for (let i = 0; i < 5; i++) await press('ArrowRight');
        await press('ArrowDown', 'Shift'); await press('ArrowRight', 'Control');
        await press('Enter');
        const placed = await editor();
        report('B, the arrows and Enter place a box without saving', draft.focus?.startsWith('New cover box') && placed.boxes.length === 2 &&
          placed.pressed === 'false' && placed.focus?.startsWith('Selection') && count() === before, { draft: draft.focus, boxes: placed.boxes });
        await click('Undo box');
        const [beforeX, beforeY] = (await editor()).buttons.Cancel;
        await click('Cover details');
        const [afterX, afterY] = (await editor()).buttons.Cancel;
        report('switching cover mode leaves the buttons where they were', beforeX === afterX && beforeY === afterY, [beforeX, beforeY, afterX, afterY]);
        await click('Cover details');
        // The bottom right handle.
        await drag(start, 1, 1, 0.7, 0.8);
        const moved = await editor();
        report('a drag without Cover details still changes the crop, not the boxes', moved.boxes.length === 1 && moved.size !== '300 × 200 px', moved.size);
        await press('Escape');
      }
      const again = await open();
      if (again.shot) {
        await click('Cover details');
        await drag(again, 0.1, 0.1, 0.4, 0.3);
        await click('Cover details');
        await press('b'); await press('ArrowRight', 'Control'); await press('Enter');
        // Narrow the selection from the left and top, so the crop doesn't start at the corner.
        for (let i = 0; i < 20; i++) await press('ArrowLeft', 'Shift');
        for (let i = 0; i < 20; i++) await press('ArrowRight');
        for (let i = 0; i < 10; i++) await press('ArrowUp', 'Shift');
        for (let i = 0; i < 10; i++) await press('ArrowDown');
        const ready = await editor();
        if (process.env.POINTSAVE_SHOTS) await page.screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'cover-editor.png') });
        await press('Enter');
        await waitForToast('Screenshot saved');
        const seen = count() === before + 1 && await pixels(again.shot, await file(), ready.boxes, [20, 10]);
        report('the saved crop has solid black where the boxes were and is otherwise unchanged', ready.size === '280 × 190 px' && ready.boxes.length === 2 &&
          seen.size?.join() === '280,190' && seen.covered > 1000 && seen.showing === 0 && seen.changed === 0, { seen, boxes: ready.boxes, size: ready.size });
        if (process.env.POINTSAVE_SHOTS && seen) fs.copyFileSync(await last(), path.join(process.env.POINTSAVE_SHOTS, 'cover-saved.png'));
      } else report('the crop editor opens', false);

      // Copying: no file, and the clipboard gets the covered pixels.
      before = count();
      const made = await records();
      const copying = await open(true);
      if (copying.shot) {
        await click('Cover details');
        await drag(copying, 0.2, 0.2, 0.7, 0.6);
        const ready = await editor();
        await toastInfo('clipboard', 0);
        await click('Copy screenshot');
        const done = await waitForToast('Copied');
        const seen = await pixels(copying.shot, await toastInfo('written'), ready.boxes);
        report('the copied crop has the same solid boxes and saves no file', done.text?.startsWith('Copied') && seen.covered === area(ready.boxes) &&
          seen.showing === 0 && seen.changed === 0 && count() === before && await records() === made, { seen, text: done.text });
        if (done.at) await page.mouse.click(...done.at);
        await waitForToast('Screenshot saved');
        const kept = count() === before + 1 && await pixels(copying.shot, await file(), ready.boxes);
        report('Save after Copy saves the covered picture', kept.showing === 0 && kept.changed === 0 && kept.covered === area(ready.boxes), kept);
      } else report('Crop is offered when copying', false);

      // A clipboard that says no, then the keyboard, with the file type set to JPG.
      await sw.evaluate(() => chrome.storage.local.set({ format: 'jpg' }));
      before = count();
      const refused = await open(true);
      if (refused.shot) {
        await press('b'); await press('Enter');
        const ready = await editor();
        await toastInfo('reject');
        await press('Enter');
        let after = {};
        for (let i = 0; i < 30 && !/blocked/.test(after.note); i++) { await wait(100); after = await editor(); }
        report('a refused copy keeps the editor and its boxes', /blocked/.test(after.note) && after.boxes.length === 1 && count() === before, after.note);
        await click('Save screenshot');
        await waitForToast('Screenshot saved');
        const differs = count() === before + 1 && await jpegDiffers(refused.shot, await file(), ready.boxes);
        report('a JPG made from it is made from the covered pixels', (await last()).endsWith('.jpg') && differs === 0, differs);
      } else report('the crop editor opens again', false);
      await sw.evaluate(() => chrome.storage.local.set({ format: 'png' }));

      // A new box still being moved is black on screen, so Save covers it too.
      before = count();
      const unplaced = await open();
      if (unplaced.shot) {
        await press('b');
        await click('Save screenshot');
        await waitForToast('Screenshot saved');
        const seen = count() === before + 1 && await pixels(unplaced.shot, await file(), [[100, 33, 100, 83]]);
        report('a box not yet placed is covered when Save is clicked', seen.covered === 3300 && seen.showing === 0 && seen.changed === 0, seen);
      } else report('the crop editor opens once more', false);

      // A large screenshot gets a smaller preview. Give this one a half size preview to stand in for that.
      await sw.evaluate(() => {
        const real = globalThis.realOffscreen = offscreen;
        offscreen = async m => {
          const out = await real(m);
          if (m.op !== 'preview') return out;
          const pic = await createImageBitmap(await (await fetch(out)).blob()), half = new OffscreenCanvas(pic.width / 2, pic.height / 2);
          half.getContext('2d').drawImage(pic, 0, 0, half.width, half.height);
          const bytes = new Uint8Array(await (await half.convertToBlob()).arrayBuffer());
          return 'data:image/png;base64,' + btoa(String.fromCharCode(...bytes));
        };
      });
      before = count();
      const large = await open();
      if (large.shot) {
        await click('Cover details');
        await drag(large, 0.25, 0.25, 0.5, 0.5);
        const ready = await editor();
        await press('Enter');
        await waitForToast('Screenshot saved');
        const [w, h, x, y] = ready.boxes[0] || [];
        const seen = count() === before + 1 && await pixels(await file(), await file(), ready.boxes);
        report('with a smaller preview the box still lands where it was drawn', seen.size?.join() === '300,200' && seen.showing === 0 &&
          Math.abs(x - 75) < 3 && Math.abs(y - 50) < 3 && Math.abs(w - 75) < 4 && Math.abs(h - 50) < 4, { seen, boxes: ready.boxes });
      } else report('the crop editor opens with a smaller preview', false);
      await sw.evaluate(() => { offscreen = globalThis.realOffscreen; });

      // Only the worker's own check: a box that makes no sense must stop the save, not be dropped.
      const bad = await sw.evaluate(() => [[{ x: 0.5, y: 0, w: 1, h: 1 }], [{ x: 999, y: 0, w: 1, h: 1 }], 'box', [null]].map(boxes => coverRects({ w: 300, h: 200 }, boxes)));
      report('a box that makes no sense stops the save', bad.every(b => b === null), bad);
    }
    if (mine('coverPicture')) {
      const count = () => fs.readdirSync(dir).length;
      const editor = () => toastInfo('editor');
      const open = async c => {
        await show(page, c === 'svgdoc' ? `${A}/v.svg` : `${A}/page?c=${c}`);
        await go(false, true);
        for (let i = 0; i < 30; i++) { const e = await editor(); if (e.shot) return e; await wait(100); }
        return {};
      };
      const drag = async (e, x1, y1, x2, y2) => {
        await page.mouse.move(e.x + e.w * x1, e.y + e.h * y1); await page.mouse.down();
        await page.mouse.move(e.x + e.w * x2, e.y + e.h * y2, { steps: 4 }); await page.mouse.up();
      };
      const click = async label => page.mouse.click(...(await editor()).buttons[label]);
      const saved = async () => {
        await waitForToast('Saved');
        const f = await sw.evaluate(async () => (await chrome.downloads.search({ state: 'complete', orderBy: ['-endTime'], limit: 1 }))[0]?.filename);
        return { file: f, bytes: fs.readFileSync(f), text: (await toastInfo()).text };
      };
      // Reads the saved file: every pixel in a box must be black, every other one the same as in the original.
      const compare = (original, result, boxes) => page.evaluate(async (original, result, boxes) => {
        const read = async data => {
          const pic = await createImageBitmap(await (await fetch(data)).blob());
          const g = new OffscreenCanvas(pic.width, pic.height).getContext('2d'); g.drawImage(pic, 0, 0);
          return { w: pic.width, h: pic.height, d: g.getImageData(0, 0, pic.width, pic.height).data };
        };
        const a = await read(original), b = await read(result), out = { size: [b.w, b.h].join(), covered: 0, showing: 0, changed: 0 };
        for (let i = 0; i < b.d.length; i += 4) {
          const x = i / 4 % b.w, y = Math.floor(i / 4 / b.w);
          if (boxes.some(([w, h, left, top]) => x >= left && x < left + w && y >= top && y < top + h)) {
            out.covered++;
            if (b.d[i] || b.d[i + 1] || b.d[i + 2] || b.d[i + 3] !== 255) out.showing++;
          } else if ([0, 1, 2, 3].some(j => a.d[i + j] !== b.d[i + j])) out.changed++;
        }
        return out;
      }, original, `data:image/png;base64,${result.toString('base64')}`, boxes);
      const data = (name, type) => `data:image/${type};base64,${files[name].toString('base64')}`;
      const chunks = b => { const out = []; for (let i = 8; i < b.length; i += 12 + b.readUInt32BE(i)) out.push(b.toString('latin1', i + 4, i + 8)); return out; };

      // A JPG with a hidden comment, saved as Original file: the covered picture must be a clean PNG.
      const secret = Buffer.from('Jane Example, account 12345678');
      const plain = files['a.jpg'];
      files['hidden.jpg'] = Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xfe, 0, secret.length + 2]), secret, plain.subarray(2)]);
      pages.hidden = at('/hidden.jpg');
      await sw.evaluate(() => chrome.storage.local.set({ format: 'original' }));
      const before = count(), start = await open('hidden');
      if (start.shot) {
        report('the picture opens ready to cover, and nothing is saved yet', start.pressed === 'true' && start.size === '600 × 400 px' && !start.boxes.length && count() === before, start.size);
        await page.keyboard.press('Enter'); await wait(300);
        const asked = await editor();
        report('saving with nothing covered asks first', asked.note?.startsWith('Nothing is covered yet') && count() === before, asked.note);
        await drag(start, 0.1, 0.1, 0.3, 0.3); await drag(start, 0.5, 0.5, 0.6, 0.6);
        const two = await editor();
        await click('Clear boxes');
        const none = await editor();
        report('Clear boxes removes every box', two.boxes.length === 2 && !none.boxes.length && none.pressed === 'true', [two.boxes, none.boxes]);
        await drag(start, 0.1, 0.1, 0.4, 0.3);
        await page.keyboard.press('b'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
        const ready = await editor();
        if (process.env.POINTSAVE_SHOTS) await page.screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'cover-picture.png') });
        await page.keyboard.press('Enter');
        const s = await saved(), seen = await compare(data('hidden.jpg', 'jpeg'), s.bytes, ready.boxes);
        report('the saved picture is solid black under the boxes, full size, and the same everywhere else', ready.boxes.length === 2 && count() === before + 1 &&
          seen.size === '600,400' && seen.covered > 1000 && seen.showing === 0 && seen.changed === 0, { seen, boxes: ready.boxes });
        report('it is a PNG without the hidden text, and says why', s.file.endsWith('.png') && !s.bytes.includes('Jane') && !s.bytes.includes('12345678') &&
          chunks(s.bytes).every(c => ['IHDR', 'sRGB', 'IDAT', 'IEND'].includes(c)) && s.text.includes('Covered pictures are PNG files'), [s.file, chunks(s.bytes), s.text]);
        const stored = await sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get()));
        report('no picture is kept in storage', !stored.includes('data:') && !stored.includes('blob:'), stored.slice(0, 200));
        const savedList = await sw.evaluate(async () => (await chrome.storage.local.get({ savedPictures: [] })).savedPictures);
        report('covered save stores no name in savedPictures', savedList.at(-1)?.name === '', savedList.at(-1));
      } else report('the picture opens to be covered', false, start);
      await sw.evaluate(() => chrome.storage.local.set({ format: 'png' }));

      // Check the editable file name field, keyboard safety, neutral button, and narrow layout.
      pages.named = at('/a.png', 'alt="Private sample name"');
      const nameOpen = await open('named');
      if (nameOpen.shot) {
        await drag(nameOpen, 0.2, 0.2, 0.5, 0.5);
        const beforeEdit = await editor();
        await page.mouse.click(...beforeEdit.inputAt);
        await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
        // Many sites use single letters as shortcuts. They must not see, or swallow, what is typed here.
        await page.evaluate(() => {
          window.heard = [];
          for (const type of ['keydown', 'keypress', 'keyup']) document.addEventListener(type, e => { window.heard.push(type + ' ' + e.key); e.preventDefault(); });
        });
        await page.keyboard.type('ab');
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('Backspace');
        await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
        const afterTyping = await editor();
        report('typing B, arrows, Backspace and Ctrl+Z in the file name field leave the cover box alone',
          beforeEdit.fileStem === 'Private sample name' && beforeEdit.fileExt === '.png' &&
          afterTyping.boxes.length === 1 && afterTyping.pressed === 'true' && afterTyping.fileStem === 'ab',
          { before: beforeEdit.fileStem, after: afterTyping.fileStem, boxes: afterTyping.boxes });
        const heard = await page.evaluate(() => window.heard);
        report('the page hears no key typed in the file name field', heard.length === 0, heard);
        await page.keyboard.press('Escape');
        await wait(150);
        report('Escape from the file name field closes the dialog', !(await editor()).shot);
      } else report('named picture opens to be covered', false, nameOpen);

      const neutralOpen = await open('named');
      if (neutralOpen.shot) {
        await drag(neutralOpen, 0.2, 0.2, 0.5, 0.5);
        if (process.env.POINTSAVE_SHOTS) {
          await page.setViewport({ width: 480, height: 700 });
          await wait(150);
          await page.screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'cover-narrow.png') });
        }
        const narrow = await editor();
        report('the cover dialog fits a narrow window without horizontal overflow', !narrow.overflow, narrow);
        if (process.env.POINTSAVE_SHOTS) await page.setViewport({ width: 1000, height: 800 });
        await click('Use neutral name');
        const neutralState = await editor();
        await page.mouse.click(...neutralState.inputAt);
        await page.keyboard.press('Enter');
        const ns = await saved();
        report('Use neutral name and Enter save as Covered image.png',
          neutralState.fileStem === 'Covered image' && /^Covered image( \(\d+\))?\.png$/.test(path.basename(ns.file)),
          { stem: neutralState.fileStem, file: ns.file });
      } else report('named picture opens for neutral test', false, neutralOpen);

      // An animation, and an SVG opened on its own.
      for (const [c, says, width] of [['gif', 'animated', '192'], ['svgdoc', 'SVG drawing', '2048']]) {
        const n = count(), e = await open(c);
        if (!e.shot) { report(`${c} opens to be covered`, false, await toastInfo()); continue; }
        const told = (await toastInfo()).text;
        await drag(e, 0.2, 0.2, 0.6, 0.6);
        const { boxes } = await editor();
        await page.keyboard.press('Enter');
        // An SVG page has no body to read the pixels with.
        const s = await saved();
        if (c === 'svgdoc') await page.goto(`${A}/page?c=png`);
        const seen = await compare(`data:image/png;base64,${s.bytes.toString('base64')}`, s.bytes, boxes);
        report(`${c} says that it becomes a PNG, and is covered`, told.includes(says) && s.file.endsWith('.png') && !chunks(s.bytes).includes('acTL') &&
          seen.size.startsWith(width) && seen.covered > 100 && seen.showing === 0 && count() === n + 1, { told, seen });
      }

      // A picture that needs a question first: its buttons lead to the editor, never to a save.
      const n = count();
      await show(page, `${A}/page?c=tainted`);
      await go(false, true);
      const offered = await toastInfo();
      report('when the file is unavailable only covering is offered', offered.labels?.join() === 'Cover screenshot' && count() === n, offered);

      // If the covered picture can't be made, nothing is saved and the user is told.
      const e = await open('png');
      if (e.shot) {
        await drag(e, 0.2, 0.2, 0.6, 0.6);
        await sw.evaluate(() => { const real = globalThis.realOffscreen = offscreen; offscreen = m => m.op === 'crop' ? Promise.resolve(null) : real(m); });
        await page.keyboard.press('Enter');
        const told = await waitForToast("Couldn't cover");
        await sw.evaluate(() => { offscreen = globalThis.realOffscreen; });
        report('a failure saves nothing and says so', told.text?.includes('Nothing was saved') && count() === n, told);
      } else report('a PNG opens to be covered', false, e);
    }
    if (mine('copyCommand')) {
      const records = () => sw.evaluate(async () => (await chrome.downloads.search({})).length);
      const count = await records(), n = fs.readdirSync(dir).length;
      const popup = await popupPage();
      const popupKeys = await popup.evaluate(() => ({
        keys: [...document.querySelectorAll('kbd')].map(k => k.textContent),
        unset: [...document.querySelectorAll('kbd')].map(k => k.classList.contains('unset')),
        pointed: document.getElementById('keys').classList.contains('wanted'),
        blockedShown: document.getElementById('pageBlocked').checkVisibility()
      }));
      const shortcuts = await sw.evaluate(async () => {
        const commands = await chrome.commands.getAll();
        return ['save-image', 'copy-image', 'cover-image'].map(name => commands.find(c => c.name === name)?.shortcut ?? null);
      });
      report('the popup shows every shortcut assignment and guides when one is missing', shortcuts.every(s => s !== null) &&
        popupKeys.keys.join() === shortcuts.map(s => s || 'not set').join() &&
        popupKeys.unset.join() === shortcuts.map(s => !s).join() &&
        popupKeys.pointed === shortcuts.some(s => !s) && !popupKeys.blockedShown, { popupKeys, shortcuts });
      // Trying to save on a restricted browser page sets badge '!', which the popup explains.
      const restricted = await browser.newPage();
      await restricted.goto(name === 'edge' ? 'edge://extensions' : 'chrome://extensions');
      await restricted.bringToFront();
      const blockedSave = await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const r = await saveFromTab(t, false, false, false);
        return { status: r.status, badge: await chrome.action.getBadgeText({ tabId: t.id }) };
      });
      await restricted.close();
      await popup.bringToFront();
      const popupTabId = await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        await chrome.storage.local.set({ agreed: false });
        return t.id;
      });
      await popup.waitForSelector('#isoff', { visible: true });
      await sw.evaluate(async id => {
        await chrome.action.setBadgeText({ text: '!', tabId: id });
        await chrome.storage.local.set({ agreed: true });
      }, popupTabId);
      await popup.waitForSelector('#pageBlocked', { visible: true, timeout: 5000 }).catch(() => {});
      const blockedNotice = await popup.evaluate(() => ({
        shown: document.getElementById('pageBlocked').checkVisibility(),
        text: document.getElementById('pageBlocked').textContent
      }));
      // The same badge after a save that broke on an ordinary page must not blame the page.
      await show(page, `${A}/page?c=webp`);
      const ordinaryId = await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        await chrome.action.setBadgeText({ text: '!', tabId: t.id });
        return t.id;
      });
      await popup.bringToFront();
      await popup.evaluate(id => { chrome.tabs.query = async () => [{ id }]; }, ordinaryId);
      await sw.evaluate(() => chrome.storage.local.set({ agreed: false }));
      await popup.waitForSelector('#isoff', { visible: true });
      await sw.evaluate(() => chrome.storage.local.set({ agreed: true }));
      await popup.waitForSelector('#ison', { visible: true });
      await wait(500);
      const ordinaryShown = await popup.$eval('#pageBlocked', e => e.checkVisibility());
      await sw.evaluate(id => chrome.action.setBadgeText({ text: '', tabId: id }), ordinaryId);
      report('the ! badge on an ordinary page does not say the page is blocked', ordinaryId !== popupTabId && !ordinaryShown, { ordinaryId, popupTabId, ordinaryShown });
      await sw.evaluate(id => chrome.action.setBadgeText({ text: '', tabId: id }), popupTabId);
      report('the popup explains the ! badge on pages extensions cannot access',
        blockedSave.status === 'error' && blockedSave.badge === '!' && blockedNotice.shown &&
        /regular website/.test(blockedNotice.text), { blockedSave, blockedNotice });
      await popup.close();
      await show(page, `${A}/page?c=webp`);
      await toastInfo('clipboard');
      const copied = await go(true), done = await toastInfo('synthetic');
      report('Copy puts a PNG on the clipboard without saving', copied.status === 'ok' && done.written === 'image/png,600,400' &&
        done.text?.startsWith('Copied') && done.labels.join() === 'Save' && count === await records() && n === fs.readdirSync(dir).length, done);
      if (process.env.POINTSAVE_SHOTS) await page.screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'copied.png') });
      if (done.at) await page.mouse.click(...done.at);
      const saved = await waitForToast('Saved');
      report('Save after Copy is a separate action', saved.text?.startsWith('Saved') && count + 1 === await records(), saved);
      await show(page, `${A}/page?c=blurry`);
      await toastInfo('clipboard');
      await go(true);
      const low = await toastInfo('synthetic');
      report('a small picture waits for Copy anyway', !low.written && low.labels[0] === 'Copy anyway', low);
      if (low.at) await page.mouse.click(...low.at);
      const small = await waitForToast('Copied');
      report('Copy anyway uses the small picture', small.written === 'image/png,60,40', small);
      pages.copyChoices = at('/a.png', 'style="filter:brightness(0)" data-zoom="/b.png"');
      await show(page, `${A}/page?c=copyChoices`);
      await toastInfo('clipboard');
      await go(true);
      const choices = await toastInfo('synthetic', 1);
      report('unconfirmed pictures wait for a choice', !choices.written && choices.pictures[1]?.startsWith('Copy picture 2'), choices);
      if (choices.at) await page.mouse.click(...choices.at);
      const chosen = await waitForToast('Copied');
      report('only the chosen picture is copied', chosen.written === 'image/png,1200,800' && count + 1 === await records(), chosen);
      await show(page, `${A}/page?c=png`);
      await toastInfo('reject');
      await go(true);
      const retry = await toastInfo('clipboard');
      if (retry.at) await page.mouse.click(...retry.at);
      const result = await waitForToast('Copied');
      report('one click retries a blocked shortcut write', retry.text?.startsWith('Press Copy') && result.written === 'image/png,600,400' && count + 1 === await records(), { retry, result });
    }
    if (mine('copy')) {
      await show(page, `${A}/page?c=gif`);
      const saved = await go(), before = await toastInfo('clipboard', 1);
      report('Copy still ignores a synthetic click', saved.status === 'ok' && before.labels[1] === 'Copy still' && !before.written, before);
      if (before.at) await page.mouse.click(...before.at);
      let after;
      for (let i = 0; i < 30; i++) {
        await wait(100); after = await toastInfo();
        if (!after.text?.startsWith('Copying')) break;
      }
      report('a real click copies a full-size still PNG and leaves Undo', after.written === 'image/png,192,128' && after.text?.startsWith('Copied a still PNG') && after.labels[0] === 'Undo', after);
      pages.blocked = at('/a.png');
      more.headers.blocked = { 'permissions-policy': 'clipboard-write=()' };
      await show(page, `${A}/page?c=blocked`);
      await go();
      const blocked = await toastInfo('clipboard', 1);
      if (blocked.at) await page.mouse.click(...blocked.at);
      const result = await toastInfo();
      report('a blocked clipboard gives a reason without writing', !result.written && result.text?.includes('blocks clipboard'), result);
    }
    if (mine('recent')) {
      pages.long = at('/a.png', 'alt="A very long picture name that must not push the button out of the popup"');
      await show(page, `${A}/page?c=long`);
      const saved = await go();
      const popup = await popupPage();
      const contents = await popup.evaluate(async () => {
        const rows = document.querySelectorAll('#recent li'), first = rows[0];
        let shown;
        chrome.downloads.show = id => { shown = id; };
        first?.querySelector('button').click();
        const record = shown && (await chrome.downloads.search({ id: shown }))[0];
        return { id: shown, count: rows.length, file: record?.filename, time: first?.querySelector('time').dateTime,
          fits: document.body.scrollWidth <= document.body.offsetWidth, status: document.querySelector('#recentStatus').textContent };
      });
      report('Recent saves shows the newest file, time and folder button', contents.count > 0 && contents.count <= 3 && contents.file === saved.path && !!contents.time && contents.fits, contents);
      await popup.close();
      if (contents.id) await sw.evaluate(id => chrome.downloads.removeFile(id), contents.id);
      const again = await popupPage();
      const names = await again.$eval('#recent', el => el.textContent);
      report('Recent saves leaves out a deleted file', !names.includes('A very long picture'), names);
      await again.close();
    }
    if (mine('folders')) {
      const popup = await popupPage();
      report('site folders start off', !await popup.$eval('#folders', el => el.checked));
      await popup.click('#folders');
      await popup.close();
      await show(page, `${A}/page?c=ad`);
      const saved = await go();
      report('an embedded picture saves under the top site, without the port', saved.status === 'ok' && path.dirname(saved.path) === path.join(dir, 'localhost'), saved.path);
      await sw.evaluate(() => chrome.storage.local.set({ folders: false }));
    }
    if (mine('saveFolder')) {
      const stored = () => sw.evaluate(() => chrome.storage.local.get(['saveFolder', 'saveFolders']));
      const inDl = r => r.path ? path.relative(dl, r.path) : `${r.status} ${r.error}`;
      const shot = async (of, name) => { if (process.env.POINTSAVE_SHOTS) await of.screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, name) }); };
      const save = async () => { await show(page, `${A}/page?c=png`); return inDl(await go()); };
      // The browser has no way to click its own right-click menu, so tell the extension it was clicked.
      const pick = async name => {
        await show(page, `${A}/page?c=png`);
        await page.mouse.click(170, 120, { button: 'right' });
        await sw.evaluate(async name => {
          const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          chrome.contextMenus.onClicked.dispatch({ menuItemId: `to:${name}` }, t);
        }, name);
        return waitForToast('Saved');
      };
      const untouched = await stored(), first = await save();
      report('with nothing changed, pictures go to Saved Images', !Object.keys(untouched).length && path.dirname(first) === 'Saved Images', { untouched, first });

      const popup = await popupPage();
      const start = await popup.evaluate(() => ({ names: [...document.querySelectorAll('#saveTo option')].map(o => o.value), label: document.querySelector('#saveTo').labels[0]?.textContent,
        height: document.documentElement.offsetHeight, fits: document.body.scrollWidth <= document.body.offsetWidth }));
      report('the popup starts on Saved Images and grows no taller than before', start.names.join() === 'Saved Images' && start.label === 'Save to' && start.height <= 630 && start.fits, start);
      const opened = browser.waitForTarget(t => t.url().endsWith('/options.html#folders'), { timeout: 10000 });
      await popup.click('#ownFolders');
      const options = await (await opened).page();
      await options.setViewport({ width: 700, height: 860 });
      await options.waitForSelector('#folderList input');
      const add = async name => {
        await options.bringToFront();
        await options.$eval('#newFolder', el => { el.value = ''; });
        await options.$eval('#folderStatus', el => { el.textContent = ''; });
        await options.type('#newFolder', name);
        await options.keyboard.press('Enter');
        await options.waitForFunction(() => document.querySelector('#folderStatus').textContent, { timeout: 10000 });
        return options.$eval('#folderStatus', el => el.textContent);
      };
      const said = [];
      for (const name of ['Trips', 'Work. ', '../up', 'C:\\up', 'nul', 'trips', 'saved images', 'Rock & Roll']) said.push(await add(name));
      const kept = await stored();
      report('the options page adds safe names, selects the new folder, and says why it refuses others', kept.saveFolders?.join() === 'Trips,Work,Rock & Roll' && kept.saveFolder === 'Rock & Roll' &&
        said[0] === 'Trips added. Pictures will now save there.' && said[1].startsWith('Added as Work') && said[1].includes('Pictures will now save there.') &&
        said[2].includes('inside Downloads') && said[3] === said[2] && said[4].includes('won’t take') && said[5].startsWith('Trips is already') && said[6].startsWith('Saved Images is already'), { kept, said });
      await shot(options, 'folders.png');
      const autoChosen = await save();
      report('saving right after adding a folder uses that folder', path.dirname(autoChosen) === 'Rock & Roll', autoChosen);

      await popup.bringToFront();
      await popup.waitForFunction(() => document.querySelectorAll('#saveTo option').length === 4);
      await popup.focus('#saveTo');
      await popup.keyboard.type('Tr');
      await popup.waitForFunction(async () => (await chrome.storage.local.get('saveFolder')).saveFolder === 'Trips');
      const wide = await popup.evaluate(() => document.body.scrollWidth <= document.body.offsetWidth);
      await shot(await popup.$('body'), 'popup-folders.png');
      await popup.close();
      const trips = await save(), notice = await toastInfo();
      await shot(page, 'saved-to.png');
      report('a folder chosen in the popup by keyboard is used by the shortcut', path.dirname(trips) === 'Trips' && notice.text?.startsWith('Saved to Trips') && wide, { trips, notice });
      report('the repeat check still finds the copy in another folder', /already have this one/.test(notice.text || ''), notice);

      const picked = await pick('Rock & Roll'), next = await save(), after = await stored();
      report('a folder picked from the right-click menu is used and stays chosen', picked.text?.startsWith('Saved to Rock & Roll') && path.dirname(next) === 'Rock & Roll' && after.saveFolder === 'Rock & Roll', { picked, next, after });
      await sw.evaluate(() => chrome.storage.local.set({ folders: true }));
      const site = await save();
      await sw.evaluate(() => chrome.storage.local.set({ folders: false }));
      report('the website folder goes inside the chosen one', path.dirname(site) === path.join('Rock & Roll', 'localhost'), site);

      const recent = await popupPage();
      const reveal = await recent.evaluate(async () => {
        let id;
        chrome.downloads.show = shown => { id = shown; };
        document.querySelector('#recent li button')?.click();
        return id && (await chrome.downloads.search({ id }))[0].filename;
      });
      await recent.close();
      report('Show in folder opens the real place', !!reveal && path.relative(dl, reveal) === site, reveal);

      // A file is in the way of the folder.
      fs.writeFileSync(path.join(dl, 'Work'), 'not a folder');
      const blocked = await pick('Work');
      const landed = await sw.evaluate(async () => (await chrome.downloads.search({ state: 'complete', orderBy: ['-startTime'], limit: 1 }))[0]?.filename);
      report('a file in the way of the folder sends the picture to Saved Images and says so', path.dirname(landed || '') === dir && blocked.text?.includes('Couldn’t save in Work'), { landed, blocked });
      await shot(page, 'folder-blocked.png');
      await sw.evaluate(() => chrome.storage.local.set({ saveFolder: '../../up' }));
      const bad = await save(), told = await toastInfo(), again = await save(), quiet = await toastInfo();
      report('an unusable stored name saves to Saved Images and says so once', path.dirname(bad) === 'Saved Images' && told.text?.includes('can’t be used') && path.dirname(again) === 'Saved Images' && !quiet.text?.includes('can’t be used'), { bad, told, again, quiet });

      await sw.evaluate(() => chrome.storage.local.set({ saveFolder: 'Trips' }));
      await options.bringToFront();
      await options.click('[aria-label="Remove Trips"]');
      await options.waitForFunction(() => !document.querySelector('[aria-label="Remove Trips"]'));
      const gone = await options.evaluate(() => ({ checked: document.querySelector('#folderList :checked')?.value, said: document.querySelector('#folderStatus').textContent, focus: document.activeElement.id }));
      report('removing the chosen folder goes back to Saved Images and keeps the files', gone.checked === 'Saved Images' && gone.said.includes('Saved Images') && gone.focus === 'newFolder' && fs.existsSync(path.join(dl, trips)), gone);
      await options.close();
      await sw.evaluate(() => chrome.storage.local.remove(['saveFolder', 'saveFolders']));
    }
    if (mine('names')) {
      const set = values => sw.evaluate(values => chrome.storage.local.set(values), values);
      const popup = await popupPage();
      if (process.env.POINTSAVE_SHOTS) await (await popup.$('body')).screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'popup.png') });
      const opened = browser.waitForTarget(t => t.url().endsWith('/options.html'), { timeout: 10000 });
      await popup.click('#names');
      const options = await (await opened).page();
      await popup.close().catch(() => {});
      await options.bringToFront();
      await options.setViewport({ width: 700, height: 860 });
      await options.waitForFunction(() => document.querySelector('#example').textContent);
      const example = () => options.$eval('#example', el => el.textContent);
      const off = await options.$eval('#naming', el => el.checked), usual = await example();
      await options.click('#naming');
      await options.$eval('#pattern', el => { el.value = ''; });
      await options.type('#pattern', '{date} {site}');
      await options.click('[data-part=counter]');
      const typed = await options.$eval('#pattern', el => el.value), live = await example();
      report('the options page starts off, and its example follows the pattern', off === false && usual === 'Red fox in the snow.png' &&
        typed === '{date} {site} {counter}' && /^\d{4}-\d\d-\d\d example\.com 001\.png$/.test(live), { off, usual, typed, live });
      if (process.env.POINTSAVE_SHOTS) await options.screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'options.png') });
      await options.close();
      const saveAs = async (title, pattern, c = 'png') => {
        await set({ naming: true, namePattern: pattern });
        await show(page, `${A}/page?c=${c}`);
        await page.evaluate(title => { document.title = title; }, title);
        const r = await go();
        return r.path ? path.relative(dir, r.path) : r.status + ' ' + r.error;
      };
      const hostile = await saveAs('..\\..\\evil/CON: <a> "b" | c? * 100% ~x~ \u202Egpj.exe . .', '{title}');
      report('a hostile title stays one PNG inside the folder', hostile === 'evil CON a b c 100 x gpj.exe.png', hostile);
      const reserved = await saveAs('nul', '{title}'), again = await saveAs('nul', '{title}');
      report('a reserved name is changed and a taken name gets a number', reserved === '_nul.png' && again === '_nul (1).png', [reserved, again]);
      const rtl = await saveAs('\u05E9\u05DC\u05D5\u05DD \u200F\u{1F469}\u200D\u{1F680} \u{1F98A}', '{title}');
      report('right-to-left and emoji titles save', rtl === '\u05E9\u05DC\u05D5\u05DD \u{1F469}\u{1F680} \u{1F98A}.png', rtl);
      const long = await saveAs('\u{1F98A}\u5C71'.repeat(300), '{title} {description} {title} {counter}');
      report('a very long title is shortened and keeps the counter', / 001\.png$/.test(long) && long.length <= 124, long);
      await set({ format: 'jpg' });
      const parts = await saveAs('Ignored', '{site} {name} {description} {counter}');
      report('site, original name, description and counter fill in, with the right ending', parts === 'localhost a Red fox den 002.jpg', parts);
      await set({ format: 'png', naming: false });
      await show(page, `${A}/page?c=png`);
      const plain = path.basename((await go()).path);
      report('turned off again, the usual name is back', /^Red fox den( \(\d+\))?\.png$/.test(plain), plain);
      // Fault 2 & 3 with name patterns off.
      pages.clock = at('/a.png', 'alt="clock$"');
      await show(page, `${A}/page?c=clock`);
      const clockSaved = await go();
      report('default naming guards clock$ instead of failing', clockSaved.status === 'ok' && /^image clock\$( \(\d+\))?\.png$/.test(path.basename(clockSaved.path || '')), clockSaved);
      pages.longEmoji = at('/a.png', `alt="${'\u{1F98A}'.repeat(100)}"`);
      await show(page, `${A}/page?c=longEmoji`);
      const emojiSaved = await go();
      report('default naming shortens long emoji alt text safely', emojiSaved.status === 'ok' && path.basename(emojiSaved.path || '').endsWith('.png'), emojiSaved);
      await sw.evaluate(() => chrome.storage.local.set({ savedPictures: [] }));
      pages.noAlt = at('/a.png');
      await show(page, `${A}/page?c=noAlt`);
      await page.evaluate(() => { document.title = 'Private Page Title'; });
      const noAltSaved = await go();
      const noAltMem = await sw.evaluate(async () => (await chrome.storage.local.get({ savedPictures: [] })).savedPictures);
      report('with patterns off, a picture named from the page title stores no name in savedPictures',
        noAltSaved.status === 'ok' && noAltMem.length === 1 && noAltMem[0].name === '', { saved: noAltSaved.path, mem: noAltMem });
      await set({ naming: false, nameCounter: 0 });
    }
    if (mine('choices')) {
      // Four distinct files, plus the first one at half size. The page shows only a black silhouette.
      pages.choices = at('/a.png', 'style="filter:brightness(0)" data-zoom-image="/small.png" data-zoom="/b.png" data-full="/square.png" data-large="/hero.png"');
      await show(page, `${A}/page?c=choices`);
      const count = () => fs.readdirSync(dir).length, before = count();
      const result = await go(), offer = await toastInfo('synthetic', 1);
      await wait(200);
      report('up to three distinct labelled pictures, nothing saved by a synthetic click',
        result.status === 'unsure' && count() === before && offer.pictures.length === 3 &&
        offer.pictures[1]?.includes('2 of 3, 1200 × 800') && offer.pictures[2]?.includes('500 × 500'), offer);
      await page.keyboard.press('Tab');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      let saved;
      for (let i = 0; i < 40; i++) {
        await wait(100);
        if ((await toastInfo()).text?.startsWith('Saved')) {
          saved = await sw.evaluate(async () => (await chrome.downloads.search({ state: 'complete', orderBy: ['-endTime'], limit: 1 }))[0]?.filename);
          break;
        }
      }
      report('the keyboard saves exactly the second picture', count() === before + 1 && !!saved && sha(fs.readFileSync(saved)) === sha(files['b.png']), saved);
      rotate = 0;
      await show(page, `${A}/page?c=rotating`);
      const single = await go(), prompt = await toastInfo();
      report('one unconfirmed file keeps the single preview and screenshot option', single.status === 'unsure' && !prompt.pictures.length && prompt.labels.join() === 'Save this one,Save screenshot,Crop', prompt);
      // A news card: the right picture, but its headline and shading hide too much of it to be sure. Its top is off the screen.
      pages.headline = `<div id=t style="position:absolute;left:20px;top:-50px;width:300px;height:200px;overflow:hidden"><img src="/a.jpg" width=300 height=200><div style="position:absolute;inset:0;background:linear-gradient(#0009,#000d)"><b style="position:absolute;left:10px;top:52px;color:#fff;font:bold 27px/29px sans-serif">Town looks ahead to a new bridge and a much longer summer</b></div></div>`;
      await show(page, `${A}/page?c=headline`);
      const files0 = count(), card = await go(), why = await toastInfo('synthetic', 1);
      if (process.env.POINTSAVE_SHOTS) await page.screenshot({ path: path.join(process.env.POINTSAVE_SHOTS, 'not-sure.png') });
      report('a picture under a headline is not saved, and the notice says why and what a screenshot keeps',
        card.status === 'unsure' && count() === files0 && why.labels.join() === 'Save this one,Save screenshot,Crop' &&
        /^Not saved/.test(why.text) && /looks different/.test(why.text) && /on top/.test(why.text) && /only the part you can see/.test(why.text), { status: card.status, why });
      await page.mouse.click(...why.at);
      let kept;
      for (let i = 0; i < 40 && !kept; i++) {
        await wait(100);
        if ((await toastInfo()).text?.startsWith('Screenshot saved')) kept = await sw.evaluate(async () => (await chrome.downloads.search({ state: 'complete', orderBy: ['-endTime'], limit: 1 }))[0]?.filename);
      }
      // Exactly the 150 of 200 rows on screen, with the white headline in them.
      const inside = kept && await page.evaluate(async u => {
        const i = new Image(); i.src = u; await i.decode();
        const g = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }).getContext('2d'); g.drawImage(i, 0, 0);
        const d = g.getImageData(0, 0, i.width, i.height).data; let white = 0;
        for (let p = 0; p < d.length; p += 4) if (d[p] > 240 && d[p + 1] > 240 && d[p + 2] > 240) white++;
        return { w: i.width, h: i.height, white };
      }, `data:image/png;base64,${fs.readFileSync(kept).toString('base64')}`);
      report('that screenshot is the visible part with the headline on it, as the notice says', inside?.w === 300 && inside.h === 150 && inside.white > 500, inside);
      await show(page, `${A}/page?c=headline`);
      await go(true);
      const copy = await toastInfo();
      report('when copying, the same notice says nothing was copied', /^Not copied/.test(copy.text) && copy.labels.join() === 'Copy this one,Copy screenshot,Crop' && /only the part you can see/.test(copy.text), copy);
      // When an unconfirmed picture has a small preview and a sharper srcset copy (plus a stretched fake), offer the sharp copy.
      pages.unsure_srcset = at('/small.png', 'style="filter:brightness(0)" srcset="/small.png 300w, /a.png 600w" sizes="100px" data-full="/fake.png"');
      await show(page, `${A}/page?c=unsure_srcset`);
      const beforeSharp = count(), sharpUnsure = await go(), sharpPrompt = await toastInfo('synthetic', 0);
      if (sharpPrompt.at) await page.mouse.click(...sharpPrompt.at);
      let sharpSaved;
      for (let i = 0; i < 40 && !sharpSaved; i++) {
        await wait(100);
        if ((await toastInfo()).text?.startsWith('Saved'))
          sharpSaved = await sw.evaluate(async () => (await chrome.downloads.search({ state: 'complete', orderBy: ['-endTime'], limit: 1 }))[0]?.filename);
      }
      report('an unconfirmed responsive picture offers the sharpest non-stretched copy, not the small preview',
        sharpUnsure.status === 'unsure' && sharpPrompt.text?.includes('600 × 400') && count() === beforeSharp + 1 &&
        !!sharpSaved && sha(fs.readFileSync(sharpSaved)) === sha(files['a.png']), { sharpUnsure, sharpPrompt, sharpSaved });
    }
    if (mine('twotabs')) {
      // Two tabs on different sites, saving pictures from the same third site at once.
      pages.ownedA = at(`${B}/owned.png?for=${A}/`); pages.ownedB = at(`${B}/owned.png?for=${B}/`);
      const other = await browser.newPage();
      await show(page, `${A}/page?c=ownedA`); await show(other, `${B}/page?c=ownedB`);
      // The one behind can't be compared with the screen, so look at what each request was given.
      const got = await sw.evaluate(async () => {
        const tabs = (await chrome.tabs.query({})).filter(t => /c=owned[AB]$/.test(t.url || ''));
        return (await Promise.all(tabs.map(t => saveFromTab(t)))).map(r => [r.status, r.report?.map(x => x.why || x.w)]);
      });
      await other.close();
      report('two tabs saving from one site at once each name their own page', got.length === 2 && got.every(([s, w]) => ['ok', 'unsure'].includes(s) && w?.[0] === 600), got);
    }
    if (mine('switchtab')) {
      // The user looks at another tab while the picture is being checked again.
      const other = await browser.newPage();
      // A normal web page: extensions can't take a snapshot of a blank tab anyway.
      pages.green = '<style>body{background:#0f8!important}</style>'; await other.goto(`${A}/page?c=green`);
      rotate = 0; await show(page, `${A}/page?c=rotating`);
      const saving = sw.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); const r = await saveFromTab(t); return { status: r.status, thumb: r.screenshot?.thumb }; });
      await wait(500); await other.bringToFront();
      const r = await saving;
      const green = r.thumb && await other.evaluate(async u => { const i = new Image(); i.src = u; await i.decode(); const g = document.createElement('canvas').getContext('2d'); g.drawImage(i, 0, 0); return [[5, 5], [50, 30], [100, 60]].every(([x, y]) => { const [r, gr, b] = g.getImageData(x, y, 1, 1).data; return r < 9 && gr > 246 && Math.abs(b - 136) < 9; }); }, r.thumb);
      await other.close();
      report('switching tabs during a save never offers a screenshot of the other tab', r.status === 'unsure' && !green, { status: r.status, green });
    }
    if (mine('stuck')) {
      hits.length = 0; await show(page, `${A}/page?c=stuck`);
      const t0 = Date.now(), r = await Promise.race([go(), wait(45000).then(() => ({ status: 'still busy' }))]);
      report(`a site that stops answering is given up on (${Math.round((Date.now() - t0) / 1000)} s)`, r.status === 'none', r);
    }
    if (process.env.SHOT) {
      await check('message picture', 'webp'); await wait(300);
      await page.screenshot({ path: process.env.SHOT });
    }
    if (mine('undo')) {
      const report = (label, pass, info) => { if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} undo: ${label}${pass ? '' : `  ${JSON.stringify(info)}`}`); };
      const point = async () => { await page.mouse.move(5, 5); await page.mouse.move(170, 120, { steps: 4 }); await wait(400); };
      // Our message is in a closed shadow root, which only our own scripts can open.
      const message = () => sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return (await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => {
          const root = [...document.documentElement.children].map(e => e instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(e)).find(r => r?.querySelector('[role=status]'));
          const b = root?.querySelector('button'), r = b?.getBoundingClientRect();
          return root ? { text: root.textContent, button: b?.textContent, at: r && [r.x + r.width / 2, r.y + r.height / 2] } : null;
        } }))[0].result;
      });
      const listed = () => sw.evaluate(async () => (await chrome.downloads.search({})).length);
      await page.goto(`${A}/page?c=png`, { waitUntil: 'networkidle0' }); await page.bringToFront(); await point();
      const first = await go(), count = fs.readdirSync(dir).length, records = await listed();
      await point();
      const second = await go(), m = await message();
      report('the message offers it', m?.button === 'Undo', m);
      // Resting the mouse on the message keeps it there.
      if (m?.at) await page.mouse.move(...m.at);
      await wait(5500);
      report('the message waits while the mouse is on it', !!await message());
      if (m?.at) await page.mouse.click(...m.at);
      for (let i = 0; i < 30 && fs.existsSync(second.path); i++) await wait(100);
      await wait(300);
      report('deletes the picture just saved, and only that one', !fs.existsSync(second.path) && fs.existsSync(first.path) && fs.readdirSync(dir).length === count && await listed() === records);
      report('says so', /^Deleted/.test((await message())?.text), await message());
      // A download that isn't ours, and one saved long ago, are left alone.
      const kept = await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }), real = chrome.downloads.search, out = [];
        const [item] = await real.call(chrome.downloads, { state: 'complete' });
        for (const change of [{ byExtensionId: 'someone-else' }, { endTime: new Date(Date.now() - 3600000).toISOString() }]) {
          chrome.downloads.search = async () => [{ ...item, ...change }];
          try { await undo(t.id, item.id); } finally { chrome.downloads.search = real; }
          out.push((await chrome.downloads.search({ id: item.id })).length);
        }
        return out;
      });
      report('leaves other downloads and old saves alone', kept.join() === '1,1' && fs.readdirSync(dir).length === count, kept);
      await point(); await page.mouse.move(180, 130); await go(); await wait(4600);
      report('the message still goes after four seconds', !await message());
    }
    if (mine('notices')) {
      const report = (label, pass, info) => { if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} notices: ${label}${pass ? '' : `  ${JSON.stringify(info)}`}`); };
      const point = async () => { await page.mouse.move(5, 5); await page.mouse.move(170, 120, { steps: 4 }); await wait(400); };
      const message = () => sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return (await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => {
          const root = [...document.documentElement.children].map(e => e instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(e)).find(r => r?.querySelector('[role=status]'));
          if (!root) return null;
          const buttons = [...root.querySelectorAll('button')];
          return { text: root.textContent, labels: buttons.map(b => b.textContent),
            rects: buttons.map(b => { const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }) };
        } }))[0].result;
      });
      await page.goto(`${A}/page?c=png`, { waitUntil: 'networkidle0' }); await page.bringToFront();

      // Hovering past 15 s and past the old 20 s offer expiry keeps the notice and its Undo button working.
      await point();
      const first = await go(), m1 = await message();
      if (m1?.rects?.[0]) await page.mouse.move(...m1.rects[0]);
      await wait(21000);
      const stillHovered = await message();
      report('stays visible past 20 s while hovered', !!stillHovered, stillHovered);
      if (stillHovered?.rects?.[0]) await page.mouse.click(...stillHovered.rects[0]);
      for (let i = 0; i < 30 && fs.existsSync(first.path); i++) await wait(100);
      report('Undo still works past 20 s while hovered', !!stillHovered && !fs.existsSync(first.path), { exists: fs.existsSync(first.path) });
      await page.mouse.move(5, 5);

      // Keyboard focus inside the notice keeps it alive past 15 s, and it goes a few seconds after blur.
      await point(); await go();
      await toastInfo('focus', 0);
      await page.keyboard.press('Tab');
      await wait(16000);
      const stillFocused = await message();
      report('stays visible past 15 s while keyboard focus is inside it', !!stillFocused, stillFocused);
      await page.mouse.click(5, 5);
      await wait(4500);
      report('goes a few seconds after focus leaves', !await message(), await message());

      // A copy in progress keeps the notice alive past 15 s, and it goes a few seconds after copying finishes.
      await point(); await go();
      await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => {
          navigator.clipboard.write = async ([item]) => {
            await item.getType('image/png');
            await new Promise(r => setTimeout(r, 16500));
            globalThis.slowCopyDone = true;
          };
        } });
      });
      const m3 = await message();
      if (m3?.rects?.[1]) await page.mouse.click(...m3.rects[1]);
      // The clicked button keeps the focus. That alone must not hold the notice open.
      await page.mouse.move(5, 5);
      await wait(15800);
      const duringCopy = await message();
      report('stays visible past 15 s while a copy is running', !!duringCopy && duringCopy.text.includes('Copying'), duringCopy);
      await wait(6000);
      report('goes a few seconds after the copy finishes', !await message(), await message());

      // The firm upper limit removes the notice before its offer expires, even while hovered.
      await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => {
          globalThis.__imageSaver.toast({ tone: 'good', title: 'Saved', detail: 'limit check', actions: [{ label: 'Undo', token: 't', undo: true }], offerMs: 3500 });
        } });
      });
      const m4 = await message();
      if (m4?.rects?.[0]) await page.mouse.move(...m4.rects[0]);
      await wait(3200);
      report('removes the notice before its offer expires even while hovered', !await message(), await message());
      await page.mouse.move(5, 5);
    }
    if (mine('webgl')) {
      const report = (label, pass, info) => { if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} webgl: ${label}${pass ? '' : `  ${JSON.stringify(info)}`}`); };
      pages.webglblank = '<canvas id=t width=300 height=200></canvas><script>const g=t.getContext("webgl",{alpha:true,preserveDrawingBuffer:false});if(g){g.clearColor(1,0,1,1);g.clear(g.COLOR_BUFFER_BIT);window.webglReady=true;}</script>';
      pages.canvasplain = '<canvas id=t width=300 height=200></canvas><script>const g=t.getContext("2d");g.fillStyle="#3366cc";g.fillRect(0,0,300,200);</script>';
      await page.goto(`${A}/page?c=webglblank`, { waitUntil: 'networkidle0' });
      await page.bringToFront();
      const glState = await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
        const d = t.toDataURL('image/png');
        const img = new Image();
        img.onload = () => {
          const g = Object.assign(document.createElement('canvas'), { width: 10, height: 10 }).getContext('2d');
          g.drawImage(img, 0, 0, 10, 10);
          done({ ok: !!window.webglReady, alpha: g.getImageData(5, 5, 1, 1).data[3] });
        };
        img.src = d;
      }))));
      if (glState.ok && glState.alpha === 0) {
        await page.mouse.move(5, 5); await page.mouse.move(170, 120, { steps: 4 }); await wait(400);
        const r = await go(), info = await toastInfo();
        report('a cleared WebGL canvas gets a screenshot offer', r.status === 'none' && r.shot && info.labels?.includes('Save screenshot') && info.labels?.includes('Crop'), { r, info });
      } else {
        // Fallback check using a cleared blank canvas if WebGL is unavailable in headless mode.
        await page.evaluate(() => { const c = document.getElementById('t'); c.replaceWith(Object.assign(document.createElement('canvas'), { id: 't', width: 300, height: 200 })); });
        await page.mouse.move(5, 5); await page.mouse.move(170, 120, { steps: 4 }); await wait(400);
        const r = await go(), info = await toastInfo();
        report('a blank WebGL-like canvas gets a screenshot offer (WebGL unavailable: ' + JSON.stringify(glState) + ')', r.status === 'none' && r.shot && info.labels?.includes('Save screenshot'), { glState, r, info });
      }
      await show(page, `${A}/page?c=canvasplain`);
      const plain = await go();
      report('a solid plain-colour canvas still saves normally', plain.status === 'ok' && plain.w === 300 && plain.h === 200 && !!plain.path, plain);
    }
    if (mine('video')) {
      const report = (label, pass, info) => { if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name} video: ${label}${pass ? '' : `  ${JSON.stringify(info)}`}`); };
      pages.videounloaded = '<video id=t width=300 height=200 preload="none" src="/no-video.mp4" style="background:#222"></video>';
      await show(page, `${A}/page?c=videounloaded`);
      const readyBefore = await page.evaluate(() => ({ state: t.readyState, w: t.videoWidth }));
      const unloaded = await go(), unloadedMsg = await toastInfo();
      report('an unloaded video explains it has not loaded yet instead of calling it protected',
        readyBefore.state < 2 && unloaded.status === 'none' &&
        /hasn't loaded/i.test(unloadedMsg.text || '') && /play it/i.test(unloadedMsg.text || '') && !/protected/i.test(unloadedMsg.text || ''),
        { readyBefore, status: unloaded.status, text: unloadedMsg.text });

      // Serve a tiny 64x48 WebM cross-origin without CORS so a loaded video frame is truly protected.
      files['sample.webm'] = Buffer.from(
        'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////FUmpZpkq17GDD0JATYCGQ2hyb21lV0GGQ2hyb21lFlSua7yuuteBAXPFh8D1lfgUwzKDgQFV7oEBhoVWX1ZQOOCdsIFAuoEwU8CBAVWwkFWxgQFVuYECVbqBDVW7gQEfQ7Z1Af/////////ngQCg9KHDgQAAALADAJ0BKkAAMAAABwiFhYiZhIgBJBATrVAfwB/QEDncMOmNnizIAP76eV//29J+gkTb/29L/+wAhiL0n/r4YHWhrKaq7oEBpaXQAgCdASpAADAAAAcIhYWImYSIASQQADRyfmY834rAAP7/uoMAoNKhsYEAUwBRAgAAEAkgAMBiilkG3KOAsdqv5rD+/iJyWAS+ElP//zsYrZ2x//+dU5DJroB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AARGAA+4EAoNKhsYEApgAxAgAAEAkgAMAA0n+gYACn1VVEAP76eV//9vSfoJE2/9vS//7ACGIvSf+vhgB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AARGAA+4FToNGhsIEA9wAxAgAAEAkgAMAA8r+gYAHoTceCIP7+InJYBL4SU///OxitnbH//51TkMmugHWhmaaX7oEBpZLRAQAAEAkgAMAAwsF/oABEYAD7gaag0qGxgQFJADECAAAQCSAAwADSf6BgAKfVVUQA/vp5X//29J+gkTb/29L//sAIYi9J/6+GAHWhmaaX7oEBpZLRAQAAEAkgAMAAwsF/oABEYAD7gfeg0qGwgQGcADECAAAQCSAAwADyv6BgAehNx4Ig/v4iclgEvhJT//87GK2dsf//nVOQya6AdaGZppfugQGlktEBAAAQCSAAwADCwX+gAERgAPuCAUmg06GxgQHvADECAAAQCSAAwADSf6BgAKfVVUQA/vp5X//29J+gkTb/29L//sAIYi9J/6+GAHWhmaaX7oEBpZLRAQAAEAkgAMAAwsF/oABEYAD7ggGcoNKhsIECQgAxAgAAEAkgAMAA8r+gYAHoTceCIP7+InJYBL4SU///OxitnbH//51TkMmugHWhmaaX7oEBpZLRAQAAEAkgowADCwX+gAERgAD7ggHv',
        'base64'
      );
      pages.videoprotected = `<video id=t width=300 height=200 src="${B}/sample.webm" muted autoplay playsinline loop></video>`;
      await page.goto(`${A}/page?c=videoprotected`, { waitUntil: 'networkidle0' });
      await page.bringToFront();
      const vidState = await page.waitForFunction(() => t.error || (t.readyState >= 2 && t.videoWidth > 0), { timeout: 5000 }).then(() => page.evaluate(() => ({ state: t.readyState, w: t.videoWidth, h: t.videoHeight, err: t.error?.message }))).catch(() => page.evaluate(() => ({ state: t.readyState, w: t.videoWidth, h: t.videoHeight, size: 'timeout' })));
      await page.mouse.move(5, 5); await page.mouse.move(170, 120, { steps: 4 }); await wait(400);
      const prot = await go(), protMsg = await toastInfo();
      report('a truly protected video keeps its protected message and screenshot offer',
        vidState.state >= 2 && vidState.w > 0 && prot.status === 'none' && prot.shot && /protected video/i.test(protMsg.text || '') && protMsg.labels?.includes('Save screenshot'),
        { vidState, status: prot.status, shot: prot.shot, text: protMsg.text, labels: protMsg.labels });
    }
    if (mine('menu')) {
      const reportMenu = (label, pass, info) => report(`menu: ${label}`, pass, info);
      const perms = await sw.evaluate(() => chrome.runtime.getManifest().permissions);
      reportMenu('manifest adds no new permissions',
        perms.join() === 'downloads,offscreen,scripting,storage,contextMenus,declarativeNetRequestWithHostAccess', perms);

      // Spy on chrome.contextMenus.removeAll / create to inspect what buildMenu() registers.
      const spyMenu = () => sw.evaluate(() => {
        const log = globalThis.__menuItems = [];
        const realRemove = globalThis.__realRemoveAll = chrome.contextMenus.removeAll.bind(chrome.contextMenus);
        const realCreate = globalThis.__realCreate = chrome.contextMenus.create.bind(chrome.contextMenus);
        chrome.contextMenus.removeAll = () => { log.length = 0; return realRemove(); };
        chrome.contextMenus.create = (props, cb) => {
          log.push({ id: props.id, title: props.title, type: props.type || 'normal' });
          return realCreate(props, cb);
        };
      });
      const unspyMenu = () => sw.evaluate(() => {
        if (globalThis.__realRemoveAll) chrome.contextMenus.removeAll = globalThis.__realRemoveAll;
        if (globalThis.__realCreate) chrome.contextMenus.create = globalThis.__realCreate;
        delete globalThis.__menuItems;
      });
      const readMenu = () => sw.evaluate(async () => { await menuQueue; return globalThis.__menuItems; });

      await spyMenu();
      try {
        await sw.evaluate(async () => { await chrome.storage.local.remove(['saveFolders', 'saveFolder']); await chrome.storage.local.set({ format: 'png' }); await buildMenu(); });
        const def = await readMenu();
        reportMenu('default menu has Save, Copy image as PNG, and Cover details',
          def.map(i => i.id).join() === 'save,copy,cover' &&
          def.map(i => i.title).join('|') === 'Save image as PNG|Copy image as PNG|Cover details', def);

        await sw.evaluate(async () => { await chrome.storage.local.set({ format: 'jpg' }); await menuQueue; });
        const jpg = await readMenu();
        reportMenu('format change updates Save title and keeps Copy image as PNG and Cover details',
          jpg[0]?.title === 'Save image as JPG' && jpg[1]?.title === 'Copy image as PNG' && jpg[2]?.title === 'Cover details', jpg);

        // Pre-existing user folders before an update still appear and keep to:<folder> ids.
        await sw.evaluate(async () => { await chrome.storage.local.set({ format: 'png', saveFolders: ['Trips', 'Rock & Roll'], saveFolder: 'Trips' }); await buildMenu(); });
        const withFolders = await readMenu();
        reportMenu('pre-existing folders keep to:<folder> items beside Copy and Cover details',
          withFolders.map(i => i.id).join() === 'save,copy,cover,folders,to:Saved Images,to:Trips,to:Rock & Roll' &&
          withFolders.find(i => i.id === 'to:Rock & Roll')?.title === 'Save to Rock && Roll', withFolders);

        // Turning PointSave off and on (and concurrent rebuilds) leaves no duplicate menu items.
        await sw.evaluate(async () => {
          await chrome.storage.local.set({ agreed: false });
          await chrome.storage.local.set({ agreed: true });
          await Promise.all([buildMenu(), buildMenu()]);
          await menuQueue;
        });
        const afterToggle = await readMenu();
        const uniqueIds = new Set(afterToggle.map(i => i.id)).size;
        reportMenu('turning off and on creates no duplicate menu items',
          afterToggle.length === withFolders.length && uniqueIds === afterToggle.length, afterToggle);
      } finally {
        await unspyMenu();
        await sw.evaluate(async () => { await chrome.storage.local.remove(['saveFolders', 'saveFolder']); await chrome.storage.local.set({ format: 'png', agreed: true }); await buildMenu(); });
      }

      // Helper: right-click at (x, y) and dispatch the real contextMenus.onClicked handler.
      // Native OS/browser right-click menus cannot be clicked by Puppeteer, so this drives the exact click handler.
      const rightClickMenu = async (menuItemId, x = 170, y = 120) => {
        await page.mouse.move(5, 5);
        await page.mouse.move(x, y, { steps: 4 });
        await wait(200);
        await page.mouse.click(x, y, { button: 'right' });
        await wait(150);
        await sw.evaluate(async menuItemId => {
          const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          chrome.contextMenus.onClicked.dispatch({ menuItemId }, t);
        }, menuItemId);
      };
      const waitEditor = async () => {
        for (let i = 0; i < 40; i++) { const e = await toastInfo('editor'); if (e.shot) return e; await wait(100); }
        return {};
      };

      // Normal picture: Copy image as PNG (no file saved) and Cover details (draws box, saves covered PNG).
      const beforeNormal = fs.readdirSync(dir).length;
      await page.goto(`${A}/page?c=webp`, { waitUntil: 'networkidle0' }); await page.bringToFront(); await wait(300);
      await toastInfo('clipboard');
      await rightClickMenu('copy');
      const copiedWebp = await waitForToast('Copied');
      reportMenu('right-click Copy copies PNG without saving a file',
        copiedWebp.written === 'image/png,600,400' && fs.readdirSync(dir).length === beforeNormal, copiedWebp);

      await rightClickMenu('cover');
      const coverEd = await waitEditor();
      let coverSaved = false;
      if (coverEd.shot) {
        await page.mouse.move(coverEd.x + coverEd.w * 0.2, coverEd.y + coverEd.h * 0.2); await page.mouse.down();
        await page.mouse.move(coverEd.x + coverEd.w * 0.5, coverEd.y + coverEd.h * 0.5, { steps: 4 }); await page.mouse.up();
        await page.keyboard.press('Enter');
        const done = await waitForToast('Saved');
        coverSaved = !!done.text?.startsWith('Saved') && fs.readdirSync(dir).length === beforeNormal + 1;
      }
      reportMenu('right-click Cover details opens editor ready to draw and saves covered PNG',
        coverEd.pressed === 'true' && coverEd.size === '600 × 400 px' && coverSaved, { pressed: coverEd.pressed, size: coverEd.size, coverSaved });

      // Pre-existing folder save via right-click to:<folder>.
      await sw.evaluate(async () => { await chrome.storage.local.set({ saveFolders: ['Trips'], saveFolder: 'Trips' }); await buildMenu(); });
      await page.goto(`${A}/page?c=png`, { waitUntil: 'networkidle0' }); await page.bringToFront(); await wait(300);
      await rightClickMenu('to:Trips');
      const folderToast = await waitForToast('Saved to Trips');
      const folderFile = await sw.evaluate(async () => (await chrome.downloads.search({ state: 'complete', orderBy: ['-endTime'], limit: 1 }))[0]?.filename);
      reportMenu('right-click folder item still saves to user folder',
        folderToast.text?.startsWith('Saved to Trips') && path.dirname(path.relative(dl, folderFile || '')) === 'Trips', { folderToast, folderFile });
      await sw.evaluate(async () => { await chrome.storage.local.remove(['saveFolders', 'saveFolder']); await buildMenu(); });

      // Picture inside a cross-origin frame (ad).
      await page.goto(`${A}/page?c=ad`, { waitUntil: 'networkidle0' }); await page.bringToFront(); await wait(300);
      await toastInfo('clipboard');
      await rightClickMenu('copy', 220, 160);
      const frameCopied = await waitForToast('Copied');
      await rightClickMenu('cover', 220, 160);
      const frameCover = await waitEditor();
      if (frameCover.shot) await page.keyboard.press('Escape');
      reportMenu('right-click Copy and Cover details work inside a cross-origin frame',
        frameCopied.written === 'image/png,600,400' && frameCover.pressed === 'true' && frameCover.size === '600 × 400 px', { frameCopied, frameCover });

      // Background picture (bg).
      await page.goto(`${A}/page?c=bg`, { waitUntil: 'networkidle0' }); await page.bringToFront(); await wait(300);
      await toastInfo('clipboard');
      await rightClickMenu('copy');
      const bgCopied = await waitForToast('Copied');
      await rightClickMenu('cover');
      const bgCover = await waitEditor();
      if (bgCover.shot) await page.keyboard.press('Escape');
      reportMenu('right-click Copy and Cover details work on a background picture',
        bgCopied.written === 'image/png,600,400' && bgCover.pressed === 'true' && bgCover.size === '600 × 400 px', { bgCopied, bgCover });

      // Videos: unloaded video + Copy, protected video + Cover details.
      pages.menu_videounloaded = '<video id=t width=300 height=200 preload="none" src="/no-video.mp4" style="background:#222"></video>';
      await page.goto(`${A}/page?c=menu_videounloaded`, { waitUntil: 'networkidle0' }); await page.bringToFront(); await wait(300);
      await rightClickMenu('copy');
      const vidUnloaded = await waitForToast("This video hasn't loaded");
      reportMenu('right-click Copy on an unloaded video explains why',
        /hasn't loaded/i.test(vidUnloaded.text || '') && /Nothing was copied/i.test(vidUnloaded.text || ''), vidUnloaded);

      files['sample.webm'] ||= Buffer.from(
        'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////FUmpZpkq17GDD0JATYCGQ2hyb21lV0GGQ2hyb21lFlSua7yuuteBAXPFh8D1lfgUwzKDgQFV7oEBhoVWX1ZQOOCdsIFAuoEwU8CBAVWwkFWxgQFVuYECVbqBDVW7gQEfQ7Z1Af/////////ngQCg9KHDgQAAALADAJ0BKkAAMAAABwiFhYiZhIgBJBATrVAfwB/QEDncMOmNnizIAP76eV//29J+gkTb/29L/+wAhiL0n/r4YHWhrKaq7oEBpaXQAgCdASpAADAAAAcIhYWImYSIASQQADRyfmY834rAAP7/uoMAoNKhsYEAUwBRAgAAEAkgAMBiilkG3KOAsdqv5rD+/iJyWAS+ElP//zsYrZ2x//+dU5DJroB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AARGAA+4EAoNKhsYEApgAxAgAAEAkgAMAA0n+gYACn1VVEAP76eV//9vSfoJE2/9vS//7ACGIvSf+vhgB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AARGAA+4FToNGhsIEA9wAxAgAAEAkgAMAA8r+gYAHoTceCIP7+InJYBL4SU///OxitnbH//51TkMmugHWhmaaX7oEBpZLRAQAAEAkgAMAAwsF/oABEYAD7gaag0qGxgQFJADECAAAQCSAAwADSf6BgAKfVVUQA/vp5X//29J+gkTb/29L//sAIYi9J/6+GAHWhmaaX7oEBpZLRAQAAEAkgAMAAwsF/oABEYAD7gfeg0qGwgQGcADECAAAQCSAAwADyv6BgAehNx4Ig/v4iclgEvhJT//87GK2dsf//nVOQya6AdaGZppfugQGlktEBAAAQCSAAwADCwX+gAERgAPuCAUmg06GxgQHvADECAAAQCSAAwADSf6BgAKfVVUQA/vp5X//29J+gkTb/29L//sAIYi9J/6+GAHWhmaaX7oEBpZLRAQAAEAkgAMAAwsF/oABEYAD7ggGcoNKhsIECQgAxAgAAEAkgAMAA8r+gYAHoTceCIP7+InJYBL4SU///OxitnbH//51TkMmugHWhmaaX7oEBpZLRAQAAEAkgowADCwX+gAERgAD7ggHv',
        'base64'
      );
      pages.menu_videoprotected = `<video id=t width=300 height=200 src="${B}/sample.webm" muted autoplay playsinline loop></video>`;
      await page.goto(`${A}/page?c=menu_videoprotected`, { waitUntil: 'networkidle0' }); await page.bringToFront();
      await page.waitForFunction(() => t.error || (t.readyState >= 2 && t.videoWidth > 0), { timeout: 5000 }).catch(() => {});
      await rightClickMenu('cover');
      const vidProt = await waitForToast("That's a protected video");
      reportMenu('right-click Cover details on a protected video offers Cover screenshot',
        /protected video/i.test(vidProt.text || '') && vidProt.labels?.join() === 'Cover screenshot', vidProt);

      // No picture under the pointer.
      await page.goto(`${A}/page?c=text`, { waitUntil: 'networkidle0' }); await page.bringToFront(); await wait(300);
      await rightClickMenu('copy', 100, 50);
      const noPicCopy = await waitForToast('No image there');
      await rightClickMenu('cover', 100, 50);
      const noPicCover = await waitForToast('No image there');
      reportMenu('right-click Copy and Cover details with no picture say No image there',
        noPicCopy.text?.startsWith('No image there') && noPicCover.text?.startsWith('No image there'), { noPicCopy, noPicCover });

      // Very large picture (12000x8000): Copy refuses cleanly and offers Save.
      const beforeHuge = fs.readdirSync(dir).length;
      await page.goto(`${A}/page?c=huge`, { waitUntil: 'networkidle0' }); await page.bringToFront(); await wait(300);
      await toastInfo('clipboard');
      await rightClickMenu('copy', 200, 150);
      const hugeToast = await waitForToast('Too large to copy');
      reportMenu('right-click Copy on a very large picture says too large and offers Save',
        hugeToast.text?.includes('Too large to copy') && hugeToast.labels?.includes('Save') && fs.readdirSync(dir).length === beforeHuge, hugeToast);

      // Restricted browser page: sets ! badge, tooltip, and calls openPopup so the user is told why.
      const restricted = await browser.newPage();
      await restricted.goto(name === 'edge' ? 'edge://extensions' : 'chrome://extensions');
      await restricted.bringToFront();
      const blockedResult = await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const realOpen = chrome.action.openPopup;
        let opened = null;
        chrome.action.openPopup = async opts => { opened = opts || true; };
        try {
          chrome.contextMenus.onClicked.dispatch({ menuItemId: 'copy' }, t);
          for (let i = 0; i < 30 && !opened; i++) await new Promise(r => setTimeout(r, 50));
          return {
            opened,
            badge: await chrome.action.getBadgeText({ tabId: t.id }),
            title: await chrome.action.getTitle({ tabId: t.id }),
            windowId: t.windowId
          };
        } finally {
          chrome.action.openPopup = realOpen;
          await chrome.action.setBadgeText({ text: '', tabId: t.id }).catch(() => {});
        }
      });
      await restricted.close();
      const popup = await popupPage();
      const popupHeight = await popup.evaluate(() => document.documentElement.offsetHeight);
      await popup.close();
      reportMenu('right-click on a restricted page sets badge, tooltip, and opens popup to explain why',
        blockedResult.badge === '!' && /can't work on this page/.test(blockedResult.title) &&
        blockedResult.opened?.windowId === blockedResult.windowId && popupHeight <= 630,
        { blockedResult, popupHeight });
    }
    if (mine('coverLeak')) {
      await runCoverLeakTests({ name, page, sw, A, B, dir, files, pages, show, go, toastInfo, waitForToast, report, wait });
    }
    console.log(name, 'sample names:', fs.readdirSync(dir).slice(0, 4));
  } finally {
    await browser.close().catch(() => {});
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* temp folder */ }
  }
  return bad;
}

const pick = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : Object.keys(BROWSERS);
let bad = 0;
const only = process.argv[3]?.split(',');

// One part of the cases, in its own process with its own browser, profile and test site.
const part = (b, i, n) => new Promise(done => {
  const child = spawn(process.execPath, [import.meta.filename, b], { env: { ...process.env, SHARD: `${i}/${n}` }, stdio: ['ignore', 'pipe', 'inherit'] });
  createInterface({ input: child.stdout }).on('line', line => console.log(line));
  child.on('close', code => done(code ? 1 : 0));
});

const parts = Number(process.env.SHARDS || 4);
for (const b of pick) {
  if (!only && !process.env.SHARD && parts > 1) {
    const failed = (await Promise.all(Array.from({ length: parts }, (_, i) => part(b, i, parts)))).reduce((a, n) => a + n);
    if (failed) console.log(`${failed} of ${parts} parts failed in ${b}`);
    bad += failed;
    continue;
  }
  if (only ? only.includes('firstrun') : shard === 0) bad += await firstrun(b, BROWSERS[b]);
  if (only?.join() !== 'firstrun') bad += await suite(b, BROWSERS[b]);
}
console.log(process.env.SHARD ? `part ${process.env.SHARD} in ${pick}: ${bad} failed, ${Math.round(process.uptime())} s` : bad ? 'FAILED' : 'ALL PASSED');
process.exit(bad ? 1 : 0);

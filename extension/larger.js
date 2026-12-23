// Guesses where a bigger copy of a picture lives, from how common sites write their addresses.
// A guess is only ever a candidate: it is used only if it turns out to be the same picture.
const EXT = '\\.(?:jpe?g|png|webp|avif|gif)';
const SIZE_PARAMS = /^(w|h|width|height|size|sz|resize|fit|crop|dpr|q|quality|imwidth|imheight|maxwidth|maxheight|wid|hei|zoom|strip|auto|format|fm)$/i;
const SIGNED = /^(s|sig|sign|signature|token|hash|hmac|expires|policy|key|x-amz-.*|oh|oe)$/i;

const PATH_RULES = [
  [/^(?:pbs\.twimg\.com)$/, u => { u.searchParams.set('name', 'orig'); }],
  [/(^|\.)pinimg\.com$/, u => { u.pathname = u.pathname.replace(/^\/\d+x\d*(_RS)?\//, '/originals/'); }],
  [/(^|\.)pinimg\.com$/, u => { u.pathname = u.pathname.replace(/^\/\d+x\d*(_RS)?\//, '/1200x/'); }],
  [/^preview\.redd\.it$/, u => { u.hostname = 'i.redd.it'; u.search = ''; u.pathname = u.pathname.replace(/^\/.*-v0-/, '/'); }],
  [/(^|\.)(googleusercontent|ggpht)\.com$/, u => { u.pathname = u.pathname.replace(/=[swh]\d+[^/]*$/, '=s0'); }],
  [/(^|\.)(blogspot|googleusercontent|ggpht)\.com$/, u => { u.pathname = u.pathname.replace(/\/[swh]\d+(-[^/]*)?\/([^/]+)$/, '/s0/$2'); }],
  [/^i\d*\.ytimg\.com$/, u => { u.search = ''; u.pathname = u.pathname.replace(/\/[^/]+\.(jpg|webp)$/, '/maxresdefault.$1'); }],
  [/(^|\.)(media-amazon|ssl-images-amazon)\.com$/, u => { u.pathname = u.pathname.replace(/\._[^/]+_(\.\w+)$/, '$1'); }],
  [/(^|\.)staticflickr\.com$/, u => { u.pathname = u.pathname.replace(/(\/\d+_[0-9a-f]+)(?:_[a-z])?(\.jpg)$/, '$1_b$2'); }],
  [/^i\.imgur\.com$/, u => { u.pathname = u.pathname.replace(/^(\/\w{7})[sbtmlh](\.\w+)$/, '$1$2'); }],
  [/(^|\.)artstation\.com$/, u => { u.pathname = u.pathname.replace(/\/(?:\d{14}\/)?(?:smaller_square|small_square|small|medium)\//, '/large/'); }],
  [/(^|\.)cloudinary\.com$/, u => { u.pathname = u.pathname.replace(/(\/image\/upload\/)(?:[a-z]{1,3}_[^/]+\/)+/, '$1'); }],
  [/(^|\.)wallpapers\.com$/, u => { u.pathname = u.pathname.replace(/^\/images\/(?:thumbnail|featured)\//, '/images/hd/'); }],
  // Shopify: shirt_300x300_crop_center.jpg
  [/./, u => { if (/shopify|\/cdn\/shop\//.test(u.href)) u.pathname = u.pathname.replace(new RegExp(`_(?:\\d+x\\d*|x\\d+|pico|icon|thumb|small|compact|medium|large|grande)(?:_crop_\\w+)?(?:@\\dx)?(${EXT})$`, 'i'), '$1'); }],
  // WordPress: photo-300x200.jpg
  [/./, u => { u.pathname = u.pathname.replace(new RegExp(`-\\d{2,4}x\\d{2,4}(${EXT})$`, 'i'), '$1'); }]
];

function larger(src) {
  let url;
  try { url = new URL(src); } catch { return []; }
  if (!/^https?:$/.test(url.protocol)) return [];
  const out = [];
  const add = u => { if (u.href !== url.href && !out.includes(u.href)) out.push(u.href); };

  // Resizing services carry the real address inside their own.
  const inner = ['url', 'src', 'image', 'imgurl'].map(k => url.searchParams.get(k)).find(v => /^(https?:\/\/|\/[^/])/.test(v || ''))
    || /\/cdn-cgi\/image\/[^/]+\/(.+)$/.exec(url.href)?.[1] || (/^i\d\.wp\.com$/.test(url.hostname) && `https:/${url.pathname}`);
  if (inner) try { const u = new URL(inner, url.origin + '/'); if (/^https?:$/.test(u.protocol)) add(u); } catch { /* not an address */ }

  for (const [host, change] of PATH_RULES) if (host.test(url.hostname)) { const u = new URL(url); change(u); add(u); }

  // Drop size settings, unless the address is signed: changing those only gets refused.
  const names = [...url.searchParams.keys()];
  if (names.some(n => SIZE_PARAMS.test(n)) && !names.some(n => SIGNED.test(n))) {
    const u = new URL(url);
    for (const n of names) if (SIZE_PARAMS.test(n)) u.searchParams.delete(n);
    add(u);
  }
  return out.slice(0, 4);
}

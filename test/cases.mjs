// More pages, copied from how common sites are built. run.mjs loads them.
const box='position:relative;width:300px;height:200px;';
const abs='position:absolute;inset:0;width:100%;height:100%;';
export const act={}, headers={
 csp:{'content-security-policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"},
 cspsandbox:{'content-security-policy':"sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"},
 coep:{'cross-origin-embedder-policy':'require-corp','cross-origin-opener-policy':'same-origin'}
};
// Pages to load inside frames, served at /frame?i=name.
export const frames={};
// Standard ad sizes. Each is built five ways that ad networks use.
const ADS=[[300,250],[728,90],[160,600],[320,50],[300,600],[970,250],[336,280],[250,250],[468,60],[970,90]];
export const make=(at,A,B)=>{const P={},W={};
 const add=(n,h,w)=>{P[n]=h;W[n]=w;};
 const ok=(w,f)=>['ok','png',w,f], a=ok(600,'a.png'), b=ok(1200,'hero.png');
 const img=(s,css='',m='')=>`<img src="${s}" style="${css}" ${m}>`;
 // galleries
 add('lightbox',`${at('/small.png').replace('id=t','')}<div style="position:fixed;inset:0;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center"><img id=t src="/hero.png" style="max-width:80%;max-height:80%"></div>`,b);
 add('lightboxincard',`<div style="overflow:hidden;width:200px;height:120px;position:relative">${img('/small.png','width:200px')}<div style="position:fixed;inset:0;background:#000d"><img id=t src="/hero.png" style="position:absolute;left:300px;top:200px;width:600px"></div></div>`,b);
 add('dialogincard',`<div style="overflow:hidden;width:200px;height:120px">${img('/small.png','width:200px')}<dialog id=d><img id=t src="/hero.png" width=600></dialog></div><script>d.showModal()</script>`,b);
 add('dialog',`${img('/small.png','width:900px')}<dialog id=d><img id=t src="/hero.png" width=600></dialog><script>d.showModal()</script>`,b);
 add('dropdownincard',`<nav style="overflow:hidden;height:40px;background:#eee"><div style="position:absolute;top:60px;left:50px"><img id=t src="/hero.png" width=300></div></nav>`,b);
 add('carousel',`<div style="${box}overflow:hidden"><div style="display:flex;transform:translateX(-120px)"><img src="/hero.png" width=300 height=200><img id=t data-px=.2 src="/a.png" width=300 height=200></div></div>`,a);
 add('sticky',`<header style="position:fixed;z-index:2;top:0;left:0;right:0;height:110px;background:#fff"><b>My site</b> Menu</header>${at('/a.png','data-py=.75')}`,a);
 add('crossfade',`<div id=t style="${box}">${img('/a.png',abs+'opacity:1')}${img('/hero.png',abs+'opacity:0')}</div>`,a);
 add('crossmid',`<div id=t style="${box}">${img('/a.png',abs+'opacity:1')}${img('/hero.png',abs+'opacity:.25')}</div>`,a);
 add('beforeafter15',`<div id=t data-px=.08 style="${box}">${img('/hero.png',abs)}${img('/a.png',abs+'clip-path:inset(0 80% 0 0)')}</div>`,a);
 add('beforeafter50',`<div id=t data-px=.25 style="${box}">${img('/hero.png',abs)}${img('/a.png',abs+'clip-path:inset(0 50% 0 0)')}</div>`,a);
 add('beforeafter35',`<div id=t data-px=.15 style="${box}">${img('/hero.png',abs)}${img('/a.png',abs+'clip-path:inset(0 70% 0 0)')}</div>`,a);
 add('kenburns',`<style>@keyframes k{to{transform:scale(1.3)}}</style><div style="${box}overflow:hidden"><img id=t src="/a.png" width=300 height=200 style="animation:k 8s linear infinite alternate"></div>`,a);
 // logos
 const hero=`width:800px;height:400px;position:relative;`;
 add('herologo',`<div style="${hero}background:url(/hero.png) center/cover"><img id=t src="/logo.png" style="position:absolute;left:30px;top:20px;width:200px;height:60px"></div>`,ok(500,'logo.png'));
 add('herologoimg',`<div style="${hero}"><img src="/hero.png" style="${abs}object-fit:cover"><img id=t src="/logo.png" style="position:absolute;left:30px;top:20px;width:200px;height:60px"></div>`,ok(500,'logo.png'));
 add('herologosmall',`<div style="${hero}background:url(/hero.png) center/cover"><img id=t src="/logodark.png" style="position:absolute;left:30px;top:20px;width:120px;height:36px;background:#fff"></div>`,ok(500,'logodark.png'));
 add('avataroncard',`<div style="${box}"><img src="/hero.png" width=300 height=200><img id=t src="/a.png" style="position:absolute;left:10px;bottom:10px;width:36px;height:36px;border-radius:50%;object-fit:cover"></div>`,a);
 add('logogradient',`<div style="padding:20px;width:500px;background:linear-gradient(90deg,#4338ca,#db2777)"><img id=t src="/logo.png" width=250 height=75></div>`,ok(500,'logo.png'));
 add('logodarkgradient',`<div style="padding:20px;width:500px;background:linear-gradient(90deg,#c7d2fe,#fbcfe8)"><img id=t src="/logodark.png" width=250 height=75></div>`,ok(500,'logodark.png'));
 add('logodark',`<div style="padding:20px;width:500px;background:#123"><img id=t src="/logo.png" width=250 height=75></div>`,ok(500,'logo.png'));
 add('logocolorgradient',`<div style="padding:20px;width:500px;background:linear-gradient(90deg,#111827,#4338ca)"><img id=t src="/logocolor.png" width=250 height=75></div>`,ok(500,'logocolor.png'));
 add('cutouthero',`<div style="${hero}background:url(/hero.png) center/cover"><img id=t src="/cutout.png" style="position:absolute;left:250px;top:50px;width:300px;height:300px"></div>`,ok(700,'cutout.png'));
 add('logowhitened',`<div style="padding:20px;width:500px;background:#123"><img id=t src="/logocolor.png" width=250 height=75 style="filter:brightness(0) invert(1)"></div>`,ok(500,'logocolor.png'));
 // backgrounds
 add('bodybg',`<style>body{margin:0;background:url(/hero.png) no-repeat center center fixed;background-size:cover}</style><div style="height:200px">Welcome</div><i id=t style="position:fixed;left:300px;top:350px;width:200px;height:100px;pointer-events:none"></i>`,b);
 add('bodybglong',`<style>body{margin:0;background:url(/hero.png) no-repeat center center fixed;background-size:cover}</style><div style="height:2600px">Welcome</div><i id=t style="position:fixed;left:300px;top:350px;width:200px;height:100px;pointer-events:none"></i>`,b);
 add('parallax',`<div id=t style="width:900px;height:360px;background:url(/hero.png) center/cover no-repeat fixed"></div><div style="height:2000px"></div>`,b);
 add('parallaxtext',`<div id=t style="width:900px;height:360px;background:url(/hero.png) center/cover no-repeat fixed;color:#fff;text-align:center"><h1 style="padding-top:60px;margin:0">Our story</h1></div><div style="height:2000px"></div>`,b);
 add('bgcalc',`<div id=t data-px=.8 style="width:700px;height:240px;background:url(/a.png) right 20px center/auto 200px no-repeat #eef"></div>`,a);
 add('tiled',`<div id=t style="width:700px;height:440px;background:url(/a.png) 0 0/150px 100px"></div>`,a);
 add('tiledscroll',`<div id=t style="width:700px;height:2400px;background:url(/a.png) 0 0/150px 100px" data-fixed="300,300"></div><script>scrollTo(0,900)</script>`,a);
 add('sprite',`<div id=t style="width:100px;height:100px;background:url(/a.png) -200px -100px"></div>`,ok(100));
 add('maskicon',`<div id=t style="width:80px;height:80px;background:#c00;mask:url(/logodark.png) center/contain no-repeat;-webkit-mask:url(/logodark.png) center/contain no-repeat"></div>`,ok(500));
 add('pseudohalf',`<style>#t{${box}width:600px}#t::before{content:"";position:absolute;right:0;top:0;width:50%;height:100%;background:url(/a.png) center/cover}</style><div id=t data-px=.75></div>`,a);
 add('pseudodim',`<style>#t{${box}}#t::before{content:"";position:absolute;inset:0;background:url(/a.png) center/cover;opacity:.4}</style><div id=t></div>`,a);
 // Written into an empty frame, as many ads are. That removes every listener the frame had.
 const written=(id,layer='')=>`<div style="${box}"><iframe id=${id} width=300 height=200 style="border:0"></iframe>${layer}</div><script>{const d=document.querySelector('iframe').contentDocument;d.open();d.write('<!doctype html><body style="margin:0"><img src="${A}/a.png" width=300 height=200>');d.close()}</script>`;
 add('adwritten',written('t'),a);
 add('adwrittenlayer',written('f','<a id=t href="/clicked" style="position:absolute;inset:0"></a>'),a);
 // Mirrored or inverted by a box the page can't look into.
 const closed=css=>`<div id=t style="display:block;width:300px;height:200px"><img src="/a.png" width=300 height=200 style="display:block"></div><script>t.attachShadow({mode:'closed'}).innerHTML='<div style="${css}"><slot></slot></div>'</script>`;
 add('slotclosedflip',closed('transform:scaleX(-1)'),a);
 add('slotclosedinvert',closed('filter:invert(1)'),a);
 add('blobrevoked',`${at('')}<script>fetch('/a.webp').then(r=>r.blob()).then(b=>{const u=URL.createObjectURL(b);t.onload=()=>URL.revokeObjectURL(u);t.src=u})</script>`,ok(600));
 // maps, frames, zoom
 add('imagemap',`<img id=t src="/a.png" width=300 height=200 usemap="#m"><map name=m><area shape=rect coords="0,0,300,200" href="/clicked"></map>`,a);
 add('csszoom',`<div style="zoom:.8"><img id=t src="/a.png" width=400 height=267 style="padding:10px;margin-left:120px"></div>`,a);
 add('csszoombg',`<div style="zoom:1.25"><div id=t style="width:300px;height:200px;background:url(/a.png) 20px 10px/260px no-repeat"></div></div>`,a);
 add('zoomedframe',`<div style="transform:scale(.6);transform-origin:0 0"><iframe id=t src="${B}/ad" width=300 height=200 style="border:0;margin:60px"></iframe></div>`,ok(600));
 add('csszoomframe',`<div style="zoom:.6"><iframe id=t src="${B}/ad" width=300 height=200 style="border:0;margin:60px"></iframe></div>`,ok(600));
 add('zoomframeinner',`<iframe id=t srcdoc='<body style="margin:0;zoom:.7"><img src="/a.png" width=300 height=200 style="margin:20px">' width=300 height=200 style="border:0"></iframe>`,a);
 add('pinch',`${at('/a.png','')}<div style="height:1500px"></div>`,a);
 // looks
 add('invert',at('/a.png','style="filter:invert(1) hue-rotate(180deg)"'),a);
 add('invertpage',`<style>html{filter:invert(1) hue-rotate(180deg)}img{filter:invert(1) hue-rotate(180deg)}</style>${at('/a.png')}`,a);
 for (const [n,f] of Object.entries({gray:'grayscale(1)',dim:'brightness(.45)',sepia:'sepia(1)',blurhover:'blur(4px)',bright:'brightness(1.6)',contrast:'contrast(1.6) saturate(1.5)'})) add(n,at('/a.png',`style="filter:${f}"`),a);
 add('multiply',`<div style="background:#e11d48;width:300px"><img id=t src="/a.png" width=300 height=200 style="mix-blend-mode:multiply;display:block"></div>`,a);
 add('duotone',`<div style="background:#e11d48;width:300px;position:relative"><img id=t src="/a.png" width=300 height=200 style="mix-blend-mode:luminosity;opacity:.4;display:block"></div>`,a);
 add('multiplygray',`<div style="background:#f3f4f6;width:300px"><img id=t src="/product.jpg" width=300 height=300 style="mix-blend-mode:multiply;display:block"></div>`,ok(900));
 add('product',`<img id=t src="/product.jpg" width=300 height=300>`,ok(900));
 add('producthover',`<div style="position:relative;width:300px;height:300px"><img id=t src="/product.jpg" width=300 height=300><div style="position:absolute;inset:0;background:rgba(0,0,0,.45);color:#fff;text-align:center;line-height:300px">Quick view</div></div>`,ok(900));
 add('logohover',`<div style="position:relative;width:300px;height:90px"><img id=t src="/logodark.png" width=300 height=90><div style="position:absolute;inset:0;background:rgba(0,0,0,.5)"></div></div>`,ok(500,'logodark.png'));
 add('avatar',at('/a.png','').replace('width=300 height=200','style="width:120px;height:120px;border-radius:50%;object-fit:cover;border:4px solid #fff;box-shadow:0 0 0 3px red"'),a);
 add('avatar32',at('/a.png','').replace('width=300 height=200','style="width:32px;height:32px;border-radius:50%;object-fit:cover"'),a);
 add('hexagon',at('/a.png','style="clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)"'),a);
 add('maskfade',at('/a.png','style="mask-image:linear-gradient(#000 40%,transparent);-webkit-mask-image:linear-gradient(#000 40%,transparent)"'),a);
 add('fbavatar',`<svg id=t width=168 height=168 viewBox="0 0 168 168"><mask id=m><circle cx=84 cy=84 r=84 fill=white /></mask><g mask="url(#m)"><image href="/square.png" x=0 y=0 width="100%" height="100%" preserveAspectRatio="xMidYMid slice"/><circle cx=84 cy=84 r=84 fill=none stroke="#0002" stroke-width=2 /></g></svg>`,ok(500,'square.png'));
 add('svgslice',`<svg id=t width=168 height=168 viewBox="0 0 168 168"><mask id=m><circle cx=84 cy=84 r=84 fill=white /></mask><g mask="url(#m)"><image href="/a.png" x=0 y=0 width="100%" height="100%" preserveAspectRatio="xMidYMid slice"/></g></svg>`,a);
 add('svgpattern',`<svg id=t width=300 height=200 viewBox="0 0 300 200"><defs><pattern id=p width=1 height=1 patternContentUnits="objectBoundingBox"><image href="/a.png" width=1 height=1 preserveAspectRatio="none"/></pattern></defs><rect width=300 height=200 rx=20 fill="url(#p)"/></svg>`,a);
 add('twoverlay',`<div id=t style="${box}">${img('/a.png',abs)}<div style="position:absolute;inset:0;background:color-mix(in oklab,black 50%,transparent)"><b style="color:#fff">Title</b></div></div>`,a);
 add('twoverlaybg',`<div style="${hero}background:url(/hero.png) center/cover"><div id=t style="position:absolute;left:200px;top:80px;width:300px;height:200px">${img('/a.png',abs)}<div style="position:absolute;inset:0;background:color-mix(in oklab,black 50%,transparent)"></div></div></div>`,a);
 // SVGs without a set size on the page: drawn at their own size, or fitted to the box if they have none.
 add('svgbgown',`<div id=t style="width:400px;height:300px;background:url(/v.svg) no-repeat #eee"></div>`,ok(2048));
 add('svgbgnosize',`<div id=t style="width:400px;height:300px;background:url(/vb.svg) no-repeat #eee"></div>`,ok(2048));
 add('svgfitnone',`<img id=t src="/v.svg" style="width:400px;height:300px;object-fit:none;background:#eee">`,ok(2048));
 add('svgscaledown',`<img id=t src="/v.svg" style="width:400px;height:300px;object-fit:scale-down;background:#eee">`,ok(2048));
 // files
 add('arty',`<picture><source media="(min-width:600px)" srcset="/square.png"><img id=t src="/a.png" width=250></picture>`,ok(500,'square.png'));
 add('blurup',`<div id=t style="${box}overflow:hidden">${img('/tiny.png',abs+'filter:blur(20px);transform:scale(1.1)')}${img('/a.png',abs)}</div>`,a);
 add('blurpending',`<img id=t src="/tiny.png" data-src="/a.png" width=300 height=200 style="filter:blur(5px)">`,a);
 add('blurfill',`<div id=t style="${box}overflow:hidden">${img('/square.png',abs+'object-fit:cover;filter:blur(20px);transform:scale(1.2)')}${img('/square.png',abs+'object-fit:contain')}</div>`,ok(500,'square.png'));
 add('exif',`<img id=t src="/exif.jpg" width=200 height=300>`,ok(400));
 add('p3',at('/p3.webp').replace('height=200','height=200'),ok(600));
 add('p3red',`<img id=t src="/p3red.webp" width=300 height=200>`,ok(600));
 add('apng',`<img id=t src="/apng.png">`,ok(120,'apng.png'));
 add('tall',`<img id=t data-fixed="200,300" src="/tall.jpg" width=400>`,ok(800));
 add('tallscroll',`<img id=t data-fixed="200,300" src="/tall.jpg" width=400><script>onload=()=>scrollTo(0,2500)</script>`,ok(800));
 add('wide',`<div id=t style="width:800px;overflow:auto"><img src="/wide.jpg" height=200></div><script>onload=()=>t.scrollLeft=1500</script>`,ok(6000));
 add('huge',`<img id=t src="/huge.jpg" width=600>`,ok(12000));
 add('uniform',`<img id=t src="/uniform.png" width=300 height=200>`,ok(600,'uniform.png'));
 add('uniformdim',`<div style="${box}"><img id=t src="/uniform.png" width=300 height=200><div style="position:absolute;inset:0;background:rgba(0,0,0,.2)"></div></div>`,['unsure']);
 add('gradient',`<img id=t src="/gradient.png" width=600 height=400>`,ok(1200,'gradient.png'));
 add('bokeh',`<img id=t src="/bokeh.jpg" width=600 height=400>`,['low']);
 add('pixelart',`<img id=t src="/pixel.png" width=256 height=256 style="image-rendering:pixelated">`,ok(32,'pixel.png'));
 add('qr',`<img id=t src="/qr.png" width=200 height=200>`,ok(290,'qr.png'));
 add('screenshottext',`<img id=t src="/text.png" width=500 height=300>`,ok(1000,'text.png'));
 // page
 add('fullscreen',`<div id=f><img id=t src="/a.png" width=300 height=200></div><button id=go style="width:100px;height:40px" onclick="f.requestFullscreen()">full</button>`,a);
 act.fullscreen=async(page)=>{await page.click('#go');await new Promise(r=>setTimeout(r,700));};
 act.pinch=async(page)=>{const c=await page.createCDPSession();await c.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});await new Promise(r=>setTimeout(r,300));};
 add('hscroll',`<div style="width:3000px;padding-left:1500px">${at('/a.png')}</div><script>onload=()=>scrollTo(1300,0)</script>`,a);
 add('rtl',`<script>document.documentElement.dir='rtl'</script><div style="width:3000px;padding-right:900px">${at('/a.png')}</div><script>onload=()=>scrollTo(-700,0)</script>`,a);
 add('rtlplain',`<script>document.documentElement.dir='rtl'</script>${at('/a.png')}<div style="height:3000px"></div>`,a);
 add('csp',at('/a.png'),a); add('cspsandbox',at('/a.png'),a); add('coep',at('/a.png'),a);
 add('pswp',`<a href="/photo-page.html" data-pswp-src="/a.png">${at('/small.png')}</a>`,a);
 add('magnifier',`<div style="${box}">${at('/small.png')}<div style="position:absolute;left:90px;top:40px;width:120px;height:120px;border:1px solid;background:url(/a.png) -180px -80px/600px 400px"></div></div>`,a);

 add('carousel2',`<div style="${box}overflow:hidden"><div style="display:flex;transform:translateX(-240px)"><img id=t data-px=.9 src="/hero.png" width=300 height=200><img src="/a.png" width=300 height=200></div></div>`,b);
 add('swiperstack',`<div id=t style="${box}">${img('/hero.png',abs)}${img('/a.png',abs+'z-index:2')}</div>`,a);
 add('sticky80',`<header style="position:fixed;z-index:2;top:0;left:0;right:0;height:180px;background:#fff"><b>My site</b> Menu</header>${at('/a.png','data-py=.95')}`,a);
 add('sprite2',`<a id=t style="display:block;width:48px;height:48px;background:url(/sheet.png) -144px -48px no-repeat"></a>`,ok(48));
 add('sprite24',`<a id=t style="display:block;width:24px;height:24px;background:url(/sheet.png) -72px -24px/192px 96px no-repeat"></a>`,ok(48));
 add('avataroverlay',`<div style="${box}"><div style="${abs}background:url(/hero.png) center/cover"></div><img id=t src="/square.png" style="position:absolute;left:10px;bottom:10px;width:32px;height:32px;border-radius:50%"></div>`,ok(500,'square.png'));
 add('navlogo',`<header style="${hero}background:linear-gradient(#0006,#0006),url(/hero.png) center/cover"><a href="/clicked"><img id=t src="/logo.png" style="position:absolute;left:30px;top:20px;width:120px;height:36px"></a></header>`,ok(500,'logo.png'));
 add('navlogosvg',`<header style="${hero}background:url(/hero.png) center/cover"><img id=t src="/v.svg" style="position:absolute;left:30px;top:20px;height:32px"></header>`,ok(2048));
 add('brokenonhero',`<div style="${hero}background:url(/hero.png) center/cover"><img id=t src="/gone.png" alt="Shoes" style="position:absolute;left:200px;top:100px;width:300px;height:200px;background:#eee"></div>`,['none']);
 add('invertonhero',`<div style="${hero}background:url(/hero.png) center/cover"><img id=t src="/a.png" style="position:absolute;left:200px;top:100px;width:300px;height:200px;filter:invert(1)"></div>`,a);
 add('pngoverlay',`<div style="${box}">${img('/hero.png',abs)}<img id=t src="/texture.png" style="${abs}"></div>`,b);
 add('objposcalc',`<img id=t src="/a.png" style="width:200px;height:300px;object-fit:cover;object-position:right 20px top">`,a);
 add('bgright',`<div id=t data-px=.85 style="width:700px;height:240px;background:url(/a.png) right center/auto 200px no-repeat #eef"></div>`,a);
 add('bodybgscroll',`<style>body{margin:0;background:url(/hero.png) center/cover no-repeat;min-height:100vh}</style><h1>Hi</h1><i id=t style="position:fixed;left:300px;top:350px;width:200px;height:100px;pointer-events:none"></i>`,b);
 add('invertpageonly',`<style>html{filter:invert(1);background:#fff}</style>${at('/a.png')}`,a);
 add('lightboxbackdrop',`<img src="/hero.png" width=900 height=600><div style="position:fixed;inset:0;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center"><img src="/a.png" width=300></div><i id=t style="position:fixed;left:40px;top:60px;width:100px;height:100px;pointer-events:none"></i>`,b);
 ADS.forEach(([w,h],i)=>{
  const file=`ad${i}.png`, pic=`<img src="/${file}" width=${w} height=${h} style="display:block">`, name=k=>`ad${w}x${h}${k}`;
  const frame=(host,id,extra='')=>`<iframe src="${host}/frame?i=${id}" width=${w} height=${h} scrolling=no frameborder=0 style="border:0;display:block" ${extra}></iframe>`;
  const slot=(inner,css='')=>`<div id=t style="position:relative;width:${w}px;height:${h}px;${css}">${inner}</div>`, body='<!doctype html><body style="margin:0;overflow:hidden">';
  const choices='<div style="position:absolute;top:0;right:0;width:15px;height:15px;background:#fff9;z-index:9"></div>', pixel='<img src="/clear.png" width=1 height=1 style="position:absolute;opacity:0"><iframe width=0 height=0 style="display:none"></iframe>';
  const layer='<a href="/clicked" target="_blank" style="position:absolute;inset:0;z-index:5"></a>', want=['ok','png',w*2,file];
  // written into a same-site frame
  add(name('plain'),slot(`<iframe width=${w} height=${h} scrolling=no style="border:0" srcdoc='${body}<a href="/clicked">${pic}</a>${pixel}'></iframe>`),want);
  // a frame from another site inside a frame from another site
  frames[name('in')]=`${body}<a href="/clicked" target="_blank">${pic}</a>${choices}${pixel}`;
  frames[name('safe')]=`${body}<div>${frame(A,name('in'),'sandbox="allow-scripts allow-popups allow-same-origin"')}</div>`;
  add(name('nested'),slot(frame(B,name('safe'))),want);
  // a background picture under click layers, inside the frame and over it
  frames[name('bg')]=`${body}<div style="position:relative;width:${w}px;height:${h}px;background:url(/${file}) center/100% 100%">${layer}${choices}</div>`;
  add(name('layers'),slot(frame(B,name('bg'))+layer),want);
  // fades in late, with a line of text and a close button on top
  frames[name('late')]=`${body}<style>@keyframes f{from{opacity:0}}</style><div id=b style="position:relative;width:${w}px;height:${h}px"></div><script>setTimeout(()=>{b.innerHTML=\`<div style="animation:f .3s">${pic}</div>${layer}<div style="position:absolute;left:4px;top:2px;font:bold 12px Arial;color:#fff">Shop now</div>${choices}\`},150)</script>`;
  add(name('late'),slot(frame(B,name('late'))),want);
  // shrunk to fit, stuck to the bottom of the window
  add(name('anchor'),`<div style="height:2000px">An article</div><div style="position:fixed;bottom:0;left:0;right:0;background:#f5f5f5;box-shadow:0 0 5px #0005">${slot(frame(B,name('safe')),`margin:0 auto;transform:scale(.8);transform-origin:50% 100%`)}</div>`,want);
 });
 // turned, moving and partly covered
 for (const d of [8, -30, 90, 180]) add('turned' + d, `<div style="padding:90px">${at('/a.png', 'style="transform:rotate(' + d + 'deg)"')}</div>`, a);
 add('turnedcard', `<div style="padding:60px"><div style="transform:rotate(-5deg);width:320px;padding:10px;border:1px solid #ccc"><img id=t src="/a.png" style="width:320px;height:240px;object-fit:cover;border:6px solid #fff"></div></div>`, a);
 add('turnedbg', '<div style="padding:90px"><div id=t style="width:300px;height:200px;rotate:12deg;background:url(/a.png) center/cover"></div></div>', a);
 add('turnedflip', `<div style="padding:120px">${at('/a.png', 'style="rotate:90deg;transform:scaleX(-1)"')}</div>`, a);
 add('turnedscale', `<div style="padding:120px">${at('/a.png', 'style="rotate:20deg;transform:scale(1.5,0.6)"')}</div>`, a);
 add('turnedflipbg', '<div style="padding:120px"><div id=t style="width:300px;height:200px;background:url(/a.png) center/cover;rotate:90deg;transform:scaleX(-1)"></div></div>', a);
 add('turnedcancel', `<div style="padding:120px">${at('/a.png', 'style="rotate:90deg;transform:rotate(-90deg) scaleX(-1)"')}</div>`, a);
 add('turnedflipwrong', `<div style="padding:120px">${at('/rotating', 'style="rotate:90deg;transform:scaleX(-1)"')}</div>`, ['unsure']);
 add('skewed', `<div style="padding:60px">${at('/a.png', 'style="transform:skewX(-12deg)"')}</div>`, a);
 add('turnedwrong', `<div style="padding:90px">${at('/rotating', 'style="transform:rotate(10deg)"')}</div>`, ['unsure']);
 add('panelover', `<div style="${box}">${img('/a.png', abs)}<div style="position:absolute;left:0;top:0;width:78%;height:100%;background:#fff">A long description of this picture</div></div><i id=t style="position:absolute;left:265px;top:60px;width:50px;height:100px;pointer-events:none"></i>`, a);
 // NASA-style .skrim-overlay and stacked/opaque/sign-in/ad overlay protections
 const bigText = '<div style="position:absolute;left:0;top:0;width:78%;height:100%;padding:4px;box-sizing:border-box;color:#fff;font:900 20px/19px sans-serif;text-shadow:0 0 6px #000">MISSION UPDATE LAUNCHING NEW DEEP SPACE TELESCOPE INTO HIGH ORBIT FOR GALAXY SURVEY TODAY WITH LIVE STREAMING COVERAGE FROM FLIGHT CONTROL</div>';
 add('skrim', `<div id=t data-px=.88 data-py=.2 style="${box}overflow:hidden">${img('/a.png', abs)}<div class="skrim-overlay" style="position:absolute;inset:0;background:linear-gradient(65.99deg,#000 0%,transparent 99.04%)"></div>${bigText}</div>`, a);
 add('skrimtint', `<div id=t data-px=.88 data-py=.2 style="${box}overflow:hidden">${img('/a.png', abs)}<div class="skrim-overlay" style="position:absolute;inset:0;background:rgba(0,0,0,.35)"></div>${bigText}</div>`, a);
 add('skrimopacity', `<div id=t data-px=.88 data-py=.2 style="${box}overflow:hidden">${img('/a.png', abs)}<div class="skrim-overlay" style="position:absolute;inset:0;background:#000;opacity:.35"></div>${bigText}</div>`, a);
 add('twooverlays_light', `<div id=t data-px=.88 data-py=.2 style="${box}overflow:hidden">${img('/a.png', abs)}<div style="position:absolute;inset:0;background:rgba(0,0,0,.2)"></div><div style="position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.3),transparent)"></div>${bigText}</div>`, a);
 // Little enough shows beside the words that the picture can't be confirmed, whatever font the computer uses.
 add('twooverlays_heavy', `<div id=t data-px=.96 data-py=.2 style="${box}overflow:hidden">${img('/a.png', abs)}<div style="position:absolute;inset:0;background:rgba(0,0,0,.45)"></div><div style="position:absolute;inset:0;background:rgba(0,0,0,.45)"></div>${bigText.replace('width:78%','width:92%')}</div>`, ['unsure']);
 add('opaque_overlay', `<div id=t style="${box}">${img('/a.png', abs)}<div style="position:absolute;inset:0;background:#000"></div></div>`, ['none']);
 add('opaque_gradient', `<div id=t style="${box}">${img('/a.png', abs)}<div style="position:absolute;inset:0;background:linear-gradient(#000,#111)"></div></div>`, ['none']);
 add('signinwall', `<div style="${box}overflow:hidden">${img('/a.png', abs)}</div><div style="position:fixed;inset:0;background:rgba(0,0,0,.4)"><div style="position:absolute;left:20px;top:60px;width:230px;height:160px;background:#fff;padding:10px;box-sizing:border-box;font:bold 20px sans-serif">Sign in to view this page</div></div><i id=t style="position:fixed;left:265px;top:30px;width:40px;height:40px;pointer-events:none"></i>`, ['unsure']);
 add('signinwall_box', `<div style="${box}overflow:hidden">${img('/a.png', abs)}</div><div style="position:fixed;inset:0;background:rgba(0,0,0,.4)"><div id=t style="position:absolute;left:20px;top:20px;width:280px;height:190px;background:#fff;padding:10px;box-sizing:border-box;font:bold 20px sans-serif">Sign in to view this page</div></div>`, ['none']);
 add('blurwall', `<div id=t data-px=.88 data-py=.2 style="${box}overflow:hidden">${img('/a.png', abs)}<div style="position:absolute;inset:0;background:rgba(255,255,255,.15);backdrop-filter:blur(12px)"></div>${bigText}</div>`, ['unsure']);
 add('adoverpic', `<div style="position:relative;width:300px;height:250px">${img('/hero.png', abs)}<iframe id=t src="${B}/ad" width=300 height=200 style="position:absolute;left:0;top:25px;border:0"></iframe></div>`, ok(600));
 add('coveredrotating', `<header style="position:fixed;z-index:2;top:0;left:0;right:0;height:150px;background:#fff">Menu</header>${at('/rotating', 'data-py=.85')}`, ['unsure']);
 add('moving', `<style>@keyframes m{to{transform:translateX(1400px)}}</style><div style="width:900px;overflow:hidden"><img src="/a.png" width=600 height=400 style="animation:m 6s linear infinite"></div><i id=t style="position:fixed;left:440px;top:120px;width:60px;height:60px;pointer-events:none"></i>`, a);
 add('maskicon24', '<a id=t style="display:block;width:28px;height:28px;background:#06c;mask:url(/logodark.png) center/cover no-repeat"></a>', ok(500));
 add('hiddenpseudo', `<style>#hp{position:relative;width:300px;height:200px}#hp::before{content:"";display:none;position:absolute;inset:0;background:#000}#hp::after{content:"";visibility:hidden;position:absolute;inset:0;background:#000}</style><div id=hp>${img('/a.png')}<b style="position:absolute;left:0;right:0;bottom:0;height:40px;background:#000;color:#fff">Caption</b></div>`, a);
 add('svgdoc','',ok(2048));
 return {pages:P,want:W};};

export const drawn=async(page,exe)=>{const o=await page.evaluate(async ADS=>{
 const R={};const C=(w,h,cs)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return [c,c.getContext('2d',cs?{colorSpace:cs}:undefined)]};
 const out=(n,c,t='image/png',q=.9)=>{R[n]=c.toDataURL(t,q).split(',')[1]};
 let s=5;const r=()=>(s=s*16807%2147483647)/2147483647;
 const blobs=(g,w,h,n,sz)=>{g.fillStyle='#468';g.fillRect(0,0,w,h);for(let i=0;i<n;i++){g.fillStyle=`hsl(${r()*360} 80% ${r()*90}%)`;g.beginPath();g.arc(r()*w,r()*h,sz*(.2+r()),0,7);g.fill()}};
 const logo=(n,col,col2)=>{const[c,g]=C(500,150);g.fillStyle=col;g.beginPath();g.arc(75,75,60,0,7);g.fill();g.fillStyle=col2||col;g.font='bold 90px Arial';g.fillText('Acme Co',150,108);out(n,c)};
 logo('logo.png','#fff');logo('logodark.png','#111');logo('logocolor.png','#f97316','#38bdf8');
 {const[c,g]=C(700,700);g.fillStyle='#fff';g.beginPath();g.arc(350,220,130,0,7);g.fill();g.fillStyle='#d33';g.fillRect(200,330,300,330);g.fillStyle='#ff0';g.fillRect(260,400,180,60);g.fillStyle='#111';g.fillRect(300,190,30,30);g.fillRect(380,190,30,30);out('cutout.png',c)}
 {const[c,g]=C(900,900);g.fillStyle='#fff';g.fillRect(0,0,900,900);g.fillStyle='#1e3a8a';g.beginPath();g.ellipse(450,450,210,260,0,0,7);g.fill();g.fillStyle='#93c5fd';g.fillRect(340,380,220,90);g.fillStyle='#111';g.font='bold 60px Arial';g.fillText('MUG',375,445);out('product.jpg',c,'image/jpeg')}
 {const[c,g]=C(1200,800);blobs(g,1200,800,900,60);out('hero.png',c)}
 {const[c,g]=C(384,192);for(let y=0;y<4;y++)for(let x=0;x<8;x++){g.fillStyle=`hsl(${r()*360} 70% 45%)`;g.beginPath();g.arc(x*48+24,y*48+24,20,0,7);g.fill();g.fillStyle='#fff';g.font='bold 26px Arial';g.fillText(String.fromCharCode(65+y*8+x),x*48+15,y*48+33)}out('sheet.png',c)}
 {const[c,g]=C(600,400);g.fillStyle='rgba(0,0,0,.35)';for(let y=0;y<400;y+=8)g.fillRect(0,y,600,4);out('texture.png',c)}
 {const[c,g]=C(500,500);blobs(g,500,500,50,70);out('square.png',c)}
 {const[c,g]=C(600,400);blobs(g,600,400,50,70);out('exifraw.jpg',c,'image/jpeg')}
 {const[c,g]=C(600,400,'display-p3');blobs(g,600,400,50,70);out('p3.webp',c,'image/webp')}
 {const[c,g]=C(600,400,'display-p3');g.fillStyle='color(display-p3 1 0 0)';g.fillRect(0,0,600,400);g.fillStyle='color(display-p3 0 1 0)';g.fillRect(100,100,200,200);out('p3red.webp',c,'image/webp',1)}
 {const[c,g]=C(800,12000);blobs(g,800,12000,900,90);out('tall.jpg',c,'image/jpeg')}
 {const[c,g]=C(6000,400);blobs(g,6000,400,400,70);out('wide.jpg',c,'image/jpeg')}
 {const[c,g]=C(12000,8000);blobs(g,12000,8000,300,900);out('huge.jpg',c,'image/jpeg')}
 {const[c,g]=C(600,400);g.fillStyle='#e8d9c0';g.fillRect(0,0,600,400);g.fillStyle='#e6d7be';g.fillRect(100,100,300,200);out('uniform.png',c)}
 {const[c,g]=C(1200,800);const l=g.createLinearGradient(0,0,1200,800);l.addColorStop(0,'#ff7e5f');l.addColorStop(.5,'#8a3ffc');l.addColorStop(1,'#001d6c');g.fillStyle=l;g.fillRect(0,0,1200,800);out('gradient.png',c)}
 {const[c,g]=C(1200,800);g.fillStyle='#123';g.fillRect(0,0,1200,800);g.filter='blur(14px)';for(let i=0;i<60;i++){g.fillStyle=`hsl(${r()*60} 90% ${40+r()*40}%)`;g.beginPath();g.arc(r()*1200,r()*800,30+r()*50,0,7);g.fill()}g.filter='none';g.fillStyle='#eee';g.font='bold 60px Georgia';g.fillText('Night',520,420);out('bokeh.jpg',c,'image/jpeg')}
 {const[c,g]=C(32,32);for(let y=0;y<32;y++)for(let x=0;x<16;x++){g.fillStyle=`hsl(${Math.floor(r()*5)*60} 70% ${Math.floor(r()*4)*25}%)`;g.fillRect(x,y,1,1);g.fillRect(31-x,y,1,1)}out('pixel.png',c)}
 {const[c,g]=C(290,290);g.fillStyle='#fff';g.fillRect(0,0,290,290);g.fillStyle='#000';for(let y=0;y<25;y++)for(let x=0;x<25;x++)if(r()<.5)g.fillRect(20+x*10,20+y*10,10,10);out('qr.png',c)}
 {const[c,g]=C(1000,600);g.fillStyle='#fff';g.fillRect(0,0,1000,600);g.fillStyle='#222';g.font='20px Arial';for(let y=0;y<22;y++)g.fillText('The quick brown fox jumps over the lazy dog and runs away '.slice(0,20+Math.floor(r()*38)),40,50+y*25);out('text.png',c)}
 for(const k of [0,1]){const[c,g]=C(120,80);g.fillStyle=k?'#c00':'#06c';g.fillRect(0,0,120,80);g.fillStyle='#fff';g.fillRect(20+k*30,20,40,40);g.fillStyle='#fc0';g.fillRect(70,50,30,20);out('f'+k,c)}
 // Ads: a flat brand colour, a headline, a product and a button.
 ADS.forEach(([w,h],i)=>{const[c,g]=C(w*2,h*2),m=Math.min(w,h)*2;g.fillStyle=`hsl(${i*36} 65% 32%)`;g.fillRect(0,0,w*2,h*2);
  const x=w>h?w*2-m*.6:w,y=w>h?h:h*2-m*.6;for(let k=5;k;k--){g.fillStyle=`hsl(${i*36+k*50} 80% ${30+k*10}%)`;g.beginPath();g.arc(x,y,m*.08*k,0,7);g.fill()}
  g.fillStyle='#fff';g.font=`bold ${m*.16}px Arial`;['Winter sale','Up to '+(i+2)*5+'% off'].forEach((s,k)=>g.fillText(s,m*.08,m*(.3+k*.2),w*2-m*.16));
  g.fillStyle='#ffb300';g.fillRect(m*.08,m*.62,m*.5,m*.2);g.fillStyle='#111';g.font=`bold ${m*.11}px Arial`;g.fillText('Buy now',m*.12,m*.76);out('ad'+i+'.png',c)});
 return R;},ADS);
 const F=Object.fromEntries(Object.entries(o).map(([k,v])=>[k,Buffer.from(v,'base64')]));
 const tiff=Buffer.from('4578696600004d4d002a00000008000101120003000000010006000000000000','hex');
 const app=Buffer.concat([Buffer.from([0xff,0xe1,0,tiff.length+2]),tiff]);
 F['exif.jpg']=Buffer.concat([F['exifraw.jpg'].subarray(0,2),app,F['exifraw.jpg'].subarray(2)]);
 const zlib=await import('node:zlib');
 const chunks=b=>{const l=[];for(let p=8;p<b.length;){const n=b.readUInt32BE(p);l.push([b.toString('latin1',p+4,p+8),b.subarray(p+8,p+8+n)]);p+=12+n}return l};
 const ch=(t,d)=>{const x=Buffer.concat([Buffer.from(t,'latin1'),d]),h=Buffer.alloc(4),c=Buffer.alloc(4);h.writeUInt32BE(d.length);c.writeUInt32BE(zlib.crc32(x));return Buffer.concat([h,x,c])};
 const u=(...v)=>{const b=Buffer.alloc(4*v.length);v.forEach((n,i)=>b.writeUInt32BE(n,4*i));return b};
 const fc=q=>ch('fcTL',Buffer.concat([u(q,120,80,0,0),Buffer.from([0,1,0,2,0,0])]));
 const c0=chunks(F.f0),c1=chunks(F.f1),dat=l=>Buffer.concat(l.filter(c=>c[0]==='IDAT').map(c=>c[1]));
 F['apng.png']=Buffer.concat([F.f0.subarray(0,8),ch('IHDR',c0[0][1]),ch('acTL',u(2,0)),fc(0),ch('IDAT',dat(c0)),fc(1),ch('fdAT',Buffer.concat([u(2),dat(c1)])),ch('IEND',Buffer.alloc(0))]);
 return F;};

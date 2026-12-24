// Measures perceptual fingerprint hit rate and false-match rate on 220+ generated pictures
// across resize (25%..200%), JPEG (Q50..Q95), WebP and PNG, plus hard near-misses.
// Usage: node test/measure.mjs  (needs Python 3 with Pillow)
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const fpCode = fs.readFileSync(new URL('../extension/fingerprint.js', import.meta.url), 'utf8');
const { fingerprintFromRgba, compareFingerprints, FP_MAX_DIM } = new Function(
  fpCode + '; return { fingerprintFromRgba, compareFingerprints, FP_MAX_DIM };'
)();

// Python helper generates 220 distinct pictures (including hard near-misses) + 20 reject cases,
// encodes real JPEG/WebP/PNG and resized copies via Pillow, and streams compact downscaled RGBA frames.
const PY_GEN = String.raw`
import io, json, math, random, struct, sys
from PIL import Image, ImageDraw, ImageFilter, ImageOps

MAX_DIM = int(sys.argv[1])
out = sys.stdout.buffer

def emit(meta, im):
    orig_w, orig_h = im.size
    rgba = im.convert('RGBA')
    w, h = orig_w, orig_h
    if max(w, h) > MAX_DIM:
        k = MAX_DIM / max(w, h)
        w, h = max(1, round(w * k)), max(1, round(h * k))
        rgba = rgba.resize((w, h), Image.Resampling.LANCZOS)
    meta['w'], meta['h'], meta['origW'], meta['origH'] = w, h, orig_w, orig_h
    hdr = json.dumps(meta).encode('utf-8')
    raw = rgba.tobytes()
    out.write(struct.pack('<II', len(hdr), len(raw)))
    out.write(hdr)
    out.write(raw)

def roundtrip(im, fmt, **kw):
    buf = io.BytesIO()
    save_im = im.convert('RGB') if fmt == 'JPEG' else im
    save_im.save(buf, format=fmt, **kw)
    buf.seek(0)
    return Image.open(buf).copy()

def hsv_rgb(h, s, v):
    h = h % 360
    c = v * s
    x = c * (1 - abs((h / 60) % 2 - 1))
    m = v - c
    if h < 60: r, g, b = c, x, 0
    elif h < 120: r, g, b = x, c, 0
    elif h < 180: r, g, b = 0, c, x
    elif h < 240: r, g, b = 0, x, c
    elif h < 300: r, g, b = x, 0, c
    else: r, g, b = c, 0, x
    return (int((r + m) * 255), int((g + m) * 255), int((b + m) * 255))

def draw_landscape(seed, w=320, h=220, shift_x=0, shift_y=0, hue_shift=0, sun_dx=0):
    rng = random.Random(seed)
    im = Image.new('RGB', (w, h))
    dr = ImageDraw.Draw(im)
    h0 = (rng.uniform(0, 360) + hue_shift) % 360
    h1 = (h0 + rng.uniform(20, 90)) % 360
    c0 = hsv_rgb(h0, rng.uniform(0.35, 0.75), rng.uniform(0.65, 0.98))
    c1 = hsv_rgb(h1, rng.uniform(0.35, 0.8), rng.uniform(0.45, 0.9))
    for y in range(h):
        t = y / max(1, h - 1)
        col = tuple(int(c0[i] * (1 - t) + c1[i] * t) for i in range(3))
        dr.line([(0, y), (w, y)], fill=col)
    # Sun or moon
    sx = int(w * rng.uniform(0.15, 0.85)) + shift_x + sun_dx
    sy = int(h * rng.uniform(0.15, 0.45)) + shift_y
    sr = int(min(w, h) * rng.uniform(0.06, 0.14))
    scol = hsv_rgb((h0 + 40) % 360, 0.25, 0.98)
    dr.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=scol)
    # Clouds / blobs
    for _ in range(rng.randint(3, 7)):
        cx = rng.randint(0, w) + shift_x
        cy = rng.randint(0, h // 2) + shift_y
        rx, ry = rng.randint(18, 55), rng.randint(8, 22)
        cc = hsv_rgb((h0 + rng.uniform(-20, 20)) % 360, 0.15, rng.uniform(0.85, 1.0))
        dr.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=cc)
    # Layered hills
    for layer in range(3):
        base_y = int(h * (0.48 + layer * 0.14)) + shift_y
        pts = [(-20, h + 10)]
        step = max(16, w // 10)
        for x in range(-20, w + step + 20, step):
            py = base_y + int(rng.uniform(-h * 0.16, h * 0.12))
            pts.append((x + shift_x, py))
        pts.append((w + 20, h + 10))
        hc = hsv_rgb((h1 + 120 + layer * 25) % 360, rng.uniform(0.35, 0.75), max(0.12, 0.62 - layer * 0.18))
        dr.polygon(pts, fill=hc)
    # Foreground trees/buildings/shapes
    for _ in range(rng.randint(6, 14)):
        x = rng.randint(5, w - 5) + shift_x
        bh = rng.randint(h // 10, h // 4)
        bw = rng.randint(6, 22)
        fc = hsv_rgb((h1 + rng.uniform(90, 240)) % 360, rng.uniform(0.4, 0.9), rng.uniform(0.15, 0.55))
        if rng.random() < 0.5:
            dr.polygon([(x, h - bh), (x - bw, h), (x + bw, h)], fill=fc)
        else:
            dr.rectangle([x - bw // 2, h - bh, x + bw // 2, h], fill=fc)
    return im

def draw_abstract(seed, w=280, h=240):
    rng = random.Random(seed)
    bg = hsv_rgb(rng.uniform(0, 360), rng.uniform(0.1, 0.5), rng.uniform(0.15, 0.95))
    im = Image.new('RGB', (w, h), bg)
    dr = ImageDraw.Draw(im)
    kind = seed % 3
    if kind == 0: # geometric shapes
        for _ in range(rng.randint(12, 24)):
            col = hsv_rgb(rng.uniform(0, 360), rng.uniform(0.5, 0.95), rng.uniform(0.3, 0.95))
            x0, y0 = rng.randint(-20, w - 20), rng.randint(-20, h - 20)
            x1, y1 = x0 + rng.randint(25, 110), y0 + rng.randint(25, 100)
            t = rng.randint(0, 2)
            if t == 0: dr.rectangle([x0, y0, x1, y1], fill=col)
            elif t == 1: dr.ellipse([x0, y0, x1, y1], fill=col)
            else: dr.polygon([(x0, y1), ((x0 + x1) // 2, y0), (x1, y1)], fill=col)
    elif kind == 1: # chart / bars
        bars = rng.randint(5, 10)
        bw = max(12, (w - 40) // bars)
        for i in range(bars):
            bh = rng.randint(25, h - 45)
            col = hsv_rgb(rng.uniform(0, 360), 0.75, 0.85)
            dr.rectangle([20 + i * bw + 3, h - 20 - bh, 20 + (i + 1) * bw - 3, h - 20], fill=col)
        dr.line([(16, h - 20), (w - 16, h - 20)], fill=(40, 40, 40), width=3)
    else: # stripes + circles
        step = rng.randint(14, 30)
        c1 = hsv_rgb(rng.uniform(0, 360), 0.7, 0.85)
        for x in range(-h, w + h, step * 2):
            dr.polygon([(x, 0), (x + step, 0), (x + step + h, h), (x + h, h)], fill=c1)
        for _ in range(6):
            cx, cy, r = rng.randint(30, w - 30), rng.randint(30, h - 30), rng.randint(18, 55)
            col = hsv_rgb(rng.uniform(0, 360), 0.85, 0.9)
            dr.ellipse([cx - r, cy - r, cx + r, cy + r], fill=col, outline=(20, 20, 20), width=3)
    return im

def draw_meme_text(base, top_text, bot_text):
    im = base.copy()
    dr = ImageDraw.Draw(im)
    # Draw bold blocky banner letters using Pillow's default font scaled up via temp image
    def stamp(text, y_pos):
        if not text: return
        # Render into small canvas then scale 2.5x for crisp meme-sized lettering
        tmp = Image.new('RGBA', (160, 22), (0, 0, 0, 0))
        td = ImageDraw.Draw(tmp)
        for ox in (-1, 0, 1):
            for oy in (-1, 0, 1):
                if ox or oy: td.text((4 + ox, 4 + oy), text, fill=(0, 0, 0, 255))
        td.text((4, 4), text, fill=(255, 255, 255, 255))
        big = tmp.resize((im.width - 16, 42), Image.Resampling.NEAREST)
        im.paste(big, (8, y_pos), big)
    stamp(top_text, 8)
    stamp(bot_text, im.height - 50)
    return im

def draw_ui_template(tpl_seed, content_seed, w=360, h=240):
    rng = random.Random(tpl_seed)
    im = Image.new('RGB', (w, h), (242, 244, 248))
    dr = ImageDraw.Draw(im)
    accent = hsv_rgb(rng.uniform(0, 360), 0.65, 0.55)
    # Shared browser/app header + sidebar chrome
    dr.rectangle([0, 0, w, 34], fill=accent)
    dr.ellipse([12, 11, 24, 23], fill=(240, 90, 90))
    dr.ellipse([30, 11, 42, 23], fill=(240, 195, 70))
    dr.ellipse([48, 11, 60, 23], fill=(90, 200, 110))
    dr.rectangle([80, 7, w - 20, 27], fill=(255, 255, 255))
    dr.rectangle([0, 34, 78, h], fill=(35, 40, 52))
    for i in range(5):
        dr.rectangle([12, 50 + i * 28, 66, 66 + i * 28], fill=(75, 85, 105))
    # Different content area inside the shared template
    cr = random.Random(content_seed)
    for card in range(3):
        cx = 92 + card * 86
        c_col = hsv_rgb(cr.uniform(0, 360), 0.6, 0.8)
        dr.rectangle([cx, 48, cx + 76, 130], fill=c_col)
        dr.rectangle([cx + 8, 138, cx + cr.randint(36, 72), 148], fill=(60, 65, 75))
    # Bottom widget varies strongly
    b_col = hsv_rgb(cr.uniform(0, 360), 0.7, 0.65)
    dr.rectangle([92, 162, w - 16, h - 14], fill=(255, 255, 255), outline=(210, 215, 225))
    for i in range(6):
        bh = cr.randint(10, 48)
        dr.rectangle([106 + i * 38, h - 22 - bh, 130 + i * 38, h - 22], fill=b_col)
    return im

def draw_badge_icon(tpl_idx, glyph_idx, size=192):
    im = Image.new('RGB', (size, size), (248, 248, 250))
    dr = ImageDraw.Draw(im)
    bg = hsv_rgb((tpl_idx * 36) % 360, 0.72, 0.78)
    dr.rounded_rectangle([14, 14, size - 14, size - 14], radius=34, fill=bg)
    fg = (255, 255, 255)
    c = size // 2
    g = glyph_idx % 6
    if g == 0: # play triangle
        dr.polygon([(c - 26, c - 38), (c - 26, c + 38), (c + 40, c)], fill=fg)
    elif g == 1: # pause bars
        dr.rectangle([c - 34, c - 38, c - 10, c + 38], fill=fg)
        dr.rectangle([c + 10, c - 38, c + 34, c + 38], fill=fg)
    elif g == 2: # plus cross
        dr.rectangle([c - 12, c - 42, c + 12, c + 42], fill=fg)
        dr.rectangle([c - 42, c - 12, c + 42, c + 12], fill=fg)
    elif g == 3: # ring
        dr.ellipse([c - 40, c - 40, c + 40, c + 40], outline=fg, width=16)
    elif g == 4: # arrow up
        dr.polygon([(c, c - 44), (c - 38, c + 2), (c + 38, c + 2)], fill=fg)
        dr.rectangle([c - 14, c, c + 14, c + 42], fill=fg)
    else: # diamond
        dr.polygon([(c, c - 44), (c + 44, c), (c, c + 44), (c - 44, c)], fill=fg)
    return im

def recolour(im, mode):
    if mode == 0: # grayscale
        return im.convert('L').convert('RGB')
    if mode == 1: # channel swap R<->B
        r, g, b = im.split()
        return Image.merge('RGB', (b, g, r))
    if mode == 2: # sepia tint
        r, g, b = im.split()
        return Image.merge('RGB', (
            r.point(lambda v: min(255, int(v * 1.15 + 20))),
            g.point(lambda v: min(255, int(v * 0.92 + 8))),
            b.point(lambda v: int(v * 0.62))
        ))
    if mode == 3: # hue shift (rotate channels G->R, B->G, R->B)
        r, g, b = im.split()
        return Image.merge('RGB', (g, b, r))
    # localized recolour of a quadrant
    out = im.copy()
    w, h = out.size
    box = (0, 0, w // 2, h // 2)
    r, g, b = out.crop(box).split()
    out.paste(Image.merge('RGB', (b, r, g)), box)
    return out

originals = [] # (id, group, pair_key, image)

# 60 diverse landscapes with varied aspect ratios
ratios = [(320, 240), (360, 240), (384, 216), (256, 256), (240, 320)]
for i in range(60):
    w, h = ratios[i % len(ratios)]
    originals.append((f'land_{i}', 'landscape', None, draw_landscape(1000 + i, w, h)))

# 40 diverse abstract/chart/geometric pictures
for i in range(40):
    w, h = ratios[(i + 2) % len(ratios)]
    originals.append((f'abs_{i}', 'abstract', None, draw_abstract(2000 + i, w, h)))

# 10 meme pairs (20 distinct)
captions = [
    ('ONE DOES NOT SIMPLY', 'WALK INTO MORDOR', 'WHEN TESTS PASS', 'ON THE FIRST TRY'),
    ('TOP CAPTION HERE', 'BOTTOM CAPTION', 'NEW CAPTION HERE', 'BOTTOM CAPTION'),
    ('BUY HIGH', 'SELL LOW', 'SHIP FAST', 'FIX LATER'),
    ('MONDAY MORNING', 'NEED COFFEE', 'FRIDAY EVENING', 'READY TO GO'),
    ('EXPECTATION', 'REALITY', 'BEFORE UPDATE', 'AFTER UPDATE'),
    ('HELLO WORLD', '', 'GOODBYE MOON', ''),
    ('NOT SURE IF BUG', 'OR FEATURE', 'NOT SURE IF FAST', 'OR BROKEN'),
    ('CLIENT ASKS FOR', 'ONE SMALL CHANGE', 'DESIGNER ASKS FOR', 'TOTAL REWRITE'),
    ('WORKS ON MY', 'LOCAL MACHINE', 'FAILS ON THE', 'MAIN SERVER'),
    ('SAVE AS WEBP', 'NO THANK YOU', 'SAVE AS PNG', 'YES PLEASE')
]
for i, (t1, b1, t2, b2) in enumerate(captions):
    base = draw_landscape(3000 + i, 360, 260)
    originals.append((f'meme_{i}_a', 'meme', f'meme_{i}', draw_meme_text(base, t1, b1)))
    originals.append((f'meme_{i}_b', 'meme', f'meme_{i}', draw_meme_text(base, t2, b2)))

# 10 UI template screenshot pairs (20 distinct)
for i in range(10):
    originals.append((f'ui_{i}_a', 'screenshot', f'ui_{i}', draw_ui_template(4000 + i, 4100 + i * 2)))
    originals.append((f'ui_{i}_b', 'screenshot', f'ui_{i}', draw_ui_template(4000 + i, 4100 + i * 2 + 1)))

# 10 icon template pairs (20 distinct)
for i in range(10):
    originals.append((f'icon_{i}_a', 'icon', f'icon_{i}', draw_badge_icon(i, i * 2)))
    originals.append((f'icon_{i}_b', 'icon', f'icon_{i}', draw_badge_icon(i, i * 2 + 1)))

# 10 same-scene burst shot pairs (20 distinct)
for i in range(10):
    originals.append((f'scene_{i}_a', 'scene', f'scene_{i}', draw_landscape(6000 + i, 360, 240, shift_x=0, shift_y=0, sun_dx=0)))
    originals.append((f'scene_{i}_b', 'scene', f'scene_{i}', draw_landscape(6000 + i, 360, 240, shift_x=22 if i % 2 == 0 else -18, shift_y=12 if i % 3 == 0 else -10, sun_dx=28)))

# 10 mirrored pairs (20 distinct)
for i in range(10):
    base = draw_landscape(7000 + i, 320, 240) if i < 6 else draw_abstract(7000 + i, 280, 240)
    flipped = ImageOps.mirror(base) if i < 7 else ImageOps.flip(base)
    originals.append((f'mirror_{i}_a', 'mirror', f'mirror_{i}', base))
    originals.append((f'mirror_{i}_b', 'mirror', f'mirror_{i}', flipped))

# 10 recoloured pairs (20 distinct)
for i in range(10):
    base = draw_landscape(8000 + i, 320, 240) if i < 6 else draw_abstract(8000 + i, 280, 240)
    originals.append((f'recol_{i}_a', 'recolour', f'recol_{i}', base))
    originals.append((f'recol_{i}_b', 'recolour', f'recol_{i}', recolour(base, i % 5)))

# Emit originals and real transformed variants
for oid, group, pair, im in originals:
    w, h = im.size
    emit({'kind': 'orig', 'id': oid, 'group': group, 'pair': pair}, im)
    variants = [
        ('resize_25', im.resize((max(1, round(w * 0.25)), max(1, round(h * 0.25))), Image.Resampling.LANCZOS)),
        ('resize_50', im.resize((max(1, round(w * 0.5)), max(1, round(h * 0.5))), Image.Resampling.LANCZOS)),
        ('resize_150', im.resize((round(w * 1.5), round(h * 1.5)), Image.Resampling.BICUBIC)),
        ('resize_200', im.resize((w * 2, h * 2), Image.Resampling.BICUBIC)),
        ('jpg_50', roundtrip(im, 'JPEG', quality=50)),
        ('jpg_75', roundtrip(im, 'JPEG', quality=75)),
        ('jpg_95', roundtrip(im, 'JPEG', quality=95)),
        ('webp_80', roundtrip(im, 'WEBP', quality=80)),
        ('webp_lossless', roundtrip(im, 'WEBP', lossless=True)),
        ('png', roundtrip(im, 'PNG')),
        ('resize50_jpg50', roundtrip(im.resize((max(1, round(w * 0.5)), max(1, round(h * 0.5))), Image.Resampling.LANCZOS), 'JPEG', quality=50)),
    ]
    for vname, vim in variants:
        emit({'kind': 'var', 'id': oid, 'variant': vname, 'group': group, 'pair': pair}, vim)

# 20 images that MUST produce null (flat, near-blank, smooth gradient, transparent, tiny)
rejects = [
    ('flat_white', Image.new('RGB', (300, 200), (255, 255, 255))),
    ('flat_black', Image.new('RGB', (300, 200), (0, 0, 0))),
    ('flat_blue', Image.new('RGB', (300, 200), (40, 110, 210))),
    ('flat_noise', Image.effect_noise((300, 200), 2).convert('RGB')),
    ('near_blank_dot', (lambda im: (ImageDraw.Draw(im).rectangle([148, 98, 152, 102], fill=(0, 0, 0)), im)[1])(Image.new('RGB', (300, 200), (250, 250, 250)))),
    ('near_blank_border', (lambda im: (ImageDraw.Draw(im).rectangle([0, 0, 299, 199], outline=(180, 180, 180), width=2), im)[1])(Image.new('RGB', (300, 200), (255, 255, 255)))),
    ('near_blank_dark', (lambda im: (ImageDraw.Draw(im).ellipse([140, 90, 156, 106], fill=(40, 40, 40)), im)[1])(Image.new('RGB', (300, 200), (12, 12, 12)))),
    ('clear_alpha', Image.new('RGBA', (300, 200), (0, 0, 0, 0))),
    ('mostly_clear', (lambda im: (ImageDraw.Draw(im).rectangle([10, 10, 25, 25], fill=(255, 0, 0, 255)), im)[1])(Image.new('RGBA', (300, 200), (0, 0, 0, 0)))),
    ('tiny_16', draw_landscape(9001, 16, 16)),
    ('tiny_24', draw_landscape(9002, 24, 24)),
    ('tiny_30', draw_landscape(9003, 30, 30)),
    ('tiny_31x80', draw_landscape(9004, 31, 80)),
    ('tiny_80x31', draw_landscape(9005, 80, 31)),
    ('tiny_38x38', draw_landscape(9006, 38, 38)),
    ('tiny_39x39', draw_landscape(9007, 39, 39)),
]
# 4 smooth linear gradients
for i, (c0, c1) in enumerate([((96, 104, 120), (152, 160, 176)), ((20, 20, 20), (180, 180, 180)), ((200, 205, 210), (245, 248, 250)), ((60, 60, 65), (120, 120, 125))]):
    g = Image.new('RGB', (300, 200))
    dg = ImageDraw.Draw(g)
    for y in range(200):
        t = y / 199
        dg.line([(0, y), (300, y)], fill=tuple(int(c0[k] * (1 - t) + c1[k] * t) for k in range(3)))
    rejects.append((f'smooth_grad_{i}', g))

for rid, rim in rejects:
    emit({'kind': 'reject', 'id': rid}, rim)
`;

const t0 = Date.now();
const py = spawnSync('python', ['-c', PY_GEN, String(FP_MAX_DIM)], { maxBuffer: 512 * 1024 * 1024 });
if (py.status !== 0) {
  console.error(py.stderr.toString('utf8'));
  process.exit(1);
}
const genMs = Date.now() - t0;

const buf = py.stdout;
const origs = new Map();
const vars = [];
const rejects = [];
let off = 0;
while (off < buf.length) {
  const hdrLen = buf.readUInt32LE(off);
  const rawLen = buf.readUInt32LE(off + 4);
  off += 8;
  const meta = JSON.parse(buf.subarray(off, off + hdrLen).toString('utf8'));
  off += hdrLen;
  const rgba = new Uint8Array(buf.buffer, buf.byteOffset + off, rawLen);
  off += rawLen;
  const fp = fingerprintFromRgba(rgba, meta.w, meta.h, meta.origW, meta.origH);
  if (meta.kind === 'orig') origs.set(meta.id, { ...meta, fp });
  else if (meta.kind === 'var') vars.push({ ...meta, fp });
  else if (meta.kind === 'reject') rejects.push({ ...meta, fp });
}

// 1. Check originals produced fingerprints
const origList = [...origs.values()];
const origMissing = origList.filter(o => !o.fp);

// 2. Check true positives across variants
const byVar = new Map();
let tpHits = 0, tpTotal = 0;
const misses = [];
for (const v of vars) {
  const o = origs.get(v.id);
  const stat = byVar.get(v.variant) || { hits: 0, total: 0 };
  stat.total++;
  tpTotal++;
  const res = o.fp && v.fp ? compareFingerprints(o.fp, v.fp) : { match: false, noFp: !o.fp || !v.fp };
  if (res.match) { stat.hits++; tpHits++; }
  else misses.push({ id: v.id, variant: v.variant, group: v.group, res });
  byVar.set(v.variant, stat);
}

// 3. Check ALL pairwise false matches among distinct originals (220 * 219 / 2 = 24,090 pairs)
let fpPairs = 0, totalNegPairs = 0;
const falseMatches = [];
const hardNearMiss = [];
for (let i = 0; i < origList.length; i++) {
  for (let j = i + 1; j < origList.length; j++) {
    const a = origList[i], b = origList[j];
    totalNegPairs++;
    const res = a.fp && b.fp ? compareFingerprints(a.fp, b.fp) : { match: false };
    if (res.match) {
      fpPairs++;
      falseMatches.push({ a: a.id, b: b.id, group: a.group, samePair: a.pair && a.pair === b.pair, res });
    }
    if (a.pair && a.pair === b.pair) hardNearMiss.push({ pair: a.pair, group: a.group, res });
  }
}

// Also check variants of member A against original of member B for every hard near-miss pair!
let hardVarNegTotal = 0, hardVarFalse = 0;
for (const v of vars) {
  if (!v.pair) continue;
  const sibling = origList.find(o => o.pair === v.pair && o.id !== v.id);
  hardVarNegTotal++;
  const res = sibling.fp && v.fp ? compareFingerprints(sibling.fp, v.fp) : { match: false };
  if (res.match) {
    hardVarFalse++;
    falseMatches.push({ a: `${v.id}[${v.variant}]`, b: sibling.id, group: v.group, samePair: true, res });
  }
}

// 4. Reject cases (flat, near-blank, tiny, smooth gradient)
const badRejects = rejects.filter(r => r.fp !== null);

const totalMs = Date.now() - t0;
console.log(`Distinct pictures: ${origList.length} (fingerprinted: ${origList.length - origMissing.length}, skipped: ${origMissing.length})`);
if (origMissing.length) console.log('  Skipped originals:', origMissing.map(o => o.id));
console.log(`True-positive hit rate: ${tpHits}/${tpTotal} (${(100 * tpHits / tpTotal).toFixed(2)}%)`);
for (const [k, s] of byVar) {
  console.log(`  ${k.padEnd(16)} ${String(s.hits).padStart(3)}/${s.total} (${(100 * s.hits / s.total).toFixed(1)}%)`);
}
if (misses.length) {
  console.log(`Sample misses (${misses.length} total):`);
  for (const m of misses.slice(0, 12)) console.log(' ', m.id, m.variant, JSON.stringify(m.res));
}
console.log(`False matches (all distinct pairs): ${fpPairs}/${totalNegPairs}`);
console.log(`False matches (hard near-miss variants vs sibling): ${hardVarFalse}/${hardVarNegTotal}`);
if (falseMatches.length) {
  console.log('False match details:');
  for (const f of falseMatches.slice(0, 15)) console.log(' ', f.a, 'vs', f.b, JSON.stringify(f.res));
}
// Show closest hard near-miss per category to confirm safety margin.
const byGroup = new Map();
for (const h of hardNearMiss) {
  const score = h.res.yTop6 ?? (100 + (h.res.pDist ?? 64) + (h.res.dDist ?? 64));
  const prev = byGroup.get(h.group);
  if (!prev || score < prev.score) byGroup.set(h.group, { ...h, score });
}
console.log('Closest hard near-miss per category:');
for (const [g, h] of byGroup) console.log(`  ${g.padEnd(12)} ${h.pair.padEnd(10)} ${JSON.stringify(h.res)}`);
console.log(`No-claim cases (flat/near-blank/tiny/gradient): ${rejects.length - badRejects.length}/${rejects.length} rejected`);
if (badRejects.length) console.log('  Unexpectedly fingerprinted:', badRejects.map(r => r.id));
console.log(`Elapsed: ${(totalMs / 1000).toFixed(2)}s (generation+decode ${(genMs / 1000).toFixed(2)}s, JS fingerprint+compare ${((totalMs - genMs) / 1000).toFixed(2)}s)`);
if (fpPairs > 0 || hardVarFalse > 0 || badRejects.length > 0) process.exit(1);

// Perceptual fingerprint and saved-picture memory helpers. Pure JS, no dependencies.
const FP_MAX_DIM = 256;
const FP_MAX_STORED = 500;
const FP_MIN_SIDE = 32;
const FP_MIN_AREA = 1600;
const FP_Y_GRID = 24;
const FP_Y_LEN = FP_Y_GRID * FP_Y_GRID;
const FP_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const FP_B64_INV = new Int8Array(128).fill(-1);
for (let i = 0; i < 64; i++) FP_B64_INV[FP_B64.charCodeAt(i)] = i;

// Precomputed 1D DCT-II cosine table for N = 32, low frequencies k = 0..8.
const FP_DCT_N = 32, FP_DCT_K = 9;
const FP_COS = Array.from({ length: FP_DCT_K }, (_, k) => {
  const row = new Float64Array(FP_DCT_N);
  const scale = k === 0 ? Math.sqrt(1 / FP_DCT_N) : Math.sqrt(2 / FP_DCT_N);
  for (let n = 0; n < FP_DCT_N; n++) row[n] = scale * Math.cos(((2 * n + 1) * k * Math.PI) / (2 * FP_DCT_N));
  return row;
});

// Exact area-average resampling from sw x sh to dw x dh.
function fpAreaResize(src, sw, sh, dw, dh) {
  const out = new Float64Array(dw * dh);
  const sx = sw / dw, sy = sh / dh;
  for (let dy = 0; dy < dh; dy++) {
    const y0 = dy * sy, y1 = (dy + 1) * sy;
    const iy0 = Math.floor(y0), iy1 = Math.min(sh - 1, Math.floor(y1 - 1e-9));
    for (let dx = 0; dx < dw; dx++) {
      const x0 = dx * sx, x1 = (dx + 1) * sx;
      const ix0 = Math.floor(x0), ix1 = Math.min(sw - 1, Math.floor(x1 - 1e-9));
      let sum = 0, area = 0;
      for (let iy = iy0; iy <= iy1; iy++) {
        const wy = Math.min(iy + 1, y1) - Math.max(iy, y0);
        const row = iy * sw;
        for (let ix = ix0; ix <= ix1; ix++) {
          const w = (Math.min(ix + 1, x1) - Math.max(ix, x0)) * wy;
          sum += src[row + ix] * w;
          area += w;
        }
      }
      out[dy * dw + dx] = area > 0 ? sum / area : 0;
    }
  }
  return out;
}

function fpBitsToHex(bits) {
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    const nib = (bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3];
    hex += nib.toString(16);
  }
  return hex;
}

function fpEncode6(arr) {
  let out = '';
  for (let i = 0; i < arr.length; i++) {
    const q = Math.max(0, Math.min(63, Math.round((arr[i] * 63) / 255)));
    out += FP_B64[q];
  }
  return out;
}

function fpDecode6(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[i] = code < 128 && FP_B64_INV[code] >= 0 ? FP_B64_INV[code] : 0;
  }
  return out;
}

const FP_POP = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
function fpHammingHex(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    const x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    d += FP_POP[x];
  }
  return d;
}

// Computes a compact perceptual fingerprint from RGBA pixels, or null if tiny, transparent, flat or near-blank.
function fingerprintFromRgba(rgba, w, h, origW = w, origH = h) {
  if (!rgba || w < 16 || h < 16 || origW < FP_MIN_SIDE || origH < FP_MIN_SIDE || origW * origH < FP_MIN_AREA) return null;
  if (rgba.length < w * h * 4) return null;

  const n = w * h;
  const Y = new Float64Array(n), Cb = new Float64Array(n), Cr = new Float64Array(n);
  let opaque = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const alpha = rgba[p + 3];
    if (alpha >= 16) opaque++;
    const a = alpha / 255, inv = 255 * (1 - a);
    const r = rgba[p] * a + inv, g = rgba[p + 1] * a + inv, b = rgba[p + 2] * a + inv;
    Y[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    Cb[i] = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    Cr[i] = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  }
  if (opaque < n * 0.05) return null;

  const y32 = fpAreaResize(Y, w, h, 32, 32);
  const cb32 = fpAreaResize(Cb, w, h, 32, 32);
  const cr32 = fpAreaResize(Cr, w, h, 32, 32);

  // Flat / near-blank check on 32x32.
  let my = 0, mcb = 0, mcr = 0;
  for (let i = 0; i < 1024; i++) { my += y32[i]; mcb += cb32[i]; mcr += cr32[i]; }
  my /= 1024; mcb /= 1024; mcr /= 1024;
  let vy = 0, vcb = 0, vcr = 0, active = 0;
  for (let i = 0; i < 1024; i++) {
    const dy = y32[i] - my, dcb = cb32[i] - mcb, dcr = cr32[i] - mcr;
    vy += dy * dy; vcb += dcb * dcb; vcr += dcr * dcr;
    if (Math.abs(dy) + Math.abs(dcb) + Math.abs(dcr) > 15) active++;
  }
  const stdY = Math.sqrt(vy / 1024), stdC = Math.max(Math.sqrt(vcb / 1024), Math.sqrt(vcr / 1024));
  if ((stdY < 10 && stdC < 10) || active < 42) return null;

  // Reject pure smooth gradients: a linear ramp has zero 2D curvature (second derivative).
  let lapSum = 0;
  for (let y = 1; y < 31; y++) {
    const row = y * 32;
    for (let x = 1; x < 31; x++) {
      const k = row + x;
      const ly = Math.abs(y32[k - 1] - 2 * y32[k] + y32[k + 1]) + Math.abs(y32[k - 32] - 2 * y32[k] + y32[k + 32]);
      const lcb = Math.abs(cb32[k - 1] - 2 * cb32[k] + cb32[k + 1]) + Math.abs(cb32[k - 32] - 2 * cb32[k] + cb32[k + 32]);
      const lcr = Math.abs(cr32[k - 1] - 2 * cr32[k] + cr32[k + 1]) + Math.abs(cr32[k - 32] - 2 * cr32[k] + cr32[k + 32]);
      lapSum += ly + lcb + lcr;
    }
  }
  if (lapSum / 900 < 2.0) return null;

  // 2D DCT-II of 32x32 luminance for 64-bit pHash.
  const tmp = new Float64Array(FP_DCT_N * FP_DCT_K);
  for (let y = 0; y < FP_DCT_N; y++) {
    const row = y * FP_DCT_N;
    for (let u = 0; u < FP_DCT_K; u++) {
      const cu = FP_COS[u];
      let sum = 0;
      for (let x = 0; x < FP_DCT_N; x++) sum += y32[row + x] * cu[x];
      tmp[y * FP_DCT_K + u] = sum;
    }
  }
  const dct = new Float64Array(FP_DCT_K * FP_DCT_K);
  for (let v = 0; v < FP_DCT_K; v++) {
    const cv = FP_COS[v];
    for (let u = 0; u < FP_DCT_K; u++) {
      let sum = 0;
      for (let y = 0; y < FP_DCT_N; y++) sum += tmp[y * FP_DCT_K + u] * cv[y];
      dct[v * FP_DCT_K + u] = sum;
    }
  }

  // 64-bit pHash: 63 AC coefficients in 0..7 x 0..7 plus (0,8).
  const ac = new Float64Array(64);
  let idx = 0;
  for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) if (u || v) ac[idx++] = dct[v * FP_DCT_K + u];
  ac[63] = dct[8 * FP_DCT_K];
  const sorted = Float64Array.from(ac).sort();
  const med = (sorted[31] + sorted[32]) / 2;
  const pBits = new Uint8Array(64);
  for (let i = 0; i < 64; i++) pBits[i] = ac[i] > med ? 1 : 0;

  // 64-bit horizontal dHash on 9x8 area-averaged luminance.
  const y9x8 = fpAreaResize(Y, w, h, 9, 8);
  const dBits = new Uint8Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) dBits[y * 8 + x] = y9x8[y * 9 + x] < y9x8[y * 9 + x + 1] ? 1 : 0;

  // 24x24 spatial luminance + 8x8 spatial chroma signatures.
  const yGrid = fpAreaResize(Y, w, h, FP_Y_GRID, FP_Y_GRID);
  const cb8 = fpAreaResize(Cb, w, h, 8, 8);
  const cr8 = fpAreaResize(Cr, w, h, 8, 8);
  const c8 = new Float64Array(128);
  c8.set(cb8, 0);
  c8.set(cr8, 64);

  return {
    r: Math.round((origW / origH) * 1000),
    d: fpBitsToHex(dBits),
    p: fpBitsToHex(pBits),
    y: fpEncode6(yGrid),
    c: fpEncode6(c8)
  };
}

function compareFingerprints(a, b) {
  if (!a || !b || !a.r || !b.r || a.y?.length !== FP_Y_LEN || b.y?.length !== FP_Y_LEN || a.c?.length !== 128 || b.c?.length !== 128)
    return { match: false };
  if (a.r === b.r && a.d === b.d && a.p === b.p && a.y === b.y && a.c === b.c)
    return { exact: true, ratioOk: true, dDist: 0, pDist: 0, yMean: 0, yTop6: 0, yPatch: 0, yCorr: 1, cMean: 0, cTop4: 0, match: true };

  const ratio = a.r / b.r;
  if (ratio < 0.96 || ratio > 1.04) return { ratioOk: false, match: false };

  const dDist = fpHammingHex(a.d, b.d);
  const pDist = fpHammingHex(a.p, b.p);
  if (dDist > 16 || pDist > 8) return { ratioOk: true, dDist, pDist, match: false };

  const ya = fpDecode6(a.y), yb = fpDecode6(b.y);
  let ma = 0, mb = 0;
  for (let i = 0; i < FP_Y_LEN; i++) { ma += ya[i]; mb += yb[i]; }
  ma /= FP_Y_LEN; mb /= FP_Y_LEN;

  let ab = 0, aa = 0, bb = 0, ySum = 0;
  const yDiff = new Uint8Array(FP_Y_LEN);
  for (let i = 0; i < FP_Y_LEN; i++) {
    const da = ya[i] - ma, db = yb[i] - mb;
    ab += da * db; aa += da * da; bb += db * db;
    const diff = Math.abs(ya[i] - yb[i]);
    yDiff[i] = diff;
    ySum += diff;
  }
  const yCorr = ab / (Math.sqrt(aa * bb) || 1);
  const yMean = ySum / FP_Y_LEN;

  // Top-6 worst single-cell luminance diffs (~top 1% of 24x24) + worst 2x2 patch mean diff.
  const top = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < FP_Y_LEN; i++) {
    const v = yDiff[i];
    if (v > top[5]) {
      let j = 5;
      while (j > 0 && v > top[j - 1]) { top[j] = top[j - 1]; j--; }
      top[j] = v;
    }
  }
  const yTop6 = (top[0] + top[1] + top[2] + top[3] + top[4] + top[5]) / 6;

  let yPatch = 0;
  for (let r = 0; r < FP_Y_GRID - 1; r++) for (let col = 0; col < FP_Y_GRID - 1; col++) {
    const k = r * FP_Y_GRID + col;
    const m = (yDiff[k] + yDiff[k + 1] + yDiff[k + FP_Y_GRID] + yDiff[k + FP_Y_GRID + 1]) / 4;
    if (m > yPatch) yPatch = m;
  }

  // 8x8 spatial chroma check (Cb and Cr).
  const ca = fpDecode6(a.c), cb = fpDecode6(b.c);
  let cSum = 0, c0 = 0, c1 = 0, c2 = 0, c3 = 0;
  for (let i = 0; i < 64; i++) {
    const dc = Math.hypot(ca[i] - cb[i], ca[64 + i] - cb[64 + i]);
    cSum += dc;
    if (dc > c0) { c3 = c2; c2 = c1; c1 = c0; c0 = dc; }
    else if (dc > c1) { c3 = c2; c2 = c1; c1 = dc; }
    else if (dc > c2) { c3 = c2; c2 = dc; }
    else if (dc > c3) { c3 = dc; }
  }
  const cMean = cSum / 64;
  const cTop4 = (c0 + c1 + c2 + c3) / 4;

  const match = yCorr >= 0.99 && yMean <= 1.0 && yTop6 <= 3.4 && yPatch <= 3.0 && cMean <= 1.4 && cTop4 <= 3.5;
  return { ratioOk: true, dDist, pDist, yMean, yTop6, yPatch, yCorr, cMean, cTop4, match };
}

function isSameFingerprint(a, b) {
  return compareFingerprints(a, b).match;
}

function formatSavedDate(ms) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms));
}

function formatDuplicateNotice(entry) {
  // Looks are compared, so this can be wrong. Without the browser's record nobody knows if the file is still there.
  const found = `${entry.there ? 'Looks like you already have this one, saved' : 'Looks like one you saved'} on ${formatSavedDate(entry.at)}`;
  return entry.name ? `${found} as ${entry.name}` : found;
}

function addSavedPicture(entries, entry, max = FP_MAX_STORED) {
  const list = Array.isArray(entries) ? entries.slice() : [];
  list.push(entry);
  if (list.length > max) list.splice(0, list.length - max);
  return list;
}

function removeSavedPictureById(entries, id) {
  if (!Array.isArray(entries)) return [];
  return entries.filter(e => e && e.id !== id);
}

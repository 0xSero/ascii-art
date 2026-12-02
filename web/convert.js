// Browser port of scripts/photo_dots.py, scripts/rotate_map.py and the stipple() step of scripts/build_scene.py.
// Pure functions on typed arrays, so `node web/test.mjs` can check them. `s` is the work scale: the Python runs at
// full lattice size (s = 1); the page shrinks big grids and scales every radius by s to stay interactive.
export const LATTICE = { px: 19.313291260253727, py: 36.43716357244863, dim_dy: 7, r_big: 6.5, r_dim: 2.85 };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// Gaussian blur: a real kernel when small, three box passes when large. Edges clamp.
export function blur(src, w, h, sigma) {
  if (sigma < 0.3) return Float32Array.from(src);
  if (sigma < 5) {
    const R = Math.ceil(sigma * 3), k = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * sigma * sigma)));
    const sum = k.reduce((a, b) => a + b); k.forEach((v, i) => { k[i] = v / sum; });
    const pass = (a, n, m, step, jump) => {
      const out = new Float32Array(a.length), line = new Float32Array(n + 2 * R), K = Float32Array.from(k), L = K.length;
      for (let j = 0; j < m; j++) {
        const o = j * jump;
        for (let i = 0; i < n + 2 * R; i++) line[i] = a[o + clamp(i - R, 0, n - 1) * step];
        for (let i = 0; i < n; i++) { let v = 0; for (let q = 0; q < L; q++) v += K[q] * line[i + q]; out[o + i * step] = v; }
      }
      return out;
    };
    return pass(pass(src, w, h, 1, w), h, w, w, 1);
  }
  const r = Math.max(1, Math.round(Math.sqrt(4 * sigma * sigma + 1) / 2 - 0.5));   // 3 boxes of width 2r+1 ~ this sigma
  const box = (a, n, m, step, jump) => {
    const out = new Float32Array(a.length), inv = 1 / (2 * r + 1);
    for (let j = 0; j < m; j++) {
      const o = j * jump, last = n - 1; let v = 0;
      for (let q = -r; q <= r; q++) v += a[o + clamp(q, 0, last) * step];
      for (let i = 0; i < n; i++) { out[o + i * step] = v * inv; v += a[o + Math.min(last, i + r + 1) * step] - a[o + Math.max(0, i - r) * step]; }
    }
    return out;
  };
  let a = src;
  for (let k = 0; k < 3; k++) a = box(box(a, w, h, 1, w), h, w, w, 1);
  return a;
}

// value below which `pct`% of the masked values fall (histogram, 1/2048 precision over [-1, 3))
export function percentile(a, mask, pct) {
  const N = 8192, hist = new Uint32Array(N); let n = 0;
  for (let i = 0; i < a.length; i++) if (mask[i]) { hist[clamp(Math.floor((a[i] + 1) * 2048), 0, N - 1)]++; n++; }
  let left = n * clamp(pct / 100);
  for (let b = 0; b < N; b++) { if (hist[b] && left <= hist[b]) return (b + left / hist[b]) / 2048 - 1; left -= hist[b]; }
  return 3;
}

// Background mask (1 = background): fit a smooth quadratic backdrop to the border pixels, drop outliers (a subject
// touching the edge) and refit, then flood in from the border while a pixel stays within tol (0-255) of that backdrop.
export function floodBackground(rgba, w, h, tol) {
  const basis = (x, y) => { const u = x / w * 2 - 1, v = y / h * 2 - 1; return [1, u, v, u * u, v * v, u * v]; };
  const edge = [], m = Math.max(1, Math.round(Math.min(w, h) * 0.04)), st0 = Math.max(1, Math.round((w + h) / 600));
  for (let y = 0; y < h; y += st0) for (let x = 0; x < w; x += st0) if (x < m || y < m || x >= w - m || y >= h - m) edge.push([basis(x, y), (y * w + x) * 4]);
  const fit = (pts) => [0, 1, 2].map((c) => {                         // least squares, one channel at a time
    const A = Array.from({ length: 6 }, () => new Float64Array(7));
    for (const [b, i] of pts) for (let r = 0; r < 6; r++) { for (let q = 0; q < 6; q++) A[r][q] += b[r] * b[q]; A[r][6] += b[r] * rgba[i + c]; }
    for (let r = 0; r < 6; r++) A[r][r] += 1e-3 * pts.length + 1e-9;  // ridge: keeps odd borders from extrapolating wildly
    for (let r = 0; r < 6; r++) for (let q = r + 1; q < 6; q++) { const k = A[q][r] / A[r][r]; for (let z = r; z < 7; z++) A[q][z] -= k * A[r][z]; }
    const z = new Float64Array(6); for (let r = 5; r >= 0; r--) { let v = A[r][6]; for (let q = r + 1; q < 6; q++) v -= A[r][q] * z[q]; z[r] = v / A[r][r]; }
    return z;
  });
  const off = (C, b, i) => { let d = 0; for (let c = 0; c < 3; c++) { const z = C[c]; d = Math.max(d, Math.abs(z[0] * b[0] + z[1] * b[1] + z[2] * b[2] + z[3] * b[3] + z[4] * b[4] + z[5] * b[5] - rgba[i + c])); } return d; };
  let C = fit(edge);
  for (let k = 0; k < 2; k++) { const r = edge.map(([b, i]) => off(C, b, i)), lim = Math.max(6, [...r].sort((a, b) => a - b)[r.length >> 1] * 2.5); C = fit(edge.filter((_, i) => r[i] <= lim)); }
  const bg = new Uint8Array(w * h), st = new Int32Array(w * h); let n = 0;
  const push = (i) => { if (!bg[i] && off(C, basis(i % w, (i / w) | 0), i * 4) <= tol) { bg[i] = 1; st[n++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (n) { const i = st[--n], x = i % w; if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < w * (h - 1)) push(i + w); }
  return bg;
}

// RGB 0-1 after brightness / contrast / gamma / saturation; alpha composites onto black.
export function adjust(rgba, o = {}) {
  const n = rgba.length / 4, rgb = new Float32Array(n * 3), lut = new Float32Array(256);
  for (let v = 0; v < 256; v++) lut[v] = clamp(((v / 255) ** (1 / (o.gamma || 1)) - 0.5) * (o.contrast ?? 1) + 0.5 + (o.bri || 0));
  const sat = o.sat ?? 1;
  for (let i = 0; i < n; i++) {
    const al = rgba[i * 4 + 3] / 255; let r = lut[rgba[i * 4]] * al, g = lut[rgba[i * 4 + 1]] * al, b = lut[rgba[i * 4 + 2]] * al;
    if (sat !== 1) { const l = 0.299 * r + 0.587 * g + 0.114 * b; r = clamp(l + (r - l) * sat); g = clamp(l + (g - l) * sat); b = clamp(l + (b - l) * sat); }
    rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
  }
  return rgb;
}

// Subject tone: plain luminance, or (iso) luminance inside a tone window, minus the flooded background.
export function tone(rgba, rgb, w, h, o = {}) {
  const a = new Float32Array(w * h), bg = o.bgTol > 0 ? floodBackground(rgba, w, h, o.bgTol) : null;
  for (let i = 0; i < a.length; i++) {
    if (bg?.[i]) continue;
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    if (!o.iso) { const l = 0.299 * r + 0.587 * g + 0.114 * b; a[i] = o.invert ? (rgba[i * 4 + 3] / 255) * (1 - l) : l; continue; }
    const l = o.invert ? 1 - (r + g + b) / 3 : (r + g + b) / 3;
    let m = clamp((l - o.isoLo) / Math.max(0.01, o.isoHi - o.isoLo));
    if (o.notBlue) m *= clamp(1 - (b - r - 0.06) / 0.12);
    a[i] = m * l;
  }
  return a;
}

// Stretch the subject's own tones to the full range, in place. With a mask (cut-out or removed backdrop) it also lifts a
// dark subject so its median lands mid-scale; without one the backdrop would be lifted too, so it only stretches.
export function autoLevels(a, masked) {
  const on = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) on[i] = a[i] > 0.004;
  const lo = percentile(a, on, 1), hi = percentile(a, on, 99); if (!(hi - lo > 0.04)) return a;
  const med = clamp((percentile(a, on, 50) - lo) / (hi - lo), 0.05, 0.95), g = masked ? clamp(Math.log(0.45) / Math.log(med), 0.45, 1.5) : 1;
  for (let i = 0; i < a.length; i++) if (on[i]) a[i] = 0.06 + 0.94 * clamp((a[i] - lo) / (hi - lo)) ** g;
  return a;
}

// Photo -> dot map rows plus the mean colour of every cell. '.' dim, '1'-'8' the tones between, '#' bright, '@' highlight.
// rgba is the image already resized to w x h, which spans rows x py lattice pixels times s.
export function photoToMap(rgba, w, h, rows, cols, s, o = {}) {
  const P = (o.px || LATTICE.px) * s, Q = (o.py || LATTICE.py) * s;
  const rgb = adjust(rgba, o), t = tone(rgba, rgb, w, h, o);
  if (o.levels) { let holes = 0; for (let i = 0; i < t.length; i += 7) holes += rgba[i * 4 + 3] < 128; autoLevels(t, o.bgTol > 0 || holes * 7 > t.length * 0.02); }
  const a = blur(t, w, h, (o.blur ?? 4) * s);
  const fg = new Uint8Array(a.length), cut = o.cut ?? 0.12, mix = o.mix ?? 0.7, wide = blur(a, w, h, 60 * s);
  const fine = o.detail > 0 ? blur(a, w, h, 14 * s) : null;           // detail: sharpen features (eyes, lips) a few cells across
  for (let i = 0; i < a.length; i++) { fg[i] = a[i] > cut; a[i] = fg[i] ? a[i] - mix * wide[i] + mix / 2 + (fine ? o.detail * (a[i] - fine[i]) : 0) : 0; }   // local contrast
  const top = o.top ?? 58, hi = percentile(a, fg, 100 - top), mid = percentile(a, fg, 100 - Math.max(top, o.mid ?? 86));
  const lit = o.hi > 0 ? percentile(a, fg, 100 - Math.min(top, o.hi)) : Infinity, between = Math.max(0, Math.round(o.tones ?? 2) - 2);
  const mark = (v) => { if (v > lit) return '@'; if (v > hi) return '#'; if (!(v > mid)) return ' '; const k = Math.floor((v - mid) / Math.max(1e-6, hi - mid) * (between + 1)); return k < 1 ? '.' : String(clamp(Math.round(k / (between + 1) * 9), 1, 8)); };
  const wx = Math.max(0, Math.round(7 * s)), wy = Math.max(0, Math.round(12 * s)), map = [], colors = new Float32Array(rows * cols * 3);
  for (let j = 0; j < rows; j++) {
    const y = Math.floor((j + 0.5) * Q), y0 = Math.max(0, y - wy), y1 = Math.min(h - 1, y + wy); let line = '';
    for (let i = 0; i < cols; i++) {
      const x = Math.floor((i + 0.5) * P), x0 = Math.max(0, x - wx), x1 = Math.min(w - 1, x + wx);
      let v = 0, n = 0, r = 0, g = 0, b = 0;
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) { const k = yy * w + xx; v += a[k]; r += rgb[k * 3]; g += rgb[k * 3 + 1]; b += rgb[k * 3 + 2]; n++; }
      v = n ? v / n : 0; const c = (j * cols + i) * 3; if (n) { colors[c] = r / n; colors[c + 1] = g / n; colors[c + 2] = b / n; }
      line += v <= 0 ? ' ' : mark(v);
    }
    map.push(line);
  }
  return { map, cols, colors };
}

// Any pasted text -> a clean map. Our own maps keep their marks; other ASCII art is read by how heavy each character prints.
const DENSE = '$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,"^`\'.';
export function textToMap(text) {
  const own = /^[ .#@1-8\s]*$/.test(text);
  const char = (c) => {
    if (/\s/.test(c)) return ' '; if (own) return c; if (c === '@') return '@';
    const q = '.:-=+*#%@'.indexOf(c), k = DENSE.indexOf(c), v = q >= 0 ? (q + 1) / 9 : k >= 0 ? 1 - k / (DENSE.length - 1) : ({ '█': 1, '▓': 0.75, '▒': 0.5, '░': 0.25, '·': 0.1 })[c] ?? 0.8;
    return v > 0.75 ? '#' : v < 0.25 ? '.' : String(clamp(Math.round(v * 9), 1, 8));
  };
  const rows = text.replace(/\r/g, '').replace(/\t/g, '    ').split('\n').slice(0, 300).map((r) => [...r].slice(0, 400).map(char).join('').trimEnd());
  while (rows.length && !rows[0]) rows.shift();
  while (rows.length && !rows.at(-1)) rows.pop();
  const pad = Math.min(...rows.filter(Boolean).map((r) => r.search(/\S/)));
  return rows.map((r) => r.slice(Number.isFinite(pad) ? pad : 0));
}

// Rotate a dot map and resample it onto the same lattice (rotate_map.py, sampling analytically instead of through an image).
export function rotateMap(rows, deg, px = LATTICE.px, py = LATTICE.py) {
  if (!deg || !rows.length) return rows;
  const cols = Math.max(...rows.map((r) => r.length)), w = cols * px, h = rows.length * py, t = deg * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t);
  const many = rows.some((r) => /[1-8]/.test(r)), val = (c) => (c === '#' || c === '@' ? 1 : c === '.' ? 0.45 : c >= '1' && c <= '8' ? 0.45 + 0.55 * c / 9 : 0);
  const W = Math.abs(w * cs) + Math.abs(h * sn), H = Math.abs(w * sn) + Math.abs(h * cs), C = Math.round(W / px), R = Math.round(H / py), out = [];
  for (let j = 0; j < R; j++) {
    let line = '';
    for (let i = 0; i < C; i++) {
      let v = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {                       // 25 samples over the cell's window
        const x = (i + 0.5) * px - W / 2 + a * px * 0.22, y = (j + 0.5) * py - H / 2 + b * py * 0.16;
        v += val(rows[Math.floor((-x * sn + y * cs + h / 2) / py)]?.[Math.floor((x * cs + y * sn + w / 2) / px)]) / 25;
      }
      line += many ? (v > 0.95 ? '#' : v > 0.5 ? String(clamp(Math.round((v - 0.45) / 0.55 * 9), 1, 8)) : v > 0.2 ? '.' : ' ') : v > 0.55 ? '#' : v > 0.2 ? '.' : ' ';
    }
    out.push(line.trimEnd());
  }
  while (out.length && !out[0]) out.shift();
  while (out.length && !out.at(-1)) out.pop();
  return out;
}

// A second image as fine stipple dots [x, y, r, alpha] around its centre. rgba is already resized to w x h.
export function stipple(rgba, w, h, o, seed = 11) {
  let n = seed % 2147483647 || 1; const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
  let t = blur(tone(rgba, adjust(rgba), w, h, o), w, h, 1); const wide = blur(t, w, h, 16), p = Math.max(3, o.pitch || 4.4), out = [];
  t = t.map((v, i) => (v > 0.1 ? clamp(v - 0.65 * wide[i] + 0.24) : 0));
  for (let y = p / 2, j = 0; y < h; y += p * 0.88, j++) for (let x = p / 2 + (j % 2) * p / 2; x < w; x += p) {
    let v = t[Math.floor(y) * w + Math.floor(x)];
    if (v > 0.12 && rnd() < Math.min(1, (v / 0.7) ** 1.4)) { v = Math.min(1, v / 0.8); out.push([+(x - w / 2 + rnd() * 1.2 - 0.6).toFixed(1), +(y - h / 2).toFixed(1), +(0.45 + 1.6 * v).toFixed(2), +Math.min(1, 0.12 + 0.95 * v ** 1.7).toFixed(2)]); }
  }
  return out;
}

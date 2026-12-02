// node web/test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blur, percentile, floodBackground, photoToMap, textToMap, rotateMap, stipple, autoLevels, LATTICE } from './convert.js';

const { px: lx, py: ly, dim_dy, r_big, r_dim } = JSON.parse(fs.readFileSync(new URL('../assets/lattice.json', import.meta.url), 'utf8'));
assert.deepEqual(LATTICE, { px: lx, py: ly, dim_dy, r_big, r_dim }, 'lattice matches assets/lattice.json');

// blur keeps a flat field flat and conserves an impulse with both kernels
for (const s of [1.5, 12]) {
  assert.ok(blur(new Float32Array(400).fill(0.5), 20, 20, s).every((v) => Math.abs(v - 0.5) < 1e-4));
  const a = new Float32Array(121 * 121); a[60 * 121 + 60] = 1; const b = blur(a, 121, 121, s);
  assert.ok(Math.abs(b.reduce((x, y) => x + y) - 1) < 0.01);
  let va = 0; b.forEach((v, i) => { va += v * ((i % 121) - 60) ** 2; }); assert.ok(Math.abs(Math.sqrt(va) / s - 1) < 0.08, `sigma ${s} -> ${Math.sqrt(va)}`);
}
const ramp = Float32Array.from({ length: 1001 }, (_, i) => i / 1000), ones = new Uint8Array(1001).fill(1);
assert.ok(Math.abs(percentile(ramp, ones, 42) - 0.42) < 0.002);

// a lit disc on black: only the disc gets dots, and a higher top% never means fewer bright cells
const w = 386, h = 364, px = new Uint8ClampedArray(w * h * 4);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = Math.hypot(x - w / 2, y - h / 2) / 150, k = (y * w + x) * 4; px[k] = px[k + 1] = px[k + 2] = d < 1 ? 230 - d * 120 : 0; px[k + 3] = 255; }
const count = (m, c) => m.join('').split(c).length - 1, conv = (o) => photoToMap(px, w, h, 20, 39, 0.5, o).map;
const m = conv({}); assert.equal(m.length, 20); assert.ok(m.every((r) => r.length === 39));
assert.equal(m[0].trim(), ''); assert.equal(m[10][0], ' '); assert.notEqual(m[10].trim(), '');
assert.ok(count(conv({ top: 30 }), '#') < count(m, '#')); assert.ok(count(conv({ hi: 10 }), '@') > 0); assert.equal(count(m, '@'), 0);
assert.ok(conv({ invert: true })[0].trim().length > 0, 'invert lights the background');
assert.equal(conv({ cut: 0.99 }).join('').trim(), '', 'nothing above the cut gives an empty map');

// more tones means more distinct marks, never outside the alphabet; two tones stays two tones
const marks = (o) => new Set(conv(o).join('')); assert.deepEqual([...marks({})].sort(), [' ', '#', '.']);
const seven = marks({ tones: 7, top: 15, mid: 97, mix: 0.2 }); assert.ok(seven.size > 5 && [...seven].every((c) => ' .#@12345678'.includes(c)), [...seven].join());
// auto levels: a dim subject spans the range afterwards, the empty part stays empty, a flat field is left alone
const dim = Float32Array.from({ length: 1000 }, (_, i) => (i < 500 ? 0 : 0.05 + 0.1 * (i - 500) / 500)), lv = autoLevels(Float32Array.from(dim), true);
assert.ok(lv[0] === 0 && lv[999] > 0.95 && lv[750] > 0.35 && lv[750] < 0.6, lv[750]); assert.equal(autoLevels(new Float32Array(50).fill(0.5), true)[9], 0.5);

// flood stops at the disc, and a gradient background is still background
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; if (!px[k]) px[k] = px[k + 1] = px[k + 2] = 20 + y / 8; }
const bg = floodBackground(px, w, h, 25); assert.equal(bg[0], 1); assert.equal(bg[w * (h - 1) + 5], 1); assert.equal(bg[(h / 2) * w + w / 2], 0);

assert.deepEqual(textToMap('\r\n\n   ##.\r\n    @5 \n\n'), ['##.', ' @5'], 'our own maps keep their marks');
assert.deepEqual(textToMap(' W+.\n █░~'), ['#5.', '#2.'], 'other art is read by density');
assert.deepEqual(textToMap(''), []); assert.deepEqual(textToMap('   \n  '), []);
const sq = Array(10).fill('#'.repeat(19)); assert.equal(rotateMap(sq, 0), sq);
const r90 = rotateMap(sq, 90); assert.ok(Math.abs(r90.length - 10) <= 1 && Math.abs(r90[2].length - 19) <= 1, 'a 19x10 block is square in pixels, so 90 degrees keeps its shape');
const bar = rotateMap(['##########'], 90); assert.ok(bar.length >= 4 && Math.max(...bar.map((r) => r.length)) <= 3, 'a flat bar stands up');
const st = stipple(px, w, h, { iso: true, isoLo: 0.3, isoHi: 0.6, pitch: 5 }); assert.ok(st.length > 200 && st.every((d) => d.length === 4 && d.every(Number.isFinite)));
console.log('ok');

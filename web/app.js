/* global createScene, bootScene */
import { LATTICE, photoToMap, textToMap, rotateMap, stipple } from './convert.js';

// ---------- schema: every control, with its limits. Also what validates loaded projects. ----------
const num = (label, min, max, step, def, hint) => ({ t: 'num', label, min, max, step, def, hint });
const bool = (label, def, hint) => ({ t: 'bool', label, def, hint });
const color = (label, def) => ({ t: 'color', label, def });
const pick = (label, options, def, hint) => ({ t: 'pick', label, options, def, hint });
const region = (label, ...def) => ({ t: 'region', label, def });                 // [x0, x1, y0, y1, ellipse], fractions of the map
const point = (label, ...def) => ({ t: 'point', label, def });                   // [x, y], fractions of the map
const path = (label, def) => ({ t: 'path', label, def });                        // [[x, y], ...]
const arms = (label) => ({ t: 'arms', label, def: [] });                         // [{ x, y, angle, length, width, curl }]

const PHOTO = {
  rows: num('Rows', 16, 140, 1, 52, 'More rows, more detail. 45–55 suits a head or a hand.'),
  top: num('Bright dots %', 5, 100, 1, 58), mid: num('Bright + dim %', 5, 100, 1, 86), hi: num('Highlights %', 0, 40, 1, 0),
  mix: num('Local contrast', 0, 1.5, 0.05, 0.7, 'Raise it if you only see an outline.'), blur: num('Smoothing', 0, 16, 0.5, 4),
  bgTol: num('Remove background', 0, 140, 1, 0, 'Works best on a plain or softly graded backdrop.'), cut: num('Shadow cutoff', 0, 0.7, 0.01, 0.12),
  invert: bool('Invert tones', false),
  bri: num('Brightness', -0.6, 0.6, 0.02, 0), contrast: num('Contrast', 0.2, 3, 0.05, 1), gamma: num('Gamma', 0.3, 3, 0.05, 1),
  rot: num('Rotate °', -180, 180, 1, 0), flip: bool('Flip horizontally', false),
  iso: bool('Isolate by tone', false, 'Keeps only tones inside a window, for pale figures on mid-grey.'), isoLo: num('Tone window low', 0, 1, 0.01, 0.38), isoHi: num('Tone window high', 0, 1, 0.01, 0.63), notBlue: bool('Ignore blue areas', false),
};
const DOTS = {
  shape: pick('Mark', { circle: 'Circle', square: 'Square', diamond: 'Diamond', ascii: 'ASCII characters' }, 'circle'),
  rBig: num('Bright size', 1, 14, 0.1, 6.5), rDim: num('Dim size', 0.5, 10, 0.05, 2.85), dimDy: num('Dim nudge', -14, 14, 0.5, 7),
  px: num('Cell width', 8, 40, 0.1, +LATTICE.px.toFixed(1)), py: num('Cell height', 8, 60, 0.1, +LATTICE.py.toFixed(1)),
};
const COLOR = {
  bg: color('Ground', '#161616'), bright: color('Bright', '#f2f2f0'), highlight: color('Highlight', '#ffffff'), dim: color('Dim', '#70706e'), red: color('Accent', '#dc143c'),
  tint: pick('Tint the figure', { none: 'None', photo: 'Photo colors', gradient: 'Gradient' }, 'none'),
  tintAmt: num('Tint strength', 0, 1, 0.01, 0.8), sat: num('Photo saturation', 0, 4, 0.05, 1),
  gA: color('Gradient from', '#ff7a59'), gB: color('Gradient to', '#5f7bff'), gAng: num('Gradient angle °', 0, 360, 1, 90),
};
const FRAME = {
  size: pick('Canvas', { '1920x1080': 'Landscape 1920 × 1080', '1080x1080': 'Square 1080 × 1080', '1080x1350': 'Portrait 1080 × 1350', '1080x1920': 'Story 1080 × 1920' }, '1920x1080'),
  scale: num('Figure size', 0.1, 4, 0.01, 1), panX: num('Move across', -1, 1, 0.005, 0), panY: num('Move down', -1, 1, 0.005, 0),
};
const MOTION = {
  loop: num('Loop seconds', 2, 20, 1, 8), intro: num('Intro seconds', 0, 10, 0.5, 0, 'Plays once; growth and break-away happen here.'),
  shimmer: num('Shimmer', 0, 1, 0.01, 0.08), lightBand: bool('Light band', true), instant: bool('Skip the fade-in', false),
  windAng: num('Wind direction °', 0, 360, 1, 198, '0 right, 90 down, 180 left, 270 up.'), windSpd: num('Wind strength', 0, 3, 0.05, 1.05), turb: num('Turbulence', 0, 3, 0.05, 0.9),
  seed: num('Random seed', 1, 999, 1, 11),
};
const GROUPS = { PHOTO, DOTS, COLOR, FRAME, MOTION };
const GLOBAL = Object.assign({}, ...Object.values(GROUPS));
if (Object.keys(GLOBAL).length !== Object.values(GROUPS).reduce((n, g) => n + Object.keys(g).length, 0)) throw new Error('two controls share a key');

// Effects. z orders them around the figure (1). build() turns GUI values into the engine's layer: k.at = canvas-independent
// helpers, lengths in lattice cells so a design survives a resize, times as fractions of the intro so they finish by its end.
const EFFECTS = {
  dust: { label: 'Dust in the wind', z: 2, p: { region: region('Where it comes apart', 0, 0.5, 0.1, 0.8, 0), density: num('Density', 0, 2, 0.05, 1), red: num('Red streaks', 0, 0.5, 0.005, 0.035) },
    build: (v, k) => ({ region: k.reg(v.region), density: v.density, red: v.red }) },
  tentacles: { label: 'Tentacles', z: 2, p: { arms: arms('Arms'), armW: num('New arm width', 2, 20, 0.2, 8.5), armCurl: num('New arm curl', -6, 6, 0.1, 3.2),
      region: region('Root area (random arms)', 0, 0.4, 0.1, 0.7, 1), count: num('Random arms (if none drawn)', 1, 14, 1, 6), a0: num('Fan from °', 0, 360, 1, 130), a1: num('Fan to °', 0, 360, 1, 280), len: num('Random length', 8, 90, 1, 44),
      writhe: num('Writhe', 0, 2, 0.05, 0.55), coil: num('Coil', 0, 1.5, 0.05, 0.4), curlPow: num('Curl start', 1, 6, 0.1, 2.6), body: num('Body light', 0, 1, 0.01, 0.22), light: num('Light angle °', 0, 360, 1, 225),
      split: num('Bright/dim split', 0.2, 0.9, 0.01, 0.5), highlight: num('Specular', 0.5, 1.5, 0.01, 0.78), lattice: bool('On the grid', true), suckers: bool('Suckers', true), shed: num('Specks off the tips', 0, 20, 1, 6), red: num('Red specks', 0, 0.5, 0.01, 0.04) },
    build: (v, k) => ({ root: v.arms.length ? [0, 1e4, 0, 1e4] : k.reg(v.region), count: v.count, angles: [v.a0, v.a1], length: [v.len * 0.7 * k.P, v.len * 1.3 * k.P], width: [v.armW * 0.7 * k.P, v.armW * 1.3 * k.P],
      ...(v.arms.length ? { items: v.arms.map((a) => ({ root: k.pt([a.x, a.y]), angle: a.angle, length: a.length * k.P, width: a.width * k.P, curl: a.curl })) } : {}),
      pitch: Math.max(2, 3 * k.S / 0.56), writhe: v.writhe, coil: v.coil, curlPow: v.curlPow, body: v.body, light: v.light, latticeSplit: v.split, highlight: v.highlight, suckers: v.suckers, tones: 2,
      ...(v.lattice ? { latticeRoot: [0.9, 1] } : {}), shed: v.shed, red: v.red, grow: [0.1 * k.INTRO, Math.max(0.3, 0.9 * k.INTRO - 1.2)] }) },
  hole: { label: 'Hole', z: 0, p: { region: region('Where it breaks', 0.1, 0.35, 0.3, 0.5, 1), ragged: num('Ragged edge', 0, 1, 0.05, 0.25), t0: num('Starts at (intro)', 0, 1, 0.05, 0.05), t1: num('Done at (intro)', 0, 1, 0.05, 0.4) },
    build: (v, k) => ({ region: k.reg(v.region), ragged: v.ragged, at: [v.t0 * k.INTRO, v.t1 * k.INTRO] }) },
  void: { label: 'Void', z: 0, p: { center: point('Centre', 0.2, 0.4), radius: num('Radius', 1, 40, 0.5, 5.2), count: num('Stars', 20, 1500, 10, 520), spiral: num('Spiral', -6, 6, 0.1, 1.6), aspect: num('Widen', 0.4, 3, 0.1, 1.9), red: num('Red stars', 0, 1, 0.01, 0), t0: num('Starts at (intro)', 0, 1, 0.05, 0.1), t1: num('Done at (intro)', 0, 1, 0.05, 0.6) },
    build: (v, k) => ({ center: k.pt(v.center), radius: v.radius * k.P, count: v.count, spiral: v.spiral, aspect: v.aspect, red: v.red, at: [v.t0 * k.INTRO, v.t1 * k.INTRO] }) },
  embers: { label: 'Embers', z: 2, p: { region: region('Where they rise', 0, 1, 0, 1, 0), density: num('Density', 0, 1, 0.01, 0.15), red: num('Red share', 0, 1, 0.01, 0.3), speed: num('Speed', 2, 40, 1, 12), color: color('Ember color', '#e2b04a') },
    build: (v, k) => ({ region: k.reg(v.region), density: v.density, red: v.red, speed: v.speed, color: v.color }) },
  stream: { label: 'Rain / signal', z: 0, p: { to: point('Falls onto', 0.5, 0.05), count: num('Drops', 50, 2500, 50, 700), span: num('Spread', 4, 160, 1, 65), sway: num('Sway', 0, 20, 0.5, 4), turns: num('Turns', 0, 8, 0.5, 2.5), axisSway: num('Column sway', 0, 10, 0.5, 1.5), sink: num('Sinks in (rows)', -5, 15, 0.1, 0.4), speed: num('Speed', 1, 5, 1, 1), pulses: num('Pulses', 0, 6, 1, 2), pulseAmp: num('Pulse strength', 0, 3, 0.1, 0.9), red: num('Red packets', 0, 0.5, 0.01, 0.03) },
    build: (v, k) => ({ to: k.pt(v.to), count: v.count, span: v.span * k.P, sway: v.sway * k.P, turns: v.turns, axisSway: v.axisSway * k.P, sink: v.sink, speed: v.speed, pulses: v.pulses, pulseAmp: v.pulseAmp, red: v.red, at: [0.05 * k.INTRO, 0.85 * k.INTRO] }) },
  sigil: { label: 'Sigil rings', z: 2, p: { at: point('Centre', 0.5, 0.2), radius: num('Radius', 2, 50, 0.5, 13), rings: num('Rings', 1, 10, 1, 4), pitch: num('Dot spacing', 3, 20, 0.5, 7.5), red: num('Red dots', 0, 1, 0.01, 0.05) },
    build: (v, k) => ({ at: k.pt(v.at), radius: v.radius * k.P, rings: v.rings, pitch: v.pitch, red: v.red, assemble: k.INTRO ? [0.15 * k.INTRO, 0.5 * k.INTRO / v.rings, 0.28 * k.INTRO] : [-99, 0, 0.9] }) },
  ribbon: { label: 'Script ribbon', z: 2, p: { path: path('Path', [[0.25, 0.5], [0, 0.35], [-0.2, 0.55], [-0.4, 0.3]]), w0: num('Width at root', 1, 14, 0.2, 4.2), w1: num('Width at tip', 0.3, 10, 0.1, 1), sway: num('Sway', 0, 10, 0.1, 2.4), pulses: num('Light pulses', 0, 5, 1, 2), shed: num('Specks off the tip', 0, 60, 1, 12), red: num('Red specks', 0, 0.5, 0.01, 0.03) },
    build: (v, k) => ({ path: v.path.map(k.pt), width: [v.w0 * k.P, v.w1 * k.P], sway: v.sway * k.P, pulses: v.pulses, shed: v.shed, red: v.red, grow: [0.1 * k.INTRO, Math.max(0.1, 0.85 * k.INTRO)] }) },
  glyphs: { label: 'Lifting writing', z: 2, p: { region: region('Where it lifts', 0, 1, 0.2, 0.9, 0), count: num('Dashes', 10, 800, 10, 150), speed: num('Speed', 2, 30, 1, 9), red: num('Red dashes', 0, 0.5, 0.01, 0.03) },
    build: (v, k) => ({ region: k.reg(v.region), count: v.count, speed: v.speed, red: v.red }) },
  rose: { label: 'Rose (whole figure swirls)', z: 1, p: { center: point('Centre', 0.5, 0.5), amp: num('Pulse', 0, 12, 0.5, 3), rings: num('Pulse rings', 1, 8, 1, 5), swirl: num('Swirl', 0, 20, 0.5, 4), core: num('Core size', 0, 0.3, 0.005, 0.055), motes: num('Motes', 0, 600, 10, 150), red: num('Red motes', 0, 0.5, 0.01, 0.03) },
    build: (v, k) => ({ center: k.pt(v.center), pulse: { amp: v.amp, rings: v.rings }, swirl: v.swirl, core: v.core, motes: v.motes, red: v.red }) },
  stipple: { label: 'Visitor (second image)', z: 2, p: { at: point('Position', 0.1, 0.35), height: num('Height (rows)', 4, 40, 0.5, 18), pitch: num('Dot spacing', 3, 10, 0.1, 4.2), bgTol: num('Remove background', 0, 140, 1, 30), isoLo: num('Tone window low', 0, 1, 0.01, 0.1), isoHi: num('Tone window high', 0, 1, 0.01, 0.4), notBlue: bool('Ignore blue areas', false), invert: bool('Invert tones', false), flip: bool('Flip', false), region: region('Assembles from', 0, 0.4, 0.1, 0.7, 0), births: num('Birth specks', 0, 800, 10, 260), breakFigure: bool('Breaks the figure', true), shed: num('Shed into wind', 0, 0.4, 0.01, 0.05) },
    build: (v, k, l) => { const data = visitorDots(l, k); return data.length ? { at: k.pt(v.at), data, from: k.reg(v.region), births: v.births, breakFigure: v.breakFigure, shed: v.shed } : null; } },
  specks: { label: 'Twinkling specks', z: 0, p: { count: num('Count', 0, 800, 10, 90) }, build: (v) => ({ count: v.count }) },
  // these three become options of the figure layer
  glow: { label: 'Glow point', fig: 'glows', p: { at: point('Where', 0.5, 0.35), r: num('Radius', 0.5, 20, 0.1, 2.2), color: color('Color', '#e02440'), cycles: num('Flashes per loop', 1, 8, 1, 2), amp: num('Strength', 0, 1, 0.02, 0.9), phase: num('Phase', 0, 6.28, 0.01, 0) }, build: (v, k) => ({ ...v, at: k.pt(v.at) }) },
  fill: { label: 'Color flood', fig: 'fills', p: { at: point('Where', 0.5, 0.5), rx: num('Width', 0.5, 80, 0.5, 14), ry: num('Height', 0.5, 80, 0.5, 14), rot: num('Rotate °', -90, 90, 1, 0), color: color('Color', '#a85868'), strength: num('Strength', 0, 1, 0.01, 0.6), cycles: num('Waves per loop', 0, 6, 1, 1), floor: num('Minimum', 0, 1, 0.05, 0.55), freq: num('Wave tightness', 0, 0.6, 0.01, 0.05), pour: bool('Pour downward', false), sharp: bool('Sharper wave', false) },
    build: (v, k) => ({ ...v, at: k.pt(v.at), ellipse: [v.rx, v.ry] }) },
  pulse: { label: 'Answering pulse', fig: 'pulse', p: { at: point('Where', 0.5, 0.1), r: num('Radius', 2, 60, 1, 14) }, build: (v, k) => ({ pulseAt: k.pt(v.at), pulseR: v.r }) },
};

const PALETTES = { Charcoal: ['#161616', '#f2f2f0', '#ffffff', '#70706e', '#dc143c'], Paper: ['#efe9dc', '#1d1a16', '#000000', '#8c8476', '#c8371b'], Amber: ['#140d02', '#ffb000', '#ffe2a0', '#7a5200', '#ff4d1a'], Phosphor: ['#04120a', '#4dff88', '#d6ffe4', '#1c7a3e', '#f2ff5e'],
  Blueprint: ['#0d2a52', '#e6f0ff', '#ffffff', '#5f86bd', '#ff7a59'], Riso: ['#f7f3e8', '#0a5bd6', '#06337a', '#8fb4ec', '#ff4f7b'], Plum: ['#1c0f24', '#f5d0ff', '#ffffff', '#8a5a9c', '#ff3d7f'], Desert: ['#2a120c', '#ffb07c', '#ffe6c9', '#8f4a35', '#38c6c0'] };
const arm = (x, y, angle, length, width, curl) => ({ x, y, angle, length, width, curl });
const SPECKS = ['specks', {}];
const PRESETS = {
  Still: { intro: 0, layers: [] },
  Dust: { intro: 0, layers: [SPECKS, ['dust', {}]] },
  Tentacles: { intro: 4, layers: [['specks', { count: 120 }], ['hole', { region: [0.12, 0.29, 0.35, 0.45, 1], ragged: 0.2 }], ['void', { center: [0.205, 0.4] }], ['dust', { density: 0.3 }],
    ['tentacles', { region: [0, 0.2, 0.15, 0.6, 1], arms: [arm(0.07, 0.57, 126, 42, 7.8, -2.6), arm(0.02, 0.41, 158, 52, 8.5, 3.8), arm(0.02, 0.27, 184, 65, 9.6, -3.8), arm(0.05, 0.18, 204, 44, 7.8, -2.8), arm(0.15, 0.16, 228, 22, 5.7, 3.8), arm(0.16, 0.39, 172, 21, 3.7, 5)] }]] },
  Rain: { intro: 4, set: { scale: 0.68, panX: 0, panY: 0.15 }, layers: [SPECKS, ['stream', {}], ['pulse', {}]] },
  Embers: { intro: 0, set: { windAng: 262, turb: 0.7 }, layers: [['embers', { red: 0.12, density: 0.2 }]] },
  Void: { intro: 3, layers: [SPECKS, ['hole', { region: [0.3, 0.7, 0.3, 0.6, 1] }], ['void', { center: [0.5, 0.45], radius: 14, aspect: 1.2, count: 900 }]] },
  Sigil: { intro: 5, set: { scale: 0.56, panX: 0, panY: 0.2 }, layers: [SPECKS, ['stream', {}], ['sigil', { at: [0.5, -0.32] }], ['pulse', {}]] },
  Ribbon: { intro: 4, layers: [SPECKS, ['ribbon', {}], ['glyphs', { count: 80 }]] },
  Rose: { intro: 4, layers: [SPECKS, ['rose', {}]] },
};
const SAMPLES = {
  bust: { label: 'Bust', map: 'examples/bust-skull.map.txt', set: { panX: 0.15 }, preset: 'Dust' },
  head: { label: 'Head', img: 'web/samples/head.webp', set: { rows: 80, mix: 0.8, blur: 3, top: 50, mid: 88, hi: 8, panX: 0.12 }, preset: 'Dust' },
  youth: { label: 'Youth', img: 'web/samples/youth.webp', set: { rows: 76, mix: 0.75, blur: 3, top: 50, mid: 88, hi: 8, panX: 0.12 }, preset: 'Dust' },
  horse: { label: 'Horse', img: 'web/samples/horse.webp', set: { rows: 66, mix: 0.7, blur: 3, top: 56, hi: 6, gamma: 1.2, tint: 'photo', sat: 1.6, panX: 0.1 }, preset: 'Dust' },
};

// ---------- validation ----------
const fin = (v, a, b, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(b, Math.max(a, +v)) : d);
function clean(s, v) {
  if (v === undefined) return structuredClone(s.def);
  switch (s.t) {
    case 'num': return fin(v, s.min, s.max, s.def);
    case 'bool': return !!v;
    case 'color': return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : s.def;
    case 'pick': return Object.hasOwn(s.options, v) ? v : s.def;
    case 'region': { if (!Array.isArray(v)) return [...s.def]; const [a, b, c, d] = [0, 1, 2, 3].map((i) => fin(v[i], -2, 3, s.def[i])); return [Math.min(a, b), Math.max(a, b), Math.min(c, d), Math.max(c, d), v[4] ? 1 : 0]; }
    case 'point': return Array.isArray(v) ? [0, 1].map((i) => fin(v[i], -2, 3, s.def[i])) : [...s.def];
    case 'path': { const p = Array.isArray(v) ? v.slice(0, 24).filter(Array.isArray).map((q) => [fin(q[0], -2, 3, 0), fin(q[1], -2, 3, 0)]) : []; return p.length > 1 ? p : structuredClone(s.def); }
    case 'arms': return Array.isArray(v) ? v.slice(0, 24).filter((a) => a && typeof a === 'object').map((a) => arm(fin(a.x, -2, 3, 0.5), fin(a.y, -2, 3, 0.5), fin(a.angle, -360, 720, 180), fin(a.length, 1, 160, 40), fin(a.width, 1, 30, 8), fin(a.curl, -8, 8, 0))) : [];
  }
}
const cleanAll = (spec, v = {}) => Object.fromEntries(Object.entries(spec).map(([k, s]) => [k, clean(s, v?.[k])]));
let nextId = 1;
const makeLayer = (type, v, on = true, image = null) => ({ id: nextId++, type, on, image, v: cleanAll(EFFECTS[type].p, v) });
const isDataImg = (s) => typeof s === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(s);

// ---------- state ----------
const $ = (q) => document.querySelector(q);
const state = { p: cleanAll(GLOBAL), layers: [], edits: {}, src: { kind: 'map', text: '' } };  // src: {kind:'map', text} | {kind:'image', url}
const images = new Map();                                                                      // url -> <canvas>, decoded and capped
let base = { map: [''], cols: 1, colors: null }, map = [''], cols = 1, rows = 1, scene = null, sceneData = null;
let dirty = 'convert', tt = 0, playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, last = 0, redraw = true;
let mode = { kind: 'move' }, activeLayer = null, buildFailed = false;
const cv = $('#c'), ov = $('#o'), og = ov.getContext('2d');
const say = (m, bad) => { const s = $('#status'); s.textContent = m; s.classList.toggle('bad', !!bad); };
const restart = () => { tt = playing ? 0 : state.p.intro + 20 * state.p.loop; redraw = true; };                // paused: show the finished picture, not the empty first frame
const touch = (level) => { if (dirty !== 'convert') dirty = level; };

async function decode(url) {
  if (images.has(url)) return images.get(url);
  const im = new Image(); im.src = url; await im.decode();
  const k = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  images.set(url, c); return c;
}

// ---------- photo -> map ----------
const MAXPX = 3e5, MAXCOLS = 260, MAXCELLS = 26000;
function pixels(img, w, h, flip, rot, W, H) {                       // draw into w x h after a rotation whose bounds are W x H
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
  g.translate(w / 2, h / 2); g.scale(w / W, h / H); g.rotate((rot || 0) * Math.PI / 180); g.scale(flip ? -1 : 1, 1);
  g.drawImage(img, -img.width / 2, -img.height / 2);
  return g.getImageData(0, 0, w, h).data;
}
function convert() {
  const p = state.p;
  if (state.src.kind === 'map') {
    const m = rotateMap(textToMap(state.src.text), p.rot, p.px, p.py), flip = p.flip, w = Math.max(1, ...m.map((r) => r.length));
    base = { map: flip ? m.map((r) => [...r.padEnd(w)].reverse().join('').trimEnd()) : m, cols: w, colors: null };
    if (!base.map.length) base.map = [''];
  } else {
    const img = images.get(state.src.url), t = p.rot * Math.PI / 180, W = Math.abs(img.width * Math.cos(t)) + Math.abs(img.height * Math.sin(t)), H = Math.abs(img.width * Math.sin(t)) + Math.abs(img.height * Math.cos(t));
    let n = p.rows; const nc = (r) => Math.max(1, Math.floor(r * p.py * W / H / p.px));
    while (n > 4 && (nc(n) > MAXCOLS || nc(n) * n > MAXCELLS)) n--;  // ponytail: caps panoramas so one slider can't freeze the tab; a worker would lift it
    const fw = n * p.py * W / H, fh = n * p.py, s = Math.min(1, Math.sqrt(MAXPX / (fw * fh))), w = Math.max(1, Math.floor(fw * s)), h = Math.max(1, Math.floor(fh * s));
    base = photoToMap(pixels(img, w, h, p.flip, p.rot, W, H), w, h, n, nc(n), s, p);
  }
}
const editKey = () => `${base.cols}x${base.map.length}`;            // hand edits belong to one grid size, so changing Rows and back loses nothing
function applyEdits() {
  cols = base.cols; rows = base.map.length;
  const e = state.edits[editKey()], grid = base.map.map((r) => [...r.padEnd(cols)]);
  if (e) for (const [k, ch] of Object.entries(e)) { const [c, r] = k.split(',').map(Number); if (grid[r] && c >= 0 && c < cols) grid[r][c] = ch; }
  map = grid.map((r) => r.join('').trimEnd());
}
function tints() {
  const p = state.p, needGold = state.layers.some((l) => l.on && l.type === 'embers'), photo = p.tint === 'photo' && base.colors, grad = p.tint === 'gradient';
  if (!photo && !grad && !needGold) return null;
  const out = {}, rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), A = rgb(p.gA), B = rgb(p.gB), cs = Math.cos(p.gAng * Math.PI / 180), sn = Math.sin(p.gAng * Math.PI / 180), ext = (Math.abs(cs) + Math.abs(sn)) / 2 || 1;
  map.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch === ' ') return;
    let c = [1, 1, 1], s = 0;
    if (photo) { const k = (j * cols + i) * 3, m = Math.max(base.colors[k], base.colors[k + 1], base.colors[k + 2]); if (m > 0.02) { c = [0, 1, 2].map((q) => base.colors[k + q] / m); s = p.tintAmt; } }
    else if (grad) { const u = Math.min(1, Math.max(0, (((i + 0.5) / cols - 0.5) * cs + ((j + 0.5) / rows - 0.5) * sn) / ext / 2 + 0.5)); c = A.map((a, q) => a + (B[q] - a) * u); s = p.tintAmt; }
    out[`${i},${j}`] = [...c.map((x) => +x.toFixed(3)), s, needGold ? 1 : 0];
  }));
  return out;
}

// ---------- map -> scene ----------
const visitorCache = new Map();
function visitorDots(l, k) {
  const img = l.image && images.get(l.image); if (!img) return [];
  const v = l.v, h = Math.max(8, Math.round(v.height * k.Q)), w = Math.max(8, Math.min(1600, Math.round(img.width * h / img.height)));
  const key = [l.image.length, l.image.slice(-60), w, h, v.pitch, v.bgTol, v.isoLo, v.isoHi, v.notBlue, v.invert, v.flip, state.p.seed].join('|');
  if (visitorCache.get(l.id)?.key !== key) visitorCache.set(l.id, { key, data: stipple(pixels(img, w, h, v.flip, 0, img.width, img.height), w, h, { iso: true, ...v }, state.p.seed) });
  return visitorCache.get(l.id).data;
}
function buildScene() {
  const p = state.p, [W, H] = p.size.split('x').map(Number), INTRO = p.intro;
  const S = p.scale * Math.min(0.92 * H / (rows * p.py), 0.92 * W / (cols * p.px)), P = p.px * S, Q = p.py * S;
  const k = { S, P, Q, INTRO, pt: ([x, y]) => [x * cols - 0.5, y * rows - 0.5], reg: ([a, b, c, d, e]) => e
    ? { center: [(a + b) / 2 * cols - 0.5, (c + d) / 2 * rows - 0.5], radius: [Math.max(0.5, (b - a) / 2 * cols), Math.max(0.5, (d - c) / 2 * rows)] }
    : [Math.floor(a * cols), Math.ceil(b * cols) - 1, Math.floor(c * rows), Math.ceil(d * rows) - 1] };
  const fig = { type: 'figure', shimmer: p.shimmer, lightBand: p.lightBand, instant: p.instant, fills: [], glows: [] }, ls = [];
  for (const l of state.layers) {
    if (!l.on) continue;
    const E = EFFECTS[l.type], o = E.build(l.v, k, l);
    if (!o) continue;
    if (E.fig === 'pulse') Object.assign(fig, o); else if (E.fig) fig[E.fig].push(o); else ls.push({ z: E.z, o: { type: l.type, ...o } });
  }
  if (!ls.some((x) => x.o.type === 'rose')) ls.push({ z: 1, o: fig });
  ls.sort((a, b) => a.z - b.z);
  const t = tints(), ang = p.windAng * Math.PI / 180;
  return { title: 'ASCII art', size: [W, H], loop: p.loop, intro: INTRO, seed: p.seed, shape: p.shape,
    colors: { bg: p.bg, bright: p.bright, highlight: p.highlight, dim: p.dim, red: p.red },
    lattice: { px: p.px, py: p.py, dim_dy: p.dimDy, r_big: p.rBig, r_dim: p.rDim },
    figure: { map: map.join('\n'), scale: S, cx: W / 2 + p.panX * W, centerCol: cols / 2, dy: p.panY * H, ...(t ? { tints: t } : {}) },
    wind: { dir: [Math.cos(ang) * p.windSpd, Math.sin(ang) * p.windSpd], turb: p.turb }, layers: ls.map((x) => x.o) };
}
function rebuild() {
  const t0 = performance.now();
  try {
    if (dirty === 'convert') convert();
    applyEdits(); sceneData = buildScene();
    const next = createScene(sceneData, cv, { dpr: Math.min(1.5, Math.max(0.4, (ov.clientWidth || 960) * devicePixelRatio / sceneData.size[0])) });   // preview at screen size, exports at full size
                          // throws only on an effect that has nothing to attach to
    scene = next; if (buildFailed) say(''); buildFailed = false;
  } catch (e) {
    buildFailed = true;
    say(/root region/.test(e.message) ? 'The tentacle root area has no dots in it. Move it onto the figure.' : `Could not draw that: ${e.message}`, true);
    if (!scene) scene = createScene({ ...buildScene(), layers: [{ type: 'figure' }] }, cv);
  }
  dirty = null; redraw = true;
  const [W, H] = [scene.W, scene.H]; if (ov.width !== W || ov.height !== H) { ov.width = W; ov.height = H; }
  $('#wrap').style.setProperty('--ar', W / H);
  $('#info').textContent = `${cols} × ${rows} cells · ${map.join('').replace(/ /g, '').length.toLocaleString()} dots · ${Math.round(performance.now() - t0)} ms`;
  const tl = $('#time'); tl.max = scene.INTRO + scene.LOOP;
}
const shown = () => (tt < scene.INTRO ? tt : scene.INTRO + ((tt - scene.INTRO) % scene.LOOP));
const toCanvas = ([x, y]) => [scene.OX + (x * cols + 0.5) * scene.P, scene.OY + (y * rows + 0.1) * scene.Q];
const toMap = ([X, Y]) => [((X - scene.OX) / scene.P - 0.5) / cols, ((Y - scene.OY) / scene.Q - 0.1) / rows];
function tick(now) {
  if (dirty) rebuild();
  if (playing) { tt += Math.min(0.1, (now - last) / 1000); redraw = true; }
  last = now;
  if (redraw) { scene.render(tt); redraw = false; const t = shown(); $('#time').value = t; $('#clock').textContent = `${t.toFixed(1)}s${t < scene.INTRO ? ' intro' : ''}`; drawOverlay(); }
  requestAnimationFrame(tick);
}
function drawOverlay() {
  og.clearRect(0, 0, ov.width, ov.height);
  const l = (mode.kind === 'pick' && mode.layer) || activeLayer;
  if (l && state.layers.includes(l)) {
    const px = ov.width / (ov.clientWidth || ov.width); og.lineWidth = 1.5 * px; og.setLineDash([6 * px, 5 * px]);
    const stroke = () => { og.strokeStyle = '#000'; og.lineWidth = 4 * px; og.stroke(); og.strokeStyle = '#ff5c77'; og.lineWidth = 2 * px; og.stroke(); };
    const cross = (q) => { const [x, y] = toCanvas(q); og.beginPath(); og.arc(x, y, 9 * px, 0, 7); og.moveTo(x - 16 * px, y); og.lineTo(x + 16 * px, y); og.moveTo(x, y - 16 * px); og.lineTo(x, y + 16 * px); stroke(); };
    for (const [k, s] of Object.entries(EFFECTS[l.type].p)) {
      const v = l.v[k];
      if (s.t === 'region' && !l.v.arms?.length) { const [x0, y0] = toCanvas([v[0], v[2]]), [x1, y1] = toCanvas([v[1], v[3]]); og.beginPath(); if (v[4]) og.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, 7); else og.rect(x0, y0, x1 - x0, y1 - y0); stroke(); }
      if (s.t === 'point') cross(v);
      if (s.t === 'path') { og.beginPath(); v.forEach((q, i) => og[i ? 'lineTo' : 'moveTo'](...toCanvas(q))); stroke(); }
      if (s.t === 'arms') for (const a of v) { const [x, y] = toCanvas([a.x, a.y]), t = a.angle * Math.PI / 180, n = a.length * scene.P; og.beginPath(); og.moveTo(x, y); og.lineTo(x + Math.cos(t) * n, y + Math.sin(t) * n); stroke(); og.setLineDash([]); og.beginPath(); og.arc(x, y, 7 * px, 0, 7); stroke(); og.setLineDash([6 * px, 5 * px]); }
    }
    if (mode.kind === 'pick' && mode.drag?.line) { og.beginPath(); mode.drag.line.forEach((q, i) => og[i ? 'lineTo' : 'moveTo'](...q)); stroke(); }
  }
  og.setLineDash([]);
  if (mode.kind === 'paint' && mode.hover) { const [c, r] = mode.hover, b = brush(); og.strokeStyle = '#ff5c77'; og.lineWidth = 2; og.strokeRect(scene.OX + (c - b + 0.5) * scene.P, scene.OY + (r - b + 0.1) * scene.Q, (2 * b + 1) * scene.P, (2 * b + 1) * scene.Q); }
}

// ---------- history, save, load ----------
const snapshot = () => JSON.stringify({ p: state.p, layers: state.layers, edits: state.edits, src: state.src });
let history = [], now = '', saveTimer;
function commit() {                                                  // call after a finished change (slider released, stroke done...)
  const s = snapshot(); if (s === now) return;
  if (now) { history.push(now); if (history.length > 60) history.shift(); }
  now = s; $('#undo').disabled = !history.length;
  clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem('ascii.v1', now); } catch { localStorage.removeItem('ascii.v1'); } }, 400);  // a photo can exceed the quota: then there is just no autosave
}
async function restore(o) {                                          // validates everything; used by undo, autosave and project files
  if (!o || typeof o !== 'object') throw new Error('not a project file');
  let src = { kind: 'map', text: typeof o.src?.text === 'string' ? o.src.text.slice(0, 200000) : '' };
  const okUrl = (u) => isDataImg(u) || Object.values(SAMPLES).some((s) => s.img && s.img === u);
  if (o.src?.kind === 'image' && okUrl(o.src.url)) { await decode(o.src.url); src = { kind: 'image', url: o.src.url }; }
  const layers = [];
  for (const l of Array.isArray(o.layers) ? o.layers.slice(0, 40) : []) if (l && Object.hasOwn(EFFECTS, l.type)) {
    const image = isDataImg(l.image) ? l.image : null; if (image) await decode(image);
    layers.push(makeLayer(l.type, l.v, l.on !== false, image));
  }
  const edits = {};
  for (const [k, e] of Object.entries(o.edits || {}).slice(0, 50)) if (/^\d+x\d+$/.test(k) && e && typeof e === 'object') edits[k] = Object.fromEntries(Object.entries(e).filter(([q, ch]) => /^\d+,\d+$/.test(q) && /^[#.@ ]$/.test(ch)));
  Object.assign(state, { p: cleanAll(GLOBAL, o.p), layers, edits, src });
  activeLayer = null; setMode({ kind: 'move' }); dirty = 'convert'; renderPanel();
}
async function undo() { if (!history.length) return; now = history.pop(); await restore(JSON.parse(now)); $('#undo').disabled = !history.length; say('Undone.'); }

// ---------- sources ----------
const imgToUrl = (c) => { const k = Math.min(1, 1600 / Math.max(c.width, c.height)), q = document.createElement('canvas'); q.width = Math.max(1, Math.round(c.width * k)); q.height = Math.max(1, Math.round(c.height * k)); q.getContext('2d').drawImage(c, 0, 0, q.width, q.height); const u = q.toDataURL('image/webp', 0.9); return isDataImg(u) ? u : q.toDataURL('image/png'); };
async function fileToUrl(f) {
  const u = URL.createObjectURL(f);
  try { const c = await decode(u); images.delete(u); const d = imgToUrl(c); images.set(d, c); return d; } finally { URL.revokeObjectURL(u); }
}
async function openFile(f) {
  if (!f) return;
  try {
    if (f.type.startsWith('image/')) { state.src = { kind: 'image', url: await fileToUrl(f) }; state.edits = {}; Object.assign(state.p, { rot: 0, flip: false, panX: 0, panY: 0, scale: 1 }); }
    else if (f.size > 12e6) throw new Error('that file is too big');
    else { const text = await f.text(); if (/\.json$/i.test(f.name)) { await restore(JSON.parse(text)); restart(); commit(); say('Project loaded.'); return; } openText(text); return; }
    dirty = 'convert'; restart(); renderPanel(); commit();
  } catch (e) { say(`Could not open ${f.name || 'that'}: ${e.message || 'not a readable image'}`, true); }
}
function openText(text) {
  if (!textToMap(text).length) { say('That text has no characters to draw.', true); return; }
  state.src = { kind: 'map', text: text.slice(0, 200000) }; state.edits = {}; Object.assign(state.p, { rot: 0, flip: false, panX: 0, panY: 0, scale: 1 });
  dirty = 'convert'; restart(); renderPanel(); commit();
}
async function useSample(id) {
  const s = SAMPLES[id];
  try {
    if (s.img) { await decode(s.img); state.src = { kind: 'image', url: s.img }; }
    else { const r = await fetch(s.map); if (!r.ok) throw new Error(r.status); state.src = { kind: 'map', text: await r.text() }; }
    framing = null; state.edits = {}; for (const k of [...Object.keys(PHOTO), 'scale', 'panX', 'panY', 'tint', 'sat']) state.p[k] = structuredClone(GLOBAL[k].def);
    Object.assign(state.p, s.set); dirty = 'convert';
    if (!state.layers.length) usePreset(s.preset); else { renderPanel(); commit(); }
  } catch (e) { say(`Could not load the sample: ${e.message}`, true); }
}
let framing = null;                                                   // what the user had before Rain or Sigil made room for the sky
function usePreset(name) {
  const s = PRESETS[name], { scale, panX, panY } = state.p;
  if (s.set?.scale) framing ||= { scale, panX, panY }; else if (framing) { Object.assign(state.p, framing); framing = null; }
  state.layers = s.layers.map(([t, v]) => makeLayer(t, v)); Object.assign(state.p, { intro: s.intro, windAng: 198, windSpd: 1.05, turb: 0.9 }, s.set);
  activeLayer = null; setMode({ kind: 'move' }); touch('scene'); restart(); renderPanel(); commit();
}

// ---------- panel ----------
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v); e.append(...kids); return e; };
const fmt = (v, s) => (s.step >= 1 ? String(Math.round(v)) : (+v).toFixed(s.step < 0.01 ? 3 : s.step < 0.1 ? 2 : 1));
let uid = 0;
function control(s, get, set, level, ctx) {
  const id = `f${++uid}`, changed = (v) => { set(v); touch(level); };
  if (s.t === 'num') {
    const out = el('input', { type: 'number', className: 'n', min: s.min, max: s.max, step: s.step, value: fmt(get(), s), ariaLabel: `${s.label}, exact value` });
    const r = el('input', { type: 'range', id, min: s.min, max: s.max, step: s.step, value: get() });
    r.oninput = () => { changed(clean(s, r.value)); out.value = fmt(r.value, s); }; r.onchange = commit;
    r.ondblclick = () => { changed(s.def); r.value = s.def; out.value = fmt(s.def, s); commit(); };
    out.onchange = () => { const v = clean(s, out.value); changed(v); r.value = v; out.value = fmt(v, s); commit(); };
    return el('div', { className: 'row num', title: s.hint || '' }, el('label', { htmlFor: id }, s.label), out, r);
  }
  if (s.t === 'bool') { const c = el('input', { type: 'checkbox', id, checked: get() }); c.onchange = () => { changed(c.checked); commit(); }; return el('div', { className: 'row check', title: s.hint || '' }, c, el('label', { htmlFor: id }, s.label)); }
  if (s.t === 'color') { const c = el('input', { type: 'color', id, value: get() }); c.oninput = () => changed(c.value); c.onchange = commit; return el('div', { className: 'row col' }, el('label', { htmlFor: id }, s.label), c); }
  if (s.t === 'pick') { const c = el('select', { id }, ...Object.entries(s.options).map(([v, t]) => el('option', { value: v, selected: v === get() }, t))); c.onchange = () => { changed(c.value); commit(); }; return el('div', { className: 'row sel' }, el('label', { htmlFor: id }, s.label), c); }
  // placed on the canvas: region, point, path, arms
  const verb = { region: 'Drag a box', point: 'Click a spot', path: 'Draw it', arms: 'Drag out arms' }[s.t], box = el('fieldset', { className: 'row place' }, el('legend', {}, s.label));
  const b = el('button', { type: 'button' }, verb); b.onclick = () => setMode(mode.kind === 'pick' && mode.btn === b ? { kind: 'move' } : { kind: 'pick', s, ...ctx, btn: b });
  box.append(b);
  const small = (label, i) => { const n = el('input', { type: 'number', className: 'n', min: -200, max: 300, step: 1, value: Math.round(get()[i] * 100), ariaLabel: `${s.label}: ${label}, percent` }); n.onchange = () => { const v = [...get()]; v[i] = fin(n.value, -200, 300, 0) / 100; changed(clean(s, v)); commit(); redraw = true; }; return el('span', { className: 'mini' }, label, n); };
  if (s.t === 'region') { const e = el('input', { type: 'checkbox', id, checked: !!get()[4] }); e.onchange = () => { const v = [...get()]; v[4] = e.checked ? 1 : 0; changed(v); commit(); }; box.append(el('span', { className: 'check' }, e, el('label', { htmlFor: id }, 'Ellipse')), el('div', { className: 'minis' }, small('left', 0), small('right', 1), small('top', 2), small('bottom', 3))); }
  if (s.t === 'point') box.append(el('div', { className: 'minis' }, small('x', 0), small('y', 1)));
  if (s.t === 'arms') {
    const x = el('button', { type: 'button', disabled: !get().length }, `Clear ${get().length}`); x.onclick = () => { changed([]); commit(); renderPanel(); };
    box.append(x);
    get().forEach((a, i) => {                                        // each arm stays tunable after it is drawn
      const f = (label, k, min, max) => { const n = el('input', { type: 'number', className: 'n', min, max, step: 0.1, value: +a[k].toFixed(1), ariaLabel: `Arm ${i + 1} ${label}` }); n.onchange = () => { const v = structuredClone(get()); v[i][k] = +n.value; changed(clean(s, v)); commit(); }; return el('span', { className: 'mini' }, label, n); };
      box.append(el('div', { className: 'minis arm' }, f('angle', 'angle', 0, 360), f('length', 'length', 1, 160), f('width', 'width', 1, 30), f('curl', 'curl', -8, 8)));
    });
  }
  return box;
}
const open = new Set(['source', 'photo', 'color', 'effects']);
function section(key, title, ...kids) {
  const d = el('details', { open: open.has(key) }, el('summary', {}, title), el('div', { className: 'body' }, ...kids));
  d.ontoggle = () => { if (d.open) open.add(key); else open.delete(key); };
  return d;
}
const group = (spec, level, skip = []) => Object.entries(spec).filter(([k]) => !skip.includes(k)).map(([k, s]) => control(s, () => state.p[k], (v) => { state.p[k] = v; }, level));
const resetBtn = (spec, level) => { const b = el('button', { type: 'button', className: 'quiet' }, 'Reset section'); b.onclick = () => { for (const k of Object.keys(spec)) state.p[k] = structuredClone(spec[k].def); touch(level); renderPanel(); commit(); }; return b; };
const chips = (names, fn, deco) => el('div', { className: 'chips' }, ...names.map((n) => { const b = el('button', { type: 'button' }, n); deco?.(b, n); b.onclick = () => fn(n); return b; }));

function layerCard(l) {
  const E = EFFECTS[l.type], on = el('input', { type: 'checkbox', checked: l.on, id: `on${l.id}` });
  on.onchange = () => { l.on = on.checked; touch('scene'); commit(); };
  const del = el('button', { type: 'button', className: 'quiet', ariaLabel: `Remove ${E.label}` }, 'Remove');
  del.onclick = () => { state.layers = state.layers.filter((x) => x !== l); visitorCache.delete(l.id); activeLayer = null; setMode({ kind: 'move' }); touch('scene'); renderPanel(); commit(); $('#add')?.focus(); };
  const kids = [el('div', { className: 'row check' }, on, el('label', { htmlFor: `on${l.id}` }, 'On'), del)];
  if (l.type === 'stipple') {
    const f = el('input', { type: 'file', accept: 'image/*', id: `v${l.id}` });
    f.onchange = async () => { try { if (f.files[0]) { l.image = await fileToUrl(f.files[0]); touch('scene'); commit(); } } catch { say('Could not read that image.', true); } };
    kids.push(el('div', { className: 'row sel' }, el('label', { htmlFor: `v${l.id}` }, l.image ? 'Replace its image' : 'Choose its image'), f));
  }
  for (const [k, s] of Object.entries(E.p)) kids.push(control(s, () => l.v[k], (v) => { l.v[k] = v; }, 'scene', { layer: l, key: k }));
  const d = section(`l${l.id}`, E.label, ...kids); d.classList.add('card');
  d.onpointerenter = d.onfocusin = () => { if (activeLayer !== l) { activeLayer = l; redraw = true; } };
  d.onpointerleave = () => { if (activeLayer === l && !d.contains(document.activeElement)) { activeLayer = null; redraw = true; } };
  d.addEventListener('focusout', () => setTimeout(() => { if (activeLayer === l && !d.contains(document.activeElement) && !d.matches(':hover')) { activeLayer = null; redraw = true; } }));
  return d;
}
function renderPanel() {
  const photo = state.src.kind === 'image', top = $('#panel').scrollTop;
  const add = el('select', { id: 'add', ariaLabel: 'Add an effect' }, el('option', { value: '' }, 'Add an effect…'), ...Object.entries(EFFECTS).map(([k, e]) => el('option', { value: k }, e.label)));
  add.onchange = () => { if (!add.value) return; const l = makeLayer(add.value); state.layers.push(l); open.add(`l${l.id}`); activeLayer = l; if (['hole', 'void', 'tentacles', 'ribbon', 'sigil', 'stream'].includes(l.type) && !state.p.intro) state.p.intro = 4; restart(); touch('scene'); renderPanel(); commit(); $('#panel').querySelector(`#on${l.id}`)?.focus(); };
  const src = [chips(Object.keys(SAMPLES).map((k) => SAMPLES[k].label), (n) => useSample(Object.keys(SAMPLES).find((k) => SAMPLES[k].label === n)))];
  const editN = Object.keys(state.edits).length;
  if (editN) { const b = el('button', { type: 'button', className: 'quiet' }, 'Discard hand edits'); b.onclick = () => { state.edits = {}; touch('scene'); renderPanel(); commit(); }; src.push(b); }
  const photoKeys = photo ? PHOTO : { rot: PHOTO.rot, flip: PHOTO.flip };
  $('#panel').replaceChildren(
    section('source', 'Try a sample', ...src),
    section('photo', photo ? 'Photo to dots' : 'Dot map', ...group(photoKeys, 'convert'), resetBtn(photoKeys, 'convert')),
    section('color', 'Color', chips(Object.keys(PALETTES), (n) => { [state.p.bg, state.p.bright, state.p.highlight, state.p.dim, state.p.red] = PALETTES[n]; touch('scene'); renderPanel(); commit(); }, (b, n) => { const [bg, hi, , dim, red] = PALETTES[n]; b.style.cssText = `background:${bg};color:${hi};border-color:${dim};border-bottom-color:${red}`; }),
      ...group(COLOR, 'convert', photo ? [] : ['sat']), ...(photo ? [] : state.p.tint === 'photo' ? [el('p', { className: 'note' }, 'Photo colors need a photo source.')] : []), resetBtn(COLOR, 'convert')),
    section('dots', 'Dots and grid', ...group(DOTS, 'convert'), resetBtn(DOTS, 'convert')),
    section('frame', 'Frame', ...group(FRAME, 'scene'), (() => { const b = el('button', { type: 'button', className: 'quiet' }, 'Fit to subject'); b.onclick = fit; return b; })(), resetBtn(FRAME, 'scene')),
    section('effects', 'Effects', chips(Object.keys(PRESETS), usePreset), add, ...state.layers.map(layerCard)),
    section('motion', 'Motion', ...group(MOTION, 'scene'), resetBtn(MOTION, 'scene')));
  $('#panel').scrollTop = top;
  $('#play').textContent = playing ? 'Pause' : 'Play';
}
function fit() {                                                     // scale and centre on the dots themselves
  let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
  map.forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== ' ') { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); } }));
  if (x1 < 0) return;
  const p = state.p, [W, H] = p.size.split('x').map(Number), unit = Math.min(0.92 * H / (rows * p.py), 0.92 * W / (cols * p.px)), S = Math.min(0.92 * H / ((y1 - y0 + 1) * p.py), 0.92 * W / ((x1 - x0 + 1) * p.px));
  p.scale = clean(FRAME.scale, S / unit); p.panX = clean(FRAME.panX, -((x0 + x1 + 1) / 2 + 0.5 - cols / 2) * p.px * p.scale * unit / W); p.panY = clean(FRAME.panY, -((y0 + y1 + 1) / 2 - rows / 2) * p.py * p.scale * unit / H);
  touch('scene'); renderPanel(); commit();
}

// ---------- canvas tools ----------
const brush = () => +$('#brush').value;
function setMode(m) {
  mode = m; document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(m.kind === 'move' ? b.dataset.tool === 'move' : m.kind === 'paint' && b.dataset.tool === m.ch)));
  document.querySelectorAll('.place button[aria-pressed]').forEach((b) => b.removeAttribute('aria-pressed'));
  if (m.kind === 'pick') { m.btn.setAttribute('aria-pressed', 'true'); say(`${m.s.label}: ${{ region: 'drag a box on the picture', point: 'click the picture', path: 'draw a line on the picture', arms: 'drag from each root to its tip; Esc when done' }[m.s.t]}.`); if (matchMedia('(max-width: 820px)').matches) scrollTo({ top: 0 }); } else say('');
  ov.style.cursor = m.kind === 'move' ? 'grab' : 'crosshair'; $('#brushrow').hidden = m.kind !== 'paint'; redraw = true;
}
const pos = (e) => { const r = ov.getBoundingClientRect(); return [(e.clientX - r.left) * ov.width / r.width, (e.clientY - r.top) * ov.height / r.height]; };
function paint(e) {
  const [fx, fy] = toMap(pos(e)), c = Math.floor(fx * cols), r = Math.floor(fy * rows), b = brush(), ed = (state.edits[editKey()] ||= {});
  for (let j = r - b; j <= r + b; j++) for (let i = c - b; i <= c + b; i++) if (i >= 0 && i < cols && j >= 0 && j < rows) ed[`${i},${j}`] = mode.ch;
  touch('scene');
}
ov.onpointerdown = (e) => {
  if (e.button) return; ov.setPointerCapture(e.pointerId); const q = pos(e);
  mode.drag = { from: q, at: q, p0: [state.p.panX, state.p.panY], line: [q] };
  if (mode.kind === 'paint') paint(e); if (mode.kind === 'move') ov.style.cursor = 'grabbing';
};
ov.onpointermove = (e) => {
  const q = pos(e);
  if (mode.kind === 'paint') { const [fx, fy] = toMap(q); mode.hover = [Math.floor(fx * cols), Math.floor(fy * rows)]; redraw = true; if (mode.drag) paint(e); return; }
  const d = mode.drag; if (!d) return; d.at = q;
  if (mode.kind === 'move') { state.p.panX = clean(FRAME.panX, d.p0[0] + (q[0] - d.from[0]) / ov.width); state.p.panY = clean(FRAME.panY, d.p0[1] + (q[1] - d.from[1]) / ov.height); touch('scene'); return; }
  if (mode.s.t === 'region') { const a = toMap(d.from), b = toMap(q); mode.layer.v[mode.key] = clean(mode.s, [a[0], b[0], a[1], b[1], mode.layer.v[mode.key][4]]); touch('scene'); }
  else if (mode.s.t === 'path') { const l = d.line.at(-1); if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 14) d.line.push(q); }
  else if (mode.s.t === 'arms') d.line = [d.from, q];
  redraw = true;
};
ov.onpointerup = ov.onpointercancel = (e) => {
  const d = mode.drag; mode.drag = null; if (!d) return;
  if (mode.kind === 'move') { ov.style.cursor = 'grab'; renderPanel(); commit(); return; }
  if (mode.kind === 'paint') { renderPanel(); commit(); return; }
  const { s, layer, key } = mode, far = Math.hypot(d.at[0] - d.from[0], d.at[1] - d.from[1]) > 8, v = layer.v;
  if (e.type === 'pointercancel') { setMode({ kind: 'move' }); return; }
  if (s.t === 'point') v[key] = clean(s, toMap(d.at));
  else if (!far) { redraw = true; return; }
  else if (s.t === 'path') { const L = d.line, n = Math.min(8, L.length); v[key] = clean(s, Array.from({ length: n }, (_, i) => toMap(L[Math.round(i * (L.length - 1) / Math.max(1, n - 1))]))); }
  else if (s.t === 'arms') { const [x, y] = toMap(d.from), dx = d.at[0] - d.from[0], dy = d.at[1] - d.from[1]; v[key] = clean(s, [...v[key], arm(x, y, (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, Math.hypot(dx, dy) / scene.P, v.armW, v.armCurl)]); }
  touch('scene'); commit();
  if (s.t === 'arms') { const id = layer.id; renderPanel(); redraw = true; mode.btn = $('#panel').querySelector(`#on${id}`).closest('details').querySelector('.place button'); mode.btn.setAttribute('aria-pressed', 'true'); } else { setMode({ kind: 'move' }); renderPanel(); }
};
ov.onpointerleave = () => { if (mode.hover) { mode.hover = null; redraw = true; } };
ov.addEventListener('wheel', (e) => { e.preventDefault(); state.p.scale = clean(FRAME.scale, state.p.scale * Math.exp(-e.deltaY * 0.001)); touch('scene'); clearTimeout(ov.wt); ov.wt = setTimeout(() => { renderPanel(); commit(); }, 250); }, { passive: false });

// ---------- export ----------
function save(data, name, type) { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })), a = el('a', { href: u, download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); say(`Saved ${name}.`); }
const settled = () => scene.INTRO + Math.ceil(20 / scene.LOOP) * scene.LOOP;   // a loop start late enough that anything still growing has finished
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function svg() {                                                     // replay the current frame into a fake 2D context that writes SVG
  const out = [], [W, H] = [scene.W, scene.H]; let d = '';
  const n = (v) => +v.toFixed(2), g = { fillStyle: '', font: '', scale() {}, beginPath() { d = ''; }, moveTo(x, y) { d += `M${n(x)} ${n(y)}`; }, lineTo(x, y) { d += `L${n(x)} ${n(y)}`; }, closePath() { d += 'Z'; },
    arc(x, y, r) { this.c = `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${this.fillStyle}"/>`; }, fill() { out.push(d ? `<path d="${d}" fill="${this.fillStyle}"/>` : this.c); },
    fillRect(x, y, w, h) { out.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${this.fillStyle}"/>`); },
    fillText(s, x, y) { out.push(`<text x="${n(x)}" y="${n(y)}" fill="${this.fillStyle}">${esc(s)}</text>`); } };
  createScene(sceneData, { getContext: () => g }).render(tt);
  const size = (g.font.match(/([\d.]+)px/) || [])[1];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"${size ? ` font-family="Consolas, Menlo, monospace" font-weight="bold" font-size="${size}" text-anchor="middle" dominant-baseline="central"` : ''}>${out.join('')}</svg>`;
}
const html = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ASCII art</title>
<style>html,body{margin:0;background:${state.p.bg};height:100%}body{display:grid;place-items:center}canvas{width:100vw;max-width:100%;height:auto;max-height:100vh;object-fit:contain;display:block}</style>
</head><body><canvas id="c"></canvas>
<script>window.SCENE = ${JSON.stringify(sceneData).replace(/</g, '\\u003c')};</script>
<script>
/* engine: https://github.com/0xSero/ascii-art, MIT License, Copyright (c) 2026 Sherif (0xSero) */
${createScene}
${bootScene}
bootScene(window.SCENE);
</script></body></html>
`;
let recording = null;
async function video() {
  if (recording) { recording.stop = true; return; }
  if (!('VideoEncoder' in window)) { say('This browser cannot encode video. Try a current Chrome, Edge or Safari.', true); return; }
  const fps = +$('#fps').value, loops = +$('#loops').value, withIntro = $('#withIntro').checked, btn = $('#mp4'), job = (recording = { stop: false });
  btn.textContent = 'Cancel';
  try {
    const { Muxer, ArrayBufferTarget } = await import('./vendor/mp4-muxer.mjs');
    const c = document.createElement('canvas'), s = createScene(sceneData, c), { W, H, LOOP, INTRO } = s;
    const cfg = { codec: 'avc1.640033', width: W, height: H, bitrate: 24e6, framerate: fps };
    if (!(await VideoEncoder.isConfigSupported(cfg)).supported) throw new Error('no H.264 encoder here. Try Chrome, Edge or Safari');
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });
    let fail = null; const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { fail = e; } });
    enc.configure(cfg);
    const t0 = withIntro && INTRO ? 0 : INTRO + Math.ceil(20 / LOOP) * LOOP, N = Math.round(((withIntro ? INTRO : 0) + loops * LOOP) * fps);
    for (let k = 0; k < N; k++) {
      if (job.stop) { enc.close(); say('Video cancelled.'); return; }
      if (fail) throw fail;
      s.render(t0 + k / fps);
      const f = new VideoFrame(c, { timestamp: Math.round(k * 1e6 / fps), duration: Math.round(1e6 / fps) }); enc.encode(f, { keyFrame: k % (fps * 2) === 0 }); f.close();
      while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
      if (k % 5 === 0) { say(`Encoding ${Math.round(100 * k / N)}%`); await new Promise((r) => setTimeout(r)); }
    }
    await enc.flush(); if (fail) throw fail; muxer.finalize(); enc.close();
    save(new Blob([muxer.target.buffer], { type: 'video/mp4' }), 'ascii-art.mp4');
  } catch (e) { console.error(e); say(`Video failed: ${e.message}.`, true); } finally { recording = null; btn.textContent = 'MP4'; }
}
const EXPORT = {
  png: () => { const c = document.createElement('canvas'); createScene(sceneData, c, { dpr: +$('#pngx').value }).render(tt); c.toBlob((b) => (b ? save(b, 'ascii-art.png') : say('That size is too big for this browser.', true))); },
  svg: () => save(svg(), 'ascii-art.svg', 'image/svg+xml'), html: () => save(html(), 'ascii-art.html', 'text/html'), txt: () => save(`${map.join('\n')}\n`, 'ascii-art.map.txt', 'text/plain'),
  copy: async () => { try { await navigator.clipboard.writeText(map.join('\n')); say('Copied as text.'); } catch { say('The browser blocked the clipboard. Use TXT instead.', true); } },
  project: () => save(snapshot(), 'ascii-art.json', 'application/json'), mp4: video,
};

// ---------- wiring ----------
for (const [k, f] of Object.entries(EXPORT)) $(`#${k}`).onclick = f;
$('#file').onchange = (e) => { openFile(e.target.files[0]); e.target.value = ''; };
$('#undo').onclick = undo;
$('#reset').onclick = () => { Object.assign(state, { p: cleanAll(GLOBAL), layers: [], edits: {} }); if (state.src.kind === 'map') state.p.panX = 0; dirty = 'convert'; restart(); activeLayer = null; setMode({ kind: 'move' }); renderPanel(); commit(); };
$('#play').onclick = () => { playing = !playing; $('#play').textContent = playing ? 'Pause' : 'Play'; };
$('#replay').onclick = () => { tt = 0; redraw = true; };
$('#time').oninput = (e) => { playing = false; $('#play').textContent = 'Play'; tt = +e.target.value; redraw = true; };
document.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => setMode(b.dataset.tool === 'move' ? { kind: 'move' } : { kind: 'paint', ch: b.dataset.tool }); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') setMode({ kind: 'move' });
  const typing = e.target.matches?.('input[type=number], input[type=text], textarea');
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey && !typing) { e.preventDefault(); undo(); }
  if (e.key === ' ' && e.target === document.body) { e.preventDefault(); $('#play').click(); }
});
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => touch('scene'), 150); });
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('drop'); openFile(e.dataTransfer.files[0]); });
addEventListener('paste', (e) => {
  if (e.target.matches?.('input, textarea')) return;
  const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')), t = e.clipboardData.getData('text/plain');
  if (f) openFile(f); else if (t.includes('\n')) openText(t);
});

try { const s = localStorage.getItem('ascii.v1'); if (s) await restore(JSON.parse(s)); } catch (e) { console.warn('autosave ignored', e); }
if (state.src.kind === 'map' && !textToMap(state.src.text).length) await useSample('bust');
commit(); renderPanel(); requestAnimationFrame((t) => { last = t; tick(t); });
window.asciiApp = { state, get map() { return map; }, get scene() { return scene; }, get sceneData() { return sceneData; }, svg, html, EFFECTS, PRESETS, usePreset, useSample };

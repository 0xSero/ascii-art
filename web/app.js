/* global createScene, bootScene, glSink */
import { LATTICE, photoToMap, textToMap, rotateMap, stipple } from './convert.js';

// ---------- schema: every control, with its limits. Also what validates loaded projects. ----------
const num = (label, min, max, step, def, hint) => ({ t: 'num', label, min, max, step, def, hint });
const bool = (label, def, hint) => ({ t: 'bool', label, def, hint });
const color = (label, def) => ({ t: 'color', label, def });
const pick = (label, options, def, hint) => ({ t: 'pick', label, options, def, hint });
const text = (label, def, hint) => ({ t: 'text', label, def, hint });
const region = (label, ...def) => ({ t: 'region', label, def });                 // [x0, x1, y0, y1, ellipse], fractions of the subject's box
const point = (label, ...def) => ({ t: 'point', label, def });                   // [x, y], fractions of the subject's box
const arms = (label) => ({ t: 'arms', label, def: [] });                         // [{ x, y, angle, length, width, curl }]

const PHOTO = {
  cutout: bool('Cut out the subject', true, 'Finds the subject with a small model that runs in your browser. Nothing is uploaded.'),
  levels: bool('Auto levels', true, 'Stretches the subject to the full range, so dark photos still read.'),
  rows: num('Rows', 16, 140, 1, 64, 'More rows, more detail. 50–80 suits a head.'),
  detail: num('Detail', 0, 4, 0.05, 1, 'Brings out small features: eyes, lips, folds.'), mix: num('Local contrast', 0, 1.5, 0.05, 0.6, 'Raise it if you only see an outline.'), blur: num('Smoothing', 0, 16, 0.5, 3),
  top: num('Bright dots %', 2, 100, 1, 50), mid: num('Bright + dim %', 5, 100, 1, 88), hi: num('Highlights %', 0, 40, 1, 6), tones: num('Tones', 2, 9, 1, 2, '2 is the house style; more gives a halftone.'),
  bri: num('Brightness', -0.6, 0.6, 0.02, 0), contrast: num('Contrast', 0.2, 3, 0.05, 1), gamma: num('Gamma', 0.3, 3, 0.05, 1),
  draw: pick('Draw', { auto: 'What suits the ground', light: 'The light parts', dark: 'The dark parts' }, 'auto', 'Auto draws light on a dark ground and shadows on a light one, like ink on paper.'),
  cut: num('Shadow cutoff', 0, 0.7, 0.01, 0.05), bgTol: num('Remove plain backdrop', 0, 140, 1, 0, 'For flat or softly graded backdrops, without the model.'),
  rot: num('Rotate °', -180, 180, 1, 0), flip: bool('Flip horizontally', false),
  iso: bool('Isolate by tone', false, 'Keeps only tones inside a window, for pale figures on mid-gray.'), isoLo: num('Tone window low', 0, 1, 0.01, 0.38), isoHi: num('Tone window high', 0, 1, 0.01, 0.63), notBlue: bool('Ignore blue areas', false),
};
const RAMPS = { classic: '.:-=+*#%@', blocks: '░▒▓█', binary: '01', bullets: '·•●', lines: '-=≡', letters: 'ilcoaeOQM', kana: 'ｰﾆﾘｲｶﾈﾎｻ', custom: '' };
const DOTS = {
  shape: pick('Mark', { circle: 'Circle', square: 'Square', diamond: 'Diamond', ascii: 'Characters' }, 'circle'),
  ramp: pick('Characters', { classic: '.:-=+*#%@', blocks: '░▒▓█', binary: '01', bullets: '·•●', lines: '-=≡', letters: 'Letters', kana: 'Kana', custom: 'Your own' }, 'classic'), chars: text('Your characters, light to heavy', '.oO@'), glyph: num('Character size', 0.5, 2.5, 0.05, 1.2),
  rBig: num('Bright size', 1, 16, 0.1, 6.5), rDim: num('Dim size', 0.5, 16, 0.05, 2.85), dimDy: num('Dim nudge', -14, 14, 0.5, 7), sink: num('Shadow depth', 0, 1, 0.05, 0, 'How far the dark tones fade into the ground.'),
  px: num('Cell width', 8, 40, 0.1, +LATTICE.px.toFixed(1)), py: num('Cell height', 8, 60, 0.1, +LATTICE.py.toFixed(1)),
};
const COLOR = {
  bg: color('Ground', '#161616'), bright: color('Bright', '#f2f2f0'), highlight: color('Highlight', '#ffffff'), dim: color('Dim', '#70706e'), red: color('Accent', '#dc143c'),
  tint: pick('Tint the figure', { none: 'None', photo: 'Photo colors', gradient: 'Gradient' }, 'none'),
  tintAmt: num('Tint strength', 0, 1, 0.01, 0.85), sat: num('Photo saturation', 0, 4, 0.05, 1),
  gA: color('Gradient from', '#ff7a59'), gB: color('Gradient to', '#5f7bff'), gAng: num('Gradient angle °', 0, 360, 1, 90),
};
const FRAME = {
  size: pick('Canvas', { '1920x1080': 'Landscape 1920 × 1080', '1080x1080': 'Square 1080 × 1080', '1080x1350': 'Portrait 1080 × 1350', '1080x1920': 'Story 1080 × 1920' }, '1920x1080'),
  scale: num('Figure size', 0.1, 6, 0.01, 1), panX: num('Move across', -2, 2, 0.005, 0), panY: num('Move down', -2, 2, 0.005, 0),
};
const MOTION = {
  loop: num('Loop seconds', 2, 20, 1, 8), intro: num('Intro seconds', 0, 10, 0.5, 0, 'Plays once, before the loop.'),
  enter: pick('Entrance', { fade: 'Fade in', assemble: 'Assemble', scan: 'Scan down', type: 'Type on', none: 'Already there' }, 'fade'),
  shimmer: num('Shimmer', 0, 1, 0.01, 0.08), lightBand: bool('Light band', true),
  windAng: num('Wind direction °', 0, 360, 1, 198, '0 right, 90 down, 180 left, 270 up.'), windSpd: num('Wind strength', 0, 3, 0.05, 1.05), turb: num('Turbulence', 0, 3, 0.05, 0.9),
  seed: num('Random seed', 1, 999, 1, 11),
};
const GROUPS = { PHOTO, DOTS, COLOR, FRAME, MOTION };
const GLOBAL = Object.assign({}, ...Object.values(GROUPS));
if (Object.keys(GLOBAL).length !== Object.values(GROUPS).reduce((n, g) => n + Object.keys(g).length, 0)) throw new Error('two controls share a key');

// Effects. z orders them around the figure (1). build() turns GUI values into the engine's layer. Sizes are % of the subject's height
// (k.U px each), places are fractions of the subject's box, times are fractions of the intro: so a design survives any photo, grid or canvas.
const EFFECTS = {
  dust: { label: 'Dust in the wind', z: 2, p: { region: region('Where it comes apart', 0, 0.5, 0.1, 0.8, 0), density: num('Density', 0, 2, 0.05, 1), red: num('Accent streaks', 0, 0.5, 0.005, 0.035) },
    build: (v, k) => ({ region: k.reg(v.region), density: v.density, red: v.red }) },
  dissolve: { label: 'Dissolve and rebuild', z: 0, p: { hold: num('Stays whole', 0.1, 0.8, 0.05, 0.4), distance: num('Blown how far', 5, 150, 1, 55), swirl: num('Swirl', 0, 2, 0.05, 0.6), red: num('Accent dots', 0, 0.5, 0.01, 0.03) },
    build: (v, k) => ({ hold: v.hold, distance: v.distance * k.U, swirl: v.swirl, red: v.red }) },
  rain: { label: 'Rain or snow', z: 2, p: { rate: num('Drops per second', 5, 1200, 5, 420), speed: num('Speed', 0.08, 3, 0.01, 1.15), slant: num('Slant °', -45, 45, 1, 6), streak: num('Streak length', 0, 160, 2, 54), size: num('Drop size', 0.4, 3, 0.1, 1.2), sway: num('Sway', 0, 80, 1, 0), hit: num('Lands on the figure', 0, 1, 0.05, 0.8), front: num('Falls in front', 0, 1, 0.05, 0.15), splash: num('Splash', 0, 2, 0.1, 1), runoff: num('Runs down the figure', 0, 160, 2, 44), rest: num('Lingers, seconds', 0.1, 3, 0.05, 0.35), red: num('Accent drops', 0, 0.5, 0.005, 0.02) },
    build: (v) => ({ ...v }) },
  matrix: { label: 'Digital rain', z: 2, p: { density: num('Density', 0.1, 3, 0.05, 0.8), speed: num('Speed', 1, 8, 1, 3), tail: num('Tail', 2, 60, 1, 14), strength: num('Strength', 0, 1, 0.05, 0.7), floor: num('Figure between passes', 0, 1, 0.05, 0.5), red: num('Accent columns', 0, 0.5, 0.01, 0.02) },
    build: (v) => ({ ...v }) },
  scan: { label: 'Scan line', z: 0, p: { passes: num('Passes per loop', 1, 8, 1, 2), fade: num('Glow length', 0.05, 2, 0.05, 0.6), floor: num('Between passes', 0, 1, 0.05, 0.45), jitter: num('Jitter at the line', 0, 4, 0.1, 0.6) },
    build: (v, k) => ({ ...v, jitter: v.jitter * k.U }) },
  glitch: { label: 'Glitch', z: 0, p: { amount: num('How often', 0, 1, 0.05, 0.4), rate: num('Steps per second', 1, 20, 1, 7), reach: num('Jump', 0.5, 40, 0.5, 6) },
    build: (v, k) => ({ amount: v.amount, rate: v.rate, reach: v.reach * k.U / k.P }) },
  wave: { label: 'Wave', z: 0, p: { linear: bool('Straight wave', false, 'Off: ripples out from the point.'), at: point('Ripples from', 0.5, 0.45), angle: num('Straight wave angle °', 0, 360, 1, 60), length: num('Wavelength', 4, 150, 1, 28), cycles: num('Waves per loop', 1, 12, 1, 3), size: num('Dot size change', 0, 1, 0.05, 0.45), push: num('Push', 0, 8, 0.1, 0) },
    build: (v, k) => ({ ...v, at: k.pt(v.at), length: v.length * k.U, push: v.push * k.U }) },
  embers: { label: 'Embers', z: 2, p: { edge: bool('Only from the edge', true), region: region('Where they rise from', 0, 1, 0, 1, 0), density: num('Density', 0, 6, 0.05, 2.4), ambient: num('Sparks behind', 0, 800, 10, 220), size: num('Size', 0.3, 6, 0.1, 2.6), speed: num('Speed', 2, 40, 1, 9), rise: num('Rise direction °', 0, 360, 1, 272), red: num('Accent share', 0, 1, 0.01, 0.08), color: color('Ember color', '#e2b04a') },
    build: (v, k) => ({ edge: v.edge, region: k.reg(v.region), density: v.density, ambient: v.ambient, size: v.size, speed: v.speed, dir: [Math.cos(v.rise * Math.PI / 180), Math.sin(v.rise * Math.PI / 180)], red: v.red, color: v.color }) },
  orbit: { label: 'Orbit', z: 2, p: { center: point('Center', 0.5, 0.62), radius: num('Radius', 10, 250, 1, 76), width: num('Band width', 0, 0.9, 0.01, 0.2), tilt: num('Tilt °', 0, 90, 1, 73), roll: num('Roll °', -90, 90, 1, -12), count: num('Motes', 50, 4000, 50, 1100), thick: num('Thickness', 0, 0.4, 0.01, 0.03), cycles: num('Turns per loop', 1, 6, 1, 1), red: num('Accent motes', 0, 0.5, 0.01, 0.03) },
    build: (v, k) => ({ ...v, center: k.pt(v.center), radius: v.radius * k.U }) },
  halo: { label: 'Halo', z: 0, p: { center: point('Center', 0.5, 0.42), radius: num('Radius', 10, 250, 1, 68), inner: num('Inner edge', 0, 0.98, 0.01, 0.55), rings: num('Rings', 1, 24, 1, 8), pitch: num('Dot spacing', 5, 60, 1, 15), spin: num('Spin', 0, 30, 1, 4), waves: num('Ripples per loop', 0, 8, 1, 2), front: bool('In front of the figure', false), red: num('Accent dots', 0, 0.3, 0.005, 0.015) },
    build: (v, k) => ({ ...v, center: k.pt(v.center), radius: v.radius * k.U }) },
  stream: { label: 'Light beam', z: 2, p: { to: point('Aimed at', 0.5, 0.4), span: num('Width', 4, 300, 1, 124), count: num('Motes', 50, 6000, 50, 2600), funnel: num('Narrows to the point', 0, 1, 0.05, 0), through: bool('Passes through to the ground', true), front: num('In front of the figure', 0, 1, 0.05, 0.1), sway: num('Sway', 0, 20, 0.5, 1), speed: num('Speed', 1, 5, 1, 1), pulses: num('Pulses', 0, 6, 1, 2), pulseAmp: num('Pulse strength', 0, 3, 0.1, 1.2), red: num('Accent motes', 0, 0.5, 0.005, 0.02) },
    build: (v, k) => ({ to: k.pt(v.to), span: v.span * k.U, count: v.count, funnel: v.funnel, through: v.through, front: v.front, sway: v.sway * k.U, axisSway: v.sway * 0.4 * k.U, speed: v.speed, pulses: v.pulses, pulseAmp: v.pulseAmp, red: v.red, at: [0.05 * k.INTRO, 0.85 * k.INTRO] }) },
  tentacles: { label: 'Tentacles', z: 2, p: { arms: arms('Arms'), armW: num('New arm width', 2, 24, 0.2, 8.5), armCurl: num('New arm curl', -6, 6, 0.1, 3.2),
      region: region('Root area (random arms)', 0, 0.4, 0.1, 0.7, 1), count: num('Random arms (if none drawn)', 1, 14, 1, 6), a0: num('Fan from °', 0, 360, 1, 130), a1: num('Fan to °', 0, 360, 1, 280), len: num('Random length', 8, 110, 1, 46),
      writhe: num('Writhe', 0, 2, 0.05, 0.55), coil: num('Coil', 0, 1.5, 0.05, 0.4), curlPow: num('Curl start', 1, 6, 0.1, 2.6), body: num('Body light', 0, 1, 0.01, 0.22), light: num('Light angle °', 0, 360, 1, 225),
      split: num('Bright/dim split', 0.2, 0.9, 0.01, 0.5), highlight: num('Specular', 0.5, 1.5, 0.01, 0.78), lattice: bool('On the grid', true), suckers: bool('Suckers', true), shed: num('Specks off the tips', 0, 20, 1, 6), red: num('Accent specks', 0, 0.5, 0.01, 0.04) },
    build: (v, k) => ({ root: v.arms.length ? [-1e4, 1e4, -1e4, 1e4] : k.reg(v.region), count: v.count, angles: [v.a0, v.a1], length: [v.len * 0.7 * k.U, v.len * 1.3 * k.U], width: [v.armW * 0.7 * k.U, v.armW * 1.3 * k.U],
      ...(v.arms.length ? { items: v.arms.map((a) => ({ root: k.pt([a.x, a.y]), angle: a.angle, length: a.length * k.U, width: a.width * k.U, curl: a.curl })) } : {}),
      pitch: Math.max(2, 3 * k.S / 0.56), writhe: v.writhe, coil: v.coil, curlPow: v.curlPow, body: v.body, light: v.light, latticeSplit: v.split, highlight: v.highlight, suckers: v.suckers, tones: 2,
      ...(v.lattice ? { latticeRoot: [0.9, 1] } : {}), shed: v.shed, red: v.red, grow: [0.1 * k.INTRO, Math.max(0.3, 0.9 * k.INTRO - 1.2)] }) },
  hole: { label: 'Hole', z: 0, p: { region: region('Where it breaks', 0.06, 0.36, 0.26, 0.6, 1), ragged: num('Ragged edge', 0, 1, 0.05, 0.35), t0: num('Starts at (intro)', 0, 1, 0.05, 0.05), t1: num('Done at (intro)', 0, 1, 0.05, 0.5) },
    build: (v, k) => ({ region: k.reg(v.region), ragged: v.ragged, at: [v.t0 * k.INTRO, v.t1 * k.INTRO] }) },
  void: { label: 'Void', z: 0, p: { center: point('Center', 0.21, 0.43), radius: num('Radius', 1, 80, 0.5, 17), count: num('Stars', 20, 3000, 10, 1100), spiral: num('Spiral', -8, 8, 0.1, 3.2), aspect: num('Widen', 0.3, 3, 0.05, 0.8), red: num('Accent stars', 0, 1, 0.01, 0.03), t0: num('Starts at (intro)', 0, 1, 0.05, 0.1), t1: num('Done at (intro)', 0, 1, 0.05, 0.6) },
    build: (v, k) => ({ center: k.pt(v.center), radius: v.radius * k.U, count: v.count, spiral: v.spiral, aspect: v.aspect, red: v.red, at: [v.t0 * k.INTRO, v.t1 * k.INTRO] }) },
  sigil: { label: 'Sigil', z: 2, p: { at: point('Center', 0.5, 0.3), radius: num('Radius', 2, 120, 0.5, 20), rings: num('Rings', 1, 14, 1, 5), pitch: num('Dot spacing', 3, 30, 0.5, 8), red: num('Accent dots', 0, 1, 0.01, 0.05) },
    build: (v, k) => ({ at: k.pt(v.at), radius: v.radius * k.U, rings: v.rings, pitch: v.pitch, red: v.red, assemble: k.INTRO ? [0.15 * k.INTRO, 0.5 * k.INTRO / v.rings, 0.28 * k.INTRO] : [-99, 0, 0.9] }) },
  stipple: { label: 'Visitor (second image)', z: 2, p: { cutout: bool('Cut out its subject', true), at: point('Position', 0.02, 0.35), height: num('Height', 4, 150, 1, 42), pitch: num('Dot spacing', 3, 12, 0.1, 4.2), isoLo: num('Tone window low', 0, 1, 0.01, 0.05), isoHi: num('Tone window high', 0, 1, 0.01, 0.35), invert: bool('Invert tones', false), flip: bool('Flip', false), region: region('Assembles from', 0, 0.4, 0.1, 0.7, 0), births: num('Birth specks', 0, 800, 10, 200), breakFigure: bool('Breaks the figure', true), shed: num('Shed into wind', 0, 0.4, 0.01, 0.05) },
    build: (v, k, l) => { const data = visitorDots(l, k); return data.length ? { at: k.pt(v.at), data, from: k.reg(v.region), births: v.births, breakFigure: v.breakFigure, shed: v.shed } : null; } },
  specks: { label: 'Twinkling specks', z: 0, p: { count: num('Count', 0, 800, 10, 90) }, build: (v) => ({ count: v.count }) },
  // these three become options of the figure layer
  glow: { label: 'Glow point', fig: 'glows', p: { at: point('Where', 0.5, 0.35), r: num('Radius', 0.5, 30, 0.1, 2.6), color: color('Color', '#e02440'), cycles: num('Flashes per loop', 1, 8, 1, 2), amp: num('Strength', 0, 1, 0.02, 0.9), phase: num('Phase', 0, 6.28, 0.01, 0) }, build: (v, k) => ({ ...v, at: k.pt(v.at), r: v.r * k.U / k.P }) },
  fill: { label: 'Color flood', fig: 'fills', p: { at: point('Where', 0.5, 0.5), rx: num('Width', 0.5, 100, 0.5, 15), ry: num('Height', 0.5, 100, 0.5, 15), rot: num('Rotate °', -90, 90, 1, 0), color: color('Color', '#a85868'), strength: num('Strength', 0, 1, 0.01, 0.6), cycles: num('Waves per loop', 0, 6, 1, 1), floor: num('Minimum', 0, 1, 0.05, 0.55), freq: num('Wave tightness', 0, 0.6, 0.01, 0.05), pour: bool('Pour downward', false), sharp: bool('Sharper wave', false) },
    build: (v, k) => ({ ...v, at: k.pt(v.at), ellipse: [v.rx * k.U / k.P, v.ry * k.U / k.P] }) },
  pulse: { label: 'Answering pulse', fig: 'pulse', p: { at: point('Where', 0.5, 0.1), r: num('Radius', 2, 100, 1, 15) }, build: (v, k) => ({ pulseAt: k.pt(v.at), pulseR: v.r * k.U / k.P }) },
};

const PALETTES = { Charcoal: ['#161616', '#f2f2f0', '#ffffff', '#70706e', '#dc143c'], Paper: ['#efe9dc', '#1d1a16', '#000000', '#8c8476', '#c8371b'], Amber: ['#140d02', '#ffb000', '#ffe2a0', '#7a5200', '#ff4d1a'], Phosphor: ['#04120a', '#4dff88', '#d6ffe4', '#1c7a3e', '#f2ff5e'],
  Blueprint: ['#0d2a52', '#e6f0ff', '#ffffff', '#5f86bd', '#ff7a59'], Riso: ['#f7f3e8', '#0a5bd6', '#06337a', '#8fb4ec', '#ff4f7b'], Plum: ['#1c0f24', '#f5d0ff', '#ffffff', '#8a5a9c', '#ff3d7f'], Desert: ['#2a120c', '#ffb07c', '#ffe6c9', '#8f4a35', '#38c6c0'] };
// Looks: cells = how many cells tall the subject becomes (photos only; a text map keeps its own grid and cell shape)
const LOOKS = {
  Dots: { cells: 76, set: { sink: 0, shape: 'circle', tones: 2, top: 50, mid: 88, hi: 6, rBig: 6.5, rDim: 2.85, dimDy: 7, px: 19.3, py: 36.4 } },
  Halftone: { cells: 84, set: { sink: 0, shape: 'circle', tones: 9, top: 10, mid: 99, hi: 0, rBig: 9.6, rDim: 1.6, dimDy: 0, px: 20, py: 20 } },
  ASCII: { cells: 72, set: { sink: 0.3, shape: 'ascii', ramp: 'classic', glyph: 1.35, tones: 9, top: 20, mid: 99, hi: 6, rBig: 6.5, rDim: 2.85, dimDy: 0, px: 15.4, py: 25 } },
  Blocks: { cells: 58, set: { sink: 0.35, shape: 'ascii', ramp: 'blocks', glyph: 1.64, tones: 5, top: 26, mid: 96, hi: 0, rBig: 6.5, rDim: 2.85, dimDy: 0, px: 19.3, py: 34 } },
  Binary: { cells: 70, set: { sink: 0.45, shape: 'ascii', ramp: 'binary', glyph: 1.35, tones: 7, top: 22, mid: 92, hi: 8, rBig: 6.5, rDim: 3.6, dimDy: 0, px: 15.4, py: 24 } },
  Pixels: { cells: 76, set: { sink: 0.85, shape: 'square', tones: 9, top: 16, mid: 99, hi: 0, rBig: 9.2, rDim: 9.2, dimDy: 0, px: 20, py: 20 } },
  Weave: { cells: 78, set: { sink: 0.2, shape: 'diamond', tones: 6, top: 18, mid: 98, hi: 0, rBig: 8.6, rDim: 2.2, dimDy: 0, px: 20, py: 20 } },
  Fine: { cells: 112, set: { sink: 0.2, shape: 'circle', tones: 5, top: 30, mid: 96, hi: 5, rBig: 8, rDim: 2.4, dimDy: 0, px: 19.3, py: 22 } },
};
const arm = (x, y, angle, length, width, curl) => ({ x, y, angle, length, width, curl });
const SPECKS = ['specks', {}];
// Motion presets. room: how far the figure steps aside for what leaves it (fraction of the canvas, only until you frame it yourself).
const PRESETS = {
  Still: { layers: [] },
  Dust: { room: 0.1, layers: [SPECKS, ['dust', {}]] },
  Rain: { intro: 2, layers: [['rain', {}]] },
  Snow: { intro: 2, layers: [['rain', { rate: 70, speed: 0.17, slant: 4, streak: 0, size: 2, sway: 26, hit: 0.85, front: 0.25, splash: 0, runoff: 0, rest: 1.6, red: 0 }]] },
  Matrix: { intro: 2, layers: [['matrix', {}]] },
  Dissolve: { loop: 10, layers: [SPECKS, ['dissolve', {}]] },
  Assemble: { intro: 3.5, enter: 'assemble', layers: [SPECKS, ['wave', { size: 0.2, cycles: 1, length: 60 }]] },
  Scan: { intro: 2, enter: 'scan', layers: [['scan', {}]] },
  Ripple: { layers: [['wave', { push: 1.1, size: 0.5 }]] },
  Sweep: { layers: [['wave', { linear: true, size: 0.6, length: 70, cycles: 2 }]] },
  Glitch: { layers: [['glitch', {}]] },
  Orbit: { intro: 2.5, layers: [SPECKS, ['orbit', {}]] },
  Halo: { intro: 3, layers: [['halo', {}]] },
  Embers: { layers: [['embers', {}]] },
  Beam: { intro: 2, layers: [['stream', {}]] },
  Tentacles: { intro: 4, room: 0.13, layers: [['specks', { count: 120 }], ['hole', { region: [0.12, 0.29, 0.35, 0.45, 1], ragged: 0.2 }], ['void', { center: [0.205, 0.4], radius: 5.4, aspect: 1.6, count: 420, spiral: 1.6, red: 0 }], ['dust', { density: 0.3 }],
    ['tentacles', { region: [0, 0.2, 0.15, 0.6, 1], arms: [arm(0.07, 0.57, 126, 46, 8.4, -2.6), arm(0.02, 0.41, 158, 56, 9.2, 3.8), arm(0.02, 0.27, 184, 70, 10.4, -3.8), arm(0.05, 0.18, 204, 48, 8.4, -2.8), arm(0.15, 0.16, 228, 24, 6.2, 3.8), arm(0.16, 0.39, 172, 23, 4, 5)] }]] },
  Void: { intro: 3, layers: [SPECKS, ['hole', {}], ['void', {}], ['dust', { region: [0, 0.4, 0.2, 0.7, 0], density: 0.25 }]] },
};
const WIND = { windAng: 198, windSpd: 1.05, turb: 0.9 }, FIRST = { look: 'Halftone', preset: 'Rain' };
const SAMPLES = { head: { label: 'Head', img: 'web/samples/head.webp' }, youth: { label: 'Youth', img: 'web/samples/youth.webp' }, horse: { label: 'Horse', img: 'web/samples/horse.webp', set: { tint: 'photo', sat: 1.5 } }, bust: { label: 'Skull bust', map: 'examples/bust-skull.map.txt' } };

// ---------- validation ----------
const fin = (v, a, b, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(b, Math.max(a, +v)) : d);
function clean(s, v) {
  if (v === undefined) return structuredClone(s.def);
  switch (s.t) {
    case 'num': return fin(v, s.min, s.max, s.def);
    case 'bool': return !!v;
    case 'color': return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : s.def;
    case 'pick': return Object.hasOwn(s.options, v) ? v : s.def;
    case 'text': { const c = typeof v === 'string' ? [...v.replace(/[\s\p{C}]/gu, '')].slice(0, 24).join('') : ''; return c || s.def; }
    case 'region': { if (!Array.isArray(v)) return [...s.def]; const [a, b, c, d] = [0, 1, 2, 3].map((i) => fin(v[i], -2, 3, s.def[i])); return [Math.min(a, b), Math.max(a, b), Math.min(c, d), Math.max(c, d), v[4] ? 1 : 0]; }
    case 'point': return Array.isArray(v) ? [0, 1].map((i) => fin(v[i], -2, 3, s.def[i])) : [...s.def];
    case 'arms': return Array.isArray(v) ? v.slice(0, 24).filter((a) => a && typeof a === 'object').map((a) => arm(fin(a.x, -2, 3, 0.5), fin(a.y, -2, 3, 0.5), fin(a.angle, -360, 720, 180), fin(a.length, 1, 160, 40), fin(a.width, 1, 30, 8), fin(a.curl, -8, 8, 0))) : [];
  }
}
const cleanAll = (spec, v = {}) => Object.fromEntries(Object.entries(spec).map(([k, s]) => [k, clean(s, v?.[k])]));
let nextId = 1;
const makeLayer = (type, v, on = true, image = null) => ({ id: nextId++, type, on, image, v: cleanAll(EFFECTS[type].p, v) });
const isDataImg = (s) => typeof s === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(s);

// ---------- state ----------
const $ = (q) => document.querySelector(q);
const state = { p: cleanAll(GLOBAL), layers: [], edits: {}, src: { kind: 'map', text: '' }, framed: false, preset: '' };  // src: {kind:'map', text} | {kind:'image', url}; framed: the person placed the figure
const images = new Map(), cuts = new Map(), finding = new Map();                               // url -> <canvas> decoded; url -> <canvas> with the subject mask (null: none found); url -> running search
let base = { map: [''], cols: 1, colors: null }, map = [''], cols = 1, rows = 1, box = { x0: 0, y0: 0, w: 1, h: 1 }, scene = null, sceneData = null;
let dirty = 'convert', reframe = null, panelStale = false, freshUrl = '', tt = 0, playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, last = 0, redraw = true;   // reframe: null | 'fit' | 'auto' (also choose Rows)
let mode = { kind: 'move' }, activeLayer = null, buildFailed = false, photoLook = FIRST.look;   // photoLook: the look to return to when a photo follows a text map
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
// The photo with everything but its subject transparent, into cuts. Null there when no clear subject was found or the model cannot load.
function findSubject(url) {
  if (!finding.has(url)) finding.set(url, (async () => {
    const img = images.get(url); say('Finding the subject… (the first time loads about 8 MB)');
    try {
      const { subjectMask } = await import('./cutout.js'), { mask, share } = await subjectMask(img);
      if (share < 0.012 || share > 0.97) { say('No clear subject found, so the whole photo is used.'); cuts.set(url, null); return; }
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0); g.globalCompositeOperation = 'destination-in'; g.imageSmoothingQuality = 'high'; g.drawImage(mask, 0, 0, c.width, c.height);
      cuts.set(url, c); say('');
    } catch (e) { console.warn(e); cuts.set(url, null); say('The subject finder could not load, so the whole photo is used.', true); }
  })());
  return finding.get(url);
}
// What kind of picture is it? Decides how a newly opened photo is set up.
function analyse(img) {
  const k = Math.min(1, 160 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k)), d = pixels(img, w, h, false, 0, img.width, img.height);
  let clear = 0, sat = 0, mids = 0, inkN = 0, n = 0; const edge = [], body = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (d[i + 3] < 128) { clear++; continue; }
    n++; sat += Math.max(r, g, b) - Math.min(r, g, b); body.push(l); if (x < 3 || y < 3 || x >= w - 3 || y >= h - 3) edge.push(l);
    if (l < 0.8) { inkN++; if (l > 0.3) mids++; }
  }
  const q = (a, p) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * p)] ?? 0, alpha = clear > 0.02 * w * h;
  const ink = !alpha && q(edge, 0.1) > 0.8 && sat / n < 0.07 && inkN > 0.004 * n && inkN < 0.5 * n && mids < 0.45 * inkN;   // line art on paper
  return { alpha, draw: ink || (alpha && q(body, 0.9) < 0.25) ? 'dark' : alpha && q(body, 0.1) > 0.85 ? 'light' : 'auto', ink };   // a black or white logo on nothing must not vanish
}

// ---------- photo -> map ----------
const MAXPX = 3e5, MAXCOLS = 260, MAXCELLS = 26000, waiting = new Set();
const lum = (h) => 0.299 * parseInt(h.slice(1, 3), 16) + 0.587 * parseInt(h.slice(3, 5), 16) + 0.114 * parseInt(h.slice(5, 7), 16);
const drawsDark = (p) => p.draw === 'dark' || (p.draw === 'auto' && lum(p.bg) > lum(p.bright));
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
    const m = rotateMap(textToMap(state.src.text), p.rot, p.px, p.py), w = Math.max(1, ...m.map((r) => r.length));
    base = { map: p.flip ? m.map((r) => [...r.padEnd(w)].reverse().join('').trimEnd()) : m, cols: w, colors: null };
    if (!base.map.length) base.map = [''];
    return;
  }
  const url = state.src.url; let img = images.get(url);
  if (p.cutout && cuts.has(url)) img = cuts.get(url) || img;
  else if (p.cutout && !waiting.has(url)) { waiting.add(url); findSubject(url).then(() => { if (state.src.url !== url) return; dirty = 'convert'; if (freshUrl === url && !state.framed) reframe = 'auto'; settle(); }); }
  const t = p.rot * Math.PI / 180, W = Math.abs(img.width * Math.cos(t)) + Math.abs(img.height * Math.sin(t)), H = Math.abs(img.width * Math.sin(t)) + Math.abs(img.height * Math.cos(t));
  let n = p.rows; const nc = (r) => Math.max(1, Math.floor(r * p.py * W / H / p.px));
  while (n > 4 && (nc(n) > MAXCOLS || nc(n) * n > MAXCELLS)) n--;    // ponytail: caps panoramas so one slider can't freeze the tab; a worker would lift it
  const fw = n * p.py * W / H, fh = n * p.py, s = Math.min(1, Math.sqrt(MAXPX / (fw * fh))), w = Math.max(1, Math.floor(fw * s)), h = Math.max(1, Math.floor(fh * s));
  base = photoToMap(pixels(img, w, h, p.flip, p.rot, W, H), w, h, n, nc(n), s, { ...p, invert: drawsDark(p) });
}
const editKey = () => `${base.cols}x${base.map.length}`;            // hand edits belong to one grid size, so changing Rows and back loses nothing
function applyEdits() {
  cols = base.cols; rows = base.map.length;
  const e = state.edits[editKey()], grid = base.map.map((r) => [...r.padEnd(cols)]);
  if (e) for (const [k, ch] of Object.entries(e)) { const [c, r] = k.split(',').map(Number); if (grid[r] && c >= 0 && c < cols) grid[r][c] = ch; }
  map = grid.map((r) => r.join('').trimEnd()); box = bounds();
}
function bounds() {                                                  // the subject's box in cells, ignoring the odd stray dot
  const cx = new Uint32Array(cols), cy = new Uint32Array(rows); let n = 0;
  map.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== ' ') { cx[i]++; cy[j]++; n++; } });
  if (!n) return { x0: 0, y0: 0, w: cols, h: rows };
  const span = (a) => { let lo = 0, hi = a.length - 1, s = 0; while (s + a[lo] <= n * 0.004) s += a[lo++]; s = 0; while (s + a[hi] <= n * 0.004) s += a[hi--]; return [lo, hi]; }, [x0, x1] = span(cx), [y0, y1] = span(cy);
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const unit = (W, H) => Math.min(0.92 * H / (rows * state.p.py), 0.92 * W / (cols * state.p.px));   // lattice scale at which the whole grid fits the canvas
const canvasSize = () => state.p.size.split('x').map(Number);
function cellsTall(n) {                                              // choose Rows so the subject (not the photo) is n cells tall
  const p = state.p; if (state.src.kind !== 'image') return;
  for (let k = 0; k < 2; k++) { const r = clean(PHOTO.rows, Math.round(p.rows * n / box.h)); if (r === p.rows) break; p.rows = r; convert(); applyEdits(); }
}
function fit() {                                                     // size and centre the subject; one cut off by the photo's bottom edge stands on the frame instead of floating
  const p = state.p, [W, H] = canvasSize(), u = unit(W, H), b = box, sits = state.src.kind === 'image' && b.y0 + b.h >= rows - 1 && b.y0 > 1;
  p.scale = clean(FRAME.scale, Math.min((sits ? 0.93 : 0.9) * H / (b.h * p.py), 0.9 * W / (b.w * p.px)) / u);
  const P = p.px * p.scale * u, Q = p.py * p.scale * u;
  p.panX = clean(FRAME.panX, -(b.x0 + b.w / 2 + 0.5 - cols / 2) * P / W + (PRESETS[state.preset]?.room || 0));
  p.panY = clean(FRAME.panY, sits ? 0.5 - (b.y0 + b.h + 0.1 - rows / 2) * Q / H : -(b.y0 + b.h / 2 + 0.1 - rows / 2) * Q / H);
}
function tints() {
  const p = state.p, needGold = state.layers.some((l) => l.on && l.type === 'embers'), photo = p.tint === 'photo' && base.colors, grad = p.tint === 'gradient';
  if (!photo && !grad && !needGold) return null;
  const out = {}, rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), A = rgb(p.gA), B = rgb(p.gB), cs = Math.cos(p.gAng * Math.PI / 180), sn = Math.sin(p.gAng * Math.PI / 180), ext = (Math.abs(cs) + Math.abs(sn)) / 2 || 1;
  map.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch === ' ') return;
    let c = [1, 1, 1], s = 0;
    if (photo) { const k = (j * cols + i) * 3, m = Math.max(base.colors[k], base.colors[k + 1], base.colors[k + 2]); if (m > 0.02) { c = [0, 1, 2].map((q) => base.colors[k + q] / m); s = p.tintAmt; } }
    else if (grad) { const u = Math.min(1, Math.max(0, (((i + 0.5 - box.x0) / box.w - 0.5) * cs + ((j + 0.5 - box.y0) / box.h - 0.5) * sn) / ext / 2 + 0.5)); c = A.map((a, q) => a + (B[q] - a) * u); s = p.tintAmt; }
    out[`${i},${j}`] = [...c.map((x) => +x.toFixed(3)), s, needGold ? 1 : 0];
  }));
  return out;
}

// ---------- map -> scene ----------
const visitorCache = new Map();
function visitorDots(l, k) {
  let img = l.image && images.get(l.image); if (!img) return [];
  if (l.v.cutout && cuts.has(l.image)) img = cuts.get(l.image) || img;
  else if (l.v.cutout && !analyse(img).alpha) { if (!waiting.has(l.image)) { waiting.add(l.image); findSubject(l.image).then(() => touch('scene')); } return []; }
  const v = l.v, h = Math.max(8, Math.min(1400, Math.round(v.height * k.U))), w = Math.max(8, Math.min(1600, Math.round(img.width * h / img.height)));
  const key = [l.image.length, l.image.slice(-60), w, h, v.pitch, v.isoLo, v.isoHi, v.cutout, v.invert, v.flip, state.p.seed].join('|');
  if (visitorCache.get(l.id)?.key !== key) visitorCache.set(l.id, { key, data: stipple(pixels(img, w, h, v.flip, 0, img.width, img.height), w, h, { iso: true, ...v }, state.p.seed) });
  return visitorCache.get(l.id).data;
}
const rampChars = () => [...(state.p.ramp === 'custom' ? state.p.chars : RAMPS[state.p.ramp])];
function buildScene() {
  const p = state.p, [W, H] = canvasSize(), INTRO = p.intro, S = p.scale * unit(W, H), P = p.px * S, Q = p.py * S, b = box;
  const fx = (x) => b.x0 + x * b.w - 0.5, fy = (y) => b.y0 + y * b.h - 0.5;
  const k = { S, P, Q, INTRO, U: b.h * Q / 100, pt: ([x, y]) => [fx(x), fy(y)], reg: ([x0, x1, y0, y1, e]) => e
    ? { center: [fx((x0 + x1) / 2), fy((y0 + y1) / 2)], radius: [Math.max(0.5, (x1 - x0) / 2 * b.w), Math.max(0.5, (y1 - y0) / 2 * b.h)] }
    : [Math.ceil(fx(x0)), Math.floor(fx(x1)), Math.ceil(fy(y0)), Math.floor(fy(y1))] };
  const fig = { type: 'figure', shimmer: p.shimmer, lightBand: p.lightBand, instant: p.enter === 'none', enter: p.enter, fills: [], glows: [] }, ls = [];
  for (const l of state.layers) {
    if (!l.on) continue;
    const E = EFFECTS[l.type], o = E.build(l.v, k, l);
    if (!o) continue;
    if (E.fig === 'pulse') Object.assign(fig, o); else if (E.fig) fig[E.fig].push(o); else ls.push({ z: E.z, o: { type: l.type, ...o } });
  }
  ls.push({ z: 1, o: fig }); ls.sort((x, y) => x.z - y.z);
  const t = tints(), ang = p.windAng * Math.PI / 180;
  return { title: 'ASCII art', size: [W, H], loop: p.loop, intro: INTRO, seed: p.seed, shape: p.shape, ...(p.shape === 'ascii' ? { ramp: rampChars().join(''), glyph: p.glyph } : {}),
    colors: { bg: p.bg, bright: p.bright, highlight: p.highlight, dim: p.dim, red: p.red },
    lattice: { px: p.px, py: p.py, dim_dy: p.dimDy, r_big: p.rBig, r_dim: p.rDim },
    figure: { map: map.join('\n'), scale: S, cx: W / 2 + p.panX * W, centerCol: cols / 2, dy: p.panY * H, sink: p.sink, ...(t ? { tints: t } : {}) },
    wind: { dir: [Math.cos(ang) * p.windSpd, Math.sin(ang) * p.windSpd], turb: p.turb }, layers: ls.map((x) => x.o) };
}
function rebuild() {
  const t0 = performance.now();
  try {
    if (dirty === 'convert') convert();
    applyEdits();
    if (reframe) { if (reframe === 'auto') cellsTall(LOOKS[look()]?.cells || 64); reframe = null; fit(); panelStale = true; }
    sceneData = buildScene();
    const dpr = Math.min(2, Math.max(0.5, (ov.clientWidth || 960) * devicePixelRatio / sceneData.size[0]));   // preview at screen size, exports at full size
    scene = createScene(sceneData, cv, { dpr, gpu: true }); if (buildFailed) say(''); buildFailed = false;     // throws only on an effect that has nothing to attach to
  } catch (e) {
    buildFailed = true; console.warn(e);
    say(/root region/.test(e.message) ? 'The tentacle root area has no dots in it. Move it onto the figure.' : `Could not draw that: ${e.message}`, true);
    if (!scene) scene = createScene({ ...buildScene(), layers: [{ type: 'figure' }] }, cv, { gpu: true });
  }
  dirty = null; redraw = true;
  const [W, H] = [scene.W, scene.H]; if (ov.width !== W || ov.height !== H) { ov.width = W; ov.height = H; }
  $('#wrap').style.setProperty('--ar', W / H);
  $('#info').textContent = `${cols} × ${rows} cells · ${map.join('').replace(/ /g, '').length.toLocaleString()} dots · ${Math.round(performance.now() - t0)} ms`;
  $('#time').max = scene.INTRO + scene.LOOP;
  if (panelStale) { panelStale = false; renderPanel(); }
}
const settle = () => { rebuild(); renderPanel(); commit(true); };    // finish a change that completed on its own (a mask arriving): folds into the last undo step
const look = () => Object.keys(LOOKS).find((n) => Object.entries(LOOKS[n].set).every(([k, v]) => ['px', 'py'].includes(k) || state.p[k] === v));
const shown = () => (tt < scene.INTRO ? tt : scene.INTRO + ((tt - scene.INTRO) % scene.LOOP));
const toCanvas = ([x, y]) => [scene.OX + (box.x0 + x * box.w + 0.5) * scene.P, scene.OY + (box.y0 + y * box.h + 0.1) * scene.Q];
const toCell = ([X, Y]) => [Math.floor((X - scene.OX) / scene.P - 0.5), Math.floor((Y - scene.OY) / scene.Q - 0.1)];
const toFrac = ([X, Y]) => [((X - scene.OX) / scene.P - 0.5 - box.x0) / box.w, ((Y - scene.OY) / scene.Q - 0.1 - box.y0) / box.h];
const pct = () => box.h * scene.Q / 100;                            // px per 1 % of the subject's height
function tick(now) {
  if (dirty) rebuild();
  if (playing) { tt += Math.min(0.1, (now - last) / 1000); redraw = true; }
  last = now;
  if (redraw) { scene.render(tt); redraw = false; const t = shown(); $('#time').value = t; $('#clock').textContent = `${t.toFixed(1)}s${t < scene.INTRO ? ' intro' : ''}`; drawOverlay(); }
  requestAnimationFrame(tick);
}
function drawOverlay() {
  og.clearRect(0, 0, ov.width, ov.height);
  const l = (mode.kind === 'pick' && mode.layer) || activeLayer, accent = '#ff5c77';
  if (l && state.layers.includes(l)) {
    const px = ov.width / (ov.clientWidth || ov.width); og.setLineDash([6 * px, 5 * px]);
    const stroke = () => { og.strokeStyle = '#000'; og.lineWidth = 4 * px; og.stroke(); og.strokeStyle = accent; og.lineWidth = 2 * px; og.stroke(); };
    const cross = (q) => { const [x, y] = toCanvas(q); og.beginPath(); og.arc(x, y, 9 * px, 0, 7); og.moveTo(x - 16 * px, y); og.lineTo(x + 16 * px, y); og.moveTo(x, y - 16 * px); og.lineTo(x, y + 16 * px); stroke(); };
    for (const [k, s] of Object.entries(EFFECTS[l.type].p)) {
      const v = l.v[k];
      if (s.t === 'region' && !l.v.arms?.length) { const [x0, y0] = toCanvas([v[0], v[2]]), [x1, y1] = toCanvas([v[1], v[3]]); og.beginPath(); if (v[4]) og.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, 7); else og.rect(x0, y0, x1 - x0, y1 - y0); stroke(); }
      if (s.t === 'point' && !l.v.linear) cross(v);
      if (s.t === 'arms') for (const a of v) { const [x, y] = toCanvas([a.x, a.y]), t = a.angle * Math.PI / 180, n = a.length * pct(); og.beginPath(); og.moveTo(x, y); og.lineTo(x + Math.cos(t) * n, y + Math.sin(t) * n); stroke(); og.setLineDash([]); og.beginPath(); og.arc(x, y, 7 * px, 0, 7); stroke(); og.setLineDash([6 * px, 5 * px]); }
    }
    if (mode.kind === 'pick' && mode.drag?.line && mode.s.t === 'arms') { og.beginPath(); mode.drag.line.forEach((q, i) => og[i ? 'lineTo' : 'moveTo'](...q)); stroke(); }
  }
  og.setLineDash([]);
  if (mode.kind === 'paint' && mode.hover) { const [c, r] = mode.hover, b = brush(); og.strokeStyle = accent; og.lineWidth = 2; og.strokeRect(scene.OX + (c - b + 0.5) * scene.P, scene.OY + (r - b + 0.1) * scene.Q, (2 * b + 1) * scene.P, (2 * b + 1) * scene.Q); }
}

// ---------- history, save, load ----------
const snapshot = () => JSON.stringify({ v: 2, p: state.p, layers: state.layers, edits: state.edits, src: state.src, framed: state.framed, preset: state.preset });
let history = [], now = '', saveTimer;
function commit(merge) {                                             // call after a finished change (slider released, stroke done...)
  const s = snapshot(); if (s === now) return;
  if (now && !merge) { history.push(now); if (history.length > 60) history.shift(); }
  now = s; $('#undo').disabled = !history.length;
  clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem('ascii.v2', now); } catch { localStorage.removeItem('ascii.v2'); } }, 400);  // a photo can exceed the quota: then there is just no autosave
}
async function restore(o) {                                          // validates everything; used by undo, autosave and project files
  if (!o?.p || typeof o.p !== 'object') throw new Error('not a project file');
  let src = { kind: 'map', text: typeof o.src?.text === 'string' ? o.src.text.slice(0, 200000) : '' };
  const okUrl = (u) => isDataImg(u) || Object.values(SAMPLES).some((s) => s.img && s.img === u);
  if (o.src?.kind === 'image' && okUrl(o.src.url)) { await decode(o.src.url); src = { kind: 'image', url: o.src.url }; } else if (!textToMap(src.text).length) throw new Error('it has no picture in it');
  const layers = [];
  for (const l of Array.isArray(o.layers) ? o.layers.slice(0, 40) : []) if (l && Object.hasOwn(EFFECTS, l.type)) {
    const image = isDataImg(l.image) ? l.image : null; if (image) await decode(image);
    layers.push(makeLayer(l.type, l.v, l.on !== false, image));
  }
  const edits = {};
  for (const [k, e] of Object.entries(o.edits || {}).slice(0, 50)) if (/^\d+x\d+$/.test(k) && e && typeof e === 'object') edits[k] = Object.fromEntries(Object.entries(e).filter(([q, ch]) => /^\d+,\d+$/.test(q) && /^[#.@1-8 ]$/.test(ch)));
  const p = cleanAll(GLOBAL, o.p); if (o.p.cutout === undefined) Object.assign(p, { cutout: false, levels: false, detail: 0, draw: o.p.invert ? 'dark' : 'light' });   // saved before these existed: keep its look
  Object.assign(state, { p, layers, edits, src, framed: o.framed !== false, preset: Object.hasOwn(PRESETS, o.preset ?? '') ? o.preset : '' });
  activeLayer = null; setMode({ kind: 'move' }); dirty = 'convert'; reframe = null; freshUrl = ''; renderPanel();
}
async function undo() { if (!history.length) return; now = history.pop(); await restore(JSON.parse(now)); $('#undo').disabled = !history.length; say('Undone.'); }

// ---------- sources ----------
async function imgToUrl(c) {                                         // at most 1600 px, encoded off the main thread; a data URL so it can live in a project file
  const k = Math.min(1, 1600 / Math.max(c.width, c.height)), q = document.createElement('canvas'); q.width = Math.max(1, Math.round(c.width * k)); q.height = Math.max(1, Math.round(c.height * k)); q.getContext('2d').drawImage(c, 0, 0, q.width, q.height);
  const blob = await new Promise((r) => q.toBlob(r, 'image/webp', 0.9)); if (!blob) throw new Error('the image is too large');
  return new Promise((r, no) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => no(fr.error); fr.readAsDataURL(blob); });
}
async function fileToUrl(f) {
  const u = URL.createObjectURL(f);
  try { const c = await decode(u); images.delete(u); const d = await imgToUrl(c); images.set(d, c); return d; } finally { URL.revokeObjectURL(u); }
}
function startPhoto(url, set = {}) {                                 // a newly opened photo: fresh conversion settings; the current look, colors and effects stay
  const p = state.p, kind = analyse(images.get(url));
  if (state.src.kind === 'map') Object.assign(p, LOOKS[photoLook].set);
  state.src = { kind: 'image', url }; state.edits = {}; state.framed = false; freshUrl = url;
  for (const k of Object.keys(PHOTO)) if (!['tones', 'top', 'mid', 'hi'].includes(k)) p[k] = structuredClone(PHOTO[k].def);
  Object.assign(p, { cutout: !kind.alpha && !kind.ink, draw: kind.draw }, kind.ink ? { cut: 0.25, detail: 0, mix: 0.2 } : {}, set);
  dirty = 'convert'; reframe = 'auto'; restart(); rebuild(); renderPanel(); commit();
}
function startText(t) {
  if (!textToMap(t).length) { say('That text has no characters to draw.', true); return; }
  state.src = { kind: 'map', text: t.slice(0, 200000) }; state.edits = {}; state.framed = false; Object.assign(state.p, LOOKS.Dots.set, { rot: 0, flip: false });   // text maps are drawn for the house lattice
  dirty = 'convert'; reframe = 'fit'; restart(); rebuild(); renderPanel(); commit();
}
async function openFile(f) {
  if (!f) return;
  try {
    if (f.type.startsWith('image/')) { startPhoto(await fileToUrl(f)); return; }
    if (f.size > 12e6) throw new Error('that file is too big');
    const t = await f.text();
    if (/\.json$/i.test(f.name)) { await restore(JSON.parse(t)); restart(); commit(); say('Project loaded.'); } else startText(t);
  } catch (e) { say(`Could not open ${f.name || 'that'}: ${e.message || 'not a readable image'}`, true); }
}
async function useSample(id) {
  const s = SAMPLES[id];
  try {
    Object.assign(state.p, { tint: 'none', sat: 1 });
    if (s.img) { await decode(s.img); startPhoto(s.img, s.set); } else { const r = await fetch(s.map); if (!r.ok) throw new Error(r.status); startText(await r.text()); }
  } catch (e) { say(`Could not load the sample: ${e.message}`, true); }
}
function usePreset(name, quiet) {
  const s = PRESETS[name]; state.preset = name; state.layers = s.layers.map(([t, v]) => makeLayer(t, v));
  Object.assign(state.p, { intro: s.intro || 0, enter: s.enter || 'fade', loop: s.loop || MOTION.loop.def }, WIND);
  activeLayer = null; setMode({ kind: 'move' }); touch('scene'); if (!state.framed) reframe = 'fit'; restart();
  if (!quiet) { rebuild(); renderPanel(); commit(); }
}
function useLook(name, quiet) {
  const { set: { px, py, ...rest }, cells } = LOOKS[name], photo = state.src.kind === 'image';
  Object.assign(state.p, rest, photo ? { px, py } : {});
  if (photo) { photoLook = name; convert(); applyEdits(); cellsTall(cells); }   // the new cell shape needs its own row count
  dirty = 'convert'; if (!state.framed) reframe = 'fit';
  if (!quiet) { rebuild(); renderPanel(); commit(); }
}
const usePalette = (n) => { [state.p.bg, state.p.bright, state.p.highlight, state.p.dim, state.p.red] = PALETTES[n]; dirty = 'convert'; };   // a light ground flips which tones are drawn
function surprise() {
  const any = (o, not) => { const k = Object.keys(o).filter((n) => n !== not && n !== 'Still'); return k[Math.floor(Math.random() * k.length)]; };
  state.p.seed = 1 + Math.floor(Math.random() * 999); usePalette(any(PALETTES)); if (state.p.tint === 'photo') state.p.tint = 'none';
  useLook(any(LOOKS, look()), true); usePreset(any(PRESETS, state.preset), true); rebuild(); renderPanel(); commit();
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
    r.oninput = () => { changed(clean(s, r.value)); out.value = fmt(r.value, s); }; r.onchange = () => commit();
    r.ondblclick = () => { changed(s.def); r.value = s.def; out.value = fmt(s.def, s); commit(); };
    out.onchange = () => { const v = clean(s, out.value); changed(v); r.value = v; out.value = fmt(v, s); commit(); };
    return el('div', { className: 'row num', title: s.hint || '' }, el('label', { htmlFor: id }, s.label), out, r);
  }
  if (s.t === 'bool') { const c = el('input', { type: 'checkbox', id, checked: get() }); c.onchange = () => { changed(c.checked); commit(); }; return el('div', { className: 'row check', title: s.hint || '' }, c, el('label', { htmlFor: id }, s.label)); }
  if (s.t === 'color') { const c = el('input', { type: 'color', id, value: get() }); c.oninput = () => changed(c.value); c.onchange = () => commit(); return el('div', { className: 'row col' }, el('label', { htmlFor: id }, s.label), c); }
  if (s.t === 'text') { const c = el('input', { type: 'text', id, className: 'n', value: get(), maxLength: 24, spellcheck: false }); c.onchange = () => { c.value = clean(s, c.value); changed(c.value); commit(); }; return el('div', { className: 'row sel' }, el('label', { htmlFor: id }, s.label), c); }
  if (s.t === 'pick') { const c = el('select', { id }, ...Object.entries(s.options).map(([v, t]) => el('option', { value: v, selected: v === get() }, t))); c.onchange = () => { changed(c.value); commit(); if (ctx?.then) ctx.then(c.value); }; return el('div', { className: 'row sel' }, el('label', { htmlFor: id }, s.label), c); }
  // placed on the canvas: region, point, arms
  const verb = { region: 'Drag a box', point: 'Click a spot', arms: 'Drag out arms' }[s.t], bx = el('fieldset', { className: 'row place' }, el('legend', {}, s.label));
  const b = el('button', { type: 'button' }, verb); b.onclick = () => setMode(mode.kind === 'pick' && mode.btn === b ? { kind: 'move' } : { kind: 'pick', s, ...ctx, btn: b });
  bx.append(b);
  const small = (label, i) => { const n = el('input', { type: 'number', className: 'n', min: -200, max: 300, step: 1, value: Math.round(get()[i] * 100), ariaLabel: `${s.label}: ${label}, percent` }); n.onchange = () => { const v = [...get()]; v[i] = fin(n.value, -200, 300, 0) / 100; changed(clean(s, v)); commit(); redraw = true; }; return el('span', { className: 'mini' }, label, n); };
  if (s.t === 'region') { const e = el('input', { type: 'checkbox', id, checked: !!get()[4] }); e.onchange = () => { const v = [...get()]; v[4] = e.checked ? 1 : 0; changed(v); commit(); }; bx.append(el('span', { className: 'check' }, e, el('label', { htmlFor: id }, 'Ellipse')), el('div', { className: 'minis' }, small('left', 0), small('right', 1), small('top', 2), small('bottom', 3))); }
  if (s.t === 'point') bx.append(el('div', { className: 'minis' }, small('x', 0), small('y', 1)));
  if (s.t === 'arms') {
    const x = el('button', { type: 'button', disabled: !get().length }, `Clear ${get().length}`); x.onclick = () => { changed([]); commit(); renderPanel(); };
    bx.append(x);
    get().forEach((a, i) => {                                        // each arm stays tunable after it is drawn
      const f = (label, k, min, max) => { const n = el('input', { type: 'number', className: 'n', min, max, step: 0.1, value: +a[k].toFixed(1), ariaLabel: `Arm ${i + 1} ${label}` }); n.onchange = () => { const v = structuredClone(get()); v[i][k] = +n.value; changed(clean(s, v)); commit(); }; return el('span', { className: 'mini' }, label, n); };
      bx.append(el('div', { className: 'minis arm' }, f('angle', 'angle', 0, 360), f('length', 'length', 1, 160), f('width', 'width', 1, 30), f('curl', 'curl', -8, 8)));
    });
  }
  return bx;
}
const open = new Set(['start', 'motion', 'look', 'photo', 'color']);
function section(key, title, ...kids) {
  const d = el('details', { open: open.has(key) }, el('summary', {}, title), el('div', { className: 'body' }, ...kids));
  d.ontoggle = () => { if (d.open) open.add(key); else open.delete(key); };
  return d;
}
const group = (spec, level, skip = [], then = {}) => Object.entries(spec).filter(([k]) => !skip.includes(k)).map(([k, s]) => control(s, () => state.p[k], (v) => { state.p[k] = v; if (spec === FRAME && k !== 'size') state.framed = true; }, level, { then: then[k] }));
const resetBtn = (spec, level) => { const b = el('button', { type: 'button', className: 'quiet' }, 'Reset section'); b.onclick = () => {
  for (const k of Object.keys(spec)) state.p[k] = structuredClone(spec[k].def);
  if (spec === PHOTO) { const k = analyse(images.get(state.src.url)); Object.assign(state.p, { cutout: !k.alpha && !k.ink, draw: k.draw }); if (!state.framed) reframe = 'auto'; }
  if (spec === FRAME) { state.framed = false; reframe = 'fit'; }
  touch(level); rebuild(); renderPanel(); commit();
}; return b; };
const chips = (label, names, fn, { deco, on } = {}) => el('div', { className: 'chips', role: 'group', 'aria-label': label }, ...names.map((n) => { const b = el('button', { type: 'button' }, n); if (on !== undefined) b.setAttribute('aria-pressed', String(n === on)); deco?.(b, n); b.onclick = async () => { await fn(n); [...$('#panel').querySelectorAll(`.chips[aria-label="${label}"] button`)].find((x) => x.textContent === n)?.focus({ preventScroll: true }); }; return b; }));

function layerCard(l) {
  const E = EFFECTS[l.type], on = el('input', { type: 'checkbox', checked: l.on, id: `on${l.id}` });
  on.onchange = () => { l.on = on.checked; touch('scene'); commit(); };
  const del = el('button', { type: 'button', className: 'quiet', ariaLabel: `Remove ${E.label}` }, 'Remove');
  del.onclick = () => { state.layers = state.layers.filter((x) => x !== l); state.preset = ''; visitorCache.delete(l.id); activeLayer = null; setMode({ kind: 'move' }); touch('scene'); renderPanel(); commit(); $('#add')?.focus(); };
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
  const photo = state.src.kind === 'image', p = state.p, top = $('#panel').scrollTop, again = () => renderPanel();
  const add = el('select', { id: 'add', ariaLabel: 'Add an effect' }, el('option', { value: '' }, 'Add an effect…'), ...Object.entries(EFFECTS).map(([k, e]) => el('option', { value: k }, e.label)));
  add.onchange = () => { if (!add.value) return; const l = makeLayer(add.value); state.layers.push(l); state.preset = ''; open.add('effects'); open.add(`l${l.id}`); activeLayer = l; if (['hole', 'void', 'tentacles', 'sigil', 'stipple', 'halo'].includes(l.type) && !p.intro) p.intro = 3; restart(); touch('scene'); renderPanel(); commit(); $('#panel').querySelector(`#on${l.id}`)?.focus(); };
  const photoKeys = photo ? PHOTO : { rot: PHOTO.rot, flip: PHOTO.flip }, src = [chips('Samples', Object.values(SAMPLES).map((s) => s.label), (n) => useSample(Object.keys(SAMPLES).find((k) => SAMPLES[k].label === n)))];
  if (Object.keys(state.edits).length) { const b = el('button', { type: 'button', className: 'quiet' }, 'Discard hand edits'); b.onclick = () => { state.edits = {}; touch('scene'); renderPanel(); commit(); }; src.push(b); }
  const fitB = el('button', { type: 'button' }, 'Fit to subject'); fitB.onclick = () => { state.framed = false; reframe = 'fit'; rebuild(); renderPanel(); commit(); };
  const skipDots = p.shape === 'ascii' ? (p.ramp === 'custom' ? [] : ['chars']) : ['ramp', 'chars', 'glyph'], skipColor = [...(p.tint === 'gradient' ? [] : ['gA', 'gB', 'gAng']), ...(p.tint === 'none' ? ['tintAmt'] : []), ...(p.tint === 'photo' && photo ? [] : ['sat'])];
  $('#panel').replaceChildren(
    section('start', 'Start from', ...src),
    section('motion', 'Motion', chips('Motion presets', Object.keys(PRESETS), (n) => usePreset(n), { on: state.preset })),
    section('look', 'Look', chips('Looks', Object.keys(LOOKS), (n) => useLook(n), { on: look() || '' }),
      chips('Palettes', Object.keys(PALETTES), (n) => { usePalette(n); renderPanel(); commit(); }, { deco: (b, n) => { const [bg, hi, , dim, red] = PALETTES[n]; b.style.cssText = `background:${bg};color:${hi};border-color:${dim};border-bottom-color:${red}`; } })),
    section('photo', photo ? 'Photo to dots' : 'Dot map', ...group(photoKeys, 'convert', photo && !p.iso ? ['isoLo', 'isoHi', 'notBlue'] : []), resetBtn(photoKeys, 'convert')),
    section('dots', 'Marks and grid', ...group(DOTS, 'convert', skipDots, { shape: again, ramp: again }), resetBtn(DOTS, 'convert')),
    section('color', 'Color', ...group(COLOR, 'convert', skipColor, { tint: again }), ...(p.tint === 'photo' && !photo ? [el('p', { className: 'note' }, 'Photo colors need a photo.')] : []), resetBtn(COLOR, 'convert')),
    section('effects', 'Effects', add, ...state.layers.map(layerCard)),
    section('timing', 'Timing and wind', ...group(MOTION, 'scene', [], { enter: (v) => { if (!['fade', 'none'].includes(v) && !p.intro) p.intro = 3; restart(); touch('scene'); renderPanel(); commit(true); } }), resetBtn(MOTION, 'scene')),
    section('frame', 'Frame', ...group(FRAME, 'scene', [], { size: () => { if (!state.framed) reframe = 'fit'; rebuild(); renderPanel(); commit(true); } }), fitB, resetBtn(FRAME, 'scene')));
  $('#panel').scrollTop = top;
  $('#play').textContent = playing ? 'Pause' : 'Play';
}

// ---------- canvas tools ----------
const brush = () => +$('#brush').value;
function setMode(m) {
  const was = mode.kind;
  mode = m; document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(m.kind === 'move' ? b.dataset.tool === 'move' : m.kind === 'paint' && b.dataset.tool === m.ch)));
  document.querySelectorAll('.place button[aria-pressed]').forEach((b) => b.removeAttribute('aria-pressed'));
  if (m.kind === 'pick') { m.btn.setAttribute('aria-pressed', 'true'); say(`${m.s.label}: ${{ region: 'drag a box on the picture', point: 'click the picture', arms: 'drag from each root to its tip; Esc when done' }[m.s.t]}.`); if (matchMedia('(max-width: 820px)').matches) scrollTo({ top: 0 }); } else if (was === 'pick') say('');
  ov.style.cursor = m.kind === 'move' ? 'grab' : 'crosshair'; $('#brushrow').hidden = m.kind !== 'paint'; redraw = true;
}
const pos = (e) => { const r = ov.getBoundingClientRect(); return [(e.clientX - r.left) * ov.width / r.width, (e.clientY - r.top) * ov.height / r.height]; };
function paint(e) {
  const [c, r] = toCell(pos(e)), b = brush(), ed = (state.edits[editKey()] ||= {});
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
  if (mode.kind === 'paint') { mode.hover = toCell(q); redraw = true; if (mode.drag) paint(e); return; }
  const d = mode.drag; if (!d) return; d.at = q;
  if (mode.kind === 'move') { state.framed = true; state.p.panX = clean(FRAME.panX, d.p0[0] + (q[0] - d.from[0]) / ov.width); state.p.panY = clean(FRAME.panY, d.p0[1] + (q[1] - d.from[1]) / ov.height); touch('scene'); return; }
  if (mode.s.t === 'region') { const a = toFrac(d.from), b = toFrac(q); mode.layer.v[mode.key] = clean(mode.s, [a[0], b[0], a[1], b[1], mode.layer.v[mode.key][4]]); touch('scene'); }
  else if (mode.s.t === 'arms') d.line = [d.from, q];
  redraw = true;
};
ov.onpointerup = ov.onpointercancel = (e) => {
  const d = mode.drag; mode.drag = null; if (!d) return;
  if (mode.kind === 'move') { ov.style.cursor = 'grab'; renderPanel(); commit(); return; }
  if (mode.kind === 'paint') { renderPanel(); commit(); return; }
  const { s, layer, key } = mode, far = Math.hypot(d.at[0] - d.from[0], d.at[1] - d.from[1]) > 8, v = layer.v;
  if (e.type === 'pointercancel') { setMode({ kind: 'move' }); return; }
  if (s.t === 'point') v[key] = clean(s, toFrac(d.at));
  else if (!far) { redraw = true; return; }
  else if (s.t === 'arms') { const [x, y] = toFrac(d.from), dx = d.at[0] - d.from[0], dy = d.at[1] - d.from[1]; v[key] = clean(s, [...v[key], arm(x, y, (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, Math.hypot(dx, dy) / pct(), v.armW, v.armCurl)]); }
  touch('scene'); commit();
  if (s.t === 'arms') { const id = layer.id; renderPanel(); redraw = true; mode.btn = $('#panel').querySelector(`#on${id}`).closest('details').querySelector('.place button'); mode.btn.setAttribute('aria-pressed', 'true'); } else { setMode({ kind: 'move' }); renderPanel(); }
};
ov.onpointerleave = () => { if (mode.hover) { mode.hover = null; redraw = true; } };
ov.addEventListener('wheel', (e) => { e.preventDefault(); state.framed = true; state.p.scale = clean(FRAME.scale, state.p.scale * Math.exp(-e.deltaY * 0.001)); touch('scene'); clearTimeout(ov.wt); ov.wt = setTimeout(() => { renderPanel(); commit(); }, 250); }, { passive: false });
cv.addEventListener('webglcontextlost', (e) => e.preventDefault());
cv.addEventListener('webglcontextrestored', () => { cv.sink = null; touch('scene'); });

// ---------- export ----------
function save(data, name, type) { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })), a = el('a', { href: u, download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); say(`Saved ${name}.`); }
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
${glSink}
${bootScene}
bootScene(window.SCENE);
</script></body></html>
`;
function plain() {                                                   // the picture as text: the chosen characters in character mode, otherwise the map itself
  if (state.p.shape !== 'ascii') return map.join('\n');
  const R = rampChars(), p = state.p, top = (p.rBig - p.rDim) / Math.max(0.1, p.rBig * 1.12 - p.rDim), tone = (c) => (c === '@' ? 1 : (c === '#' ? 9 : c === '.' ? 0 : +c) / 9 * top);
  return map.map((r) => [...r].map((c) => (c === ' ' ? ' ' : R[Math.max(0, Math.min(R.length - 1, Math.round(tone(c) * (R.length - 1))))])).join('')).join('\n');
}
let recording = null;
async function video() {
  if (recording) { recording.stop = true; return; }
  if (!('VideoEncoder' in window)) { say('This browser cannot encode video. Try a current Chrome, Edge or Safari.', true); return; }
  const fps = +$('#fps').value, loops = +$('#loops').value, withIntro = $('#withIntro').checked, btn = $('#mp4'), job = (recording = { stop: false });
  btn.textContent = 'Cancel';
  try {
    const { Muxer, ArrayBufferTarget } = await import('./vendor/mp4-muxer.mjs');
    const c = document.createElement('canvas'), s = createScene(sceneData, c, { gpu: true }), { W, H, LOOP, INTRO } = s;
    job.free = () => c.sink && c.getContext('webgl2').getExtension('WEBGL_lose_context')?.loseContext();
    const cfg = { codec: 'avc1.640033', width: W, height: H, bitrate: 24e6, framerate: fps };
    if (!(await VideoEncoder.isConfigSupported(cfg)).supported) throw new Error('no H.264 encoder here. Try Chrome, Edge or Safari');
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });
    let fail = null, n = 0; const enc = new VideoEncoder({ error: (e) => { fail = e; }, output: (chunk, meta) => {
      try { muxer.addVideoChunk(chunk, meta, undefined, Math.max(0, chunk.timestamp - Math.round(n++ * 1e6 / fps))); } catch (e) { fail = e; }   // chunks come in decode order; Firefox reorders (B-frames), so say how far display lags decode
    } });
    enc.configure(cfg);
    const t0 = withIntro && INTRO ? 0 : INTRO + Math.ceil(20 / LOOP) * LOOP, N = Math.round(((withIntro ? INTRO : 0) + loops * LOOP) * fps);   // no intro: start late enough that anything still growing has finished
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
  } catch (e) { console.error(e); say(`Video failed: ${e.message}.`, true); } finally { job.free?.(); recording = null; btn.textContent = 'MP4'; }
}
const EXPORT = {
  png: () => { const c = document.createElement('canvas'); createScene(sceneData, c, { dpr: +$('#pngx').value }).render(tt); c.toBlob((b) => (b ? save(b, 'ascii-art.png') : say('That size is too big for this browser.', true))); },
  svg: () => save(svg(), 'ascii-art.svg', 'image/svg+xml'), html: () => save(html(), 'ascii-art.html', 'text/html'), txt: () => save(`${plain()}\n`, 'ascii-art.txt', 'text/plain'),
  copy: async () => { try { await navigator.clipboard.writeText(plain()); say('Copied as text.'); } catch { say('The browser blocked the clipboard. Use TXT instead.', true); } },
  project: () => save(snapshot(), 'ascii-art.json', 'application/json'), mp4: video,
};

// ---------- wiring ----------
for (const [k, f] of Object.entries(EXPORT)) $(`#${k}`).onclick = f;
$('#file').onchange = (e) => { openFile(e.target.files[0]); e.target.value = ''; };
$('#undo').onclick = undo; $('#surprise').onclick = surprise;
$('#reset').onclick = () => {
  const photo = state.src.kind === 'image'; photoLook = FIRST.look;
  Object.assign(state, { p: { ...cleanAll(GLOBAL), ...LOOKS[photo ? FIRST.look : 'Dots'].set }, layers: [], edits: {}, framed: false, preset: 'Still' }); activeLayer = null; setMode({ kind: 'move' });
  if (photo) startPhoto(state.src.url); else { dirty = 'convert'; reframe = 'fit'; restart(); rebuild(); renderPanel(); commit(); }
};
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
  if (f) openFile(f); else if (t.includes('\n')) startText(t);
});

try { const s = localStorage.getItem('ascii.v2'); if (s) await restore(JSON.parse(s)); } catch (e) { console.warn('autosave ignored', e); }
if (state.src.kind === 'map' && !textToMap(state.src.text).length) { usePreset(FIRST.preset, true); await useSample('head'); history = []; $('#undo').disabled = true; }
commit(); renderPanel(); requestAnimationFrame((t) => { last = t; tick(t); });
window.asciiApp = { state, get map() { return map; }, get box() { return box; }, get scene() { return scene; }, get sceneData() { return sceneData; }, get busy() { return finding.size > cuts.size; }, svg, html, plain, EFFECTS, PRESETS, LOOKS, PALETTES, usePreset, useLook, useSample };

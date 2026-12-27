/* Clawtillery — aftermath. Presentation only, loaded after the world art.
 * CT.aftermath(view, dt, events) is called once per update, after View.update,
 * while view.ready. It never patches prototypes and never touches gameplay state:
 * terrain, props and cats are only read (solid / normal / rayCast / contact).
 *
 * Adds: material-specific breakage that lands and stays (angular glass, split
 * wood slivers with grain, bent metal strips, dirt / snow / sand clods),
 * surface-aligned bullet marks, a shock front that bends grass and jolts props,
 * and alternating pawprints in snow, sand and mud. Decals and resting pieces are
 * removed when the terrain under them is destroyed.
 *
 * Draws: one decal mesh per fixed group of 16 marks or prints, one translucent
 * glass mesh, one opaque mesh per 32 pieces in motion and one opaque mesh per fixed
 * group of 16 resting slots. Empty meshes stay hidden. All have castShadow=false.
 * High/Ultra also bake terrain-conforming crater scars (cut strata, contact
 * shading, soot) into one more decal mesh per 3 scars, none on Low.
 * Fixed pools and buffers are allocated once per view. GPU uploads happen only
 * when something changed. Physics runs at a fixed step. All state is stored per
 * view in a WeakMap. The meshes are registered in view.meshes, so View.dispose
 * frees them. */
'use strict';
(function (global) {
  const CT = global.CT, CT3D = global.CT3D;
  if (!CT || !CT3D) return;
  const {Mesh, Node} = CT3D;
  const {sin, cos, abs, min, max, exp, floor, round, hypot, PI} = Math;
  const TAU = 2 * PI, EMPTY = [];

  // ------------------------------------------------------------ constants
  const MAT = {dirt: 0, wood: 1, metal: 2, glass: 3, snow: 4, sand: 5, mud: 6, stone: 7, grass: 8};
  const MAT_NAMES = Object.keys(MAT);
  const F = 9;                       // floats per vertex: pos, normal, color
  const SLOT_VERTS = 126;            // per decal slot (pawprint = 123 verts max)
  const PIECE_VERTS = 108;           // largest piece template (wood sliver = 102)
  const GLASS_VERTS = 48;            // largest glass template
  const FLY_SLOTS = 32, FLY_FLOATS = FLY_SLOTS * PIECE_VERTS * F;     // one mesh of pieces in motion, 124 kB at most
  const REST_SLOTS = 16, REST_FLOATS = REST_SLOTS * PIECE_VERTS * F;  // one group of resting slots, 62 kB at most
  const MARK_SLOTS = 16, SCAR_SLOTS = 3;                               // slots per decal mesh, 73 kB at most
  const STEP = 1 / 90, MAX_STEPS = 24, GRAVITY = 255, SINK = 1.2;
  const FADE_STEPS = 6, FADE_TICK = .35, UPLOAD_GAP = 1 / 20;
  const STRIDE = 6.8, PAW_SPREAD = 2.1, PAW_SIZE = 1.25;
  const WAVE_SPEED = 560;
  const CONFIG = {
    low:  {pieces: 48,  prints: 48,  holes: 16, waves: 2, ledger: 160, craters: 4, perBoom: [3, 10], propScale: .4,
           printLife: 24, holeLife: 16, pieceLife: 8,  chips: 0, scars: 0},
    high: {pieces: 192, prints: 160, holes: 48, waves: 4, ledger: 384, craters: 8, perBoom: [8, 28], propScale: 1,
           printLife: 46, holeLife: 32, pieceLife: 18, chips: 3, scars: 6},
  };
  // Template families. Physics: restitution, tangential keep, drag, bounces, spin, rest speed, half thickness.
  const FAM = {glass: 0, wood: 1, metal: 2, clod: 3, stone: 4};
  const PHYS = [
    {e: .28, mu: .55, drag: .35, bounces: 3, spin: 15, rest: 24, half: .06},
    {e: .34, mu: .62, drag: .55, bounces: 3, spin: 11, rest: 22, half: .07},
    {e: .48, mu: .72, drag: .3,  bounces: 4, spin: 13, rest: 20, half: .14},
    {e: .08, mu: .3,  drag: .5,  bounces: 1, spin: 7,  rest: 30, half: .3},
    {e: .22, mu: .5,  drag: .4,  bounces: 2, spin: 9,  rest: 26, half: .3},
  ];
  // Default stage tone meanings (level.material palette index). Override with
  // CT.aftermath.tones[levelId] = ['snow','wood',...] if the palette changes.
  // Inferred from the scenery.js palettes and the levels.js layout comments. When unsure, prefer stone over glass.
  const TONES = {
    winter:   ['snow', 'wood', 'wood', 'wood', 'stone', 'stone'],
    pirates:  ['sand', 'dirt', 'wood', 'wood', 'wood', 'wood'],
    orbit:    ['metal', 'metal', 'metal', 'metal', 'metal', 'glass'],
    abbey:    ['stone', 'stone', 'metal', 'stone', 'stone', 'stone'],
    tavern:   ['wood', 'wood', 'metal', 'dirt', 'dirt', 'wood'],
    market:   ['metal', 'metal', 'metal', 'wood', 'wood', 'stone'],
    bath:     ['stone', 'stone', 'stone', 'stone', 'stone', 'stone'],
    aquarium: ['sand', 'sand', 'stone', 'stone', 'stone', 'stone'],
  };
  // Breakable stage props (levels.js kinds). Rubber balls, ducks and food leave nothing.
  const PROP_SPEC = {
    glass:  {mat: MAT.glass, tpl: FAM.glass, n: 22, size: 2.6, col: [.62, .84, .9]},
    bottle: {mat: MAT.glass, tpl: FAM.glass, n: 12, size: 1.8, col: [.22, .5, .32]},
    stein:  {mat: MAT.glass, tpl: FAM.glass, n: 14, size: 2,   col: [.88, .66, .3]},
    vase:   {mat: MAT.stone, tpl: FAM.glass, n: 12, size: 2,   col: [.74, .44, .32]},
    shelf:  {mat: MAT.wood,  tpl: FAM.wood,  n: 20, size: 4.2, col: [.56, .37, .2]},
    tree:   {mat: MAT.wood,  tpl: FAM.wood,  n: 14, size: 4,   col: [.42, .28, .17]},
    barrel: {mat: MAT.wood,  tpl: FAM.wood,  n: 16, size: 3.6, col: [.52, .32, .17], metal: .25},
  };
  const HOLE_KIND = {glass: MAT.glass, bottle: MAT.glass, stein: MAT.glass, vase: MAT.stone, shelf: MAT.wood,
    tree: MAT.wood, barrel: MAT.wood, register: MAT.metal, tap: MAT.metal, coral: MAT.stone};
  const HOLE_SIZE = {sniper: 1.5, clawShotgun: 1.05, alleySMG: .85};

  const states = new WeakMap();

  // ------------------------------------------------------------ small helpers
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const sm = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const mul = (a, k) => [clamp01(a[0] * k[0]), clamp01(a[1] * k[1]), clamp01(a[2] * k[2])];
  const scl = (a, k) => [clamp01(a[0] * k), clamp01(a[1] * k), clamp01(a[2] * k)];
  function rng(seed) {
    let a = (seed >>> 0) || 0x9e3779b9;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Seeds derive from event content, so replays and mirrors look identical.
  function seedOf(x, y, z, k) {
    let h = Math.imul(round(x * 4) | 0, 73856093) ^ Math.imul(round(y * 4) | 0, 19349663) ^
      Math.imul(round(z * 4) | 0, 83492791) ^ Math.imul(k | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  }
  function unit(v, fallback) {
    const l = hypot(v[0], v[1], v[2]);
    if (!(l > 1e-9) || !isFinite(l)) return fallback ? fallback.slice() : [0, 1, 0];
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  // Tangent of v in the plane with normal n. Falls back to any stable tangent.
  function tangent(v, n) {
    const d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
    const t = [v[0] - n[0] * d, v[1] - n[1] * d, v[2] - n[2] * d];
    if (hypot(t[0], t[1], t[2]) > 1e-3) return unit(t);
    const aux = abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0];
    return unit([aux[1] * n[2] - aux[2] * n[1], aux[2] * n[0] - aux[0] * n[2], aux[0] * n[1] - aux[1] * n[0]]);
  }
  function surfaceNormal(T, x, y, z) {
    const n = T.normal(x, y, z);
    return unit(n || [0, 1, 0]);
  }

  // ------------------------------------------------------------ materials
  function groundColor(view, x, y, z, ny) {
    const f = view.theme && view.theme.terrainColor;
    let c = null;
    if (f) { try { c = f(x, y, z, 0, ny, ny < .35); } catch (err) { c = null; } }
    if (!c || !(c[0] >= 0)) return [.5, .45, .4];
    return [clamp01(c[0]), clamp01(c[1]), clamp01(c[2])];
  }
  // Tone tables first (stage levels), then a palette heuristic per setting.
  function classify(view, x, y, z, ny, c) {
    const L = view.state.level || {};
    const table = api.tones[L.id];
    if (table && typeof L.material === 'function') {
      const name = table[L.material(x, y, z)];
      if (name && Object.hasOwn(MAT, name)) return MAT[name];
    }
    const r = c[0], g = c[1], b = c[2], mx = max(r, g, b), mn = min(r, g, b), ch = mx - mn;
    const lum = .3 * r + .59 * g + .11 * b, sat = ch / (mx + 1e-4), top = ny > .6;
    let hue = 0;
    if (ch > 1e-4) {
      hue = mx === r ? ((g - b) / ch) % 6 : mx === g ? (b - r) / ch + 2 : (r - g) / ch + 4;
      hue *= 60; if (hue < 0) hue += 360;
    }
    const green = sat > .2 && hue > 70 && hue < 165;
    const cyan = hue >= 165 && hue <= 250 && sat > .08 && lum > .4;
    const sandy = hue >= 28 && hue < 62 && lum > .5 && sat > .15;
    const brown = hue >= 8 && hue < 45 && lum < .55 && sat > .22;
    const grey = sat < .14, white = sat < .2 && lum > .8;
    const setting = (view.island && view.island.setting) | 0;
    // Soil turns to mud near the waterline and inside this view's own fresh craters.
    if (top && (setting === 1 || setting === 0) && !grey && wetSoil(view, x, y, z)) return MAT.mud;
    switch (setting) {
      case 1: return green ? (top ? MAT.grass : MAT.dirt) : grey ? MAT.stone : (brown || sandy) && top ? MAT.mud : MAT.dirt;
      case 2: return grey ? MAT.metal : cyan ? MAT.glass : white ? MAT.stone : MAT.wood;
      case 3: return grey ? MAT.metal : MAT.stone;
      case 4: return sandy && top ? MAT.sand : brown ? MAT.wood : grey ? MAT.stone : green ? MAT.grass : MAT.sand;
      case 7: return cyan || white ? MAT.glass : grey ? MAT.metal : MAT.stone;
      case 8: return cyan ? MAT.glass : sandy ? MAT.sand : brown ? MAT.wood : MAT.stone;
      case 9: return white || (top && lum > .7 && sat < .3) ? MAT.snow : brown ? MAT.wood : grey ? MAT.stone : top ? MAT.snow : MAT.stone;
      case 10: return cyan ? MAT.glass : MAT.metal;
      case 11: return sandy && top ? MAT.sand : brown || sandy ? MAT.wood : grey ? MAT.metal : MAT.stone;
      case 5: case 6: case 12: return brown || sandy ? MAT.wood : grey ? MAT.metal : cyan ? MAT.glass : MAT.stone;
      default: return green ? MAT.grass : grey ? MAT.stone : MAT.dirt;
    }
  }
  function wetSoil(view, x, y, z) {
    const water = view.state.turn ? view.state.turn.waterLevel : -1e9;
    if (y < water + 9) return true;
    const st = states.get(view);
    if (!st) return false;
    const C = st.craters, d = C.data;
    for (let i = 0; i < C.count; i++) {
      const r = d[i * 4 + 3] * 1.25;
      if ((x - d[i * 4]) ** 2 + (y - d[i * 4 + 1]) ** 2 + (z - d[i * 4 + 2]) ** 2 < r * r) return true;
    }
    return false;
  }
  // Move a coarse hit point onto the iso-surface: a is outside the solid, b is inside.
  function refine(T, a, b) {
    if (T.solid(a[0], a[1], a[2]) || !T.solid(b[0], b[1], b[2])) return null;
    for (let i = 0; i < 6; i++) {
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      if (T.solid(m[0], m[1], m[2])) b = m; else a = m;
    }
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  }
  const familyOf = m => m === MAT.glass ? FAM.glass : m === MAT.wood ? FAM.wood : m === MAT.metal ? FAM.metal :
    m === MAT.stone ? FAM.stone : FAM.clod;
  // Base color for a breakage piece of material m on ground color g.
  function pieceColor(m, g) {
    switch (m) {
      case MAT.glass: return mix(g, [.6, .82, .9], .7);
      case MAT.wood: return mix(g, [.6, .4, .22], .55);
      case MAT.metal: return mix(g, [.52, .54, .58], .55);
      case MAT.grass: return [.34, .24, .15];
      case MAT.mud: return scl(g, .55);
      case MAT.sand: return scl(g, .95);
      case MAT.snow: return mix(g, [.93, .96, 1], .5);
      case MAT.stone: return scl(g, .85);
      default: return scl(g, .78);
    }
  }

  // ------------------------------------------------------------ piece templates
  // Local triangles with flat normals. The hint is an outward direction used to fix the winding.
  function addTri(out, a, b, c, s, h) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = hypot(nx, ny, nz); if (l < 1e-10) return;
    nx /= l; ny /= l; nz /= l;
    if (h && nx * h[0] + ny * h[1] + nz * h[2] < 0) { const t = b; b = c; c = t; nx = -nx; ny = -ny; nz = -nz; }
    const sr = typeof s === 'number' ? s : s[0], sg = typeof s === 'number' ? s : s[1], sb = typeof s === 'number' ? s : s[2];
    out.push(a[0], a[1], a[2], nx, ny, nz, sr, sg, sb, b[0], b[1], b[2], nx, ny, nz, sr, sg, sb,
      c[0], c[1], c[2], nx, ny, nz, sr, sg, sb);
  }
  const addQuad = (out, a, b, c, d, s, h) => { addTri(out, a, b, c, s, h); addTri(out, a, c, d, s, h); };
  // Thin angular pane, 3–4 corners, one long tip. Edges are brighter to catch the light.
  function glassShard(r) {
    const out = [], n = r() < .45 ? 3 : 4, base = r() * TAU, pts = [];
    for (let i = 0; i < n; i++) {
      const a = base + (i + (r() - .5) * .55) * TAU / n, rad = i === 0 ? 1 : .35 + r() * .55;
      pts.push([cos(a) * rad, sin(a) * rad * (.45 + r() * .25)]);
    }
    let cx = 0, cz = 0; for (const p of pts) { cx += p[0] / n; cz += p[1] / n; }
    for (const p of pts) { p[0] -= cx; p[1] -= cz; }
    const t = .045 + r() * .03, top = [1.02, 1.04, 1.06], bottom = .82, edge = [1.45, 1.5, 1.55];
    for (let i = 0; i < n; i++) {
      const A = pts[i], B = pts[(i + 1) % n];
      addTri(out, [0, t, 0], [A[0], t, A[1]], [B[0], t, B[1]], top, [0, 1, 0]);
      addTri(out, [0, -t, 0], [A[0], -t, A[1]], [B[0], -t, B[1]], bottom, [0, -1, 0]);
      addQuad(out, [A[0], -t, A[1]], [B[0], -t, B[1]], [B[0], t, B[1]], [A[0], t, A[1]], edge,
        [(A[0] + B[0]) / 2, 0, (A[1] + B[1]) / 2]);
    }
    return out;
  }
  // Split sliver along X. The top face is two strips with a dark grain line.
  // Grain bands run along the length, and both ends show pale fresh-split fibre.
  function woodSliver(r) {
    const out = [], seg = 3, xs = [], w = [], h = [], oz = [], phase = r() * TAU;
    for (let k = 0; k <= seg; k++) {
      const end = k === 0 || k === seg;
      xs.push(-.5 + k / seg + (end ? 0 : (r() - .5) * .08));
      w.push(.1 * (k === 0 ? .3 + r() * .35 : k === seg ? .08 + r() * .14 : .85 + r() * .3));
      h.push(.055 * (end ? .55 : 1));
      oz.push((r() - .5) * .05 + (k === seg ? (r() - .5) * .1 : 0));
    }
    const grain = k => 1 + .1 * sin(k * 2.3 + phase);
    for (let k = 0; k < seg; k++) {
      const j = k + 1, g = grain(k), x0 = xs[k], x1 = xs[j];
      const L0 = [x0, h[k], oz[k] - w[k]], M0 = [x0, h[k], oz[k]], R0 = [x0, h[k], oz[k] + w[k]];
      const L1 = [x1, h[j], oz[j] - w[j]], M1 = [x1, h[j], oz[j]], R1 = [x1, h[j], oz[j] + w[j]];
      const l0 = [x0, -h[k], oz[k] - w[k]], r0 = [x0, -h[k], oz[k] + w[k]];
      const l1 = [x1, -h[j], oz[j] - w[j]], r1 = [x1, -h[j], oz[j] + w[j]];
      addQuad(out, L0, L1, M1, M0, [1.14 * g, 1.1 * g, 1.02 * g], [0, 1, 0]);
      addQuad(out, M0, M1, R1, R0, [.86 * g, .8 * g, .74 * g], [0, 1, 0]);
      addQuad(out, l0, r0, r1, l1, .6, [0, -1, 0]);
      addQuad(out, r0, r1, R1, R0, .78 * g, [0, 0, 1]);
      addQuad(out, l0, L0, L1, l1, .7 * g, [0, 0, -1]);
    }
    for (const [k, sx] of [[0, -1], [seg, 1]]) {
      addQuad(out, [xs[k], -h[k], oz[k] - w[k]], [xs[k], -h[k], oz[k] + w[k]], [xs[k], h[k], oz[k] + w[k]],
        [xs[k], h[k], oz[k] - w[k]], [1.32, 1.2, 1.02], [sx, 0, 0]);
    }
    return out;
  }
  // Torn strip bent twice in the XY plane: bright face, dark painted back and bright cut edges.
  function metalStrip(r) {
    const out = [], seg = 3, len = .36, t = .022, ang = [(r() - .5) * .3];
    ang.push(ang[0] + (r() - .5) * 1.6); ang.push(ang[1] + (r() - .5) * 1.8);
    const J = [[0, 0]];
    for (let s = 0; s < seg; s++) J.push([J[s][0] + cos(ang[s]) * len, J[s][1] + sin(ang[s]) * len]);
    let mx = 0, my = 0; for (const p of J) { mx += p[0] / J.length; my += p[1] / J.length; }
    for (const p of J) { p[0] -= mx; p[1] -= my; }
    const N = [], zl = [], zr = [];
    for (let k = 0; k <= seg; k++) {
      const a = k === 0 ? ang[0] : k === seg ? ang[seg - 1] : (ang[k - 1] + ang[k]) / 2;
      N.push([-sin(a), cos(a)]); zl.push(-(.12 + r() * .07)); zr.push(.12 + r() * .07);
    }
    const T = (k, z) => [J[k][0] + N[k][0] * t, J[k][1] + N[k][1] * t, z];
    const B = (k, z) => [J[k][0] - N[k][0] * t, J[k][1] - N[k][1] * t, z];
    const face = [1.12, 1.13, 1.18], back = [.55, .52, .5], edge = [1.5, 1.5, 1.55];
    for (let k = 0; k < seg; k++) {
      const j = k + 1, n = [-sin(ang[k]), cos(ang[k]), 0];
      addQuad(out, T(k, zl[k]), T(j, zl[j]), T(j, zr[j]), T(k, zr[k]), face, n);
      addQuad(out, B(k, zl[k]), B(k, zr[k]), B(j, zr[j]), B(j, zl[j]), back, [-n[0], -n[1], 0]);
      addQuad(out, B(k, zl[k]), B(j, zl[j]), T(j, zl[j]), T(k, zl[k]), edge, [0, 0, -1]);
      addQuad(out, B(k, zr[k]), T(k, zr[k]), T(j, zr[j]), B(j, zr[j]), edge, [0, 0, 1]);
    }
    addQuad(out, B(0, zl[0]), B(0, zr[0]), T(0, zr[0]), T(0, zl[0]), edge, [-cos(ang[0]), -sin(ang[0]), 0]);
    addQuad(out, B(seg, zl[seg]), B(seg, zr[seg]), T(seg, zr[seg]), T(seg, zl[seg]), edge,
      [cos(ang[seg - 1]), sin(ang[seg - 1]), 0]);
    return out;
  }
  // Jittered flat-shaded octahedron. The sharp variant gives stone chips.
  function clod(r, sharp) {
    const out = [], R = () => sharp ? .26 + r() * .44 : .36 + r() * .2;
    const v = [[R(), (r() - .5) * .1, 0], [-R(), (r() - .5) * .1, 0], [(r() - .5) * .12, R() * .75, (r() - .5) * .12],
      [(r() - .5) * .1, -R() * .6, (r() - .5) * .1], [0, (r() - .5) * .1, R()], [0, (r() - .5) * .1, -R()]];
    for (const X of [0, 1]) for (const Y of [2, 3]) for (const Z of [4, 5]) {
      const a = v[X], b = v[Y], c = v[Z];
      addTri(out, a, b, c, .78 + r() * .34, [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]);
    }
    return out;
  }
  function templates() {
    const r = rng(0xa7f3e1), list = [[], [], [], [], []];
    for (let i = 0; i < 4; i++) {
      list[FAM.glass].push(glassShard(r)); list[FAM.wood].push(woodSliver(r));
      list[FAM.metal].push(metalStrip(r)); list[FAM.clod].push(clod(r, false)); list[FAM.stone].push(clod(r, true));
    }
    return list.map(family => family.map(a => ({data: new Float32Array(a), verts: a.length / F})));
  }

  // ------------------------------------------------------------ state
  function makeNode(view, name, alpha) {
    const mesh = new Mesh(new Float32Array(3 * F));
    const n = new Node(name, mesh);
    n.castShadow = false; n.visible = false; n.alpha = alpha; n.emissive = 0;
    n.userData.stream = true;                             // rewritten during play, see Scene.frame
    n.userData.bounds = null;                             // world-space data that changes, no static bounds
    view.root.add(n); view.meshes.add(mesh);
    return n;
  }
  function init(view) {
    const low = view.quality === 'low', alloc = low ? CONFIG.low : CONFIG.high;
    const pieces = [], decals = [], waves = [];
    for (let i = 0; i < alloc.pieces; i++) pieces.push({mode: 0, tpl: 0, variant: 0, glassy: false,
      px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, a: 0, b: 0, c: 0, wa: 0, wb: 0, wc: 0,
      nx: 0, ny: 1, nz: 0, size: 1, cr: 1, cg: 1, cb: 1, age: 0, air: 0, life: 1, bounce: 0, based: false,
      // pose counts the settlings. solid and pane hold the pose that the rest group and the
      // glass mesh currently show for this slot: 0 is nothing, -1 is glass in motion.
      pose: 0, solid: 0, pane: 0,
      m: new Float64Array(9)});
    const slots = alloc.prints + alloc.holes;
    for (let i = 0; i < slots; i++) decals.push({alive: false, kind: 0, mat: 0, p: [0, 0, 0], n: [0, 1, 0],
      f: [1, 0, 0], size: 1, stretch: 1, side: 1, seed: 0, ground: [0, 0, 0], born: 0, life: 1, step: 0, prop: -1});
    for (let i = 0; i < alloc.waves; i++) waves.push({alive: false, x: 0, y: 0, z: 0, age: 0, reach: 1, s: 0});
    // Crater scars occupy the front of the decal buffer (none on Low).
    const scars = [];
    for (let i = 0; i < alloc.scars; i++) scars.push({alive: false, x: 0, y: 0, z: 0, r: 1, mat: 0, sd: 0, tv: -1, water: 0,
      ref: 0, g: [.5, .45, .4], p: new Float32Array(SCAR_PTS * 3), n: new Float32Array(SCAR_PTS * 3), ok: new Uint8Array(SCAR_PTS)});
    const scarBase = alloc.scars * SCAR_VERTS * F;
    const T = view.state.terrain, props = view.state.level && view.state.level.props;
    const st = {
      alloc, lim: alloc, low, time: 0, acc: 0, frame: 0,
      tpl: templates(), pieces, cursor: 0, debrisDirty: false, debrisLive: false,
      flyBuf: new Float32Array(Math.ceil(alloc.pieces / FLY_SLOTS) * FLY_FLOATS),
      restBuf: new Float32Array(Math.ceil(alloc.pieces / REST_SLOTS) * REST_FLOATS),
      restStale: new Uint8Array(Math.ceil(alloc.pieces / REST_SLOTS)),
      glassBuf: new Float32Array(alloc.pieces * GLASS_VERTS * F),
      decals, printCursor: 0, holeCursor: 0, decalDirty: false, decalUpload: -1, fadeClock: 0,
      decalBuf: new Float32Array(scarBase + slots * SLOT_VERTS * F), scars, scarBase, scarCursor: 0,
      markStale: new Uint8Array(Math.ceil(slots / MARK_SLOTS)), scarStale: new Uint8Array(Math.ceil(alloc.scars / SCAR_SLOTS)),
      waves, trackers: new Map(),
      led: {n: new Array(alloc.ledger).fill(null), b0: new Float64Array(alloc.ledger), s0: new Float64Array(alloc.ledger),
        b2: new Float64Array(alloc.ledger), s2: new Float64Array(alloc.ledger), by: new Float64Array(alloc.ledger),
        sy: new Float64Array(alloc.ledger), count: 0},
      craters: {data: new Float32Array(CONFIG.high.craters * 4), info: new Float32Array(CONFIG.high.craters * 4),
        count: 0, version: 0},
      tv: T.version, water: view.state.turn && view.state.turn.waterLevel,
      seen: props ? new Uint8Array(props.length) : null, seeded: false,
      m: new Float64Array(9), e: new Float64Array(9),
    };
    const decalRow = stale => Array.from(stale, () => {
      const n = makeNode(view, 'aftermath decals', 1);
      n.userData.strata = true;
      return n;
    });
    st.scarNodes = decalRow(st.scarStale); st.markNodes = decalRow(st.markStale);
    const row = (name, slots) => Array.from({length: Math.ceil(alloc.pieces / slots)}, () => makeNode(view, name, 1));
    st.flyNodes = row('aftermath debris', FLY_SLOTS);
    st.restNodes = row('aftermath rest', REST_SLOTS);
    st.glassNode = makeNode(view, 'aftermath glass', .72);
    st.nodes = [...st.scarNodes, ...st.markNodes, ...st.flyNodes, ...st.restNodes, st.glassNode];
    return st;
  }
  function release(view) {
    const st = states.get(view);
    if (!st) return;
    for (const n of st.nodes) if (n.parent) n.parent.remove(n);
    states.delete(view);
  }
  // Quality can drop to low mid-match (restoreGraphics). Shrink the live ranges in place.
  function limits(view, st) {
    const low = view.quality === 'low';
    if (low === st.low) return;
    st.low = low; st.lim = low ? CONFIG.low : st.alloc;
    const lim = st.lim;
    for (let i = lim.pieces; i < st.pieces.length; i++) st.pieces[i].mode = 0;
    // Slot layout: holes [0, alloc.holes), then prints. A few live holes never force a full-buffer upload.
    for (let i = 0; i < st.decals.length; i++) {
      const hole = i < st.alloc.holes, k = hole ? i : i - st.alloc.holes;
      if (st.decals[i].alive && k >= (hole ? lim.holes : lim.prints)) killDecal(st, i);
    }
    for (let i = lim.waves; i < st.waves.length; i++) st.waves[i].alive = false;
    for (let i = lim.scars; i < st.scars.length; i++) if (st.scars[i].alive) { st.scars[i].alive = false; touchScar(st, i); }
    st.scarCursor = 0;
    st.craters.count = min(st.craters.count, lim.craters); st.craters.version++;
    st.cursor = st.printCursor = st.holeCursor = 0; st.debrisDirty = true;
  }
  function attachIsland(view, st) {
    const isl = view.island;
    if (isl && isl.aftermath !== st.craters) isl.aftermath = st.craters;
  }

  // ------------------------------------------------------------ prop offset ledger
  // Grass rotation is rewritten every update, but non-grass props are not.
  // Remember each base value and restore it next call, unless something else
  // has written the field since. This never accumulates and never fights the view.
  function restoreLedger(st) {
    const L = st.led;
    for (let i = L.count - 1; i >= 0; i--) {
      const n = L.n[i];
      if (n.rot[0] === L.s0[i]) n.rot[0] = L.b0[i];
      if (n.rot[2] === L.s2[i]) n.rot[2] = L.b2[i];
      if (n.pos[1] === L.sy[i]) n.pos[1] = L.by[i];
      L.n[i] = null;
    }
    L.count = 0;
  }
  function offsetNode(st, n, d0, d2, dy) {
    const L = st.led;
    if (L.count >= L.n.length || L.count >= st.lim.ledger) return;
    const i = L.count++;
    L.n[i] = n;
    L.b0[i] = n.rot[0]; n.rot[0] += d0; L.s0[i] = n.rot[0];
    L.b2[i] = n.rot[2]; n.rot[2] += d2; L.s2[i] = n.rot[2];
    L.by[i] = n.pos[1]; n.pos[1] += dy; L.sy[i] = n.pos[1];
  }

  // ------------------------------------------------------------ debris pool
  function spawnPiece(st, tpl, glassy, pos, vel, size, col, R, life) {
    const P = st.pieces, N = st.lim.pieces;
    if (!N) return;
    let idx = -1;
    for (let k = 0; k < N; k++) { const i = (st.cursor + k) % N; if (P[i].mode === 0) { idx = i; break; } }
    if (idx < 0) idx = st.cursor % N;                    // overwrite the oldest slot
    st.cursor = (idx + 1) % N;
    const p = P[idx], spin = PHYS[tpl].spin, jit = .92 + R() * .16;
    p.mode = 1; p.tpl = tpl; p.variant = floor(R() * 4); p.glassy = glassy;
    p.px = pos[0]; p.py = pos[1]; p.pz = pos[2]; p.vx = vel[0]; p.vy = vel[1]; p.vz = vel[2];
    p.a = R() * TAU; p.b = R() * TAU; p.c = R() * TAU;
    p.wa = (R() * 2 - 1) * spin; p.wb = (R() * 2 - 1) * spin * .6; p.wc = (R() * 2 - 1) * spin;
    p.size = size; p.cr = clamp01(col[0] * jit); p.cg = clamp01(col[1] * jit); p.cb = clamp01(col[2] * jit);
    p.age = 0; p.air = 0; p.life = life * (.75 + R() * .5); p.bounce = 0; p.based = false;
    st.debrisDirty = true;
  }
  // Rest flat on the surface: local Y follows the normal, keeping the current heading.
  function settle(T, p, nx, ny, nz) {
    const ph = PHYS[p.tpl];
    if (ny < .25 && p.bounce <= ph.bounces + 3) { p.vx = nx * 8; p.vy = 0; p.vz = nz * 8; return; }
    const hit = T.rayCast([p.px + nx * 3, p.py + ny * 3, p.pz + nz * 3], [-nx, -ny, -nz], 9);
    if (hit && hit.dist > 0) {
      const n = surfaceNormal(T, hit.x, hit.y, hit.z); nx = n[0]; ny = n[1]; nz = n[2];
      const lift = ph.half * p.size + .06;
      p.px = hit.x + nx * lift; p.py = hit.y + ny * lift; p.pz = hit.z + nz * lift;
    }
    p.nx = nx; p.ny = ny; p.nz = nz; p.vx = p.vy = p.vz = 0; p.mode = 2; p.based = false; p.pose++;
    const aux = abs(nz) < .9 ? [0, 0, 1] : [1, 0, 0];
    const t1 = unit([ny * aux[2] - nz * aux[1], nz * aux[0] - nx * aux[2], nx * aux[1] - ny * aux[0]]);
    const t2 = [t1[1] * nz - t1[2] * ny, t1[2] * nx - t1[0] * nz, t1[0] * ny - t1[1] * nx];
    const cy = cos(p.b), sy = sin(p.b), m = p.m;
    const c0 = [t1[0] * cy - t2[0] * sy, t1[1] * cy - t2[1] * sy, t1[2] * cy - t2[2] * sy];
    const c2 = [t1[0] * sy + t2[0] * cy, t1[1] * sy + t2[1] * cy, t1[2] * sy + t2[2] * cy];
    for (let i = 0; i < 3; i++) { m[i * 3] = c0[i]; m[i * 3 + 1] = i === 0 ? nx : i === 1 ? ny : nz; m[i * 3 + 2] = c2[i]; }
  }
  // Lift a resting piece back into flight. Its settled matrix stays the base
  // orientation, so the tumble continues from the resting pose with no pop.
  function wake(p, vx, vy, vz) {
    p.mode = 1; p.vx = vx; p.vy = vy; p.vz = vz; p.bounce = 0; p.air = 0; p.based = true;
    p.a = p.b = p.c = 0; p.wa = (vx - vz) * .08; p.wb = 0; p.wc = (vz + vx) * .08;
  }
  function stepPiece(T, p, water, h) {
    const ph = PHYS[p.tpl];
    p.vy -= GRAVITY * h;
    const k = exp(-ph.drag * h); p.vx *= k; p.vy *= k; p.vz *= k;
    const x = p.px + p.vx * h, y = p.py + p.vy * h, z = p.pz + p.vz * h;
    if (y < water) { p.mode = 0; return; }
    if (T.solid(x, y, z)) {
      const n = surfaceNormal(T, x, y, z), vn = p.vx * n[0] + p.vy * n[1] + p.vz * n[2];
      if (vn < 0) {
        const tx = p.vx - n[0] * vn, ty = p.vy - n[1] * vn, tz = p.vz - n[2] * vn;
        p.vx = tx * ph.mu - n[0] * vn * ph.e; p.vy = ty * ph.mu - n[1] * vn * ph.e; p.vz = tz * ph.mu - n[2] * vn * ph.e;
      }
      p.bounce++; p.wa *= .55; p.wb *= .7; p.wc *= .55;
      if (hypot(p.vx, p.vy, p.vz) < ph.rest || p.bounce > ph.bounces) settle(T, p, n[0], n[1], n[2]);
      else { p.px += n[0] * .25; p.py += n[1] * .25; p.pz += n[2] * .25; }
      return;
    }
    p.px = x; p.py = y; p.pz = z;
    p.a += p.wa * h; p.b += p.wb * h; p.c += p.wc * h;
  }
  function simulate(view, st, dt) {
    const T = view.state.terrain, water = view.state.turn ? view.state.turn.waterLevel : -1e9;
    st.acc += dt;
    let steps = floor(st.acc / STEP);
    if (steps > MAX_STEPS) { steps = MAX_STEPS; st.acc = 0; } else st.acc -= steps * STEP;
    let live = false;
    const P = st.pieces, N = st.lim.pieces;
    for (let i = 0; i < N; i++) {
      const p = P[i];
      if (!p.mode) continue;
      p.age += dt;
      if (p.age > p.life + SINK) { p.mode = 0; st.debrisDirty = true; continue; }
      if (p.mode === 1) {
        p.air += dt;
        for (let s = 0; s < steps && p.mode === 1; s++) stepPiece(T, p, water, STEP);
        if (p.mode === 1 && (p.air > 9 || p.py < -200)) p.mode = 0;
        if (p.mode !== 2) st.debrisDirty = true;
        live = live || p.mode === 1;
        if (p.mode === 2) st.debrisDirty = true;
      }
      if (p.mode && p.age > p.life) live = true;          // sinking away
    }
    st.debrisLive = live;
  }
  function writePiece(st, buf, o, p) {
    let s = p.size;
    if (p.age > p.life) s *= 1 - sm(p.life, p.life + SINK, p.age);
    if (s < .02) return o;
    let m = p.m;
    if (p.mode === 1) {
      const e = p.based ? st.e : st.m;
      const cx = cos(p.a), sx = sin(p.a), cy = cos(p.b), sy = sin(p.b), cz = cos(p.c), sz = sin(p.c);
      e[0] = cz * cy; e[1] = cz * sy * sx - sz * cx; e[2] = cz * sy * cx + sz * sx;
      e[3] = sz * cy; e[4] = sz * sy * sx + cz * cx; e[5] = sz * sy * cx - cz * sx;
      e[6] = -sy; e[7] = cy * sx; e[8] = cy * cx;
      if (p.based) {                                      // settled basis * tumble
        const b = p.m, o = st.m;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
          o[r * 3 + c] = b[r * 3] * e[c] + b[r * 3 + 1] * e[3 + c] + b[r * 3 + 2] * e[6 + c];
      }
      m = st.m;
    }
    const t = st.tpl[p.tpl][p.variant], d = t.data;
    for (let v = 0, j = 0; v < t.verts; v++, j += F) {
      const x = d[j] * s, y = d[j + 1] * s, z = d[j + 2] * s, nx = d[j + 3], ny = d[j + 4], nz = d[j + 5];
      buf[o] = p.px + m[0] * x + m[1] * y + m[2] * z;
      buf[o + 1] = p.py + m[3] * x + m[4] * y + m[5] * z;
      buf[o + 2] = p.pz + m[6] * x + m[7] * y + m[8] * z;
      buf[o + 3] = m[0] * nx + m[1] * ny + m[2] * nz;
      buf[o + 4] = m[3] * nx + m[4] * ny + m[5] * nz;
      buf[o + 5] = m[6] * nx + m[7] * ny + m[8] * nz;
      buf[o + 6] = min(1, p.cr * d[j + 6]); buf[o + 7] = min(1, p.cg * d[j + 7]); buf[o + 8] = min(1, p.cb * d[j + 8]);
      o += F;
    }
    return o;
  }
  // Rebuild only while something flies or sinks, or after a change.
  // Pieces in motion are packed into their own meshes. A resting solid belongs to the fixed
  // group of its slot, which is rewritten only when one of its pieces settles, wakes, starts
  // to sink or goes. Glass is translucent, so it stays one mesh in slot order.
  function flushDebris(st) {
    if (!st.debrisDirty && !st.debrisLive) return;
    st.debrisDirty = false;
    const P = st.pieces, fly = st.flyNodes, rest = st.restNodes, stale = st.restStale;
    let glass = false, c = 0, n = 0, o = 0;
    // All slots, because a drop to Low also has to clear the groups beyond its limit.
    for (let i = 0; i < P.length; i++) {
      const p = P[i], still = p.mode === 2 && p.age <= p.life ? p.pose : 0;
      const solid = p.glassy ? 0 : still, pane = p.glassy && p.mode ? still || -1 : 0;
      if (solid !== p.solid) { p.solid = solid; stale[floor(i / REST_SLOTS)] = 1; }
      if (pane !== p.pane || pane < 0) { p.pane = pane; glass = true; }
      if (!p.mode || p.glassy || solid) continue;
      if (n === FLY_SLOTS) { upload(fly[c], st.flyBuf, o, c * FLY_FLOATS); c++; n = 0; o = c * FLY_FLOATS; }
      o = writePiece(st, st.flyBuf, o, p); n++;
    }
    upload(fly[c], st.flyBuf, o, c * FLY_FLOATS);
    while (++c < fly.length) fly[c].visible = false;
    for (let k = 0; k < rest.length; k++) {
      if (!stale[k]) continue;
      stale[k] = 0;
      const start = k * REST_FLOATS, last = min(P.length, (k + 1) * REST_SLOTS);
      let e = start;
      for (let i = k * REST_SLOTS; i < last; i++) if (P[i].solid) e = writePiece(st, st.restBuf, e, P[i]);
      upload(rest[k], st.restBuf, e, start);
    }
    if (!glass) return;
    let g = 0;
    for (let i = 0; i < P.length; i++) if (P[i].pane) g = writePiece(st, st.glassBuf, g, P[i]);
    upload(st.glassNode, st.glassBuf, g);
  }
  // Shows buf[start, end) or hides the node when the range is empty.
  function upload(node, buf, end, start = 0) {
    node.visible = end > start;
    if (node.visible) node.mesh.setData(buf.subarray(start, end));
  }

  // ------------------------------------------------------------ decals
  const W = {buf: null, o: 0, end: 0, px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0, fx: 0, fy: 0, fz: 0,
    nx: 0, ny: 0, nz: 0, lift: 0, sx: 1, sy: 1};
  const XS = new Float64Array(16), YS = new Float64Array(16), XO = new Float64Array(16), YO = new Float64Array(16);
  function wv(x, y, z, tilt, c) {
    x *= W.sx; y *= W.sy;
    const b = W.buf, o = W.o, h = W.lift + z;
    b[o] = W.px + W.rx * x + W.fx * y + W.nx * h;
    b[o + 1] = W.py + W.ry * x + W.fy * y + W.ny * h;
    b[o + 2] = W.pz + W.rz * x + W.fz * y + W.nz * h;
    let nx = W.nx, ny = W.ny, nz = W.nz;
    if (tilt) {
      const l = hypot(x, y);
      if (l > 1e-6) {
        const k = tilt / l;
        nx += (W.rx * x + W.fx * y) * k; ny += (W.ry * x + W.fy * y) * k; nz += (W.rz * x + W.fz * y) * k;
        const m = hypot(nx, ny, nz); nx /= m; ny /= m; nz /= m;
      }
    }
    b[o + 3] = nx; b[o + 4] = ny; b[o + 5] = nz; b[o + 6] = c[0]; b[o + 7] = c[1]; b[o + 8] = c[2];
    W.o = o + F;
  }
  // Winding follows the surface normal whatever the local order or mirroring.
  function wt(ax, ay, az, at, bx, by, bz, bt, cx, cy, cz, ct, c) {
    if (W.o + 3 * F > W.end) return;
    const cr = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * W.sx * W.sy;
    wv(ax, ay, az, at, c);
    if (cr >= 0) { wv(bx, by, bz, bt, c); wv(cx, cy, cz, ct, c); }
    else { wv(cx, cy, cz, ct, c); wv(bx, by, bz, bt, c); }
  }
  const tri = (ax, ay, bx, by, cx, cy, c) => wt(ax, ay, 0, 0, bx, by, 0, 0, cx, cy, 0, 0, c);
  function fan(cx, cy, xs, ys, n, c) {
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(cx, cy, xs[i], ys[i], xs[j], ys[j], c); }
  }
  function ring(xi, yi, xo, yo, n, c, zi, ti, zo, to) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      wt(xi[i], yi[i], zi, ti, xo[i], yo[i], zo, to, xo[j], yo[j], zo, to, c);
      wt(xi[i], yi[i], zi, ti, xo[j], yo[j], zo, to, xi[j], yi[j], zi, ti, c);
    }
  }
  function printColors(mat, g) {
    if (mat === MAT.snow) return [mul(g, [.72, .79, .93]), mix(g, [1, 1, 1], .35)];
    if (mat === MAT.sand) return [mul(g, [.74, .68, .6]), scl(g, 1.07)];
    return [mul(g, [.5, .45, .42]), scl(g, .82)];
  }
  // Main pad with three lobes, four toe beans and a raised rim of pushed-up ground.
  function drawPrint(d, f) {
    const g = d.ground, [fill0, rim0] = printColors(d.mat, g), fill = mix(fill0, g, f), rim = mix(rim0, g, f);
    const S = d.size, cx = 0, cy = -.2 * S, n = 7;
    W.sx = d.side; W.sy = 1;
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU + .2, rr = 1 + .09 * cos(3 * a + PI / 2);
      XS[i] = cx + cos(a) * S * rr; YS[i] = cy + sin(a) * .8 * S * rr;
      XO[i] = cx + (XS[i] - cx) * 1.32; YO[i] = cy + (YS[i] - cy) * 1.32;
    }
    fan(cx, cy, XS, YS, n, fill);
    ring(XS, YS, XO, YO, n, rim, 0, 0, 0, 0);
    const toes = [[-1.12, .78], [-.42, 1.32], [.42, 1.36], [1.1, .84]];
    const R = rng(d.seed);
    for (const [tx, ty] of toes) {
      const ox = tx * S, oy = ty * S, rx = .33 * S * (.92 + R() * .16), ry = .42 * S;
      for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; XS[i] = ox + cos(a) * rx; YS[i] = oy + sin(a) * ry; }
      fan(ox, oy, XS, YS, 5, fill);
    }
  }
  function drawHole(d, f) {
    const g = d.ground, s = d.size, R = rng(d.seed), m = d.mat;
    W.sx = 1; W.sy = m === MAT.wood ? 1 : d.stretch;
    const core = mix(m === MAT.glass ? [.06, .08, .1] : scl(g, .16), g, f);
    if (m === MAT.glass) {
      // Angular core, starburst cracks and one concentric fracture.
      const crack = mix(mix(g, [.95, .98, 1], .75), g, f);
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + R(); XS[i] = cos(a) * .42 * s * (.8 + R() * .4); YS[i] = sin(a) * .42 * s; }
      fan(0, 0, XS, YS, 6, core);
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * TAU + R() * .6, L = (1.2 + R() * 1.6) * s, w = .07 * s, ca = cos(a), sa = sin(a);
        tri(ca * .4 * s - sa * w, sa * .4 * s + ca * w, ca * .4 * s + sa * w, sa * .4 * s - ca * w, ca * L, sa * L, crack);
      }
      const n = 8, w = .05 * s;
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU, rr = (1 + R() * .3) * s;
        XS[i] = cos(a) * (rr - w); YS[i] = sin(a) * (rr - w); XO[i] = cos(a) * (rr + w); YO[i] = sin(a) * (rr + w);
      }
      ring(XS, YS, XO, YO, n, crack, 0, 0, 0, 0);
    } else if (m === MAT.wood) {
      // Elongated along the grain (local y), with pale splinters and torn fibre lines.
      const raw = mix(mix(scl(g, 1.2), [.86, .68, .45], .6), g, f), torn = mix(scl(g, .55), g, f);
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; XS[i] = cos(a) * .32 * s; YS[i] = sin(a) * .55 * s * (.85 + R() * .3); }
      fan(0, 0, XS, YS, 8, core);
      for (let i = 0; i < 5; i++) {
        const up = i % 2 ? 1 : -1, x = (R() - .5) * .4 * s, tip = up * (1 + R()) * s;
        tri(x - .12 * s, up * .4 * s, x + .12 * s, up * .4 * s, x + (R() - .5) * .3 * s, tip, raw);
      }
      for (let i = 0; i < 4; i++) {
        const x = (i < 2 ? -1 : 1) * (.4 + R() * .4) * s, y0 = (R() - .5) * .6 * s, L = (.5 + R() * .5) * s, w = .04 * s;
        tri(x - w, y0 - L, x + w, y0 - L, x + w, y0 + L, torn);
        tri(x - w, y0 - L, x + w, y0 + L, x - w, y0 + L, torn);
      }
    } else if (m === MAT.metal) {
      // Punched core with a raised, outward-lit lip and a few bent petals.
      const lip = mix([min(1, g[0] * 1.3 + .12), min(1, g[1] * 1.3 + .12), min(1, g[2] * 1.3 + .14)], g, f);
      const n = 8;
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU;
        XS[i] = cos(a) * .34 * s; YS[i] = sin(a) * .34 * s; XO[i] = cos(a) * .78 * s; YO[i] = sin(a) * .78 * s;
      }
      fan(0, 0, XS, YS, n, core);
      ring(XS, YS, XO, YO, n, lip, .18 * s, .8, 0, .15);
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * TAU + R(), ca = cos(a), sa = sin(a), w = .1 * s, L = (.55 + R() * .2) * s;
        wt(ca * .34 * s - sa * w, sa * .34 * s + ca * w, .2 * s, .6, ca * .34 * s + sa * w, sa * .34 * s - ca * w, .2 * s, .6,
          ca * L, sa * L, .3 * s, .9, lip);
      }
    } else {
      // Soft ground: irregular pit and a ring of thrown grit.
      const dark = m === MAT.snow ? mix(mul(g, [.7, .78, .92]), g, f) : core;
      const grit = mix(m === MAT.snow || m === MAT.sand ? scl(g, .8) : scl(g, .5), g, f);
      for (let i = 0; i < 9; i++) { const a = i / 9 * TAU, rr = (.45 + R() * .2) * s; XS[i] = cos(a) * rr; YS[i] = sin(a) * rr; }
      fan(0, 0, XS, YS, 9, dark);
      for (let i = 0; i < 8; i++) {
        const a = R() * TAU, rr = (.8 + R() * .6) * s, w = (.08 + R() * .08) * s, x = cos(a) * rr, y = sin(a) * rr;
        tri(x - w, y - w * .6, x + w, y - w * .4, x, y + w, grit);
      }
    }
  }
  // Writes the triangles of a live slot at float offset o and returns the offset behind them.
  function bake(st, slot, o) {
    const d = st.decals[slot], n = d.n, fw = d.f;
    W.buf = st.decalBuf; W.o = o; W.end = o + SLOT_VERTS * F;
    W.px = d.p[0]; W.py = d.p[1]; W.pz = d.p[2];
    W.nx = n[0]; W.ny = n[1]; W.nz = n[2]; W.fx = fw[0]; W.fy = fw[1]; W.fz = fw[2];
    W.rx = fw[1] * n[2] - fw[2] * n[1]; W.ry = fw[2] * n[0] - fw[0] * n[2]; W.rz = fw[0] * n[1] - fw[1] * n[0];
    W.lift = (d.kind ? api.lift.hole : api.lift.print) + (slot % 7) * .006;
    const f = d.step / FADE_STEPS;
    if (d.kind === 0) drawPrint(d, f); else drawHole(d, f);
    return W.o;                                  // no padding
  }
  // A changed slot only marks its batch. flushDecals rewrites the marked batches.
  function touchMark(st, slot) { st.markStale[floor(slot / MARK_SLOTS)] = 1; st.decalDirty = true; }
  function touchScar(st, idx) { st.scarStale[floor(idx / SCAR_SLOTS)] = 1; st.decalDirty = true; }
  function killDecal(st, i) { st.decals[i].alive = false; touchMark(st, i); }
  function addDecal(st, kind, mat, p, n, f, size, extra) {
    const lim = st.lim;
    let slot;
    if (kind === 0) { if (!lim.prints) return; const k = st.printCursor % lim.prints; st.printCursor = k + 1; slot = st.alloc.holes + k; }
    else { if (!lim.holes) return; slot = st.holeCursor % lim.holes; st.holeCursor = slot + 1; }
    const d = st.decals[slot];
    d.alive = true; d.kind = kind; d.mat = mat; d.p = p; d.n = n; d.f = f; d.size = size;
    d.side = extra.side || 1; d.stretch = extra.stretch || 1; d.seed = extra.seed >>> 0; d.ground = extra.ground;
    d.born = st.time; d.life = kind ? lim.holeLife : lim.printLife; d.step = 0; d.prop = extra.prop ?? -1;
    touchMark(st, slot);
  }
  // Fade in a few quantised steps. A batch is rewritten only when the step of a slot changes.
  function fadeDecals(st, dt) {
    st.fadeClock += dt;
    if (st.fadeClock < FADE_TICK) return;
    st.fadeClock = 0;
    for (let i = 0; i < st.decals.length; i++) {
      const d = st.decals[i];
      if (!d.alive) continue;
      const age = st.time - d.born;
      if (age >= d.life) { killDecal(st, i); continue; }
      const step = min(FADE_STEPS - 1, floor(sm(d.life * .6, d.life, age) * FADE_STEPS));
      if (step !== d.step) { d.step = step; touchMark(st, i); }
    }
  }
  // Packs the live slots of every marked batch in slot order at the start of its fixed range.
  // The buffer changes only here, so a mesh always shows what was uploaded last.
  function flushBatches(st, nodes, stale, list, slots, floats, base, write) {
    for (let k = 0; k < nodes.length; k++) {
      if (!stale[k]) continue;
      stale[k] = 0;
      const start = base + k * slots * floats, last = min(list.length, (k + 1) * slots);
      let e = start;
      for (let i = k * slots; i < last; i++) if (list[i].alive) e = write(st, i, e);
      upload(nodes[k], st.decalBuf, e, start);
    }
  }
  function flushDecals(st) {
    if (!st.decalDirty || (st.decalUpload >= 0 && st.time - st.decalUpload < UPLOAD_GAP)) return;
    st.decalDirty = false; st.decalUpload = st.time;
    flushBatches(st, st.scarNodes, st.scarStale, st.scars, SCAR_SLOTS, SCAR_VERTS * F, 0, bakeScar);
    flushBatches(st, st.markNodes, st.markStale, st.decals, MARK_SLOTS, SLOT_VERTS * F, st.scarBase, bake);
  }

  // ------------------------------------------------------------ craters (shader data)
  // data: x,y,z,r per crater, newest first. info: material id, age (s), seed 0..1, blast radius.
  function addCrater(st, x, y, z, r, mat, seed) {
    const C = st.craters, cap = st.lim.craters, d = C.data, f = C.info;
    for (let i = min(C.count, cap - 1); i > 0; i--) {
      for (let k = 0; k < 4; k++) { d[i * 4 + k] = d[(i - 1) * 4 + k]; f[i * 4 + k] = f[(i - 1) * 4 + k]; }
    }
    d[0] = x; d[1] = y; d[2] = z; d[3] = r; f[0] = mat; f[1] = 0; f[2] = (seed % 9973) / 9973; f[3] = r;
    C.count = min(cap, C.count + 1); C.version++;
  }
  function ageCraters(st, dt) { const C = st.craters; for (let i = 0; i < C.count; i++) C.info[i * 4 + 1] += dt; }

  // ------------------------------------------------------------ crater scars (High/Ultra, separate decal meshes)
  // The carved bowl is sampled with real terrain casts (radial from the blast
  // centre, then downward over the rim) and refined onto the iso-surface, so the
  // scar follows the actual destructible ground. Terraces show the
  // cut strata by depth below the surrounding surface; true terrain normals plus
  // depth and steepness give contact shading. The ground shader handles the rim.
  const SEG = 16, BOWL = [0, .28, .54, .79, 1, 1.19, 1.34, 1.48], RIM = [1.1, 1.34];
  const RINGS = BOWL.length + RIM.length, SCAR_PTS = 1 + (RINGS - 1) * SEG;
  const SCAR_VERTS = (SEG + (BOWL.length - 2) * 2 * SEG) * 3;
  // Per material: cut topsoil, mid layer, deep layer, scorched floor, soot.
  function strata(mat, g) {
    switch (mat) {
      case MAT.snow: return [mix(g, [.8, .86, .95], .4), [.56, .7, .84], [.33, .28, .25], [.22, .21, .22], [.24, .25, .28]];
      case MAT.sand: return [scl(g, .86), mul(g, [.68, .6, .48]), mix(g, [.4, .33, .25], .7), [.22, .18, .14], [.2, .16, .12]];
      case MAT.stone: case MAT.glass:
        return [scl(g, .82), mix(g, [.82, .8, .76], .45), scl(g, .55), [.14, .13, .12], [.11, .1, .1]];
      case MAT.metal: return [scl(g, .9), mix(g, [.84, .86, .9], .55), mix(g, [.42, .38, .52], .6), [.13, .13, .15], [.1, .1, .11]];
      case MAT.wood: return [scl(g, .8), [.82, .62, .4], [.46, .28, .15], [.09, .07, .05], [.06, .05, .04]];
      case MAT.grass: return [[.24, .2, .11], mix(g, [.5, .34, .2], .7), [.6, .52, .42], [.12, .1, .08], [.08, .07, .06]];
      case MAT.mud: return [mul(g, [.5, .44, .38]), [.42, .3, .2], [.5, .44, .36], [.1, .09, .07], [.08, .07, .06]];
      default: return [mul(g, [.58, .48, .4]), mix(g, [.58, .4, .23], .7), [.64, .57, .47], [.11, .09, .07], [.08, .07, .06]];
    }
  }
  const PT = [0, 0, 0];
  const SCRATCH = {p: new Float32Array(SCAR_PTS * 3), n: new Float32Array(SCAR_PTS * 3), ok: new Uint8Array(SCAR_PTS)};
  function scarPoint(T, a, d, len, out) {
    const hit = T.rayCast(a, d, len);
    if (!hit || !(hit.dist > 0)) return false;
    const C = T.C || 4, q = [hit.x, hit.y, hit.z];
    const p = refine(T, [q[0] - d[0] * C, q[1] - d[1] * C, q[2] - d[2] * C], [q[0] + d[0] * C, q[1] + d[1] * C, q[2] + d[2] * C]) || q;
    out[0] = p[0]; out[1] = p[1]; out[2] = p[2];
    return true;
  }
  function addScar(view, st, x, y, z, r, mat, seed) {
    const lim = st.lim;
    if (view.nativeCut || !lim.scars || !(r >= 8)) return;
    const T = view.state.terrain, water = view.state.turn ? view.state.turn.waterLevel : -1e9;
    if (T.solid(x, y, z)) return;                         // nothing was carved here
    const idx = st.scarCursor % lim.scars, sc = st.scars[idx];
    // Sample into scratch first: a failed sample must not corrupt a live slot.
    const P = SCRATCH.p, N = SCRATCH.n, ok = SCRATCH.ok, sd = (seed % 997) / 158.7;
    let rimY = 0, rimN = 0, good = 0;
    for (let ring = 0; ring < RINGS; ring++) {
      const cnt = ring ? SEG : 1;
      for (let s = 0; s < cnt; s++) {
        const i = ring ? 1 + (ring - 1) * SEG + s : 0, a = s / SEG * TAU, ca = cos(a), sa = sin(a);
        let hit;
        if (ring < BOWL.length) {
          const ph = BOWL[ring] * (1 + .05 * sin(3 * a + sd)), sp = sin(ph);
          hit = scarPoint(T, [x, y, z], [sp * ca, -cos(ph), sp * sa], r * 1.9, PT);
        } else {
          const rr = RIM[ring - BOWL.length] * r * (1 + .07 * sin(5 * a + sd)), hx = x + ca * rr, hz = z + sa * rr, top = y + r * .5;
          hit = !T.solid(hx, top, hz) && scarPoint(T, [hx, top, hz], [0, -1, 0], r * 1.3, PT);
        }
        if (!hit || !(PT[1] > water + .2)) { ok[i] = 0; continue; }
        const n = surfaceNormal(T, PT[0], PT[1], PT[2]);
        // Terrain.carve removes a sphere. Do not cover untouched floors,
        // overhangs or unrelated banks with triangles from a grazing blast.
        if (ring < BOWL.length) {
          const dx = x - PT[0], dy = y - PT[1], dz = z - PT[2];
          if (Math.abs(hypot(dx, dy, dz) - r) > Math.min(r * .17, (T.C || 4) * .85) ||
              dx * n[0] + dy * n[1] + dz * n[2] < r * .68) { ok[i] = 0; continue; }
        }
        P[i * 3] = PT[0]; P[i * 3 + 1] = PT[1]; P[i * 3 + 2] = PT[2];
        N[i * 3] = n[0]; N[i * 3 + 1] = n[1]; N[i * 3 + 2] = n[2];
        ok[i] = 1; good++;
        if (ring >= BOWL.length) { rimY += PT[1]; rimN++; }
      }
    }
    if (good < SCAR_PTS * .35) return;
    sc.p.set(P); sc.n.set(N); sc.ok.set(ok);
    st.scarCursor = idx + 1;
    sc.alive = true; sc.x = x; sc.y = y; sc.z = z; sc.r = r; sc.mat = mat; sc.sd = sd; sc.tv = T.version; sc.water = water;
    sc.ref = rimN ? rimY / rimN : y;
    sc.g = groundColor(view, x, sc.ref, z, 1);
    touchScar(st, idx);
  }
  // Same contract as bake: writes a live scar at float offset o and returns the offset behind it.
  function bakeScar(st, idx, o) {
    const sc = st.scars[idx], b = st.decalBuf, end = o + SCAR_VERTS * F;
    const P = sc.p, N = sc.n, ok = sc.ok, r = sc.r, sd = sc.sd, L = strata(sc.mat, sc.g), g = sc.g;
    const lift = api.lift.hole + .08 + idx * .012, maxEdge = r * .95;
    const put = (i, c) => {
      const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
      b[o] = P[i * 3] + nx * lift; b[o + 1] = P[i * 3 + 1] + ny * lift; b[o + 2] = P[i * 3 + 2] + nz * lift;
      b[o + 3] = nx; b[o + 4] = ny; b[o + 5] = nz; b[o + 6] = c[0]; b[o + 7] = c[1]; b[o + 8] = c[2];
      o += F;
    };
    const col = [0, 0, 0];
    const tri3 = (i, j, k, ring, a) => {
      if (!ok[i] || !ok[j] || !ok[k]) return;
      const e = (u, v) => hypot(P[u * 3] - P[v * 3], P[u * 3 + 1] - P[v * 3 + 1], P[u * 3 + 2] - P[v * 3 + 2]);
      if (e(i, j) > maxEdge || e(j, k) > maxEdge || e(k, i) > maxEdge) return;
      const cy = (P[i * 3 + 1] + P[j * 3 + 1] + P[k * 3 + 1]) / 3, ny = (N[i * 3 + 1] + N[j * 3 + 1] + N[k * 3 + 1]) / 3;
      const depth = (sc.ref - cy) / r;
      let c;
      if (ring <= 1) c = L[3];
      else {
        // Wavy strata boundaries; the band order follows the depth of the cut.
        const band = depth + .06 * sin(a * 5 + sd) + .035 * sin(a * 11 + sd * 2);
        c = band < .2 ? L[0] : band < .45 ? L[1] : band < .82 ? L[2] : mix(L[2], L[3], .6);
        const soot = clamp01(.75 - ring * .09 + .3 * sin(a * 7 + sd * 3));
        c = mix(c, L[4], soot * .65);
        if (ring === BOWL.length - 1) c = scl(c, .88);    // crease where the cut meets the surface
      }
      // Contact shading: steeper and deeper faces see less sky.
      const ao = (.62 + .38 * clamp01(ny)) * (1 - .28 * clamp01(depth));
      col[0] = clamp01(c[0] * ao); col[1] = clamp01(c[1] * ao); col[2] = clamp01(c[2] * ao);
      if (o + 3 * F > end) return;
      // Face along the terrain normal.
      const ux = P[j * 3] - P[i * 3], uy = P[j * 3 + 1] - P[i * 3 + 1], uz = P[j * 3 + 2] - P[i * 3 + 2];
      const vx = P[k * 3] - P[i * 3], vy = P[k * 3 + 1] - P[i * 3 + 1], vz = P[k * 3 + 2] - P[i * 3 + 2];
      const nx = N[i * 3] + N[j * 3] + N[k * 3], nz = N[i * 3 + 2] + N[j * 3 + 2] + N[k * 3 + 2];
      const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny * 3 + (ux * vy - uy * vx) * nz;
      put(i, col);
      if (dot >= 0) { put(j, col); put(k, col); } else { put(k, col); put(j, col); }
    };
    for (let s = 0; s < SEG; s++) tri3(0, 1 + s, 1 + (s + 1) % SEG, 1, (s + .5) / SEG * TAU);
    for (let ring = 1; ring < BOWL.length - 1; ring++) {
      const A = 1 + (ring - 1) * SEG, B = A + SEG;
      for (let s = 0; s < SEG; s++) {
        const t = (s + 1) % SEG, a = (s + .5) / SEG * TAU;
        tri3(A + s, B + s, B + t, ring + 1, a);
        tri3(A + s, B + t, A + t, ring + 1, a);
      }
    }
    return o;
  }
  // Points under new ground, inside a later blast or under water drop out; the rest stays.
  function watchScars(T, st, water) {
    for (let k = 0; k < st.scars.length; k++) {
      const sc = st.scars[k];
      if (!sc.alive || (sc.tv === T.version && sc.water === water)) continue;
      sc.tv = T.version; sc.water = water;
      const P = sc.p, N = sc.n, ok = sc.ok;
      let changed = false, left = 0;
      for (let i = 0; i < SCAR_PTS; i++) {
        if (!ok[i]) continue;
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
        const keep = y > water + .2 && !T.solid(x + nx * 1.2, y + ny * 1.2, z + nz * 1.2) &&
          (T.solid(x - nx * 1.5, y - ny * 1.5, z - nz * 1.5) || T.solid(x, y - 1.5, z));
        if (keep) left++; else { ok[i] = 0; changed = true; }
      }
      if (left < SCAR_PTS * .12) { sc.alive = false; changed = true; }
      if (changed) touchScar(st, k);
    }
  }

  // ------------------------------------------------------------ events
  function onBoom(view, st, e) {
    const r = +e.r, x = +e.x, y = +e.y, z = +e.z;
    if (!(r > 0) || !isFinite(x + y + z)) return;
    const T = view.state.terrain, water = view.state.turn ? view.state.turn.waterLevel : -1e9;
    if (y > water - r * .5) {
      let w = st.waves.find((q, i) => i < st.lim.waves && !q.alive);
      if (!w) {
        w = null;
        for (let i = 0; i < st.lim.waves; i++) if (!w || st.waves[i].age > w.age) w = st.waves[i];
      }
      if (w) { w.alive = true; w.x = x; w.y = y; w.z = z; w.age = 0; w.reach = min(380, max(90, r * 4.2)); w.s = min(1.6, max(.4, r / 45)); }
    }
    if (e.carve === false) return;
    // Marks and resting pieces in the blast are gone with the ground.
    const r2 = (r * 1.08) ** 2;
    for (let i = 0; i < st.decals.length; i++) {
      const d = st.decals[i];
      if (d.alive && (d.p[0] - x) ** 2 + (d.p[1] - y) ** 2 + (d.p[2] - z) ** 2 < r2) killDecal(st, i);
    }
    for (let i = 0; i < st.lim.pieces; i++) {
      const p = st.pieces[i];
      if (p.mode === 2 && (p.px - x) ** 2 + (p.py - y) ** 2 + (p.pz - z) ** 2 < (r * .85) ** 2) { p.mode = 0; st.debrisDirty = true; }
    }
    const seed = seedOf(x, y, z, r * 16), R = rng(seed), lim = st.lim;
    const count = round(lim.perBoom[0] + (lim.perBoom[1] - lim.perBoom[0]) * clamp01(r / 70));
    const rays = min(count, 8), hits = [];
    for (let i = 0; i < rays; i++) {
      const a = i * TAU / rays + R() * .7, d = unit([cos(a), -.2 - R() * 1.1, sin(a)]);
      const hit = T.rayCast([x, y, z], d, r * 1.7);
      if (!hit || !(hit.dist > 0) || hit.y <= water) continue;
      const n = surfaceNormal(T, hit.x, hit.y, hit.z), g = groundColor(view, hit.x, hit.y, hit.z, n[1]);
      const mat = classify(view, hit.x, hit.y, hit.z, n[1], g);
      hits.push({p: [hit.x, hit.y, hit.z], n, g, mat});
    }
    const down = T.rayCast([x, y, z], [0, -1, 0], r * 1.4);
    let floorMat = hits.length ? hits[0].mat : MAT.dirt;
    if (down && down.dist > 0) {
      const n = surfaceNormal(T, down.x, down.y, down.z);
      floorMat = classify(view, down.x, down.y, down.z, n[1], groundColor(view, down.x, down.y, down.z, n[1]));
    }
    addCrater(st, x, y, z, r, floorMat, seed);
    addScar(view, st, x, y, z, r, floorMat, seed);
    if (!hits.length) return;
    const boost = min(1.25, .55 + r / 80);
    for (let k = 0; k < count; k++) {
      const h = hits[k % hits.length], n = h.n, tpl = familyOf(h.mat);
      let ox = h.p[0] - x, oz = h.p[2] - z; const ol = hypot(ox, oz) || 1; ox /= ol; oz /= ol;
      const dir = unit([n[0] * .7 + ox * .55 + (R() - .5) * .4, n[1] * .7 + .9 + R() * .3, n[2] * .7 + oz * .55 + (R() - .5) * .4]);
      const speed = (48 + R() * 86) * boost;
      const pos = [h.p[0] + n[0] * 1.6 + (R() - .5) * 2, h.p[1] + n[1] * 1.6 + (R() - .5) * 2, h.p[2] + n[2] * 1.6 + (R() - .5) * 2];
      const size = tpl === FAM.wood ? 2.2 + R() * 2.8 : tpl === FAM.glass ? 1.2 + R() * 2 : tpl === FAM.metal ? 1.6 + R() * 1.8 :
        h.mat === MAT.sand ? .5 + R() * .7 : .8 + R() * 1.4;
      spawnPiece(st, tpl, h.mat === MAT.glass, pos, [dir[0] * speed, dir[1] * speed, dir[2] * speed], size,
        pieceColor(h.mat, h.g), R, lim.pieceLife);
    }
  }
  function onShot(view, st, e) {
    const s = [+e.x0, +e.y0, +e.z0], end = [+e.x1, +e.y1, +e.z1];
    const dx = end[0] - s[0], dy = end[1] - s[1], dz = end[2] - s[2], L = hypot(dx, dy, dz);
    if (!(L > .01) || !isFinite(L)) return;
    const d = [dx / L, dy / L, dz / L], T = view.state.terrain, water = view.state.turn ? view.state.turn.waterLevel : -1e9;
    const seed = seedOf(end[0], end[1], end[2], 977), base = HOLE_SIZE[e.weapon] || 1;
    let p = null, n = null, mat = 0, g = null, prop = -1;
    // rayCast steps in voxels, so back off well before the endpoint and accept a hit near it.
    // Otherwise test solidity across the endpoint, then bisect onto the surface.
    const C = T.C || 4, back = max(12, 2 * C), at = (k, q = end) => [q[0] + d[0] * k, q[1] + d[1] * k, q[2] + d[2] * k];
    const hit = T.rayCast(at(-back), d, back + 2 * C);
    let q = null;
    if (hit && hit.dist > 0 && hypot(hit.x - end[0], hit.y - end[1], hit.z - end[2]) <= 1.5 * C + 1) q = [hit.x, hit.y, hit.z];
    else if (T.solid(...at(1.5)) && !T.solid(...at(-1.5))) q = end;
    if (q) q = refine(T, at(-C, q), at(C, q)) || q;
    if (q && q[1] > water) {
      p = q; n = surfaceNormal(T, q[0], q[1], q[2]);
      g = groundColor(view, p[0], p[1], p[2], n[1]); mat = classify(view, p[0], p[1], p[2], n[1], g);
    } else if (CT.Levels && typeof CT.Levels.contact === 'function' && view.state.level && view.state.level.props) {
      // Stage props and fixtures use the shared contact normal. Balls and ducks take no marks.
      const info = {}, q = [end[0] + d[0] * .5, end[1] + d[1] * .5, end[2] + d[2] * .5];
      const nrm = CT.Levels.contact(view.state, q[0], q[1], q[2], 1.5, info);
      const kind = info.prop && info.prop.kind;
      if (!nrm || !kind || !Object.hasOwn(HOLE_KIND, kind)) return;
      n = unit(nrm); p = end; mat = HOLE_KIND[kind]; prop = view.state.level.props.indexOf(info.prop);
      const spec = PROP_SPEC[kind]; g = spec ? spec.col.slice() : [.5, .5, .52];
    } else return;
    let f, stretch = 1;
    if (mat === MAT.wood) {
      const a = (seed % 628) / 100;
      f = abs(n[1]) > .7 ? tangent([cos(a), 0, sin(a)], n) : tangent([0, 1, 0], n);
    } else {
      f = tangent(d, n);
      stretch = min(1.6, max(1, 1 / max(.35, abs(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]))));
    }
    const size = base * (mat === MAT.glass ? 1.15 : 1);
    addDecal(st, 1, mat, p, n, f, size, {stretch, seed, ground: g, prop});
    // A few tiny chips of the struck material on High. Metal already throws sparks.
    if (st.lim.chips && mat !== MAT.metal && prop < 0) {
      const R = rng(seed ^ 0x51ed), tpl = familyOf(mat), col = pieceColor(mat, g);
      for (let i = 0; i < st.lim.chips; i++) {
        const v = unit([n[0] * 1.2 - d[0] * .3 + (R() - .5) * .8, n[1] * 1.2 - d[1] * .3 + .4 + (R() - .5) * .8,
          n[2] * 1.2 - d[2] * .3 + (R() - .5) * .8]), sp = 40 + R() * 40;
        spawnPiece(st, tpl, mat === MAT.glass, [p[0] + n[0], p[1] + n[1], p[2] + n[2]], [v[0] * sp, v[1] * sp, v[2] * sp],
          .5 + R() * .45, col, R, st.lim.pieceLife * .5);
      }
    }
  }
  function placePrint(view, st, cat, x, z, hx, hz, side) {
    const T = view.state.terrain, water = view.state.turn ? view.state.turn.waterLevel : -1e9;
    const px = x - hz * side * PAW_SPREAD, pz = z + hx * side * PAW_SPREAD;
    const hit = T.rayCast([px, cat.y - 2, pz], [0, -1, 0], 16);
    if (!hit || !(hit.dist > 0) || hit.y <= water + .3 || cat.y - hit.y > 14) return;
    const C = T.C || 4, q = refine(T, [hit.x, hit.y + C, hit.z], [hit.x, hit.y - C, hit.z]) || [hit.x, hit.y, hit.z];
    const n = surfaceNormal(T, q[0], q[1], q[2]);
    if (n[1] < .45) return;
    const g = groundColor(view, q[0], q[1], q[2], n[1]), mat = classify(view, q[0], q[1], q[2], n[1], g);
    if (mat !== MAT.snow && mat !== MAT.sand && mat !== MAT.mud) return;
    addDecal(st, 0, mat, q, n, tangent([hx, 0, hz], n), PAW_SIZE,
      {side, seed: seedOf(q[0], q[1], q[2], 31), ground: g});
  }
  // Prints come from the travelled distance, so they don't depend on the frame rate.
  // Left and right alternate across the heading.
  function pawprints(view, st) {
    const cats = view.state.cats || EMPTY, water = view.state.turn ? view.state.turn.waterLevel : -1e9;
    st.frame++;
    for (const c of cats) {
      let tr = st.trackers.get(c.id);
      if (!tr) { tr = {x: c.x, z: c.z, acc: 0, side: 1, hx: 1, hz: 0, valid: false, seen: 0}; st.trackers.set(c.id, tr); }
      tr.seen = st.frame;
      if (!c.alive || !c.grounded || c.y - 9 <= water + .5) { tr.valid = false; continue; }
      if (!tr.valid) { tr.x = c.x; tr.z = c.z; tr.acc = 0; tr.valid = true; continue; }
      const dx = c.x - tr.x, dz = c.z - tr.z, d = hypot(dx, dz);
      if (d > 30) { tr.x = c.x; tr.z = c.z; tr.acc = 0; continue; }
      if (d < 1e-4) continue;
      tr.hx = dx / d; tr.hz = dz / d; tr.x = c.x; tr.z = c.z; tr.acc += d;
      for (let k = 0; k < 3 && tr.acc >= STRIDE; k++) {
        tr.acc -= STRIDE; tr.side = -tr.side;
        placePrint(view, st, c, c.x - tr.hx * tr.acc, c.z - tr.hz * tr.acc, tr.hx, tr.hz, tr.side);
      }
      if (tr.acc > STRIDE) tr.acc = 0;
    }
    if (st.trackers.size > cats.length) for (const [id, tr] of st.trackers) if (tr.seen !== st.frame) st.trackers.delete(id);
  }
  function onLand(view, st, e) {
    if (!e.hard) return;
    const c = (view.state.cats || EMPTY).find(q => q.id === e.catId);
    if (!c || !c.alive) return;
    const tr = st.trackers.get(c.id), hx = tr && tr.valid ? tr.hx : cos(c.yaw || 0), hz = tr && tr.valid ? tr.hz : sin(c.yaw || 0);
    placePrint(view, st, c, c.x, c.z, hx, hz, 1);
    placePrint(view, st, c, c.x, c.z, hx, hz, -1);
    if (tr) tr.acc = 0;
  }
  // Newly broken stage props shatter into their material. The seen-set is seeded
  // on the first call, so joining mid-match never replays old breaks.
  function watchProps(view, st) {
    const L = view.state.level, props = L && L.props, broken = view.state.broken;
    if (!props || !st.seen) return;
    if (!st.seeded) { st.seeded = true; if (broken) for (const i of broken) if (i < st.seen.length) st.seen[i] = 1; return; }
    if (!broken || !broken.length) return;
    for (const i of broken) {
      if (i >= st.seen.length || st.seen[i]) continue;
      st.seen[i] = 1;
      for (let k = 0; k < st.decals.length; k++) if (st.decals[k].alive && st.decals[k].prop === i) killDecal(st, k);
      const p = props[i], spec = PROP_SPEC[p.kind];
      if (!spec) continue;
      const R = rng(seedOf(p.x, p.y, p.z, i * 31 + 7)), count = max(3, round(spec.n * st.lim.propScale));
      for (let k = 0; k < count; k++) {
        const metal = spec.metal && R() < spec.metal, a = R() * TAU, rr = p.r * .55 * R();
        const pos = [p.x + cos(a) * rr, p.y + p.h * (.15 + .75 * R()), p.z + sin(a) * rr];
        const sp = 40 + R() * 60, up = 50 + R() * 70;
        spawnPiece(st, metal ? FAM.metal : spec.tpl, !metal && spec.mat === MAT.glass, pos, [cos(a) * sp, up, sin(a) * sp],
          (metal ? 3 : spec.size) * (.7 + .6 * R()), metal ? [.35, .35, .38] : spec.col, R, st.lim.pieceLife);
      }
    }
  }
  // Re-check support only when terrain, water level or the broken set changes.
  function watchTerrain(view, st) {
    const T = view.state.terrain, water = view.state.turn ? view.state.turn.waterLevel : -1e9;
    if (T.version === st.tv && water === st.water) return;
    st.tv = T.version; st.water = water;
    watchScars(T, st, water);
    const props = view.state.level && view.state.level.props;
    for (let i = 0; i < st.decals.length; i++) {
      const d = st.decals[i];
      if (!d.alive) continue;
      const [x, y, z] = d.p, n = d.n;
      let ok = y > water + .2;
      if (ok && d.prop >= 0) { const p = props && props[d.prop]; ok = !!p && T.solid(p.x, p.y - 4, p.z); }
      else if (ok) ok = T.solid(x - n[0] * 1.3, y - n[1] * 1.3, z - n[2] * 1.3) && !T.solid(x + n[0], y + n[1], z + n[2]);
      if (!ok) killDecal(st, i);
    }
    for (let i = 0; i < st.lim.pieces; i++) {
      const p = st.pieces[i];
      if (p.mode !== 2) continue;
      const h = PHYS[p.tpl].half * p.size + 1.2;
      if (p.py < water || T.solid(p.px + p.nx * .8, p.py + p.ny * .8, p.pz + p.nz * .8)) { p.mode = 0; st.debrisDirty = true; }
      else if (!T.solid(p.px - p.nx * h, p.py - p.ny * h, p.pz - p.nz * h)) { wake(p, 0, -5, 0); st.debrisDirty = true; }
    }
  }

  // ------------------------------------------------------------ shock waves
  // A damped spring per node: pushed away from the blast as the front passes,
  // then oscillating back. The lean follows the atmosphere breeze convention.
  function waveSample(st, node, x, y, z, k, hop, out) {
    let t0 = 0, t2 = 0, dy = 0;
    const yaw = cos(node.rot[1]);
    for (let i = 0; i < st.lim.waves; i++) {
      const w = st.waves[i];
      if (!w.alive) continue;
      const dx = x - w.x, dz = z - w.z, d = hypot(dx, (y - w.y) * .6, dz);
      if (d >= w.reach) continue;
      const tau = w.age - d / WAVE_SPEED;
      if (tau <= 0) continue;
      let fall = 1 - d / w.reach; fall *= fall;
      const amp = w.s * fall * (1 - exp(-30 * tau)) * exp(-3.1 * tau) * cos(9.5 * tau) * k;
      const hd = hypot(dx, dz) || 1;
      t2 -= amp * dx / hd; t0 += amp * dz / hd * yaw;
      if (hop) dy += w.s * fall * hop * exp(-7 * tau) * max(0, sin(16 * tau));
    }
    out[0] = t0; out[1] = t2; out[2] = dy;
  }
  const SAMPLE = [0, 0, 0];
  function waves(view, st, dt) {
    let any = false;
    for (let i = 0; i < st.lim.waves; i++) {
      const w = st.waves[i];
      if (!w.alive) continue;
      w.age += dt;
      if (w.age > w.reach / WAVE_SPEED + 1.6) { w.alive = false; continue; }
      any = true;
      // Kick resting pieces as the front passes them.
      const R = w.age * WAVE_SPEED, R0 = (w.age - dt) * WAVE_SPEED;
      for (let k = 0; k < st.lim.pieces; k++) {
        const p = st.pieces[k];
        if (p.mode !== 2) continue;
        const dx = p.px - w.x, dz = p.pz - w.z, d = hypot(dx, (p.py - w.y) * .6, dz);
        if (d > R || d <= R0 || d >= w.reach * .7) continue;
        const fall = 1 - d / w.reach, imp = w.s * fall * fall * 55;
        if (imp < 10) continue;
        const hd = hypot(dx, dz) || 1;
        wake(p, dx / hd * imp, imp * .8, dz / hd * imp); st.debrisDirty = true;
      }
    }
    if (!any) return;
    const apply = (node, x, y, z, k, hop) => {
      waveSample(st, node, x, y, z, k, hop, SAMPLE);
      if (abs(SAMPLE[0]) + abs(SAMPLE[1]) + abs(SAMPLE[2]) > 1e-4) offsetNode(st, node, SAMPLE[0], SAMPLE[1], SAMPLE[2]);
    };
    for (const p of view.props || EMPTY) {
      const n = p.node;
      if (!n || p.gone || p.flat || !n.visible) continue;
      apply(n, p.x, p.y, p.z, p.grass ? .85 : .08, p.grass ? 0 : 1.1);
    }
    for (const p of view.nearby || EMPTY) {
      const n = p.node;
      if (!n || p.gone || p.flat) continue;
      apply(n, p.x, p.y, p.z, p.grass ? .85 : .08, p.grass ? 0 : 1.1);
    }
    const scene = view.stageDetails, L = view.state.level;
    if (scene && scene.props && L && L.props) {
      for (let i = 0; i < scene.props.length; i++) {
        const n = scene.props[i], p = L.props[i];
        if (!n || !p || !n.visible || n.userData.fall != null) continue;
        apply(n, p.x, p.y, p.z, .025, 0);
      }
    }
  }

  // ------------------------------------------------------------ entry point
  function aftermath(view, dt, events) {
    if (!view) return;
    if (view.disposed) { release(view); return; }
    if (!view.ready || !view.state || !view.state.terrain || !view.root || !view.meshes) return;
    let st = states.get(view);
    if (!st) { st = init(view); states.set(view, st); }
    dt = dt > 0 && isFinite(dt) ? min(dt, .25) : 0;
    st.time += dt;
    limits(view, st);
    attachIsland(view, st);
    restoreLedger(st);
    if (Array.isArray(events)) for (const e of events) {
      if (!e) continue;
      if (e.e === 'boom') onBoom(view, st, e);
      else if (e.e === 'shot' && e.impact) onShot(view, st, e);
      else if (e.e === 'land') onLand(view, st, e);
    }
    watchProps(view, st);
    watchTerrain(view, st);
    pawprints(view, st);
    waves(view, st, dt);
    simulate(view, st, dt);
    fadeDecals(st, dt);
    flushDecals(st);
    flushDebris(st);
    ageCraters(st, dt);
  }

  const api = aftermath;
  api.MATERIALS = MAT;
  api.MATERIAL_NAMES = MAT_NAMES;
  api.tones = Object.assign({}, TONES);
  // Offset along the normal for decals, against z-fighting with the meshed terrain. Applies to newly baked slots.
  api.lift = {print: .12, hole: .16};
  // Classify a surface point the same way the module does (for the crater shader or debugging).
  api.materialAt = (view, x, y, z) => {
    const T = view.state.terrain, n = surfaceNormal(T, x, y, z);
    return classify(view, x, y, z, n[1], groundColor(view, x, y, z, n[1]));
  };
  // Crater data for the shader: {data, info, count, version}. Also exposed as view.island.aftermath.
  api.craters = view => { const st = states.get(view); return st ? st.craters : null; };
  // Optional early teardown (View.dispose already frees the meshes via view.meshes).
  api.dispose = view => {
    const st = states.get(view);
    if (!st) return;
    for (const n of st.nodes) {
      if (n.parent) n.parent.remove(n);
      if (view.meshes) view.meshes.delete(n.mesh);
      if (view.renderer && view.renderer.disposeMesh) view.renderer.disposeMesh(n.mesh);
    }
    if (view.island && view.island.aftermath === st.craters) view.island.aftermath = null;
    restoreLedger(st);
    states.delete(view);
  };
  CT.aftermath = api;
})(typeof window !== 'undefined' ? window : globalThis);

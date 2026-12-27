/* Clawtillery — shared helpers */
'use strict';
(function (global) {
  const CT = global.CT = global.CT || {};

  // mulberry32 seeded RNG -> function returning [0,1)
  CT.rng = function (seed) {
    let s = (seed >>> 0) || 1;
    const draw = function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    draw.state = () => s >>> 0;
    return draw;
  };
  CT.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  CT.lerp = (a, b, t) => a + (b - a) * t;
  CT.smooth = (e0, e1, x) => { const t = CT.clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  CT.dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  CT.angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
  CT.hex = (c) => '#' + c.map((v) => Math.round(CT.clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  CT.rgba = (c, a) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;

  CT.TEAM_COLORS = [
    { name: 'Red', c: [0.92, 0.22, 0.22] },
    { name: 'Blue', c: [0.22, 0.48, 0.95] },
    { name: 'Green', c: [0.25, 0.78, 0.3] },
    { name: 'Yellow', c: [0.98, 0.8, 0.15] },
    { name: 'Purple', c: [0.66, 0.35, 0.92] },
    { name: 'Orange', c: [0.98, 0.52, 0.15] },
  ];
  CT.TEAM_NAMES = ['Alley Cats', 'Purr Squad', 'Whisker Gang', 'Night Prowlers', 'Box Crew', 'Sunbeam Club'];
  CT.CAT_NAMES = ['Mochi', 'Biscuit', 'Pickles', 'Noodle', 'Ziggy', 'Pumpkin', 'Socks', 'Tofu', 'Pepper', 'Muffin',
    'Waffles', 'Nacho', 'Bean', 'Gizmo', 'Olive', 'Pretzel', 'Sprout', 'Mango', 'Domino', 'Clover', 'Bubbles', 'Rascal',
    'Tater', 'Smudge', 'Cinnamon', 'Fig', 'Dumpling', 'Pixel', 'Marble', 'Toast', 'Jellybean', 'Scout'];

  CT.uid = () => Math.random().toString(36).slice(2, 10);
})(typeof window !== "undefined" ? window : globalThis);

/* Clawtillery — 3D level generators.
 * make(id, seed) -> { theme, width(x), depth(z), height(y), waterLevel, field(x,y,z,col), field.column(x,z) } */
'use strict';
(function (global) {
  const CT = global.CT;
  const S = CT.smooth;

  // ---- deterministic value noise
  function makeNoise(seed) {
    const P = new Uint16Array(512), r = CT.rng(seed);
    const p = []; for (let i = 0; i < 256; i++) p.push(i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    for (let i = 0; i < 512; i++) P[i] = p[i & 255];
    const V = new Float32Array(256); for (let i = 0; i < 256; i++) V[i] = r() * 2 - 1;
    const h = (i, j) => V[P[(P[i & 255] + j) & 511]];
    const n2 = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
      return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
    };
    n2.fbm = (x, y, oct) => { let s = 0, a = 0.5, f = 1; for (let o = 0; o < (oct || 4); o++) { s += n2(x * f, y * f) * a; f *= 2.03; a *= 0.5; } return s; };
    return n2;
  }

  // ---- SDF helpers (positive inside)
  const sphere = (x, y, z, cx, cy, cz, r) => r - Math.hypot(x - cx, y - cy, z - cz);
  const ellipsoid = (x, y, z, cx, cy, cz, rx, ry, rz) => (1 - Math.hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz)) * Math.min(rx, ry, rz);
  const rbox = (x, y, z, cx, cy, cz, hx, hy, hz, r) => {
    const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r, qz = Math.abs(z - cz) - hz + r;
    return -(Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r);
  };
  const cylY = (x, y, z, cx, cz, r, y0, y1) => Math.min(r - Math.hypot(x - cx, z - cz), y - y0, y1 - y);
  const capsule = (x, y, z, a, b, r) => {
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = CT.clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
    return r - Math.hypot(px - bx * t, py - by * t, pz - bz * t);
  };
  const near = (x, z, cx, cz, m) => Math.abs(x - cx) < m && Math.abs(z - cz) < m;
  CT.SDF = { sphere, ellipsoid, rbox, cylY, capsule };

  const LEVELS = [
    { id: 'backyard', name: 'Gartenkeilerei', blurb: 'Eine Garteninsel mit schwebendem Blumenbeet und geheimen Gängen.' },
    { id: 'kitchen', name: 'Küchenchaos', blurb: 'Spring über die Milch von der Arbeitsplatte aufs Regal.' },
    { id: 'rooftops', name: 'Dächer im Mondlicht', blurb: 'Überflutete Stadt bei Nacht mit Kaminen, Giebeln und wackligen Holzstegen.' },
    { id: 'harbor', name: 'Fischhafen', blurb: 'Sandinseln, Holzstege, ein Felsbogen und der Duft von Thunfisch.' },
  ];

  function backyard(rng, seed) {
    const W = 1600, D = 1600, H = 560, water = 40, N = makeNoise(seed), cx = W / 2, cz = D / 2;
    const isl = { x: 350 + rng() * 900, y: 330 + rng() * 60, z: 350 + rng() * 900 };
    const tunnels = [];
    for (let k = 0; k < 2; k++) {
      const a = rng() * Math.PI * 2, r0 = 200 + rng() * 150;
      tunnels.push([[cx + Math.cos(a) * r0, 95 + rng() * 30, cz + Math.sin(a) * r0], [cx - Math.cos(a) * r0 * 0.9, 90 + rng() * 40, cz - Math.sin(a) * r0 * 0.9], 30 + rng() * 8]);
    }
    const shed = { x: cx + (rng() - 0.5) * 500, z: cz + (rng() - 0.5) * 500 };
    const height = (x, z) => {
      const r = Math.hypot(x - cx, z - cz) / 640 + N(x * 0.006, z * 0.006) * 0.22;
      const m = S(1.0, 0.62, r);
      return 10 + m * (95 + Math.max(0, N.fbm(x * 0.0035 + 3, z * 0.0035, 4)) * 260 + N(x * 0.02, z * 0.02) * 6);
    };
    shed.h = height(shed.x, shed.z);
    const field = (x, y, z, h) => {
      let g = (h - y) * 0.8;
      for (const t of tunnels) if (y < 200) g = Math.min(g, -capsule(x, y, z, t[0], t[1], t[2]));
      if (near(x, z, isl.x, isl.z, 240) && Math.abs(y - isl.y) < 90) g = Math.max(g, ellipsoid(x, y, z, isl.x, isl.y, isl.z, 190, 46, 150) + N(x * 0.03, z * 0.03) * 6);
      if (near(x, z, shed.x, shed.z, 90)) g = Math.max(g, rbox(x, y, z, shed.x, shed.h + 10, shed.z, 60, 55, 45, 6));
      return g;
    };
    field.column = height;
    return { theme: 'backyard', width: W, depth: D, height: H, waterLevel: water, field };
  }

  function kitchen(rng, seed) {
    const W = 1600, D = 1500, H = 560, water = 50, parts = [], N = makeNoise(seed);
    // counters on a loose grid
    for (let gz = 0; gz < 3; gz++) for (let gx = 0; gx < 4; gx++) {
      if (rng() < 0.15) continue;
      const hx = 110 + rng() * 60, hz = 120 + rng() * 60, top = 150 + rng() * 120;
      const x = 220 + gx * 385 + (rng() - 0.5) * 60, z = 260 + gz * 490 + (rng() - 0.5) * 60;
      parts.push({ t: 'box', x, y: top / 2, z, hx, hy: top / 2, hz, r: 10, m: Math.max(hx, hz) + 10 });
      if (rng() < 0.8) { const jx = x + (rng() - 0.5) * hx, jz = z + (rng() - 0.5) * hz; parts.push({ t: 'jar', x: jx, z: jz, r: 22 + rng() * 14, y0: top - 4, y1: top + 55 + rng() * 40, m: 60 }); }
      if (rng() < 0.3) parts.push({ t: 'bowl', x: x + (rng() - 0.5) * hx * 0.6, y: top, z: z + (rng() - 0.5) * hz * 0.6, r: 55, m: 70 });
    }
    for (let k = 0; k < 3; k++) parts.push({ t: 'box', x: 300 + rng() * 1000, y: 330 + rng() * 70, z: 300 + rng() * 900, hx: 120 + rng() * 60, hy: 10, hz: 45, r: 5, m: 190 });
    const field = (x, y, z, col) => {
      let g = -60;
      for (const p of col) {
        if (p.t === 'box') g = Math.max(g, rbox(x, y, z, p.x, p.y, p.z, p.hx, p.hy, p.hz, p.r));
        else if (p.t === 'jar') g = Math.max(g, cylY(x, y, z, p.x, p.z, p.r, p.y0, p.y1));
        else if (p.t === 'bowl') g = Math.max(g, Math.min(sphere(x, y, z, p.x, p.y + p.r * 0.9, p.z, p.r), -sphere(x, y, z, p.x, p.y + p.r * 0.9 + 6, p.z, p.r - 8), p.y + p.r * 0.75 - y));
      }
      return g + N(x * 0.05, z * 0.05) * 0.5;
    };
    field.column = (x, z) => parts.filter((p) => near(x, z, p.x, p.z, p.m + 16));
    return { theme: 'kitchen', width: W, depth: D, height: H, waterLevel: water, field };
  }

  function rooftops(rng, seed) {
    const W = 1700, D = 1700, H = 600, water = 30, blds = [], N = makeNoise(seed);
    const n = 5, cell = (W - 200) / n;
    for (let gz = 0; gz < n; gz++) for (let gx = 0; gx < n; gx++) {
      if (rng() < 0.12) continue;
      const hx = cell * (0.28 + rng() * 0.12), hz = cell * (0.28 + rng() * 0.12), h = 110 + rng() * 200;
      const x = 100 + (gx + 0.5) * cell + (rng() - 0.5) * 30, z = 100 + (gz + 0.5) * cell + (rng() - 0.5) * 30;
      const roof = rng(), alongX = rng() < 0.5;
      blds.push({ x, z, hx, hz, h, roof: roof < 0.35 ? 'flat' : roof < 0.85 ? 'gable' : 'dome', alongX, chim: rng() < 0.6 ? [x + (rng() - 0.5) * hx, z + (rng() - 0.5) * hz] : null, m: Math.max(hx, hz) + 30 });
    }
    const bridges = [];
    for (let k = 0; k < 6 && blds.length > 1; k++) {
      const a = blds[Math.floor(rng() * blds.length)];
      let best = null, bd = 1e9;
      for (const b of blds) { if (b === a) continue; const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < bd) { bd = d; best = b; } }
      if (best && bd < cell * 1.5) bridges.push({ a, b: best, y: Math.min(a.h, best.h) + 4 });
    }
    const field = (x, y, z, col) => {
      let g = -60;
      for (const b of col.b) {
        g = Math.max(g, rbox(x, y, z, b.x, b.h / 2, b.z, b.hx, b.h / 2, b.hz, 4));
        if (b.roof === 'gable') {
          const across = b.alongX ? Math.abs(z - b.z) : Math.abs(x - b.x), half = b.alongX ? b.hz : b.hx, len = b.alongX ? b.hx : b.hz;
          const along = b.alongX ? Math.abs(x - b.x) : Math.abs(z - b.z);
          g = Math.max(g, Math.min(b.h + half * 0.6 - across * 0.6 - y, half + 6 - across, len - along, y - b.h + 2));
        } else if (b.roof === 'dome') g = Math.max(g, ellipsoid(x, y, z, b.x, b.h, b.z, b.hx * 0.7, b.hx * 0.45, b.hz * 0.7));
        if (b.chim) g = Math.max(g, rbox(x, y, z, b.chim[0], b.h + 50, b.chim[1], 14, 50, 14, 2));
      }
      for (const br of col.r) {
        if (Math.abs(y - br.y) > 20) continue;
        g = Math.max(g, capsule(x, y, z, [br.a.x, br.y, br.a.z], [br.b.x, br.y, br.b.z], 9));
      }
      return g + N(x * 0.04, z * 0.04) * 0.3;
    };
    const segD = (x, z, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, t = CT.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(x - a.x - dx * t, z - a.z - dz * t); };
    field.column = (x, z) => ({ b: blds.filter((b) => near(x, z, b.x, b.z, b.m)), r: bridges.filter((br) => segD(x, z, br.a, br.b) < 20) });
    // Expose only the original facade planes to the renderer. The field,
    // collisions and RNG sequence stay identical on host and guests.
    const facades=new Float32Array(25*4),cornices=new Float32Array(25);
    for(const b of blds){
      const i=Math.floor((b.x-100)/cell)+5*Math.floor((b.z-100)/cell);
      facades.set([b.x,b.z,b.hx,b.hz],4*i);cornices[i]=b.h;
    }
    return { theme: 'rooftops', width: W, depth: D, height: H, waterLevel: water, field,facades,cornices };
  }

  function harbor(rng, seed) {
    const W = 1700, D = 1500, H = 520, water = 60, N = makeNoise(seed), isl = [];
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * Math.PI * 2 + rng() * 0.6, r0 = k === 0 ? 0 : 430 + rng() * 80;
      isl.push({ x: W / 2 + Math.cos(a) * r0 * (k ? 1 : 0), z: D / 2 + Math.sin(a) * r0 * 0.85 * (k ? 1 : 0), h: 120 + rng() * 120, r: 170 + rng() * 70 });
    }
    const piers = [];
    for (let k = 1; k < isl.length; k++) piers.push({ a: isl[0], b: isl[k], y: water + 40 + rng() * 25 });
    const arch = isl[1 + Math.floor(rng() * 4)];
    const height = (x, z) => {
      let h = 0;
      for (const i of isl) { const d = Math.hypot(x - i.x, z - i.z) / i.r; if (d < 1.6) h = Math.max(h, i.h * Math.exp(-d * d * 1.6)); }
      return h + N.fbm(x * 0.01, z * 0.01, 3) * 22 + 15;
    };
    const field = (x, y, z, h) => {
      let g = (h - y) * 0.8;
      for (const p of piers) {
        if (Math.abs(y - p.y) < 30) {
          const dx = p.b.x - p.a.x, dz = p.b.z - p.a.z, L = Math.hypot(dx, dz), t = CT.clamp(((x - p.a.x) * dx + (z - p.a.z) * dz) / (L * L), 0, 1);
          const px = p.a.x + dx * t, pz = p.a.z + dz * t, side = Math.hypot(x - px, z - pz);
          g = Math.max(g, Math.min(26 - side, 7 - Math.abs(y - p.y)));
        }
      }
      if (near(x, z, arch.x, arch.z, 200)) g = Math.min(g, -capsule(x, y, z, [arch.x - 200, water + 55, arch.z], [arch.x + 200, water + 55, arch.z], 40));
      return g;
    };
    field.column = height;
    return { theme: 'harbor', width: W, depth: D, height: H, waterLevel: water, field };
  }

  // Column-filtered solid layers. Every playable deck, cushion, dune and
  // ramp is voxel terrain, so craters and tunnels work across seams.
// Compiled into levels.js by Sync-Core. The six colours start with the surface swatches,
// then come sky, horizon, distance fog, water, key, upper bounce and lower bounce.
// All load-bearing shapes go through stage's destructible field. The distant models
// are deliberately outside the arena. Never use visual detail to decide footing.
const region = CT.region = {
  hirnsdorf: {
    name:'Hirnsdorf', theme:'backyard', blurb:'Schweinehof mit Futtergasse, Trögen und zwei Heuböden.',
    colors:'87713f c39054 e4b755 a24631 79a34f 60392e 559cd6 fddf95 e5be86 699b84 ffe2a6 a2c1dc d38255',
    haze:[1010,3920], sun:[-.51,.55,-.67],
    build({deck,oval,ramp,prop}){
      // A low cart track between two farrowing sheds. Ramps reach the hay lofts
      // from either end. The middle of each loft is open underneath.
      deck(800,800,159,683,119,1,0,85);
      for(const s of [-1,1]){
        const x=800+424*s;
        deck(x,800,219,590,158,4,0,92);
        deck(x,800,190,340,160,1,0,30);
        deck(x,800,161,96,243,5,215,8);
        for(const t of [-1,1]){
          const z=800+t*412;
          deck(x,800+t*90,160,13,215,3,121,6);
          ramp(x,800+t*308,160,x,800+t*86,243,68,1);
          // Crossings at each end of the pigsty and a short ford in the middle.
          ramp(x-110*s,z,158,800+94*s,z,119,81,1);
          oval(800+85*s,800+538*t,130,114,124,4);
          deck(x+68*s,z+58*t,80,74,201,2,130,12);
          deck(x+93*s,z+72*t,54,46,239,2,181,9);
          // Low trough with two raised lips. Open ends allow a cat to run through it.
          deck(800+s*87,800+224*t,41,98,132,5,90,9);
          for(const k of [-1,1])deck(800+s*87+36*k,800+224*t,9,97,146,1,109,6);
        }
        ramp(800+233*s,800,157,800+107*s,800,119,65,1);
      }
      for(const s of [-1,1]){
        prop('food',800+424*s,800,27,51);
        for(const t of [-1,1]){
          prop('barrel',800+329*s,800+t*501,24,46);
          prop('food',800+542*s,800+t*247,30,54);
          prop('barrel',800+95*s,800+t*502,23,44);
        }
      }
    }
  },
  graz: {
    name:'Graz', theme:'rooftops', blurb:'Vom Schlossberg über die Murinsel in die roten Dächer der Altstadt.',
    colors:'d2a375 ac4c36 58896d b3cec6 3a757c 804336 456899 ffac72 c69a8c 337981 ffc699 aeb0db d08464',
    haze:[935,3920], sun:[.66,.44,-.58],
    build({deck,oval,ramp,prop}){
      // Two banks at different elevations. The island is the low, exposed shortcut.
      oval(791,800,119,229,125,4);
      oval(791,800,93,207,137,3,108);
      oval(791,800,59,116,146,4,115);
      for(const s of [-1,1]){
        const x=800+s*441;
        deck(x,800,186,618,154,0,0,48);
        deck(x-158*s,800,48,610,159,3,128,24);
        for(const t of [-1,1]){
          const z=800+t*436;
          deck(x+56*s,z,175,145,192,1,130,24);
          deck(x+56*s,z,170,43,207,5,174,16);
          ramp(x-146*s,z,159,x-52*s,z,207,53,1);
          ramp(x+56*s,z-t*177,154,x+56*s,z-t*63,192,55,0);
          // The two bridges shear differently when hit because their centres rise.
          ramp(x-s*183,z,159,800,z,188,51,3);
          oval(x-s*168,z,67,68,163,0);
        }
      }
      for(const t of [-1,1]){
        ramp(608,800+t*98,158,761,800+t*112,137,44,4);
        ramp(845,800+t*97,137,1040,800+t*86,159,44,4);
      }
      // Schlossberg terraces on the west, a low blue oval roof on the other bank.
      oval(295,800,190,245,190,2);
      oval(282,800,148,185,225,2);
      oval(266,800,92,116,264,0);
      oval(1288,800,176,160,182,4);
      oval(1288,800,135,125,208,3);
      for(const t of [-1,1]){
        ramp(433,800+t*263,154,352,800+t*165,190,43,2);
        ramp(352,800+t*165,190,279,800+t*94,235,43,2);
        ramp(278,800+t*99,235,264,800,264,37,0);
        ramp(1143,800+t*187,154,1250,800+t*64,208,52,4);
        prop('vase',380,800+t*56,21,54);
        prop('barrel',1239,800+t*67,22,44);
        prop('bottle',790,800+t*147,17,50);
        for(const s of [-1,1]){
          prop('barrel',800+s*522,800+t*512,25,48);
          prop('vase',800+s*275,800+t*337,19,53);
        }
      }
    }
  },
  schloss: {
    name:'Schloss', theme:'harbor', blurb:'Vier Bastionen, ein Wassergraben und ein umkämpfter Innenhof.',
    colors:'928789 e3bc8c 305c65 a53a4c c1924c 668c5c 443d78 ea9184 a87f94 376773 ffc594 8796cb b4644e',
    haze:[1070,4310], sun:[-.45,.47,.76],
    build({deck,oval,ramp,prop}){
      deck(800,800,296,296,139,1,0,89);
      oval(800,800,155,155,148,4);
      oval(800,800,123,123,155,2);
      oval(800,800,83,83,161,1);
      for(const s of [-1,1])for(const t of [-1,1]){
        const x=800+s*474,z=800+t*474;
        oval(x,z,173,173,204,0);
        oval(x,z,184,184,219,1,184);
        oval(x,z,134,134,222,2,207);
        for(let i=0;i<12;i++){
          if(i%3===0)continue;
          const a=i*Math.PI/6;
          deck(x+149*Math.cos(a),z+149*Math.sin(a),20,20,255,1,202,5);
        }
        oval(800+s*218,800+t*218,75,75,151,5);
        // Diagonal drawbridge to each tower.
        ramp(800+s*224,800+t*224,153,800+s*390,800+t*390,221,41,4);
      }
      for(const s of [-1,1])for(const side of [0,1]){
        const xy=(u,r)=>side?[800+u,800+s*r]:[800+s*r,800+u];
        const wall=(u,r,w,d,...a)=>deck(...xy(u,r),side?w:d,side?d:w,...a);
        wall(0,489,358,74,185,0);
        wall(0,489,352,81,197,1,162);
        wall(0,513,81,80,211,4,166);
        for(const t of [-1,1]){
          ramp(...xy(274*t,474),197,...xy(376*t,474),222,52,1);
          wall(t*165,549,78,17,221,0,177,6);
          wall(t*173,263,51,24,182,3,118,9);
        }
        // A lower approach can be blown away independently of the parapet.
        ramp(...xy(0,215),139,...xy(0,417),197,48,4);
        prop('barrel',...xy(189,472),25,48);
        prop('vase',...xy(-168,168),25,59);
        prop('barrel',...xy(-359,514),22,42);
      }
    }
  },
  weedshop: {
    name:'Weed Shop', theme:'kitchen', blurb:'Zwischen Neonregalen und Pflanzkübeln zur Kasse auf dem Tresen.',
    colors:'3e3852 b17149 d3a880 14746a 709341 d34f80 242142 854390 674874 2a696d ffc6a8 7ec4c2 c45b91',
    haze:[810,3010], sun:[.45,.76,-.45],
    build({deck,oval,ramp,prop}){
      // A shop counter with a break in the middle, surrounded by four planting benches.
      for(const s of [-1,1]){
        deck(800,800+499*s,606,106,132,0,0,42);
        deck(800+547*s,800,77,492,131,0);
        deck(800,800+s*229,143,169,193,1);
        deck(800,800+s*229,157,176,205,2,169);
        deck(800,800+s*258,101,68,216,3,191);
        ramp(800,800+s*511,132,800,800+s*356,205,73,3);
        ramp(800+547*s,800,131,800+379*s,800,166,68,1);
        ramp(800+379*s,800,166,800+135*s,800,105,66,2);
        for(const t of [-1,1]){
          const x=800+s*359,z=800+t*223;
          deck(x,z,123,146,173,3,0,32);
          deck(x,z,110,135,187,4,152,34);
          deck(x+78*s,z,37,110,201,1,163);
          ramp(x,800+t*414,132,x,800+t*327,187,51,1);
          ramp(x,800+t*92,187,x,800,166,55,1);
          ramp(x-s*54,z,187,800+s*115,z,206,47,2);
          deck(800+537*s,800+t*332,57,79,181,5,73);
        }
      }
      oval(800,800,147,115,106,5);
      oval(800,800,100,103,114,3);
      for(const s of [-1,1]){
        prop('bottle',800+96*s,800+144*s,18,74);
        for(const t of [-1,1]){
          prop('vase',800+s*419,800+t*238,30,84);
          prop('vase',800+s*300,800+t*149,25,72);
          prop('bottle',800+s*218,800+t*492,20,69);
          prop('barrel',800+s*545,800+t*109,22,43);
        }
      }
    }
  },
  casa: {
    name:'Casa', theme:'backyard', blurb:'Vom Holzbalkon durch die Garagenbögen in den Obstgarten.',
    colors:'ffe3a1 c96943 ccb99f 909698 87ae55 3b713c 58a7df ffe5aa c1d7bc 4c9a98 ffe3ad b7d9ed ce9968',
    haze:[1400,4500],sun:[.44,.74,.5],
    build:tools=>houseLot(tools,'casa')
  },
  hdorf: {
    name:'Hdorf', theme:'backyard', blurb:'Durch die Einfahrt zum Traktor, über das Solardach zurück.',
    colors:'ffe9b5 ca6341 d7c4a6 747b80 88a64f 467240 539bd2 ffd593 eac592 4c8982 ffd395 b8cfe9 d87d4b',
    haze:[1240,4250],sun:[-.61,.59,.53],
    build:tools=>houseLot(tools,'hdorf')
  }
};

// The facades in Courtyards.js use these same roof profiles. The body of each
// building is solid. Outside arcades, eaves and balconies have open air below.
function houseLot({deck,oval,prop,layer,machine=()=>{}},id){
  const casa=id==='casa',ground=158;
  const block=(x,X,z,Z,y,t,b=0,r=3)=>deck((X+x)/2,(Z+z)/2,(X-x)/2,(Z-z)/2,y,t,b,r);
  const roofs=[];
  // A clipped gable has a short slope across the two ends of the ridge.
  function roof(x,X,z,Z,base,pitch,hip=0,cross=false,tone=1){
    const c=cross?(z+Z)/2:(x+X)/2,w=cross?(Z-z)/2:(X-x)/2;
    const top=(u,v)=>base+pitch*(w-Math.max(Math.abs((cross?v:u)-c),
      hip-(cross?u-x:v-z),hip-(cross?X-u:Z-v)));
    const shape=(x,X,z,Z,lo,hi,t)=>layer((X+x)/2,(Z+z)/2,(X-x)/2,(Z-z)/2,lo,hi,t,
      (u,v)=>Math.min(u-x,X-u,v-z,Z-v));
    shape(x+14,X-14,z+14,Z-14,base-23,(u,v)=>top(u,v)-10,0);
    shape(x,X,z,Z,(u,v)=>top(u,v)-16,top,tone);
    roofs.push({x,X,z,Z,base,pitch,hip,cross,top,tone});
  }
  function hedge(x,X,z,Z,h=59){block(x,X,z,Z,ground+h,5,ground-14,14);}
  if(casa){
    // Curved front lawn, paved apron and the narrow approach along the fence.
    block(98,1478,184,1270,ground,4,0,85);
    block(1136,1456,1160,1510,ground,3,0,55);
    block(766,1326,412,944,159,2,94,56);
    block(510,854,779,994,160,2,100,26);
    block(342,524,885,981,160,2,100,20);
    block(922,1380,839,1052,159,3,100,61);
    block(1142,1447,917,1462,159,3,96,46);
    oval(1100,1016,200,94,159,3,98);
    block(352,736,456,864,340,0);
    block(352,528,840,920,340,0);
    block(528,736,864,928,266,2,248);
    block(708,728,902,922,255,1,152);
    block(726,816,584,736,297,0);
    roof(336,752,440,936,336,.70,65);
    roof(696,832,568,752,295,.46,22,true);
    // Outer wing of the garage has a wide, sheltered walk, open from two sides.
    block(944,1296,464,672,263,0);
    block(1056,1296,664,888,263,0);
    for(const z of [680,774,876])block(944,964,z-10,z+10,257,0,141);
    roof(928,1312,448,904,263,.54);
    block(1450,1476,296,1250,224,3,135);
    block(1428,1452,1228,1466,220,3,135);
    for(const [x,X,z,Z,h] of [[121,167,356,649,80],[130,174,830,1092,66],[253,450,1192,1238,67],
       [630,780,1192,1238,59],[488,534,960,1044,48],[256,465,239,279,53],[720,959,228,275,68],
       [1196,1360,234,273,61],[917,963,1112,1191,41],[1350,1390,559,734,60]])hedge(x,X,z,Z,h);
    // Street light, planter tubs and orchard.
    oval(840,1088,6,6,269,3,142);
    for(const [x,z] of [[257,470],[238,761],[332,1083],[590,336],[1090,351],[1350,1117]]){
      oval(x,z,12,12,249,2,145);
      oval(x,z,46,46,281,5,225);
      oval(x,z,33,33,301,5,258);
    }
    for(const [x,z] of [[622,967],[824,517],[436,383],[1179,1171],[1378,862],[191,1150],[892,352],[728,1126]])
      prop('vase',x,z,21,44);
  }else{
    block(86,1514,84,1506,ground,4,0,68);
    block(155,1327,1283,1434,159,2,114,19);
    block(113,1485,1400,1495,158.7,3,96,23);
    block(1150,1393,202,1359,159,2,104,57);
    block(318,1370,183,808,161,2,115,43);
    block(556,979,675,1245,160,2,97,35);
    // Pair of street gables, central garden and the gate with a tiled cap.
    block(245,617,741,1283,346,0);
    roof(229,633,725,1299,346,.69,63);
    block(924,1244,793,1283,304,0);
    roof(908,1260,777,1299,304,.7,56);
    block(615,925,1254,1282,215,0,126);
    block(711,831,1248,1285,269,0,129);
    roof(601,711,1236,1298,216,.45,0,true);
    roof(831,940,1236,1298,216,.45,0,true);
    roof(701,841,1228,1302,269,.46,0,true);
    // Gallery with a clear passage under each bay to both side alleys.
    block(404,1244,622,822,308,0,272);
    block(616,701,709,803,311,0,119);
    block(845,924,709,803,311,0,119);
    block(479,575,622,714,303,0,110);
    block(943,1244,622,807,303,0,110);
    roof(388,1280,606,838,308,.76,0,true);
    block(616,690,816,1206,253,0,233);
    for(const z of [839,960,1082,1191])block(663,683,z-11,z+11,245,0,141);
    // Pull the rear buildings up to the boundary. The side drive opens onto
    // a wide paved yard with a continuous route back through the cross barn.
    block(154,366,167,561,240,0);
    roof(138,382,151,577,240,.29,0,false,3);
    block(403,1055,121,232,248,0);
    roof(387,1071,105,248,248,.42,0,true,3);
    block(1090,1312,119,233,238,0);
    roof(1074,1328,103,249,238,.48);
    block(1357,1480,282,835,245,0);
    roof(1341,1496,266,851,245,.47);
    // Keep silhouettes and simulation together. Wheels use round side profiles,
    // the cab, hopper, and toolbar each have their own destructible cores.
    function vehicle(type,x,z){
      const tyre=(a,d,r,w)=>{
        const h=(u,v)=>Math.sqrt(Math.max(0,(r-2)**2-(v-d)**2));
        layer(a,d,w,r,(u,v)=>161+r-h(u,v),(u,v)=>161+r+h(u,v),3,
          (u,v)=>Math.min(w-1.6-Math.abs(u-a),r-2-Math.abs(v-d)));
      };
      if(type==='tractor'){
        for(const s of [-1,1]){
          tyre(x+s*37,z-32,34,11);
          tyre(x+s*33,z+43,23,9);
        }
        block(x-25,x+25,z-64,z+72,197,3,177);
        block(x-21,x+21,z+5,z+67,225,1,190);
        block(x-29,x+29,z-59,z+5,226,1,185);
        block(x-26,x+26,z-55,z+2,269,3,223);
        block(x-32,x+32,z-61,z+8,279,1,266);
      }else if(type==='wagon'){
        for(const s of [-1,1])for(const a of [-51,51])tyre(x+a,z+s*38,21,9);
        block(x-87,x+87,z-46,z+46,239,4,199);
        block(x-77,x+77,z-30,z+30,204,3,181);
      }else{
        block(x-95,x+95,z-28,z+28,186,3,162);
        block(x-22,x+22,z-13,z+13,211,1,172);
      }
      machine(type,x,z);
    }
    vehicle('tractor',1200,344);
    vehicle('wagon',586,369);
    vehicle('harrow',894,300);
    for(const [x,z] of [[443,487],[443,551],[509,551],[969,499]]){
      block(x-31,x+31,z-30,z+30,212,2,149,7);
      machine('straw',x,z);
    }
    // Clipped evergreen on the street and a low picket wall along the drive.
    block(1394,1490,1260,1281,195,2,146);
    block(1394,1416,930,1263,192,2,145);
    for(const [x,X,z,Z,h] of [[119,163,840,1120,47],[784,903,984,1032,43],
      [1431,1477,939,1125,47],[195,253,1312,1345,35]])hedge(x,X,z,Z,h);
    oval(1085,1330,31,31,252,5,138);
    oval(1085,1330,21,21,274,5,220);
    oval(610,1350,6,6,383,3,138);
    block(314,343,924,952,488,0,350);
    for(const [x,z] of [[172,652],[200,788],[389,286],[755,478],[962,408],[1298,868],[1447,1190],[746,1194],[373,685],[1360,207]])
      prop('barrel',x,z,20,45);
  }
  return roofs;
}
  const stations = [
    ['lounge', 'Kissenkönigreich', 'Spring von der Sofaburg über Bücher zum Couchtisch.', 'kitchen'],
    ['market', 'Mitternachtsmarkt', 'Vorbei an den Kassen, mitten durch die Leckerlistapel.', 'kitchen'],
    ['bath', 'Schaumschlacht', 'Überquere die Wanne auf Seifeninseln, bevor das Wasser steigt.', 'kitchen'],
    ['aquarium', 'Rettung am Riff', 'Überquere den Korallenbogen und zerschlage das Glas.', 'harbor'],
    ['winter', 'Stille Nachtschicht', 'Über die Geschenke unter dem wackligen Christbaum.', 'rooftops'],
    ['orbit', 'Außenposten im All', 'Wenig Schwerkraft, große Sonnensegel und ein Ring aus Raumkapseln.', 'rooftops'],
    ['pirates', 'Pfotenbucht', 'Plündere die Schatzinsel. Von beiden Schiffen fährt eine Fähre.', 'harbor'],
    ['tavern', 'Hafenkneipe', 'Über die Barhocker auf den Tresen! Die Krügerl explodieren und die Stege gehen zuerst baden.', 'harbor'],
    ['abbey', 'Katzendrale', 'Über vier zerbrechliche Bögen zum Rosettenplatz. Die unteren Kreuzgänge versinken zuerst.', 'harbor'],
  ];
  for(const [id,d] of Object.entries(region))stations.push([id,d.name,d.blurb,d.theme]);
  for (const [id,name,blurb] of stations) LEVELS.push({id,name,blurb});

  function stage(id,theme,rng,seed) {
    const props=[], bins=Array.from({length:256},()=>[]);
    const width=1600, depth=1600, height=560, waterLevel=48;
    const bin=(x,z)=>CT.clamp(Math.floor(x/100),0,15)+16*CT.clamp(Math.floor(z/100),0,15);
    function layer(x,z,w,d,bottom,top,tone,edge) {
      const part={bottom,top,tone,edge};
      for(let j=Math.floor((z-d-24)/100); j<=(z+d+24)/100; j++) {
        for(let i=Math.floor((x-w-24)/100); i<=(x+w+24)/100; i++) {
          if(i>=0&&i<16&&j>=0&&j<16) bins[i+j*16].push(part);
        }
      }
    }
    function deck(x,z,w,d,top,tone,bottom=0,round=14) {
      layer(x,z,w,d,bottom,top,tone,(X,Z)=>{
        const u=Math.abs(X-x)-w+round, v=Math.abs(Z-z)-d+round;
        return round-(u>0&&v>0?Math.sqrt(u*u+v*v):Math.max(u,v));
      });
    }
    function oval(x,z,w,d,top,tone,bottom=0) {
      layer(x,z,w,d,bottom,top,tone,(X,Z)=>(1-Math.sqrt(((X-x)/w)**2+((Z-z)/d)**2))*Math.min(w,d));
    }
    function ramp(x,z,y,X,Z,Y,r,tone) {
      const dx=X-x,dz=Z-z, length2=dx*dx+dz*dz;
      const t=(u,v)=>CT.clamp(((u-x)*dx+(v-z)*dz)/length2,0,1);
      const h=(u,v)=>y+(Y-y)*t(u,v);
      layer((x+X)/2,(z+Z)/2,Math.abs(dx)/2+r,Math.abs(dz)/2+r,
        (u,v)=>h(u,v)-24,h,tone,(u,v)=>{
          const f=t(u,v);return r-Math.hypot(u-x-f*dx,v-z-f*dz);
        });
    }
    // Props sit at the highest solid surface at their anchor. The same
    // coordinates drive rendering, chain reactions and spawn exclusions.
    function prop(kind,x,z,r,h) {
      const col=column(x,z).filter(p=>p.edge>0);
      if(!col.length) throw Error('Unsupported prop on '+id);
      props.push({x,y:Math.max(...col.map(p=>p.top)),z,r,h,kind});
    }
    function column(x,z) {
      const a=[];
      for(const b of bins[bin(x,z)]) {
        const edge=b.edge(x,z);
        if(edge < -22) continue;
        const top=typeof b.top==='function'?b.top(x,z):b.top;
        const bottom=typeof b.bottom==='function'?b.bottom(x,z):b.bottom;
        a.push({edge,top,bottom,tone:b.tone});
      }
      return a;
    }
    function field(x,y,z,col=column(x,z)) {
      let d=-100;
      for(let i=0;i<col.length;i++){
        const e=col[i];
        d=Math.max(d,Math.min(e.edge,e.top-y,y-e.bottom));
      }
      return d;
    }
    field.column=column;
    function material(x,y,z) {
      let tone=0, best=-20;
      for(const p of bins[bin(x,z)]) {
        const edge=p.edge(x,z);
        if(edge<best) continue;
        const h=typeof p.top==='function'?p.top(x,z):p.top;
        const b=typeof p.bottom==='function'?p.bottom(x,z):p.bottom;
        const score=Math.min(edge,h-y,y-b);
        if(score>=best){tone=p.tone;best=score;}
      }
      return tone;
    }
    if(Object.hasOwn(region,id))region[id].build({deck,oval,ramp,prop,layer});
    // Palette indices belong to the individual stages in scenery.js.
    if(id==='lounge'){
      // Two opposing sectionals with breakable seat seams and thick arms.
      for(const side of [-1,1]){
        const x=800+side*472;
        deck(x,800,208,484,114,0,0,67);
        for(let i=-1;i<=1;i++) deck(x-side*32,800+i*246,162,119,166,i===0?2:1,96,44);
        deck(x+side*142,800,61,456,274,0,98,46);
        for(const z of [390,1210]) deck(x, z,181,64,222,2,94,50);
        deck(x-side*138,800+side*278,76,93,207,4,150,44);
        for(let i=0;i<3;i++) deck(x-side*(246+i*63),800-side*260,57,79,158+i*20,3+i,0);
        prop('ball',x,660+side*115,23,46);
        prop('shelf',x-side*54,1062,42,124);
      }
      deck(800,800,184,352,201,3,155,60);
      for(const a of [-1,1]) for(const b of [-1,1]) deck(800+a*122,800+b*273,30,30,164,5);
      deck(800,270,265,87,172,3);
      deck(800,1330,258,84,150,5);
      for(let i=0;i<4;i++) deck(630+i*55,263,24,80,224+rng()*75,i+1,158);
      ramp(800,480,200,800,302,170,39,4);
      ramp(800,1122,200,800,1310,148,42,4);
      prop('vase',822,990,24,76); prop('food',874,962,19,32); prop('shelf',964,258,41,131);
      prop('food',812,1307,24,39);
    }
    if(id==='market'){
      // Checkout belts at opposite ends; alternating gaps cut the aisles.
      for(const z of [216,1384]){
        deck(800,z,636,110,156,0,0,30);
        for(const x of [342,808,1258]){
          deck(x,z,96,72,177,1,147);
          deck(x-83,z,36,48,244,2,150);
          prop('food',x+33,z,21,36);
        }
      }
      for(let i=0;i<4;i++){
        const x=244+i*370, split=635+(i%2)*320;
        for(const [a,b] of [[314,split-64],[split+64,1286]]){
          const z=(a+b)/2;
          deck(x,z,116,(b-a)/2,114,3);
          deck(x,z,60,(b-a)/2,180+(i%2)*32,4);
          const end=z>800?b-68:a+68;
          prop('shelf',x,end,39,104);
          prop('food',x,end+(z>800?-60:60),19,40);
        }
        for(const z of [493,1096]){
          deck(x+(i%2?70:-70),z,31,53,154,5,85);
        }
      }
      deck(800,800,186,133,203,2,146,28);
      for(const z of [619,981]){
        deck(800,z,222,43,173,0,126);
        ramp(300,z,191,609,z,174,38,5);
        ramp(992,z,174,1300,z,200,38,5);
      }
      prop('ball',820,731,22,44);
    }
    if(id==='bath'){
      // Porcelain rim with a tiled shelf beneath the taps.
      for(const a of [-1,1]){
        deck(800+a*558,800,104,550,162,0,0,66);
        deck(800,800+a*550,565,94,162,0,0,57);
        deck(800+a*530,480,81,106,210,1,145,35);
        oval(800+a*541,482,46,46,284,3,206);
        prop('duck',800+a*541,1048,31,59);
        prop('vase',800+a*244,800+a*548,24,82);
      }
      deck(800,800,156,117,127,2,58,66);
      for(const a of [-1,1]){
        deck(800+a*321,842,83,151,108,3,20,66);
        deck(800+a*238,800+a*292,123,73,125,4,32,55);
        oval(800-a*97,800+a*307,117,111,135,5);
        prop('duck',800-a*97,800+a*296,37,62);
      }
      prop('ball',800,809-64,27,54); prop('food',845,751,16,24);
    }
    if(id==='aquarium'){
      const noise=makeNoise(seed);
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4, x=800+490*Math.cos(a), z=800+490*Math.sin(a);
        const h=130+22*(i%3);
        oval(x,z,200,212,h,0);
        oval(x,z,168,158,(u,v)=>h+22+noise(u*.017,v*.017)*13,1);
        for(let j=-1;j<2;j++) {
          const X=x+124*Math.cos(a+j*.53), Z=z+124*Math.sin(a+j*.53);
          oval(X,Z,31,32,h+41+rng()*84,2+(i+j+3)%3,100);
        }
        prop(i%2?'glass':'ball',x,z,i%2?37:22,i%2?108:44);
        if(i%2) prop('food',x+48,z+23,19,30);
      }
      oval(800,800,202,203,131,0);
      for(const a of [-1,1]){
        oval(800+a*126,800,43,85,227,2);
        ramp(800+a*125,800,226,800+a*408,800,197,47,5);
        ramp(800,800+a*141,129,800,800+a*385,164,50,5);
      }
      deck(800,800,159,83,248,3,207,31);
    }
    if(id==='winter'){
      // A low snowbank around the railway and two staircases of parcels.
      const noise=makeNoise(seed);
      oval(800,800,651,610,(x,z)=>114+22*noise(x*.006,z*.006),0);
      for(const a of [-1,1]) for(const b of [-1,1]){
        const x=800+a*365,z=800+b*331;
        for(let i=0;i<3;i++){
          const X=x-i*a*93,Z=z+i*b*47,h=166+i*54;
          deck(X,Z,88,102,h,a*b>0?1:2,75);
          deck(X,Z,96,110,h+18,a*b>0?2:1,h-6);
          deck(X,Z,17,110,h+25,3,h+12);
        }
        prop('ball',x+a*37,z,24,48);
        prop('tree',800+a*508,800+b*144,41,134);
      }
      oval(800,800,171,166,141,4);
      prop('tree',800,716,62,282);
      prop('ball',855,759,19,38); prop('ball',757,766,20,40);
      for(const a of [-1,1]){
        deck(800+a*288,800,72,97,145,5);
        prop('food',800+a*288,800,22,37);
      }
    }
    if(id==='orbit'){
      // A hollow central station with a ring of docking collars and
      // four segmented blue photovoltaic arrays.
      oval(800,800,170,170,217,0,131);
      oval(800,800,134,134,238,4,185);
      oval(800,800,108,108,248,1,190);
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4, x=800+488*Math.cos(a),z=800+488*Math.sin(a);
        const h=161+34*(i%2);
        oval(x,z,131,131,h,0,78);
        oval(x,z,115,115,h+17,1,152);
        oval(x,z,82,82,h+31,2,161);
        ramp(800+130*Math.cos(a),800+130*Math.sin(a),211,x,z,h+6,32,3);
        if(i%2){
          deck(x,z,199,61,h-26,3,h-64,5);
          for(const s of [-1,1]) for(let j=0;j<3;j++)
            deck(x+s*181,z+(j-1)*110,64,49,h+1,5,h-32,3);
        }
        prop(i%2?'barrel':'glass',x,z,26,i%2?54:69);
        if(!(i%2)) prop('barrel',x+47,z-20,21,52);
      }
    }
    if(id==='pirates'){
      const noise=makeNoise(seed);
      oval(800,800,232,348,(x,z)=>128+17*noise(x*.009,z*.009),0);
      oval(800,800,138,186,154,1);
      for(const s of [-1,1]){
        const x=800+s*506;
        // Twin galleons, accessible aft deck and narrow gangways.
        oval(x,800,177,484,159,2);
        oval(x,800,163,463,175,3,121);
        deck(x,800+s*288,111,81,213,3,153,49);
        deck(x,800-s*299,94,67,211,4,135,39);
        oval(x,800+s*83,16,16,395,2,152);
        deck(x,800+s*83,118,15,357,2,328);
        prop('barrel',x,800+s*246,25,48);
        prop('barrel',x+44,800+s*272,22,44);
        prop('ball',x,800-s*284,24,48);
        ramp(x,800,173,800+s*165,800,134,32,2);
        deck(800,800+s*322,128,63,131,3);
        oval(800,800+s*519,175,133,156,0);
        prop('barrel',800+s*90,800+s*501,26,52);
      }
      prop('food',892,866,24,31);prop('vase',861,899,19,46);
    }
    if(id==='abbey'){
      // Four axial walks surround the rose. All stone, including the vault
      // itself, is made from the same blastable field as the floor below.
      oval(800,800,189,189,194,0);
      oval(800,800,209,209,192,2,163);
      oval(800,800,206,206,209,1,187);
      oval(800,800,156,156,211,4,197);
      for(const a of [-1,1]){
        for(const b of [-1,1]){
          const x=800+a*472,z=800+b*472;
          deck(x,z,173,173,148,0,0,58);
          deck(x,z,188,188,139,2,111,59);
          deck(x,z,189,189,156,a*b>0?4:3,137,57);
          // Broken piers on the exposed seaward corners.
          const X=x+a*99,Z=z+b*99;
          oval(X,Z,65,65,186,1,119);
          oval(X,Z,47,47,241,0,153);
          oval(X,Z,51,51,257,2,226);
          oval(X,Z,44,44,281,1,251);
          // Two ramps into each raised apse.
          ramp(x-a*109,z,156,800+a*161,z,227,49,1);
          ramp(x,z-b*109,156,x,800+b*161,227,49,1);
          // The lower diagonal reaches the rose directly at low tide.
          const diag=d=>[800+a*d,800+b*d];
          ramp(...diag(357),156,...diag(253),112,41,0);
          ramp(...diag(253),112,...diag(116),209,41,0);
          oval(...diag(248),72,72,114,4,69);
          prop('vase',x+a*85,z-b*102,20,46);
          prop('vase',x-a*102,z+b*85,20,46);
          prop('barrel',x-a*55,z-b*11,25,48);
        }
        for(const across of [0,1]){
          const point=(u,r)=>across?[800+a*r,800+u]:[800+u,800+a*r];
          const slab=(u,r,w,d,...more)=>deck(...point(u,r),across?d:w,across?w:d,...more);
          slab(0,504,169,141,216,0,0,44);
          slab(0,515,182,156,212,2,176,62);
          slab(0,515,180,156,228,1,204,62);
          oval(...point(0,544),111,111,232,3,206);
          ramp(...point(0,155),209,...point(0,413),228,89,1);
          // A real underpass, clear of the 16-cat starting areas.
          const radial=307;
          for(const u of [-115,115]){
            const p=point(u,radial);
            slab(u,radial,45,55,244,0,0,17);
            slab(u,radial,42,49,259,2,231,15);
            oval(...p,33,37,342,1,240);
            slab(u,radial,43,47,337,2,317,12);
            slab(u,radial,36,39,397,0,330,10);
            slab(u,radial,44,45,414,1,385,12);
          }
          const [X,Z]=point(0,radial);
          const U=(x,z)=>Math.abs(across?z-Z:x-X), V=(x,z)=>Math.abs(across?x-X:z-Z);
          const base=(x,z)=>316+.61*Math.sqrt(Math.max(0,96**2-U(x,z)**2));
          layer(X,Z,across?34:105,across?105:34,base,407,0,(x,z)=>Math.min(105-U(x,z),34-V(x,z)));
          slab(0,radial,112,38,419,2,394,8);
          slab(0,radial,34,41,429,1,360,9);
          // One walkable flying buttress per vault, rotated with the gate.
          const side=(across?1:-1)*a;
          ramp(...point(115*side,338),412,...point(127*side,625),228,39,4);
        }
      }
    }
    if(id==='tavern'){
      // The four tables lead to the high bar by two independent routes.
      // Central lanes stay clear for the crown and direct fire along the bar.
      deck(800,800,516,91,181,0,0,46);
      deck(800,800,538,112,192,2,168,56);
      deck(800,800,540,114,208,1,184,56);
      for(const side of [-1,1]){
        const x=800+side*448, stool=800+side*152;
        // The low, narrow service walk is the first route lost to the tide.
        deck(800,800+side*486,196,58,120,5,86,24);
        prop('stein',800+side*233,800+side*50,35,82);
        prop('bottle',800+side*315,800-side*56,19,88);
        for(const end of [-1,1]){
          const z=800+end*418, seat=800+end*274;
          oval(x,z,107,107,132,0);
          oval(x,z,201,201,136,2,99);
          oval(x,z,204,204,152,1,128);
          ramp(x,800+end*312,152,x,800+end*108,208,51,5);
          ramp(800+side*181,800+end*486,120,800+side*247,800+end*486,152,46,5);
          // Brass pedestal, rim and a padded seat, all destructible terrain.
          oval(stool,seat,50,50,161,0);
          oval(stool,seat,95,95,161,2,134);
          oval(stool,seat,94,94,176,side*end>0?3:4,150);
          ramp(stool,800+end*476,120,stool,800+end*371,176,37,5);
          ramp(stool,800+end*180,176,stool,800+end*116,208,38,5);
          prop('stein',x+side*81,z+end*34,32,75);
          prop('bottle',x-side*60,z+end*133,18,83);
          prop('barrel',x-side*105,z-end*60,25,48);
          prop('barrel',800+side*489,800+end*52,23,48);
        }
      }
    }
    return {id,theme,width,height,depth,waterLevel,field,material,props};
  }

  // Ferries shuttle between the ship ends and the outer treasure islands.
  // Use the simulation clock so that clients and replays agree on positions.
  function ferries(level,time) {
    if(level.id!=='pirates') return [];
    return [-1,1].map(s=>({
      x:800+s*295+124*Math.sin(time*.77+s), y:142, z:800+s*478, hx:57,hz:52
    }));
  }
  // Use the same footprint for support, guest motion and the visible deck.
  function ferryIndex(decks,x,y,z,pad=2) {
    return decks.findIndex(d=>Math.abs(y-d.y-9.5)<1 &&
      Math.abs(x-d.x)<=d.hx+pad && Math.abs(z-d.z)<=d.hz+pad);
  }
  // Deck covering this column at the current simulation time, or null.
  function deckAt(sim,x,z) {
    return ferries(sim.level,sim.time).find(d=>ferryIndex([d],x,d.y+9.5,z)>=0)||null;
  }
  // Highest live surface for attacks from above, or -1 over open water.
  function surfaceAt(sim,x,z) {
    return Math.max(sim.terrain.topAt(x,z),deckAt(sim,x,z)?.y??-1);
  }
  // Does a point at this foot height belong to a ferry? A map click over
  // the sea supplies the -1 of topAt(). Land or a plank above the deck stays
  // land, and a point beyond the height of a jump is not on board.
  function onFerry(sim,x,foot,z) {
    const d=deckAt(sim,x,z);
    if(!d)return false;
    return Math.abs(foot-d.y)<1 || (foot<d.y+64 && sim.terrain.topAt(x,z)<d.y);
  }
  // Same support point as contact(). A prop without ground is gone.
  function supported(sim,p) {
    return sim.terrain.solid(p.x,p.y-4,p.z);
  }
  function ride(sim,c,dt) {
    if(sim.level.id!=='pirates' || !c.alive || c.digT>0 || c.state==='swing' || c.vy>0) return;
    const decks=ferries(sim.level,sim.time);
    for(let i=0;i<decks.length;i++){
      const d=decks[i], floor=d.y+9.5, drop=floor-c.y;
      if(drop<-.7 || drop>1.5-c.vy*dt || Math.abs(c.x-d.x)>d.hx+2 || Math.abs(c.z-d.z)>d.hz+2) continue;
      const aboard=Math.abs(drop)<1 && c.vy>-24;
      const x=c.x+(aboard?d.x-ferries(sim.level,sim.time-dt)[i].x:0);
      if(sim.terrain.sphereHit(x,floor,c.z,9)||contact(sim,x,floor,c.z,9)) continue;
      // Resolve the landing at deck height, not at the overshoot of this tick.
      c.x=x; c.y=floor;
      CT.landCat(sim,c,aboard?0:-c.vy);
      c.vx=c.vy=c.vz=0; c.grounded=true;
      c.state=c.moved?'walk':'idle'; c.moved=false; c.jumpAt=undefined; c.ropeHooks=0; c.wedgeT=0;
      return;
    }
  }

  // Match the footprint of the interactive decoration rather than its
  // broad blast radius. A thin pane, in particular, is easy to miss from
  // the side. The host tracks which props have already broken.
  // Geometry is shared by the authoritative simulation, client prediction
  // and projectiles. Only tangible scenery belongs here, never the skyline.
  function prepareCover(L,T) {
    const fixtures=L.fixtures=[];
    const put=(x,z,r,h,kind)=>{
      const y=T.topAt(x,z);
      if(y>L.waterLevel+6)fixtures.push({x,y,z,r,h,kind});
    };
    if(L.id==='market'){
      for(const z of [216,1384])for(const x of [342,808,1258])put(x-83,z,31,37,'register');
    }else if(L.id==='bath'){
      for(const sign of [-1,1])put(800+sign*541,482,39,30,'tap');
    }else if(L.id==='winter'){
      for(const a of [-1,1])for(const b of [-1,1])put(800+a*179,800+b*425,39,32,'bow');
    }else if(L.id==='aquarium'){
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4,x=800+614*Math.cos(a),z=800+614*Math.sin(a);
        const y=T.topAt(x,z);
        if(y>L.waterLevel+6)for(const side of [-1,1]){
          fixtures.push({x:x+side*25,y,z:z+4,r:10,h:32,kind:'coral',anchor:[x,z]});
          fixtures.push({x:x+side*42,y:y+24,z:z+8,r:8,h:42,kind:'coral',anchor:[x,z,y]});
        }
      }
    }
  }

  function breakRadius(p) {
    if(p.kind==='stein')return 76;
    return p.kind==='shelf'||p.kind==='tree'?130:Math.max(p.r*2.7,64);
  }
  // Blast proximity uses the full height of the object, unlike the
  // following explosion, which originates ten units above its base.
  function breakDistance(p,x,y,z) {
    return Math.hypot(p.x-x,p.z-z,Math.max(0,p.y-y,y-p.y-p.h));
  }
  function contact(sim,x,y,z,pad=0,hit=null,only=null,feet=0) {
    const L=sim.level, props=L?.props, fixtures=L?.fixtures;
    const count=props?.length||0, total=only===null?count+(fixtures?.length||0):only+1;
    for(let i=only??0;i<total;i++){
      const p=i<count?props[i]:fixtures[i-count];
      const dx=x-p.x,dz=z-p.z;
      const base=p.kind==='duck'?Math.max(p.y,sim.turn?.waterLevel||0):p.y;
      const dy=y-base;
      if(dy < -pad-1 || dy>p.h+pad || Math.abs(dx)>p.r*1.35+pad || Math.abs(dz)>p.r*1.35+pad)continue;
      if(i<count && sim.broken?.includes(i))continue;
      const ax=p.anchor?.[0]??p.x,az=p.anchor?.[1]??p.z,ay=p.anchor?.[2]??p.y;
      if(!sim.terrain.solid(ax,ay-(i<count?4:5.45),az))continue;
      if(i>=count && sim.terrain.solid(ax,ay+5.55,az))continue;
      const t=CT.clamp(dy/p.h,0,1);
      const vertical=dy>p.h?dy-p.h:dy< -1?-1-dy:0;
      let nx=0,nz=0,edge;
      if(['shelf','glass','register','bow'].includes(p.kind)){
        const flat=p.kind==='register'||p.kind==='bow';
        const u=flat?0:L.width/2-p.x, v=flat?1:L.depth/2-p.z, length=Math.hypot(u,v)||1;
        const along=(dx*u+dz*v)/length,across=(dx*v-dz*u)/length;
        const half=p.r*({glass:.13,shelf:.43,bow:.46,register:.84})[p.kind]+1;
        const dh=Math.abs(across)-p.r,dv=Math.abs(along)-half;
        edge=Math.max(dh,dv);
        if(edge>pad)continue;
        if(dh>dv){nx=Math.sign(across)*v/length;nz=-Math.sign(across)*u/length;}
        else{nx=Math.sign(along)*u/length;nz=Math.sign(along)*v/length;}
      }else{
        let r=p.r*.91;
        if(p.kind==='tree')r=Math.min(p.r*1.2,p.h*(t<.17?.081:Math.max(.035,(1-t)*.34)));
        if(p.kind==='vase'&&t>.69)r=p.r*.54;
        if(p.kind==='bottle')r=p.r*(.93-.54*CT.clamp((t-.58)/.15,0,1));
        if(p.kind==='ball'){
          const by=dy-p.h*.5,dist=Math.hypot(dx,by,dz);
          if(dist>p.r+pad)continue;
          if(hit && i<count)hit.prop=p;
          return dist?[dx/dist,by/dist,dz/dist]:[0,1,0];
        }
        const d=Math.hypot(dx,dz);
        edge=d-r;
        // The stein's arched handle is on local +X. Keep the gap open
        // to small shots while giving walking cats a smooth outside edge.
        if(p.kind==='stein' && edge>0 && t>=.1 && t<=.72){
          const a=Math.atan2(800-p.x,800-p.z);
          const offset=p.r*(.78+.49*Math.sqrt(Math.max(0,1-((t-.41)/.279)**2)));
          const hx=dx-offset*Math.cos(a),hz=dz+offset*Math.sin(a),hd=Math.hypot(hx,hz);
          if(hd<=pad+.084*p.r){
            if(hit)hit.prop=p;
            return hd?[hx/hd,0,hz/hd]:[1,0,0];
          }
        }
        if(edge>pad)continue;
        nx=d?dx/d:1;nz=d?dz/d:0;
      }
      if(vertical>0 && edge>0 && vertical*vertical+edge*edge>pad*pad)continue;
      if(hit && i<count)hit.prop=p;
      // Only a walking or falling cat needs the normal of its rounded feet.
      // pad may include a ground probe margin. Use the actual radius to measure support.
      if(feet>0&&dy>=p.h&&edge>0){
        const outward=Math.min(1,edge/feet);
        return [nx*outward,Math.sqrt(1-outward*outward),nz*outward];
      }
      if(dy>=p.h)return [0,1,0];
      if(dy< -1)return [0,-1,0];
      return [nx,0,nz];
    }
    return null;
  }

  // Narrow the sight segment to each object's bounding box before asking
  // the normal collision code. Avoid marching the entire map per name tag.
  function sceneryBlocks(sim,start,dir,length) {
    const props=sim.level?.props,fixtures=sim.level?.fixtures,count=props?.length||0;
    for(let i=0;i<count+(fixtures?.length||0);i++){
      if(i<count && sim.broken?.includes(i))continue;
      const p=i<count?props[i]:fixtures[i-count];
      const base=p.kind==='duck'?Math.max(p.y,sim.turn?.waterLevel||0):p.y;
      let near=0,far=length;
      for(let j=0;j<3;j++){
        const center=j===1?base:j===0?p.x:p.z;
        const lo=center-start[j]-(j===1?1:p.r*1.35);
        const hi=center-start[j]+(j===1?p.h:p.r*1.35);
        if(Math.abs(dir[j])<1e-8){
          if(lo>0||hi<0){far=-1;break;}
        }else{
          const a=lo/dir[j],b=hi/dir[j];
          near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
          if(near>far)break;
        }
      }
      if(near>far)continue;
      const steps=Math.max(1,Math.ceil((far-near)/2));
      for(let k=0;k<=steps;k++){
        const d=near+(far-near)*k/steps;
        if(contact(sim,start[0]+dir[0]*d,start[1]+dir[1]*d,start[2]+dir[2]*d,0,null,i))return true;
      }
    }
    return false;
  }
  function propHit(sim,o){return !!contact(sim,o.x,o.y,o.z);}

  const GEN = { backyard, kitchen, rooftops, harbor };
  for(const [id,,,theme] of stations) GEN[id] = (rng,seed)=>stage(id,theme,rng,seed);
  CT.Levels = {
    breakRadius,breakDistance,sceneryBlocks,
    ferries, ferryIndex, deckAt, surfaceAt, onFerry, supported, ride, propHit, contact, prepareCover,
    list: LEVELS,
    make(id, seed) {
      seed = seed >>> 0;
      if (!Object.hasOwn(GEN,id)) id = LEVELS[seed % LEVELS.length].id;
      return GEN[id](CT.rng(seed * 7919 + 13), seed);
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* Clawtillery · Der lose Bierdeckel der Hafenkneipe.
 * A flat cardboard puck on the bar. Only the host simulates it: a paw swipe
 * flicks it along the aim, it shoves cats and crates, stops dead at cover and
 * drops through blasted bar tops or into the harbour. Guests mirror a compact
 * snapshot. It is never a collider for walking cats, never part of objs,
 * props or terrain, and never draws from a simulation RNG. */
'use strict';
(function (global) {
  const CT = global.CT;
  const {hypot, sin, cos, atan2, min, max, abs, ceil, exp, PI} = Math, TAU = 2 * PI;
  const R = 30, H = 2, STEP = 2, SPEED = 470, FRICTION = 290, STOP = 14, GRAVITY = 480;
  const CLIMB = 1.2, DROP = 4.5, WALL = 3, REACH = 18, PREVIEW = 150, MAX_T = 12;
  const REST = 0, SLIDE = 1, FALL = 2;
  // Rim probes ahead of the motion. 15 units apart, so no bottle slips through.
  const RIM = [0, .5, -.5, 1, -1, 1.45, -1.45].map(a => [cos(a), sin(a)]);
  const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
  const wrap = a => a - TAU * Math.floor(a / TAU);
  const key = s => s.terrain.version * 64 + (s.broken?.length || 0);

  // Voxels plus intact props and fixtures, exactly as cats and shells see them.
  const solid = (s, x, y, z) => s.terrain.solid(x, y, z) || !!CT.Levels.contact(s, x, y, z);
  function clear(s, x0, z0, x1, z1, y) {
    const n = ceil(hypot(x1 - x0, z1 - z0) / 3);
    for (let i = 1; i <= n; i++) if (solid(s, x0 + (x1 - x0) * i / n, y, z0 + (z1 - z0) * i / n)) return false;
    return true;
  }
  // Bisected surface in a narrow band. NaN: step too high, null: nothing below.
  function floor(s, x, y, z, up = CLIMB, down = DROP) {
    let lo = y - down, hi = y + up;
    if (solid(s, x, hi, z)) return NaN;
    if (!solid(s, x, lo, z)) return null;
    for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (solid(s, x, m, z)) lo = m; else hi = m; }
    return hi;
  }
  function blocked(s, x, y, z, dx, dz) {
    for (const [c, n] of RIM) if (solid(s, x + (dx * c - dz * n) * R, y + WALL, z + (dx * n + dz * c) * R)) return true;
    return false;
  }
  function settle(k) { k.vx = k.vy = k.vz = 0; k.m = REST; k.owner = 0; return 'rest'; }

  // One fixed-tick slide. Shared verbatim by the host and the aim preview.
  function slide(s, k, dt, live) {
    const sp = hypot(k.vx, k.vz);
    if (sp < STOP) return settle(k);
    const dx = k.vx / sp, dz = k.vz / sp, n = ceil(sp * dt / STEP);
    for (let i = 0; i < n; i++) {
      const x = k.x + k.vx * dt / n, z = k.z + k.vz * dt / n;
      const y = blocked(s, x, k.y, z, dx, dz) ? NaN : floor(s, x, k.y, z);
      if (Number.isNaN(y)) {
        if (live && sp > 60) live.emit({e: 'bounce', x: k.x + dx * R, y: k.y + WALL, z: k.z + dz * R});
        settle(k);
        return 'wall';
      }
      k.x = x; k.z = z;
      if (y === null) { k.m = FALL; k.vy = 0; return 'edge'; }
      k.y = y;
    }
    const f = max(0, sp - FRICTION * dt) / sp;
    k.vx *= f; k.vz *= f;
    return sp * f < STOP ? settle(k) : '';
  }
  function fall(s, k, dt, live) {
    k.vy -= GRAVITY * dt;
    const n = max(1, ceil(max(abs(k.vx), abs(k.vy), abs(k.vz)) * dt / STEP));
    for (let i = 0; i < n; i++) {
      let x = k.x + k.vx * dt / n, z = k.z + k.vz * dt / n;
      const y = k.y + k.vy * dt / n, sp = hypot(k.vx, k.vz);
      // Lateral contact kills the drift, never the drop.
      if (sp > 0 && (blocked(s, x, y, z, k.vx / sp, k.vz / sp) || solid(s, x, k.y, z))) {
        k.vx = k.vz = 0; x = k.x; z = k.z;
      }
      if (solid(s, x, y, z)) {
        let lo = y, hi = k.y;
        for (let j = 0; j < 7; j++) { const m = (lo + hi) / 2; if (solid(s, x, m, z)) lo = m; else hi = m; }
        if (live && k.vy < -140) live.emit({e: 'bounce', x, y: hi, z});
        k.x = x; k.z = z; k.y = hi; k.vy = 0; k.vx *= .5; k.vz *= .5;
        if (hypot(k.vx, k.vz) < STOP * 4) settle(k); else k.m = SLIDE;
        return 'land';
      }
      k.x = x; k.y = y; k.z = z;
    }
    return '';
  }

  // Each body is shoved once per flick and only from behind the motion,
  // so the swiper and anything behind cover keep still.
  function shove(s, k) {
    const sp = hypot(k.vx, k.vz), dx = sp ? k.vx / sp : 0, dz = sp ? k.vz / sp : 0, force = max(150, sp * .75);
    const contact = (x, foot, z, r) => {
      const ox = x - k.x, oz = z - k.z, d = hypot(ox, oz);
      if (d >= R + r || foot < k.y - 6 || foot > k.y + 14 || ox * dx + oz * dz < 0) return null;
      if (!clear(s, k.x, k.z, x, z, k.y + 4)) return null;
      const px = dx * .65 + (d ? ox / d : dx) * .35, pz = dz * .65 + (d ? oz / d : dz) * .35, l = hypot(px, pz) || 1;
      return [px / l, pz / l];
    };
    for (const c of s.cats) {
      if (!c.alive || !(c.hp > 0) || c.diving || c.digT > 0 || c.state === 'jet' || c.state === 'swing' || k.hit.includes(c.id)) continue;
      const u = contact(c.x, c.y - 9.3, c.z, 8);
      if (!u) continue;
      k.hit.push(c.id);
      c.vx = u[0] * force; c.vz = u[1] * force; c.vy = max(c.vy || 0, 150);
      c.grounded = false; c.state = 'air';
      if (k.owner) CT.markKnock(c, k.owner);
      s.emit({e: 'bounce', x: c.x, y: c.y - 6, z: c.z});
      k.vx *= .45; k.vz *= .45;
    }
    for (const o of s.objs) {
      if (o.dead || k.hit.includes(o.id) || !(o.kind === 'crate' ? o.landed : o.kind === 'mine' || o.kind === 'grave')) continue;
      const crate = o.kind === 'crate', u = contact(o.x, crate ? o.y : o.y - (o.kind === 'mine' ? 4 : 6), o.z, crate ? 10 : 5);
      if (!u) continue;
      k.hit.push(o.id);
      o.vx = u[0] * force * .8; o.vz = u[1] * force * .8; o.vy = 90; o.rest = false;
      k.vx *= .7; k.vz *= .7;
    }
  }
  function sink(s, k, water) {
    s.coaster = null;
    if (k.y >= water + 2) return;
    s.emit({e: 'splash', x: k.x, y: water, z: k.z, big: false});
    s.emit({e: 'msg', text: 'Der Bierdeckel ist baden gegangen.'});
  }

  // Rest on the surface at (x,z), clear of every rim contact, or nothing.
  function place(s, x, z) {
    const top = s.terrain.topAt(x, z), y = top > 0 ? floor(s, x, top - 1, z, 2, 2) : null;
    if (!(y > s.level.waterLevel + 20) || blocked(s, x, y, z, 1, 0) || blocked(s, x, y, z, -1, 0)) return s.coaster = null;
    return s.coaster = {x, y, z, vx: 0, vy: 0, vz: 0, yaw: wrap(x * .017 + z * .011), spin: 0, m: REST, owner: 0, hit: [], t: 0, seen: -1, told: false};
  }
  // Off-centre on the bar and outside the crown ring. The seed picks the end.
  function init(s) {
    s.coaster = null;
    if (s.level?.id !== 'tavern' || !s.terrain || ['training', 'race'].includes(s.cfg?.mode)) return null;
    const side = (s.cfg.seed >>> 0) & 1 ? 1 : -1;
    return place(s, 800 + side * 165, 800 - side * 20);
  }

  // The paw meets the nearest point of the card, as for a cat, with a clear
  // line just above the bar. Mirrors use the same test for the preview.
  function reach(s, cat, yaw = cat?.yaw) {
    const k = s?.coaster;
    if (!k || k.m === FALL || !cat?.alive || !(cat.hp > 0) || !Number.isFinite(yaw)) return false;
    const dy = cat.y - k.y;
    if (dy < 3 || dy > 24) return false;
    const fx = cos(yaw), fz = sin(yaw), px = cat.x + fx * 14, pz = cat.z + fz * 14;
    const ox = k.x - px, oz = k.z - pz, d = hypot(ox, oz);
    if (d > R + REACH || fx * (k.x - cat.x) + fz * (k.z - cat.z) < -R * .5) return false;
    const t = d > R ? (d - R) / d : 0;
    return clear(s, cat.x, cat.z, px + ox * t, pz + oz * t, k.y + 4);
  }
  function swipe(s, cat, a) {
    const k = s?.coaster, l = Array.isArray(a) ? hypot(a[0], a[2]) : 0;
    if (!k || !(l > 1e-6) || !reach(s, cat, atan2(a[2], a[0]))) return false;
    const dx = a[0] / l, dz = a[2] / l, side = CT.clamp((dx * (k.z - cat.z) - dz * (k.x - cat.x)) / R, -1, 1);
    Object.assign(k, {vx: dx * SPEED, vy: 0, vz: dz * SPEED, m: SLIDE, owner: cat.id, hit: [cat.id], t: 0,
      spin: (side < 0 ? -1 : 1) * (2 + 5 * abs(side))});
    s.emit({e: 'msg', text: (cat.name || 'Eine Katze') + ' schnalzt den Bierdeckel los!'});
    return true;
  }
  function tick(s, dt) {
    const k = s.coaster;
    if (!k || !(dt > 0)) return;
    dt = min(dt, .05);
    const water = s.turn?.waterLevel ?? s.level.waterLevel, L = s.level;
    if (k.m === REST) {
      if (k.y < water) return sink(s, k, water);
      if (!k.told && s.turn?.phase === 'aim') {
        const c = s.activeCat?.();
        if (c && hypot(c.x - k.x, c.z - k.z) < R + 40 && reach(s, c)) {
          k.told = true;
          s.emit({e: 'msg', coasterTip:true, text: 'Psst! Ein Pfotenhieb schnalzt den Bierdeckel über die Bar.'});
        }
      }
      if (k.seen === key(s)) return;
      k.seen = key(s);
      if (solid(s, k.x, k.y - 1, k.z)) return;
      k.m = FALL; k.vy = 0; k.t = 0;
    }
    k.t += dt;
    k.yaw = wrap(k.yaw + k.spin * dt * min(1, hypot(k.vx, k.vz) / SPEED + (k.m === FALL ? .35 : 0)));
    if (k.m === SLIDE) slide(s, k, dt, s); else fall(s, k, dt, s);
    if (k.m !== REST) shove(s, k);
    if (k.y < water - 1 || k.y < -60 || k.x < -60 || k.z < -60 || k.x > L.width + 60 || k.z > L.depth + 60) return sink(s, k, water);
    // A hard cap keeps a pathological pile-up from holding _quiet.
    if (k.m !== REST && k.t > MAX_T) { settle(k); k.seen = key(s); }
    else if (k.m === REST) k.seen = -1;
  }
  const moving = s => !!s?.coaster && s.coaster.m !== REST;

  function snapshot(s) {
    const k = s?.coaster;
    if (!k) return null;
    const o = {p: [r1(k.x), r1(k.y), r1(k.z)], a: r2(k.yaw), m: k.m};
    if (k.m) o.v = [r1(k.vx), r1(k.vy), r1(k.vz)];
    return o;
  }
  // An old host sends nothing: no phantom card on new guests.
  function restore(mirror, d) {
    const ok = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
    if (!mirror) return null;
    if (!ok(d?.p)) return mirror.coaster = null;
    const [x, y, z] = d.p, [vx, vy, vz] = ok(d.v) ? d.v : [0, 0, 0];
    return mirror.coaster = {x, y, z, vx, vy, vz, yaw: Number.isFinite(d.a) ? d.a : 0, m: [REST, SLIDE, FALL].includes(d.m) ? d.m : REST};
  }

  // Predicted centre path for the active paw, ignoring bodies. Short by design.
  function preview(s, cat) {
    if (!reach(s, cat)) return null;
    const k = s.coaster, dir = [cos(cat.yaw), sin(cat.yaw)];
    const b = {x: k.x, y: k.y, z: k.z, vx: dir[0] * SPEED, vy: 0, vz: dir[1] * SPEED, m: SLIDE, owner: 0};
    const points = [[b.x, b.y, b.z]];
    let run = 0, end = 'open';
    for (let i = 0; i < 90 && run < PREVIEW; i++) {
      const x = b.x, z = b.z, why = slide(s, b, 1 / 60, null);
      run += hypot(b.x - x, b.z - z);
      if (b.x !== x || b.z !== z) points.push([b.x, b.y, b.z]);
      if (why) { end = why; break; }
    }
    return {points, end, dir};
  }
  function hint(s, cat = s?.cats?.find(c => c.id === s.turn?.catId)) {
    const k = s?.coaster;
    if (!k || !cat || s.turn?.phase !== 'aim') return '';
    if (s.turn.weapon === 'pawSwipe') return reach(s, cat) ? 'Bierdeckel in Reichweite! Der Pfotenhieb schnalzt ihn in Blickrichtung.' : '';
    return hypot(k.x - cat.x, k.z - cat.z) < R + 45 && abs(cat.y - k.y - 9) < 14 ? 'Tipp: Mit dem Pfotenhieb schnalzt du den Bierdeckel über die Bar.' : '';
  }

  // ------------------------------------------------------------ display
  const ink = [.17, .11, .15], red = [.8, .1, .16], paper = [.95, .91, .8], gold = [1, .77, .24];
  const pink = [.96, .55, .62], white = [1, 1, 1], coral = [1, .32, .28], ice = [.5, .86, 1];
  let kit = null;
  // Austrian red-white-red rim, a harbour-pub cat with a Krügerl and paws.
  function art(G) {
    if (kit?.G === G) return kit;
    const B = G.MeshBuilder, b = new B(), top = H + .1, up = top + .12, hi = top + .24;
    const fan = (m, pts, y, col) => {
      let cx = 0, cz = 0, area = 0;
      pts.forEach(([x, z], i) => { const [X, Z] = pts[(i + 1) % pts.length]; cx += x / pts.length; cz += z / pts.length; area += x * Z - X * z; });
      const c = [cx, y, cz];
      pts.forEach(([x, z], i) => {
        const p = [x, y, z], [X, Z] = pts[(i + 1) % pts.length], q = [X, y, Z];
        if (area > 0) m.tri(c, q, p, col); else m.tri(c, p, q, col);
      });
    };
    const oval = (x, z, rx, rz, y, col, seg = 16) =>
      fan(b, Array.from({length: seg}, (_, i) => [x + rx * cos(i * TAU / seg), z + rz * sin(i * TAU / seg)]), y, col);
    const ring = (r0, r1, y, col, seg = 72) => {
      for (let i = 0; i < seg; i++) {
        const a = i * TAU / seg, e = (i + 1) * TAU / seg;
        b.quad([r0 * cos(a), y, r0 * sin(a)], [r0 * cos(e), y, r0 * sin(e)], [r1 * cos(e), y, r1 * sin(e)], [r1 * cos(a), y, r1 * sin(a)], col);
      }
    };
    const bar = (x0, z0, x1, z1, w, y, col) => {
      const l = hypot(x1 - x0, z1 - z0) || 1, nx = -(z1 - z0) / l * w / 2, nz = (x1 - x0) / l * w / 2;
      fan(b, [[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]], y, col);
    };
    const arc = (r, a, w, h, y, col) => fan(b, [[r - h, a - w], [r + h, a - w], [r + h, a + w], [r - h, a + w]]
      .map(([q, t]) => [q * cos(t), q * sin(t)]), y, col);
    // Pressed card with a scalloped edge.
    const edge = Array.from({length: 192}, (_, i) => {
      const a = i * TAU / 192, r = R * (.985 + .015 * cos(a * 32));
      return [r * cos(a), r * sin(a)];
    });
    b.extrude(edge, H, paper, {rot: [PI / 2, 0, 0], pos: [0, H / 2, 0], sideCol: [.72, .56, .38]});
    ring(.895 * R, .95 * R, top, red); ring(.855 * R, .895 * R, top, white); ring(.8 * R, .855 * R, top, red);
    // "HAFENKNEIPE" as a printed arc of glyph blocks, gold stars at the ends.
    [1, 1, .8, .8, 1, 1, 1, .8, .4, .8, .8].forEach((w, i) => arc(.69 * R, -PI * (5 / 6) + i * PI * 2 / 30, .032 * w, .045 * R, top, ink));
    for (const a of [-PI * .9, -PI * .1, PI / 2]) oval(.69 * R * cos(a), .69 * R * sin(a), .035 * R, .035 * R, top, gold, 8);
    // Paw prints below the cat.
    for (const a of [PI * .36, PI * .64]) {
      const x = .66 * R * cos(a), z = .66 * R * sin(a);
      oval(x, z + .02 * R, .07 * R, .055 * R, top, red, 12);
      for (const t of [-1, 0, 1]) oval(x + t * .06 * R, z - .06 * R + abs(t) * .025 * R, .026 * R, .03 * R, top, red, 8);
    }
    // The pub cat.
    oval(0, .04 * R, .37 * R, .31 * R, top, ink, 24);
    for (const s of [-1, 1]) {
      fan(b, [[s * .35 * R, -.04 * R], [s * .31 * R, -.47 * R], [s * .07 * R, -.24 * R]], top, ink);
      fan(b, [[s * .3 * R, -.12 * R], [s * .285 * R, -.38 * R], [s * .14 * R, -.24 * R]], up, pink);
      oval(s * .14 * R, -.01 * R, .075 * R, .05 * R, up, gold, 14);
      oval(s * .14 * R, -.01 * R, .017 * R, .042 * R, hi, ink, 10);
      oval(s * .16 * R, -.035 * R, .012 * R, .012 * R, hi + .12, white, 6);
      bar(0, .13 * R, s * .055 * R, .17 * R, .014 * R, up, paper);
      for (const j of [-1, 0, 1]) bar(s * .33 * R, (.08 + .03 * j) * R, s * .56 * R, (.05 + .075 * j) * R, .012 * R, up, ink);
    }
    fan(b, [[-.045 * R, .085 * R], [.045 * R, .085 * R], [0, .13 * R]], up, pink);
    // A foaming Krügerl between the ears.
    bar(0, -.47 * R, 0, -.33 * R, .13 * R, top, gold);
    oval(0, -.48 * R, .085 * R, .035 * R, up, white, 12);
    bar(.075 * R, -.44 * R, .11 * R, -.37 * R, .025 * R, top, gold);
    const arrow = new B();
    fan(arrow, [[4, 0], [-2.6, -3.8], [-.9, 0]], 0, white);
    fan(arrow, [[4, 0], [-.9, 0], [-2.6, 3.8]], 0, white);
    return kit = {G, card: b.build(), arrow: arrow.build(),
      stop: new B().box(1.8, .5, R * 1.7, white).build(),
      halo: new B().torus(R + 1.8, .75, white, {seg: 56, ring: 4}).build()};
  }
  function rig(view, G) {
    const {Node} = G, m = art(G), glow = (name, mesh, tint) => {
      const n = new Node(name, mesh);
      n.unlit = true; n.castShadow = false; n.emissive = .85; n.tint = tint;
      return n;
    };
    const root = new Node('bierdeckel'), card = new Node('bierdeckel karte', m.card), halo = glow('bierdeckel glanz', m.halo, gold);
    halo.pos = [0, H * .5, 0];
    root.add(card, halo);
    const guide = new Node('bierdeckel bahn'), stop = glow('bierdeckel bahnende', m.stop, coral);
    const arrows = Array.from({length: 6}, () => glow('bierdeckel pfeil', m.arrow, gold));
    guide.add(...arrows, stop);
    root.visible = guide.visible = false;
    view.root.add(root, guide);
    view.track?.(root); view.track?.(guide);
    return {root, card, halo, guide, arrows, stop, clock: view.clock || 0, shown: false, fade: 0, src: null, age: 0, key: '', plan: null};
  }
  function guide(view, state, g, t) {
    const k = state.coaster, T = state.turn;
    const cat = k && !view.overview && T?.phase === 'aim' && T.weapon === 'pawSwipe' && state.cats?.find(c => c.id === T.catId);
    if (cat) {
      const id = [k.x, k.y, k.z, k.m, cat.x, cat.y, cat.z, cat.yaw.toFixed(3), state.terrain.version, state.broken?.length || 0].join();
      if (id !== g.key) { g.key = id; g.plan = preview(state, cat); }
    } else g.key = '', g.plan = null;
    const plan = g.plan;
    g.guide.visible = g.halo.visible = !!plan;
    if (!plan) return;
    g.halo.alpha = .45 + .3 * sin(t * 6);
    const pts = plan.points, len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]));
    const total = len.at(-1), from = R + 4, gap = 22, shift = (t * 30) % gap;
    g.arrows.forEach((n, i) => {
      const s = from + shift + i * gap;
      n.visible = s < total;
      if (!n.visible) return;
      let j = 1;
      while (j < len.length - 1 && len[j] < s) j++;
      const a = pts[j - 1], b = pts[j], u = (s - len[j - 1]) / ((len[j] - len[j - 1]) || 1);
      n.pos = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + H + .9, a[2] + (b[2] - a[2]) * u];
      n.rot[1] = atan2(a[2] - b[2], b[0] - a[0]);
      n.alpha = .9 * min(1, (s - from) / 10, (total - s) / 18 + .25);
    });
    const e = pts.at(-1), d = plan.dir, wall = plan.end === 'wall';
    g.stop.visible = wall || plan.end === 'edge';
    if (!g.stop.visible) return;
    g.stop.pos = [e[0] + (wall ? d[0] * R : 0), e[1] + H + .9, e[2] + (wall ? d[1] * R : 0)];
    g.stop.rot[1] = atan2(-d[1], d[0]);
    g.stop.tint = wall ? coral : ice;
    g.stop.alpha = .65 + .25 * sin(t * 8);
  }
  // Per frame. View-owned smoothing only: the state is never written.
  function render(view, state) {
    const G = global.CT3D, k = state?.coaster;
    if (!G || !view?.root || !(k || view.beerCoaster)) return;
    const g = view.beerCoaster || (view.beerCoaster = rig(view, G)), now = view.clock || 0, root = g.root;
    const dt = min(.1, max(0, now - g.clock));
    g.clock = now;
    if (k) {
      if (k !== g.src) { g.src = k; g.age = 0; } else g.age += dt;
      const lead = view.network ? min(g.age, .1) : 0, p = root.pos;
      const goal = [k.x + k.vx * lead, k.y + k.vy * lead, k.z + k.vz * lead];
      const f = view.network && g.shown && hypot(goal[0] - p[0], goal[1] - p[1], goal[2] - p[2]) < 90 ? 1 - exp(-dt * 18) : 1;
      for (let i = 0; i < 3; i++) p[i] += (goal[i] - p[i]) * f;
      root.rot[1] += atan2(sin(k.yaw - root.rot[1]), cos(k.yaw - root.rot[1])) * f;
      const tumble = k.m === FALL ? 1 : 0;
      root.rot[0] = .28 * tumble * sin(now * 11); root.rot[2] = .22 * tumble * cos(now * 8);
      root.scale.fill(1); root.visible = g.shown = true; g.fade = 0;
    } else if (g.shown) {
      g.fade = min(1, g.fade + dt / .6);
      root.pos[1] -= dt * 26; root.scale.fill(max(.01, 1 - g.fade));
      if (g.fade >= 1) { root.visible = g.shown = false; g.src = null; }
    }
    guide(view, state, g, now);
  }

  CT.Coaster = {init, place, swipe, tick, moving, snapshot, restore, render, reach, preview, hint, RADIUS: R, SPEED, FRICTION};
})(typeof window !== 'undefined' ? window : globalThis);

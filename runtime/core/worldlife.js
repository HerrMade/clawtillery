/* Clawtillery · worldlife.js — step 3 world art.
 *
 * One authored, moving landmark per map, standing on the water outside the
 * playable volume and turned towards the arena, plus the small atmospheric
 * set dressing around it. Strictly view-only: it never reads or advances a
 * simulation RNG, never writes match state, never adds colliders, lights,
 * DOM or text, and never touches physics or the camera.
 *
 *   CT.worldLife(view, dt, events)
 *     Call once per View.update after view.ready. Builds lazily on the first
 *     call (and again only if view.quality changes, e.g. restoreGraphics).
 *
 * Ownership: everything hangs below a single node in view.root and is
 * registered with view.track(), so View.dispose() frees every mesh.
 * Draw budget: Low = static set + lamps + one bound rig (CT3D.bindParts),
 * no shadows, no translucency, <= 4000 triangles (enforced by triCount).
 * High/Ultra = the same plus extra rig groups and one instanced haze group. */
'use strict';
(function (global) {
  const CT = global.CT || (global.CT = {});
  const {sin, cos, atan2, asin, hypot, min, max, abs, round, floor, PI} = Math, TAU = 2 * PI;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const wrap01 = v => v - floor(v);
  // Soft window over [a,b] of a 0..1 cycle.
  const pulse = (u, a, b) => { const e = (b - a) * .3; return smooth(a, a + e, u) * (1 - smooth(b - e, b, u)); };
  const ease = (cur, goal, rate, dt) => cur + (goal - cur) * min(1, rate * dt);
  const LOW_TRIS = 4000, RIG_CAP = 28;

  // ------------------------------------------------------------ colours
  const HEX = new Map();
  function col(c) {
    if (typeof c !== 'string') return c;
    let v = HEX.get(c);
    if (!v) { v = [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16) / 255); HEX.set(c, v); }
    return v;
  }
  function ccw(poly) {
    let a = 0;
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return a < 0 ? poly.slice().reverse() : poly;
  }
  // Rotation that carries local +Y onto direction d (Rz * Rx).
  function aim(d, L) { return [asin(clamp(d[2] / L, -1, 1)), 0, atan2(-d[0], d[1])]; }

  // ------------------------------------------------------------ pen
  // A thin, LOD-aware drawing vocabulary over CT3D.MeshBuilder.
  function pen(b, lod) {
    // Budget version of the distant pub. Small fittings use a four-sided
    // profile and two latitude spans. The main arena geometry stays unchanged.
    const S = (n, m) => max(lod<.35?(m===3?2:min(4,m)):m, round(n * lod));
    const P = {
      b, lod,
      box(x, y, z, w, h, d, c, rot) { b.box(w, h, d, col(c), {pos: [x, y, z], rot}); return P; },
      cyl(x, y, z, r0, r1, h, c, seg = 12, rot, caps) { b.cylinder(r0, r1, h, col(c), {pos: [x, y, z], rot, seg: S(seg, 5), caps}); return P; },
      ball(x, y, z, rx, ry, rz, c, seg = 12, ring = 7, rot, flat) {
        b.sphere(1, col(c), {pos: [x, y, z], scale: [rx, ry, rz], rot, seg: S(seg, 5), ring: S(ring, 3), flat}); return P;
      },
      tube(path, r, c, seg = 7) { if (path.length > 1) b.tube(path, r, col(c), {seg: max(3,S(seg, 3))}); return P; },
      torus(x, y, z, R, r, c, rot, seg = 18, ring = 6, scale) {
        b.torus(R, r, col(c), {pos: [x, y, z], rot, scale, seg: S(seg, 6), ring: max(3,S(ring, 3))}); return P;
      },
      lathe(x, y, z, prof, c, seg = 14, rot, scale) { b.lathe(prof, col(c), {pos: [x, y, z], rot, scale, seg: S(seg, 6)}); return P; },
      ext(poly, depth, c, pos, rot, side, scale) {
        b.extrude(ccw(poly), depth, col(c), {pos, rot, scale, sideCol: side ? col(side) : undefined}); return P;
      },
      rod(a, e, r, c, seg = 8) {
        const d = [e[0] - a[0], e[1] - a[1], e[2] - a[2]], L = hypot(d[0], d[1], d[2]);
        if (L > 1e-6) b.cylinder(r, r, L, col(c), {pos: a, rot: aim(d, L), seg: S(seg, 4)});
        return P;
      },
      beam(a, e, w, dd, c) {
        const d = [e[0] - a[0], e[1] - a[1], e[2] - a[2]], L = hypot(d[0], d[1], d[2]);
        if (L > 1e-6) b.box(w, L, dd, col(c), {pos: [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2, (a[2] + e[2]) / 2], rot: aim(d, L)});
        return P;
      },
      tri2(a, e, f, c) { const k = col(c); b.tri(a, e, f, k); b.tri(a, f, e, k); return P; },
      quad2(a, e, f, g, c) { P.tri2(a, e, f, c); return P.tri2(a, f, g, c); },
      mark() { return b.mark(); },
      paint(from, fn) { b.paint(from, (p, n, c) => { const r = fn(p, n, c); return r ? col(r) : undefined; }); return P; },
      // Draw into a scratch builder, then merge with a transform.
      sub(o, draw) { const t = new global.CT3D.MeshBuilder(); draw(pen(t, lod)); b.merge(t, o); return P; },
      // Emit both windings (dishes, sails, cloth seen from either side).
      both(draw) {
        const t = new global.CT3D.MeshBuilder(); draw(pen(t, lod));
        const v = t.v;
        for (let i = 0; i < v.length; i += 27) {
          for (let k = 0; k < 27; k++) b.v.push(v[i + k]);
          for (const j of [0, 2, 1]) {
            const o = i + j * 9;
            b.v.push(v[o], v[o + 1], v[o + 2], -v[o + 3], -v[o + 4], -v[o + 5], v[o + 6], v[o + 7], v[o + 8]);
          }
        }
        return P;
      },
    };
    return P;
  }

  // ------------------------------------------------------------ shared craft
  // Lofted hull: stations {z, w half beam, d depth below sheer, y sheer}.
  // Faces below bootY take the antifouling colour.
  function loft(P, st, seg, hull, deck, boot, bootY) {
    const b = P.b, n = max(4, round(seg * P.lod));
    const R = st.map(s => {
      const r = [];
      for (let k = 0; k <= n; k++) { const a = -PI / 2 + PI * k / n; r.push([max(1, s.w) * sin(a), s.y - s.d * cos(a), s.z]); }
      return r;
    });
    const H = col(hull), K = boot ? col(boot) : H, D = col(deck);
    const pick = (a, c, d) => (a[1] + c[1] + d[1]) / 3 < bootY ? K : H;
    for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < n; k++) {
      const a = R[i][k], c = R[i][k + 1], d = R[i + 1][k + 1], e = R[i + 1][k];
      b.tri(a, c, d, pick(a, c, d)); b.tri(a, d, e, pick(a, d, e));
    }
    for (let i = 0; i < R.length - 1; i++) {
      const A = R[i][0], Bq = R[i][n], C = R[i + 1][n], Dq = R[i + 1][0];
      b.tri(A, Dq, C, D); b.tri(A, C, Bq, D);
    }
    for (const r of [R[0], R[R.length - 1]]) {
      const c = [0, (r[0][1] + r[n >> 1][1]) / 2, r[0][2]];
      for (let k = 0; k < n; k++) { b.tri(c, r[k], r[k + 1], H); b.tri(c, r[k + 1], r[k], H); }
    }
    return R;
  }
  function barrel(P, x, y, z, r, h, wood, hoop, hoops = true) {
    P.lathe(x, y, z, [[r * .84, 0], [r * .97, h * .22], [r, h * .5], [r * .97, h * .78], [r * .84, h]], wood, 14);
    P.cyl(x, y + h - 1.5, z, r * .8, r * .8, 2, hoop, 12);
    if (hoops) for (const f of [.08, .3, .7, .92]) P.torus(x, y + h * f, z, r * (f > .2 && f < .8 ? .99 : .9), 1.4, hoop, undefined, 16, 3);
  }
  function crate(P, x, y, z, s, c, d, rot = 0) {
    P.sub({pos: [x, y, z], rot: [0, rot, 0]}, Q => {
      Q.box(0, s / 2, 0, s, s, s, c);
      for (const f of [-1, 1]) {
        Q.box(0, s / 2, f * (s / 2 + .6), s, s * .16, 1.4, d);
        Q.box(f * (s / 2 + .6), s / 2, 0, 1.4, s * .16, s, d);
        Q.box(0, s * .08, f * (s / 2 + .6), s, s * .14, 1.6, d);
        Q.box(0, s * .92, f * (s / 2 + .6), s, s * .14, 1.6, d);
      }
    });
  }
  // A ship's lantern: iron frame on the solid pen, flame on the glow pen.
  function lantern(S, Gl, x, y, z, s = 1, flame = 'ffc861') {
    S.cyl(x, y + 12 * s, z, 7 * s, 2 * s, 6 * s, '24232a', 8);
    S.box(x, y - 1 * s, z, 12 * s, 2 * s, 12 * s, '24232a');
    for (const a of [-1, 1]) for (const b of [-1, 1]) S.box(x + a * 5.5 * s, y + 5.5 * s, z + b * 5.5 * s, 1.4 * s, 11 * s, 1.4 * s, '24232a');
    S.torus(x, y + 19 * s, z, 3 * s, .8 * s, '24232a', [PI / 2, 0, 0], 8, 3);
    Gl.box(x, y + 5.5 * s, z, 8.6 * s, 10 * s, 8.6 * s, flame);
  }

  // ------------------------------------------------------------ a cat
  // Seated, oversized pub regular. Origin at the seat contact, +Z forward.
  function hat(P, kind) {
    if (kind === 'sailor') {
      P.cyl(0, 0, 0, 31, 34, 15, 'f4f2ec', 14);
      P.torus(0, 1, 0, 33, 4.2, 'f4f2ec', undefined, 16, 4);
      P.cyl(0, 4, 0, 33.4, 33.4, 5, '1f2d5a', 14);
      P.ball(0, 16, 0, 7, 5, 7, 'c22d38', 8, 4);
    } else if (kind === 'flat') {
      P.ball(0, 6, -3, 37, 11, 38, '7c6a52', 12, 6);
      P.ball(0, 3, 27, 30, 3.2, 15, '5d4e3c', 10, 4, [.18, 0, 0]);
      P.ball(0, 15, -3, 4, 3, 4, '5d4e3c', 6, 3);
    } else if (kind === 'beanie') {
      P.lathe(0, 0, 0, [[35, 0], [36, 9], [31, 23], [19, 33], [0, 36]], 'b6303a', 14);
      P.cyl(0, -1, 0, 36.5, 36.5, 10, '8e2029', 14);
      P.ball(0, 40, 0, 9, 9, 9, 'f1e6d6', 8, 5);
    } else if (kind === 'captain') {
      P.cyl(0, 0, 0, 33, 37, 14, '1d2a4f', 14);
      P.cyl(0, 14, 0, 38, 38, 4, 'f4f2ec', 14);
      P.ball(0, 2, 30, 25, 3, 13, '17161c', 10, 4, [.25, 0, 0]);
      P.ball(0, 8, 35, 5, 5, 2, 'e0b13f', 8, 4);
      P.tube([[-24, 6, 28], [0, 4, 36], [24, 6, 28]], 1.4, 'e0b13f', 4);
    }
  }
  function patron(c, grp, o) {
    const fine = c.hi, fur = o.fur, fur2 = o.fur2 || fur, belly = o.belly || 'f1e4cc';
    const pink = 'e88a96', ink = '1c1720', whisk = 'f6f1e6';
    const body = c.part('patron', grp, [o.x, o.y, o.z], P => {
      P.ball(0, 18, -4, 47, 22, 36, fur, 10, 5);
      P.ball(0, 56, 0, 42, 52, 34, fur, 12, 7, [.1, 0, 0]);
      if (fine) P.ball(0, 50, 20, 28, 36, 16, belly, 10, 6, [.1, 0, 0]);
      // The canvas apron: skirt, bib, waist tie and neck strap.
      P.ball(0, 36, 28, 38, 30, 9, o.apron, 10, 5);
      P.ball(0, 72, 30, 22, 19, 6, o.apron, 8, 5, [-.28, 0, 0]);
      P.torus(0, 57, 3, 43, 2.6, o.apronDark, undefined, 16, 4, [1, 1, .84]);
      P.tube([[-14, 80, 33], [-19, 98, 20], [-9, 107, -6], [9, 107, -6], [19, 98, 20], [14, 80, 33]], 2.2, o.apronDark, 4);
      if (fine) {
        P.box(0, 30, 36.5, 20, 11, 3, o.apronDark, [-.12, 0, 0]);
        for (const s of [-1, 1]) P.ball(s * 17, 6, 30, 12, 8, 15, belly, 8, 4);
        for (let k = 0; k < 3; k++) for (const s of [-1, 1])
          P.ball(s * 39, 48 + k * 13, -6, 4, 3, 12, fur2, 6, 3, [0, s * .4, 0]);
      }
    });
    if (o.k && o.k !== 1) body.scale = [o.k, o.k, o.k];
    const head = c.part('patron head', body, [0, 100, 6], P => {
      P.ball(0, 30, 0, 38, 33, 34, fur, 12, 8);
      P.ball(0, 20, 5, 41, 21, 30, fur, 10, 6);
      for (const s of [-1, 1]) {
        P.ball(s * 9.5, 17, 28, 11, 9, 9, belly, 8, 5);
        P.ball(s * 14, 34, 28, 8.5, 9, 5, o.eye, 10, 6);
        P.ball(s * 14.4, 33, 32.4, 3.2, 6.4, 1.6, ink, 8, 4);
        // Heavy, tipsy lids over the upper half of each eye.
        P.ball(s * 14, 38.8, 28.4, 9.7, 6.2, 6.5, fur, 10, 5, [.25, 0, 0]);
        if (fine) P.ball(s * 22, 20, 25, 7, 4, 3, 'e7727f', 8, 4);
        P.cyl(s * 20, 50, -4, 13, 0, 24, fur, 8, [0, 0, -s * .38]);
        P.cyl(s * 19.6, 51, 0, 8, 0, 16, pink, 6, [0, 0, -s * .38]);
        for (const j of (fine ? [-1, 0, 1] : [-1, 1]))
          P.tube([[s * 10, 18 + j * 2, 33], [s * 28, 18 + j * 3.5, 33], [s * 49, 15 + j * 7, 27]], .95, whisk, 3);
        if (fine && o.fur2 && o.fur2 !== o.fur) P.box(s * 9, 55, 20, 3, 11, 3, fur2, [.5, 0, s * .3]);
      }
      P.ball(0, 9, 26, 8, 6, 7, belly, 8, 4);
      P.ball(0, 24, 35, 5.5, 4, 4, pink, 8, 4);
      if (fine && o.fur2 && o.fur2 !== o.fur) P.box(0, 57, 21, 3, 12, 3, fur2, [.5, 0, 0]);
      if (o.pipe) {
        P.rod([7, 12, 31], [20, 6, 46], 1.6, '3a2416', 5);
        P.cyl(21, 4, 47, 5, 6, 10, '6a3c22', 8);
      }
      P.sub({pos: [0, 56, -2], rot: o.hatRot || [-.08, 0, .2]}, Q => hat(Q, o.hat));
    });
    const arm = (side, stein) => c.part('patron paw', body, [side * 30, 84, 8], P => {
      P.tube([[0, 0, 0], [side * 6, -22, 12], [side * 4, -38, 30]], [11, 10, 9], fur, 7);
      P.ball(side * 4, -42, 36, 11, 9, 12, belly, 8, 5);
      if (stein) {
        const x = side * 4, y = -44, z = 47;
        P.cyl(x, y, z, 11, 12, 30, 'e5a636', 12);
        P.cyl(x, y + 27, z, 12.5, 12.5, 3, 'f6eedb', 12);
        P.ball(x, y + 31, z, 12.2, 6, 12.2, 'fbf6ea', 10, 4);
        P.torus(x, y + 15, z - 13, 7, 2.4, 'e5a636', [0, 0, PI / 2], 10, 4);
      }
    });
    const s = o.stein || 1;
    const armR = arm(1, s > 0), armL = arm(-1, s < 0);
    const tail = c.part('patron tail', body, [0, 16, -30], P => {
      P.tube([[0, 0, 0], [14, 2, -18], [36, 10, -22], [52, 30, -12], [54, 56, 0]], [8, 7.5, 7, 6.5, 6], fur, 6);
      P.ball(54, 58, 1, 6.5, 7, 6.5, fur2, 8, 4);
    });
    return {o, body, head, armR, armL, tail, c: 0, yaw: 0, y0: o.y};
  }
  function posePatron(p, S, i) {
    const t = S.t, o = p.o, ph = o.phase, side = o.stein || 1;
    const want = clamp(S.cheer * 1.25 + S.win, 0, 1);
    p.c = ease(p.c, want, want > p.c ? 7 - i * .9 : 2.6, S.dt);
    const c = p.c, w = S.win;
    const sip = (1 - c) * pulse(wrap01(t / (9 + i * 1.7) + ph * .13), .04, .3);
    const sway = .05 * sin(t * .85 + ph) + .03 * sin(t * 1.9 + ph * 2);
    p.body.rot[2] = sway * (1 - w) + w * .13 * sin(t * 3.2 + ph * .3);
    p.body.rot[0] = .04 * sin(t * .6 + ph) - .05 * c + .1 * S.gasp;
    p.body.pos[1] = p.y0 + c * 7 * abs(sin(t * 7.5 + ph)) + w * 3 * abs(sin(t * 3.2));
    const hold = side > 0 ? p.armR : p.armL, free = side > 0 ? p.armL : p.armR;
    hold.rot[0] = -(sip * 1.3 + c * (1.75 + .2 * sin(t * 6 + ph)));
    hold.rot[1] = -side * sip * .55;
    hold.rot[2] = side * c * .18;
    free.rot[0] = -c * (1.15 + .45 * sin(t * 8.5 + ph)) - .05 * sin(t * .7 + ph) - .15 * S.gasp;
    free.rot[2] = -side * c * .35 * sin(t * 9 + ph);
    const L = S.look;
    p.yaw = ease(p.yaw, clamp(atan2(L[0] - o.x, L[2] - o.z), -.75, .75), 3, S.dt);
    p.head.rot[1] = p.yaw * (1 - c * .45);
    p.head.rot[0] = -.3 * c + .06 * sin(t * .7 + ph) + .12 * S.gasp - sip * .28;
    p.head.rot[2] = -sway * 1.5 + .07 * sin(t * .45 + ph);
    p.tail.rot[1] = .35 * sin(t * 1.2 + ph);
    p.tail.rot[2] = .14 * sin(t * .9 + ph) + c * .25 * sin(t * 10 + ph);
  }

  // ------------------------------------------------------------ haze
  // Translucent puffs, one shared instanced mesh: a single draw per scene.
  function drift(list, S, o) {
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const p = list[i], u = wrap01(S.t / o.period + i / n + (o.off || 0));
      const r1 = wrap01(sin(i * 12.9898 + 1.3) * 43758.5453), r2 = wrap01(r1 * 7.31 + .17);
      const a = (o.alpha ?? .4) * smooth(0, .15, u) * (1 - smooth(.5, 1, u)) * (o.gate ?? 1);
      p.visible = a > .015;
      if (!p.visible) continue;
      p.alpha = min(.9, a);
      const sw = o.spread || 8;
      p.pos[0] = o.x + (o.dx || 0) * u + (r1 - .5) * sw + sin(S.t * .9 + i) * sw * .3 * u;
      p.pos[1] = o.y + (o.rise ?? 100) * u;
      p.pos[2] = o.z + (o.dz || 0) * u + (r2 - .5) * sw;
      const s = (o.size || 10) * ((o.grow0 ?? .5) + (o.grow ?? 1.2) * u) * (.8 + .4 * r2);
      p.scale[0] = p.scale[1] = p.scale[2] = s;
      p.rot[1] = r1 * 6 + S.t * .2;
    }
  }

  // ============================================================ the sets
  const SETS = {};

  SETS.abbey = function(c) {
    const S=c.solid,G=c.glow, gold='d59336', ink='342739', brass='7b4625',cap='246373',pale='edc895';
    // A freestanding campanile. The bell, clapper and tail are separate pivots.
    S.cyl(0,-52,0,208,186,153,'534354',10);
    S.cyl(0,89,0,188,198,21,pale,10);
    for(const a of [-1,1]){
      const x=a*130;
      S.box(x,264,0,55,331,100,'6b5262');
      for(const y of [146,355,422])
        S.box(x,y,0,72,18,119,pale);
      S.cyl(x,430,0,51,7,111,cap,6);
      S.ball(x,543,0,9,13,9,gold,9,6);
      G.box(x,253,52,15,114,4,'ff9c24');
      if(c.hi)for(const d of [-1,1])S.cyl(x+d*20,132,52,6,6,219,brass,6);
    }
    S.box(0,395,0,291,42,94,ink);
    S.box(0,424,0,277,19,122,gold);
    S.cyl(0,434,0,119,38,86,cap,8);
    S.cyl(0,519,0,49,9,88,'277f8e',8);
    S.ball(0,610,0,13,16,13,'edba58',10,7);
    const bell=c.part('Saint Minette · bronze bell',null,[0,378,0],p=>{
      p.cyl(0,-58,0,35,18,50,brass);
      p.cyl(0,-155,0,71,51,105,'cc833a',22);
      p.cyl(0,-180,0,94,69,32,gold,22);
      p.cyl(0,-184,0,94,89,8,brass,22);
      for(const [y,r] of [[-144,71],[-85,62],[-65,58]])p.cyl(0,y,0,r,r,6,'ffd173',20);
      for(const a of [-1,1]){
        p.tri2([a*37,-57,0],[a*61,-82,0],[a*52,-18,0],gold);
        p.ball(a*27,-106,60,14,9,6,ink,9,6,[0,0,a*.33]);
        p.ball(a*26,-107,65,4,7,2,'ffed99',7,5);
      }
      p.ball(0,-119,65,9,6,6,brass,8,5);
    });
    const clapper=c.part('clapper',null,[0,378,0],p=>{
      p.cyl(0,-207,0,6,6,94,ink,8);
      p.ball(0,-211,0,21,24,21,brass,12,8);
    });
    let tilt=.08,rate=0,last=0;
    return a=>{
      const dt=a.dt;
      if(a.booms!==last){rate+=(tilt>0?-1:1)*(.64+.81*a.jolt);last=a.booms;}
      rate=clamp(rate+dt*(-13*tilt-1.6*rate+.76*sin(a.t*2)+(a.win*3.4)*sin(a.t*3.8)),-2,2);
      tilt=clamp(tilt+rate*dt,-.49,.49);
      bell.rot[2]=tilt;clapper.rot[2]=tilt-rate*.13;
    };
  };

  // ------------------------------------------------------------ tavern
  // A harbour beer pontoon across the channel: four tipsy regulars in work
  // aprons watch the fight over a long table, a moustached landlord polishes
  // glasses behind his counter, smoke curls from the stovepipe and the
  // landlord's ferry bobs at the mooring.
  SETS.tavern = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0, t2 = c.tier > 1;
    const Y = 34;
    const wood = '6e3d27', woodD = '4b2819', woodL = '8c5636', plank2 = '7b472c', tar = '1e1b22';
    const brass = 'd6a143', rope = 'c2a06a', algae = '31493a', cream = 'efe2c6', red = 'b3303b', white = 'f3efe6', navy = '22305a';

    // Pontoon on piles. Front piles rise into rope posts.
    const piles = t2 ? [[-262, -172], [262, -172], [-262, 142], [262, 142]] :
      [[-262, -172], [-90, -172], [90, -172], [262, -172], [-262, 142], [-90, 142], [90, 142], [262, 142], [-262, -15], [262, -15]];
    for (const [x, z] of piles) {
      const top = z > 0 ? Y + 34 : Y + 4;
      S.cyl(x, -90, z, 11, 10, top + 90, '4f3424', 10);
      S.cyl(x, -90, z, 11.8, 11.6, 97, algae, 10);
      if (z > 0) S.cyl(x, top, z, 12.5, 9, 7, woodD, 10);
    }
    if (t2) S.box(0, Y - 5, -15, 544, 10, 330, woodL);
    else for (let i = 0; i < 18; i++) S.box(-255 + i * 30, Y - 5, -15, 29, 10, 330, [woodL, plank2, '74432a'][i % 3]);
    for (const s of [-1, 1]) {
      S.box(0, Y - 15, s > 0 ? 151 : -181, 548, 12, 6, woodD);
      S.box(s * 274, Y - 15, -15, 6, 12, 338, woodD);
    }
    if (!t1) {
      for (const z of [-172, 142]) for (const [a, b] of [[-262, -90], [-90, 90], [90, 262]]) {
        S.rod([a, -6, z], [b, Y - 18, z], 3.2, woodD, 5);
        S.rod([b, -6, z], [a, Y - 18, z], 3.2, woodD, 5);
      }
      // Rope rail between the front posts.
      const xs = [-262, -90, 90, 262];
      for (let i = 0; i < 3; i++) {
        const a = xs[i], b = xs[i + 1], path = [];
        for (let k = 0; k <= 6; k++) { const u = k / 6; path.push([a + (b - a) * u, Y + 29 - 16 * 4 * u * (1 - u), 142.5]); }
        S.tube(path, 2.4, rope, 5);
      }
      // Ladder to the water and a life ring on the corner post.
      for (const x of [-196, -164]) S.rod([x, -40, 158], [x, Y + 24, 155], 2.6, woodD, 5);
      for (let k = 0; k < 6; k++) S.rod([-196, -10 + k * 11, 157.6 - k * .4], [-164, -10 + k * 11, 157.6 - k * .4], 2, woodD, 4);
      const m = S.mark();
      S.torus(262, Y + 14, 156, 15, 4.6, white, [PI / 2, 0, 0], 16, 5);
      S.paint(m, p => floor((atan2(p[1] - (Y + 14), p[0] - 262) + PI) / (PI / 2)) % 2 ? red : null);
    }

    // The bar hut: duckboard, counter, back wall, posts and a gabled roof.
    S.box(0, Y + 15, -133, 312, 30, 66, woodD);
    S.box(0, Y + 52, -86, 304, 104, 12, wood);
    if (!t1) for (let k = -5; k <= 5; k++) S.box(k * 27, Y + 50, -79.6, 3.2, 96, 2, woodD);
    S.box(0, Y + 109, -86, 322, 10, 34, woodD);
    S.tube([[-150, Y + 18, -72], [150, Y + 18, -72]], 2.4, brass, 6);
    for (const x of [-120, 0, 120]) S.box(x, Y + 18, -76, 3, 3, 8, brass);
    S.box(0, Y + 150, -170, 362, 300, 10, '5a3020');
    if (!t1) for (let k = 0; k < 9; k++) S.box(0, Y + 18 + k * 33, -164.6, 362, 2.4, 1.6, '43231a');
    for (const s of [-1, 1]) {
      S.box(s * 176, Y + 150, -50, 12, 300, 12, woodD);
      S.box(s * 176, Y + 150, -166, 12, 300, 12, woodD);
      S.tri2([s * 182, Y + 298, -40], [s * 182, Y + 298, -184], [s * 182, Y + 357, -112], wood);
    }
    S.box(0, Y + 296, -50, 362, 10, 10, woodD);
    for (const s of [-1, 1]) {
      const zc = s > 0 ? -76 : -148;
      S.box(0, Y + 328, zc, 374, 8, 96, '3f2b25', [s * .711, 0, 0]);
      if (!t1) for (let k = 1; k <= 3; k++) {
        const u = k / 4;
        S.box(0, Y + 357 - 62 * u + 4.6, -112 + s * 72 * u, 375, 2, 3.4, '2c1e1a', [s * .711, 0, 0]);
      }
    }
    S.rod([-187, Y + 357, -112], [187, Y + 357, -112], 5, woodD, 6);
    // Stovepipe through the back slab.
    S.cyl(112, Y + 300, -150, 8, 8, 92, '26262c', 10);
    S.cyl(112, Y + 392, -150, 15, 3, 9, '26262c', 10);
    // Beer taps.
    for (const x of [-46, 0, 46]) {
      S.box(x, Y + 118, -88, 14, 8, 14, brass);
      S.cyl(x, Y + 122, -88, 4, 4, 26, brass, 8);
      S.tube([[x, Y + 146, -88], [x, Y + 150, -80], [x, Y + 141, -73]], 2.6, brass, 5);
      S.cyl(x, Y + 150, -88, 3.2, 2.4, 24, x ? tar : red, 8, [-.2, 0, 0]);
    }
    // Back wall: porthole, ship's wheel and a rack of hanging steins.
    S.torus(96, Y + 228, -164, 24, 4, brass, [PI / 2, 0, 0], 20, 5);
    Gl.ball(96, Y + 228, -165, 22, 22, 2.5, 'ffc56b', 14, 4);
    S.torus(-96, Y + 220, -163, 30, 3, woodL, [PI / 2, 0, 0], 22, 4);
    S.cyl(-96, Y + 220, -165, 7, 7, 7, woodD, 10, [PI / 2, 0, 0]);
    for (let k = 0; k < (t2 ? 4 : 8); k++) {
      const a = k * TAU / (t2 ? 4 : 8);
      S.rod([-96, Y + 220, -161], [-96 + cos(a) * 40, Y + 220 + sin(a) * 40, -161], 2, woodL, 4);
    }
    if (hi) {
      S.box(0, Y + 280, -160, 250, 8, 12, woodD);
      for (let k = 0; k < 7; k++) {
        const x = -108 + k * 36;
        S.rod([x, Y + 276, -158], [x, Y + 266, -156], 1, brass, 4);
        S.cyl(x, Y + 238, -156, 9, 10, 26, k % 2 ? 'e5a636' : 'c7d6c8', 10);
        S.torus(x + 11, Y + 252, -156, 6, 2, k % 2 ? 'e5a636' : 'c7d6c8', [PI / 2, 0, 0], 8, 3);
      }
    }
    // Hanging lamp over the landlord, lanterns at the eaves.
    S.rod([0, Y + 356, -112], [0, Y + 334, -112], 1.2, tar, 4);
    S.cyl(0, Y + 322, -112, 22, 6, 13, '2b3b33', 12);
    Gl.ball(0, Y + 320, -112, 7, 6, 7, 'ffd27c', 8, 4);
    for (const s of [-1, 1]) {
      S.rod([s * 176, Y + 268, -50], [s * 176, Y + 268, -32], 2, tar, 4);
      S.rod([s * 176, Y + 268, -32], [s * 176, Y + 252, -32], 1, tar, 4);
      lantern(S, Gl, s * 176, Y + 230, -32, 1.1);
    }
    // Kegs on chocks, crates and a coil of rope.
    if (!t2) {
      for (const [x, y] of [[193, Y + 26], [247, Y + 26], [220, Y + 72]])
        S.sub({pos: [x, y, -158], rot: [PI / 2, 0, 0]}, Q => barrel(Q, 0, 0, 0, 25, 62, '8a5530', '3a3a40', !t1));
      for (const x of [193, 247]) S.box(x, Y + 3, -127, 40, 6, 10, woodD);
      crate(S, -222, Y, -140, 48, 'a57a4a', '6d4a2a', .1);
      crate(S, -226, Y + 48, -142, 40, 'b08453', '6d4a2a', -.25);
      for (let k = 0; k < 4; k++) S.torus(-238, Y + 3 + k * 4.5, -52, 20 - k * 1.5, 3, rope, undefined, 16, 4);
    }
    // Long table, bench and the clutter of a good evening.
    S.box(0, Y + 82, 55, 500, 9, 66, woodL);
    if (!t1) for (let k = -3; k <= 3; k++) S.box(k * 70, Y + 86.7, 55, 1.6, .6, 64, '6e4126');
    for (const s of [-1, 1]) {
      for (const d of [-1, 1]) S.beam([s * 205, Y + 78, 55 + d * 6], [s * 205, Y, 55 + d * 26], 8, 6, wood);
      S.beam([s * 205, Y, 33], [s * 205, Y + 41, 0], 8, 6, wood);
      S.beam([s * 205, Y, -33], [s * 205, Y + 41, 0], 8, 6, wood);
    }
    S.box(0, Y + 24, 55, 420, 8, 8, wood);
    S.box(0, Y + 40.5, 0, 500, 9, 44, woodL);
    // Coasters, a spare Krügerl, a fish supper and the pretzel stand.
    for (const [x, z] of [[-133, 70], [133, 68], [-30, 76], [40, 40]]) {
      const m = S.mark();
      S.cyl(x, Y + 86.6, z, 10, 10, 1.4, white, 12);
      S.paint(m, p => hypot(p[0] - x, p[2] - z) > 7.5 ? red : null);
    }
    S.cyl(133, Y + 88, 68, 10, 11, 28, 'e5a636', 12);
    S.ball(133, Y + 117, 68, 11, 5, 11, 'fbf6ea', 10, 4);
    lantern(S, Gl, -133, Y + 87, 70, .9, 'ffd889');
    S.cyl(0, Y + 86.6, 64, 30, 28, 3, 'e9e5da', 16);
    S.tube([[-20, Y + 91, 64], [20, Y + 91, 64]], 2, 'eee6d2', 5);
    S.ball(-24, Y + 92, 64, 8, 5.5, 6, 'eee6d2', 8, 4);
    for (let k = 0; k < (t1 ? 3 : 6); k++) {
      const x = -12 + k * (t1 ? 12 : 6);
      for (const d of [-1, 1]) S.rod([x, Y + 91, 64], [x + 2, Y + 91, 64 + d * 10], .9, 'eee6d2', 3);
    }
    S.tri2([20, Y + 91, 64], [31, Y + 98, 64], [31, Y + 84, 64], 'eee6d2');
    if (!t1) {
      S.cyl(236, Y + 86.6, 70, 13, 13, 3, woodD, 10);
      S.rod([236, Y + 89, 70], [236, Y + 158, 70], 2, woodD, 5);
      const knot = [[-12, 0], [-14, 10], [-6, 16], [0, 8], [6, 16], [14, 10], [12, 0], [4, -4], [0, 4], [-4, -4], [-12, 0]];
      for (const [dy, a] of [[60, 0], [38, PI / 2]]) {
        S.rod([236, Y + 89 + dy + 8, 70], [236 + 10 * cos(a), Y + 89 + dy + 8, 70 + 10 * sin(a)], 1.2, woodD, 4);
        S.tube(knot.map(([u, v]) => [236 + cos(a) * (14 + u * .1) - sin(a) * u, Y + 89 + dy - v, 70 + sin(a) * 14 + cos(a) * u * .15]), 2.6, 'a8642e', 4);
      }
    }

    // ------------------------------------------------ the regulars
    const crowd = c.group('regulars');
    const crew = [
      {x: -185, fur: 'd7883f', fur2: 'a3561f', belly: 'f3dcb8', eye: 'a7cf5a', apron: '2b4a7a', apronDark: '1b2f52', hat: 'sailor', phase: 0, k: 1.06, stein: 1},
      {x: -85, fur: '8e939c', fur2: '6b6f78', belly: 'eceae4', eye: 'e9c046', apron: '7a4a2c', apronDark: '4e2c18', hat: 'flat', phase: 1.7, k: .97, stein: 1, hatRot: [-.05, 0, -.18]},
      {x: 85, fur: '2a2830', belly: 'f2efe9', eye: '8fd4c8', apron: 'e3b235', apronDark: 'a37a1c', hat: 'beanie', phase: 3.1, k: 1, stein: -1, pipe: true, hatRot: [-.12, 0, .1]},
      {x: 185, fur: 'efe6d6', fur2: 'd8c7ab', belly: 'fffaf0', eye: '6fa8e0', apron: '3f7a4a', apronDark: '27533a', hat: 'captain', phase: 4.4, k: 1.02, stein: 1, hatRot: [-.1, 0, -.12]},
    ];
    const count = hi ? 4 : t2 ? 2 : 3;
    const regulars = crew.slice(0, count).map(o => patron(c, crowd, {...o, y: Y + 45, z: 0}));

    // ------------------------------------------------ the landlord
    const staff = c.group('landlord');
    const bx = 0, bz = -134, by = Y + 30;
    const coat = 'c9772f', stripe = '8f4a1c', muzzle = 'f4e3c3', shirt = 'f2efe6', vest = '6b1f2e', ink = '1c1720';
    const torso = c.part('landlord', staff, [bx, by, bz], P => {
      P.ball(0, 100, 0, 46, 48, 32, 'f4f1e8', 12, 6);
      P.ball(0, 158, 0, 50, 58, 33, shirt, 12, 7);
      P.ball(0, 150, 1.5, 50.6, 47, 32.6, vest, 12, 7);
      P.ball(0, 117, 26, 40, 30, 8, 'f4f1e8', 10, 5);
      P.torus(0, 124, 0, 48, 2.4, 'd8d2c4', undefined, 16, 4, [1, 1, .7]);
      for (let k = 0; k < 4; k++) P.ball(0, 134 + k * 13, 33.4, 2.6, 2.6, 2, brass, 6, 4);
      P.cyl(-13, 205, 33, 7, 1, 13, ink, 6, [0, 0, -PI / 2]);
      P.cyl(13, 205, 33, 7, 1, 13, ink, 6, [0, 0, PI / 2]);
      P.ball(0, 205, 34, 3.6, 3.6, 3, ink, 6, 4);
      P.cyl(0, 196, 0, 19, 17, 24, coat, 10);
      P.box(-36, 206, 4, 18, 6, 58, 'e9e4d8', [0, 0, .5]);
      for (const z of [-16, 24]) P.box(-36, 206.4, z, 18.6, 6.6, 5, red, [0, 0, .5]);
    });
    const lhead = c.part('landlord head', torso, [0, 220, 4], P => {
      P.ball(0, 34, 0, 40, 35, 35, coat, 12, 8);
      P.ball(0, 22, 6, 43, 22, 31, coat, 10, 6);
      for (const s of [-1, 1]) {
        P.ball(s * 9.5, 18, 29, 11.5, 9.5, 9.5, muzzle, 8, 5);
        P.ball(s * 15, 38, 29.5, 9, 10, 5, 'f6f1df', 10, 6);
        P.ball(s * 15, 37.5, 33, 5, 6.4, 2, '5aa05a', 8, 4);
        P.ball(s * 15, 37.5, 34.6, 2.2, 4.4, 1, ink, 6, 3);
        if (hi) P.ball(s * 13.4, 40.4, 35.2, 1.3, 1.3, .8, 'ffffff', 5, 3);
        P.cyl(s * 21, 54, -4, 13.5, 0, 25, coat, 8, [0, 0, -s * .36]);
        P.cyl(s * 20.6, 55, 0, 8.4, 0, 17, 'e88a96', 6, [0, 0, -s * .36]);
        // Waxed handlebar moustache and whiskers.
        P.tube([[s * 2, 22, 37.5], [s * 12, 19.5, 38.5], [s * 22, 21, 36.5], [s * 29, 27, 33], [s * 25.5, 32, 31]], [3.4, 3.8, 3.2, 2.4, 1.6], '3a2416', 5);
        for (const j of (hi ? [-1, 0, 1] : [0])) P.tube([[s * 11, 16 + j * 2, 34], [s * 30, 15 + j * 3, 34], [s * 52, 12 + j * 6, 28]], .95, 'f6f1e6', 3);
        P.box(s * 9, 60, 23, 3, 12, 3, stripe, [.5, 0, s * .3]);
      }
      P.box(0, 62, 24, 3, 13, 3, stripe, [.5, 0, 0]);
      P.ball(0, 10, 27, 8, 6, 7, muzzle, 8, 4);
      P.ball(0, 27, 37, 6, 4.4, 4.4, 'e88a96', 8, 4);
      P.ball(0, 67, -2, 23, 6, 25, stripe, 10, 4);
    });
    const brows = [-1, 1].map(s => c.part('landlord brow', lhead, [s * 15, 50, 32], P => P.box(0, 0, 0, 19, 4.6, 4, '2a1a12', [0, 0, -s * .12])));
    const larm = side => c.part('landlord arm', torso, [side * 46, 188, 0], P => {
      if (side > 0) {
        P.tube([[0, 0, 0], [8, -30, 8], [2, -58, 28], [-8, -66, 44]], [12, 11, 10, 9.5], shirt, 7);
        P.ball(-10, -69, 48, 11, 10, 11, muzzle, 8, 5);
        P.cyl(-14, -84, 55, 9, 11, 26, 'cfe3e0', 12);
        P.box(-10, -72, 54, 24, 16, 18, 'e9e4d8', [.4, .3, 0]);
      } else {
        P.tube([[0, 0, 0], [-8, -30, 8], [-3, -58, 30], [4, -68, 50]], [12, 11, 10, 9.5], shirt, 7);
        P.ball(5, -71, 54, 11, 10, 11, muzzle, 8, 5);
      }
    });
    const armR = larm(1), armL = larm(-1);

    // ------------------------------------------------ hanging sign and bell
    for (const s of [-1, 1]) S.rod([s * 176, Y + 290, -50], [s * (s < 0 ? 292 : 236), Y + 290, -50], 2.6, tar, 5);
    const sign = c.part('pub sign', staff, [-258, Y + 289, -50], P => {
      for (const x of [-24, 24]) P.rod([x * .4, 0, 0], [x, -26, 0], .9, tar, 4);
      P.box(0, -50, 0, 66, 46, 5, '2d4a3c');
      P.box(0, -50, 0, 70, 50, 3.6, woodD);
      if(!hi){P.box(0,-50,3,41,9,2,cream);return;}
      for (const f of [-1, 1]) {
        const z = f * 2.9;
        P.box(-4, -50, z, 34, 3, 1, cream);
        for (let k = 0; k < 4; k++) P.box(-14 + k * 7, -50, z, 1.8, 15 - k * 2, 1, cream);
        P.ball(17, -50, z, 6, 6, 1, cream, 8, 3);
        P.tri2([-21, -50, z], [-30, -42, z], [-30, -58, z], cream);
      }
    });
    const bell = c.part('ship bell', staff, [226, Y + 289, -50], P => {
      P.box(0, -2, 0, 10, 5, 8, tar);
      if(!hi){P.cyl(0,-36,0,15,6,33,'c9953c',6);return;}
      P.lathe(0, -36, 0, [[17, 0], [15, 4], [11, 16], [9, 28], [4, 33], [0, 34]], 'c9953c', 12);
      P.ball(0, -36, 0, 4, 4, 4, '6d5122', 6, 3);
    });

    // ------------------------------------------------ the ferry
    // Moored on the viewer's left, bow to the arena, starboard to the pontoon.
    const fx = -350, fz = -60, hullSt = [{z: -150, w: 46, d: 40, y: 30}, {z: -125, w: 55, d: 44, y: 28}, {z: -40, w: 58, d: 46, y: 27},
      {z: 50, w: 56, d: 46, y: 28}, {z: 110, w: 42, d: 42, y: 31}, {z: 140, w: 20, d: 34, y: 35}, {z: 154, w: 3, d: 24, y: 37}];
    const boat = !hi ? null : c.part('harbour ferry', staff, [fx, 0, fz], P => {
      loft(P, hullSt, 10, 'f1ebe0', '8c5a3a', '9d2f36', 6);
      for (const s of [-1, 1]) P.tube(hullSt.map(q => [s * (max(1, q.w) + 1), q.y - 2, q.z]), 3, navy, 5);
      P.box(0, 52, -20, 84, 44, 150, 'e8e0cf');
      P.box(0, 77, -20, 96, 6, 162, navy);
      P.box(0, 98, 26, 66, 36, 50, 'e8e0cf');
      P.box(0, 119, 26, 74, 6, 58, navy);
      P.cyl(0, 80, -62, 13, 12, 58, 'e2dccd', 12);
      P.cyl(0, 118, -62, 12.7, 12.7, 10, '9d2f36', 12);
      P.cyl(0, 134, -62, 12.4, 11, 6, '1c1c22', 12);
      P.rod([0, 122, 40], [0, 190, 40], 2.2, '2a2a30', 5);
      P.tri2([0, 187, 40], [0, 171, 40], [-36, 180, 40], 'c8323c');
      for (const z of (t1 ? [-60, 40] : [-95, -25, 45])) for (const s of [-1, 1]) P.torus(s * 58, 17, z, 9, 4, '1d1d21', [0, 0, PI / 2], 12, 4);
      for (const s of [-1, 1]) {
        const m = P.mark();
        P.torus(s * 43.2, 54, -64, 11, 3.4, white, [0, 0, PI / 2], 14, 4);
        P.paint(m, p => floor((atan2(p[1] - 54, p[2] + 64) + PI) / (PI / 2)) % 2 ? red : null);
      }
      if (!t1) {
        for (const z of [-145, -125, -105, 70, 95, 120]) for (const s of [-1, 1]) P.rod([s * 46, 30, z], [s * 46, 48, z], 1.2, white, 4);
        for (const s of [-1, 1]) {
          P.tube([[s * 44, 48, -147], [s * 50, 48, -100]], 1.3, white, 4);
          P.tube([[s * 50, 48, 62], [s * 42, 48, 122], [s * 22, 48, 140]], 1.3, white, 4);
        }
      }
      // Mooring lines to the pontoon piles (in ferry space).
      P.tube([[40, 32, 118], [66, 44, 166], [88, 68, 202]], 2, rope, 4);
      P.tube([[40, 32, -140], [64, 30, -128], [88, 38, -112]], 2, rope, 4);
    });
    if(boat)c.part('ferry windows', boat, [0, 0, 0], P => {
      for (const s of [-1, 1]) {
        for (let k = 0; k < (t1 ? 3 : 6); k++) P.box(s * 42.6, 56, -84 + k * (t1 ? 48 : 24), 1.6, 15, 15, 'ffd27a');
        P.box(s * 33.6, 101, 26, 1.6, 13, 38, 'ffd27a');
      }
      P.box(0, 101, 51.6, 50, 13, 1.6, 'ffd27a');
    }, {glow: .8});

    // ------------------------------------------------ smoke
    const puffs = c.puff('pub smoke', 17, P => P.ball(0, 0, 0, 1, 1, 1, 'd8ccd0', 9, 6));
    const chimney = puffs.slice(0, 12), barSmoke = puffs.slice(12);

    // Shared state of the landlord's face.
    let tap = 0, look = 0;
    return S => {
      const t = S.t;
      if(boat){
        boat.pos[1] = S.water + 1.8 * sin(t * 1.25) + 3 * S.jolt * sin(t * 7);
        boat.rot[2] = .022 * sin(t * 1.05) + .05 * S.jolt * sin(t * 6.3);
        boat.rot[0] = .012 * sin(t * .83 + 1);
      }
      sign.rot[0] = .06 * sin(t * 1.3) + .32 * min(1, S.jolt) * sin(t * 5.2);
      bell.rot[0] = (.03 + .55 * S.win + .45 * S.gasp + .2 * min(1, S.jolt)) * sin(t * 5.5);
      regulars.forEach((p, i) => posePatron(p, S, i));
      // Landlord: polishes, pulls a pint now and then, raises the brows at
      // a blast, frets at a casualty and throws both arms up at the finish.
      const sur = clamp(S.jolt, 0, 1), w = S.win, ch = clamp(S.cheer, 0, 1);
      look = ease(look, clamp(atan2(S.look[0] - bx, S.look[2] - bz), -.6, .6), 2.5, S.dt);
      lhead.rot[1] = look;
      lhead.rot[0] = -.1 * sur + .03 * sin(t * .8) - .15 * w;
      lhead.rot[2] = .05 * sin(t * .5) + .1 * w * sin(t * 3.2);
      brows.forEach((b, i) => {
        const s = i ? 1 : -1;
        b.pos[1] = 50 + 6 * sur + 3 * w + 2 * S.gasp;
        b.rot[2] = -s * (.32 * S.gasp + .12 * w) + s * .1 * ch * (1 - S.gasp);
      });
      tap = pulse(wrap01(t / 7.5), 0, .22) * (1 - w);
      const polish = (1 - sur) * (1 - w);
      armR.rot[0] = .1 * cos(t * 4.2) * polish - 2.3 * w - .5 * sur;
      armR.rot[1] = .24 * sin(t * 4.2) * polish;
      armR.rot[2] = .45 * w;
      armL.rot[0] = .35 * tap - 2.3 * w - 1.1 * ch * (1 - w) * (.6 + .4 * sin(t * 7));
      armL.rot[2] = -.45 * w;
      torso.rot[2] = .03 * sin(t * .7) + w * .07 * sin(t * 3.2);
      torso.pos[1] = by + 5 * w * abs(sin(t * 3.2));
      drift(chimney, S, {x: 112, y: Y + 402, z: -150, period: 7, rise: 150, dx: -30, dz: 50, size: 9, grow: 1.6, alpha: .42, spread: 10});
      // The docker smokes. Small curls only: Unreal draws a wide veil as a dark ball in front of the faces.
      if (count > 2) drift(barSmoke, S, {x: 107, y: Y + 162, z: 52, period: 5, rise: 95, dx: 26, dz: 12, size: 3.6, grow: 1.6, alpha: .4, spread: 3});
    };
  };

  // ------------------------------------------------------------ backyard
  // A gnarled oak on its own grassy knoll with a treehouse in the fork, a
  // rope ladder, a tyre swing that kicks up at every blast and a sparrow
  // at the bird bath.
  SETS.backyard = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const bark = '5b3f2e', barkD = '3f2a1e', boards = 'b8834f', boardsD = '8f5f37', rope = 'c9a46a';
    const m0 = S.mark();
    S.lathe(0, 0, 0, [[215, -50], [205, 0], [178, 14], [130, 26], [60, 33], [0, 35]], '5b8c3b', 20);
    S.paint(m0, p => p[1] < 5 ? '5f4a33' : null);
    S.tube([[0, 20, -40], [8, 90, -44], [-6, 165, -36], [4, 220, -30], [0, 252, -30]], [44, 34, 29, 25, 22], bark, 10);
    for (let k = 0; k < 5; k++) {
      const a = k * TAU / 5 + .3, dx = cos(a), dz = sin(a);
      S.tube([[0, 50, -40], [dx * 42, 30, -40 + dz * 42], [dx * 80, 21, -40 + dz * 80]], [18, 12, 5], bark, 6);
    }
    const limbs = [
      [[0, 215, -32], [-60, 262, -30], [-128, 300, -12], [-176, 318, 10]],
      [[2, 225, -32], [56, 280, -58], [118, 318, -60], [160, 330, -44]],
      [[0, 240, -34], [-14, 300, -80], [-20, 350, -110]],
      [[3, 236, -28], [10, 300, -20], [4, 360, -14]],
      [[3, 205, -26], [62, 236, 8], [126, 252, 52], [180, 252, 78]],
    ];
    const lr = [[18, 14, 10, 7], [18, 14, 10, 7], [16, 12, 8], [17, 13, 9], [16, 12, 9, 7]];
    limbs.forEach((p, i) => S.tube(p, lr[i], bark, 8));
    const crown = [[-150, 330, -10, 78], [-70, 382, -40, 96], [30, 402, -62, 104], [122, 352, -50, 84], [172, 330, 18, 60],
      [-172, 362, -84, 70], [60, 452, -92, 82], [-60, 452, -72, 84], [0, 482, -30, 64], [150, 412, -100, 70], [104, 300, 26, 46], [182, 292, 88, 38]];
    const greens = ['3d7436', '4c8a3a', '2f6331', '5f9e42'];
    crown.slice(0, t1 ? 8 : crown.length).forEach(([x, y, z, r], i) => {
      if (CT.flora) { CT.flora.crown(S.b, [x, y, z], [r * 1.2, r * .95, r * 1.1], i, col(greens[i % 4])); return; }
      S.ball(x, y, z, r * 1.1, r * .82, r, greens[i % 4], 10, 7, [0, i, 0], true);
      if (hi) S.ball(x + r * .12, y + r * .38, z + r * .18, r * .62, r * .4, r * .56, i % 2 ? '79b54e' : '8cc257', 8, 5, [0, i * 2, 0], true);
    });
    // Treehouse in the fork.
    const tx = -40, tz = 26;
    S.box(tx, 204, tz, 160, 9, 122, 'a87448');
    S.rod([-4, 150, -16], [tx - 60, 200, tz + 52], 5, barkD, 6);
    S.rod([4, 150, -16], [tx + 62, 200, tz + 52], 5, barkD, 6);
    S.box(tx, 252, tz - 6, 112, 86, 84, boards);
    if (!t1) for (let k = 0; k < 7; k++) S.box(tx, 214 + k * 12, tz + 36.6, 113, 2, 1.5, boardsD);
    S.box(tx + 28, 236, tz + 36.8, 24, 46, 2, '3b2618');
    S.box(tx - 26, 258, tz + 36.8, 32, 28, 2.5, '7a4b2a');
    Gl.box(tx - 26, 258, tz + 37.8, 25, 21, 1.4, 'ffcf7a');
    S.box(tx - 26, 258, tz + 38.8, 2, 21, 1, '7a4b2a');
    S.box(tx - 26, 258, tz + 38.8, 25, 2, 1, '7a4b2a');
    for (const s of [-1, 1]) {
      S.box(tx, 303, tz - 6 + s * 27, 128, 6, 64, 'a2443a', [s * .507, 0, 0]);
      if (!t1) for (let k = 1; k <= 3; k++) {
        const u = k / 4;
        S.box(tx, 318 - 30 * u + 3.6, tz - 6 + s * 54 * u, 129, 1.6, 2.6, '7f3029', [s * .507, 0, 0]);
      }
      S.tri2([tx + s * 56, 295, tz - 48], [tx + s * 56, 295, tz + 36], [tx + s * 56, 318, tz - 6], boards);
    }
    for (const x of [tx + 28, tx + 52]) S.tube([[x, 204, tz + 61], [x + 1, 118, tz + 67], [x + 2, 30, tz + 73]], 1.8, rope, 4);
    const rungs = t1 ? 4 : 9;
    for (let k = 0; k < rungs; k++) { const u = (k + .5) / rungs; S.box(tx + 41, 204 - 172 * u, tz + 61 + 12 * u, 28, 3, 5, 'a87448'); }
    S.rod([tx - 62, 296, tz - 6], [tx - 62, 366, tz - 6], 1.8, '3a3a3a', 5);
    // Birdhouse on the trunk, lantern on the long limb.
    S.box(2, 140, -10, 26, 30, 22, 'd9c08a');
    for (const s of [-1, 1]) S.box(2 + s * 8, 159, -10, 19, 3, 26, 'a2443a', [0, 0, -s * .6]);
    S.ball(2, 144, 1.6, 5, 5, 1.6, '2a1a10', 8, 4);
    S.rod([2, 134, 1], [2, 134, 8], 1, barkD, 4);
    S.rod([-118, 297, -14], [-118, 276, -14], .9, '24232a', 4);
    lantern(S, Gl, -118, 252, -14, 1.2);
    if (hi) {
      const R = 184, rail = [[], []];
      for (let k = 0; k <= 18; k++) {
        const f = -1.15 + k * 2.3 / 18, x = R * sin(f), z = R * cos(f);
        S.box(x, 27, z, 7, 34, 3, 'efe8da', [0, f, 0]);
        S.cyl(x, 44, z, 5, 0, 7, 'efe8da', 4, [0, f, 0]);
        rail[0].push([x, 20, z]); rail[1].push([x, 36, z]);
      }
      for (const r of rail) S.tube(r, 1.6, 'd8d0c0', 4);
      S.cyl(-92, 25, 100, 14, 13, 24, '4e8f7a', 12);
      S.tube([[-80, 32, 104], [-64, 46, 112], [-56, 52, 116]], 2.6, '4e8f7a', 5);
      S.cyl(-56, 50, 116, 3, 6, 6, '3c7462', 8, [0, 0, -.8]);
      S.torus(-92, 52, 100, 10, 2, '3c7462', [PI / 2, 0, 0], 12, 3);
      S.lathe(96, 26, 92, [[17, 0], [10, 8], [7, 30], [9, 44], [24, 48], [28, 54]], 'b9b2a2', 14);
      S.cyl(96, 79.5, 92, 23, 23, 1, 'a9d6e8', 14);
      [[-150, 20, 46, 'e05a6b'], [140, 20, 34, 'f2c94c'], [-34, 26, 124, 'b27ad8']].forEach(([x, y, z, k]) => {
        S.cyl(x, y, z, 10, 13, 18, 'b5603a', 10);
        S.torus(x, y + 18, z, 13, 2, 'c8744a', undefined, 12, 3);
        for (let j = 0; j < 5; j++) {
          const a = j * 1.26, tip = [x + 7 * cos(a), y + 34 + 4 * (j % 2), z + 7 * sin(a)];
          S.rod([x, y + 16, z], tip, 1, '3e7a33', 3);
          S.ball(tip[0], tip[1], tip[2], 4.4, 3.4, 4.4, j % 2 ? 'f6efe2' : k, 6, 3);
        }
      });
    }
    // Moving pieces.
    const swing = c.part('tire swing', null, [150, 246, 64], P => {
      for (const s of [-1, 1]) P.rod([s * 5, 0, 0], [s * 12, -106, 0], 1.6, rope, 4);
      P.torus(0, -138, 0, 24, 9, '232326', [PI / 2, 0, 0], 16, 6);
    });
    const flag = c.part('treehouse pennant', null, [tx - 62, 364, tz - 6], P => P.tri2([0, 0, 0], [0, -18, 0], [-42, -9, 0], 'e2b23c'));
    const bird = hi ? c.part('sparrow', null, [118, 80, 92], P => {
      P.ball(0, 6, 0, 6, 5.5, 8.5, '8a6a4a', 8, 5);
      P.ball(0, 12, 6, 4.6, 4.6, 4.6, '6e5238', 8, 5);
      P.cyl(0, 12, 10, 1.6, 0, 4, 'e0a83c', 5, [PI / 2, 0, 0]);
      for (const s of [-1, 1]) {
        P.tri2([s * 5, 9, 2], [s * 7, 6, -7], [s * 4, 10, -9], '5e4630');
        P.ball(s * 3, 13, 9, 1, 1, 1, '1c1720', 5, 3);
      }
      P.tri2([0, 7, -8], [-3, 9, -15], [3, 9, -15], '5e4630');
    }) : null;
    let amp = .12, ph = 0, hopT = -9;
    return S => {
      const t = S.t, kick = min(1, S.jolt);
      amp = ease(amp, .12 + .32 * kick + .15 * S.win, kick > .2 ? 4 : .25, S.dt);
      ph += S.dt * 2.1;
      swing.rot[0] = amp * sin(ph);
      swing.rot[2] = .2 * amp * sin(ph * .5 + 1);
      swing.rot[1] = .2 * sin(t * .3);
      flag.rot[1] = .5 * sin(t * 2.3) + .2 * sin(t * 5.1) + .6 * S.win * sin(t * 9);
      if (bird) {
        if (S.jolt > .9 && t - hopT > 2) hopT = t;
        const f = t - hopT, fly = f < 1.6 ? sin(PI * f / 1.6) : 0;
        bird.pos[1] = 80 + 40 * fly + 3 * abs(sin(t * 7)) * pulse(wrap01(t / 5), .1, .35);
        bird.rot[1] = .5 * sin(t * .7) + fly * 2;
        bird.rot[0] = .25 * pulse(wrap01(t / 3.3), .2, .5);
      }
    };
  };

  // ------------------------------------------------------------ kitchen
  // A chrome loaf toaster on a painted butcher-block island in the milk.
  // It pops on a timer and early on any blast, with steam from the slots.
  SETS.kitchen = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const mint = '9ccfc3', mintD = '82b8ab', brass = 'd4a44a', blk = '1d1c22', chrome = 'c3ccd1', shine = 'eef3f5', cream = 'f3efe6';
    S.box(0, -24, 0, 222, 36, 146, '2b2a30');
    S.box(0, 82, 0, 236, 176, 160, mint);
    for (const s of [-1, 1]) {
      S.box(s * 56, 86, 80.5, 102, 140, 3, mintD);
      if (!t1) S.box(s * 56, 86, 82.4, 80, 118, 1.6, mint);
      S.ball(s * 12, 118, 84, 4.5, 4.5, 4, brass, 8, 5);
    }
    S.box(0, 160, 81, 230, 4, 2, mintD);
    S.box(0, 181, 0, 250, 22, 172, 'c99459');
    if (!t1) for (let k = 0; k < 7; k++) S.box(0, 181, -72 + k * 24, 251, 22.4, 8, 'b47d47');
    const ty = 192;
    S.box(0, ty + 5, -6, 150, 10, 86, blk);
    S.box(0, ty + 38, -6, 132, 56, 72, chrome);
    S.cyl(-66, ty + 66, -6, 36, 36, 132, chrome, 18, [0, 0, -PI / 2]);
    for (const s of [-1, 1]) {
      S.cyl(s > 0 ? 66 : -71, ty + 66, -6, 37, 37, 5, blk, 18, [0, 0, -PI / 2]);
      S.box(s * 68.5, ty + 38, -6, 5, 56, 74, blk);
    }
    for (const z of [-22, 10]) {
      S.box(0, ty + 101.6, z, 96, 1.6, 10, '151418');
      Gl.box(0, ty + 102.6, z, 88, .8, 4, 'ff7a2a');
    }
    S.box(-34, ty + 40, 30.6, 5, 44, .8, shine);
    S.box(-25, ty + 40, 30.6, 2, 44, .8, shine);
    S.box(71.6, ty + 48, -6, 1.2, 46, 6, '151418');
    Gl.ball(-46, ty + 20, 30.8, 3, 3, 1.6, 'ff3b30', 8, 4);
    S.tube([[-60, ty + 12, -42], [-92, ty + 8, -56], [-112, ty + 4, -30], [-118, ty + 2, 20], [-121, ty - 6, 70],
      [-122, 150, 84], [-118, 60, 86], [-104, -6, 92]], 3, '2a2a2e', 5);
    if (hi) {
      // Knife block, jam, butter, cruets and a tea towel over the door rail.
      S.ext([[0, 0], [44, 0], [44, 30], [0, 56]], 30, '8a5630', [100, ty, 56], [0, PI / 2, 0]);
      for (let k = 0; k < 4; k++) {
        const u = .12 + k * .24, z = 56 - 44 * u, y = ty + 56 - 26 * u;
        S.rod([100 - 9 + k * 6, y - 2, z], [100 - 9 + k * 6, y + 16, z + 7], 2.6, k % 2 ? '2a2a2e' : '5a3420', 5);
      }
      S.cyl(-100, ty, 56, 14, 14, 30, 'b83248', 12);
      const m = S.mark();
      S.cyl(-100, ty + 30, 56, 15, 15, 5, cream, 12);
      S.paint(m, p => (floor((atan2(p[2] - 56, p[0] + 100) + PI) / (PI / 6)) % 2) ? 'c22d38' : null);
      S.rod([-96, ty + 20, 56], [-90, ty + 46, 50], 1.4, 'cfd6da', 4);
      S.cyl(0, ty, 60, 30, 26, 4, cream, 16);
      S.box(0, ty + 10, 60, 34, 14, 20, 'f7df86');
      S.box(14, ty + 18, 64, 40, 1.4, 5, 'cfd6da', [0, .4, .1]);
      for (const [x, z, k] of [[-62, 60, cream], [-44, 68, '2a2a2e']]) S.lathe(x, ty, z, [[7, 0], [8, 4], [7, 18], [5, 22], [0, 24]], k, 10);
      S.box(56, 112, 86, 50, 70, 2, 'e86449');
      for (const y of [92, 132]) S.box(56, y, 87.4, 50.4, 5, 1, cream);
    }
    const shape = [[-40, -34], [40, -34], [40, 22], [34, 34], [18, 40], [0, 36], [-18, 40], [-34, 34], [-40, 22]];
    const slices = [-22, 10].map(z => c.part('toast', null, [0, ty + 75, z], P => {
      P.ext(shape, 9, 'e8b56a', [0, 0, 0], undefined, 'a0602a');
      P.ext(shape.map(([x, y]) => [x * .8, y * .8 - 2]), 9.6, 'c4853f', [0, 0, 0]);
    }));
    const lever = c.part('toaster lever', null, [74, ty + 70, -6], P => { P.box(2, 0, 0, 5, 4, 5, '151418'); P.box(9, 0, 0, 12, 9, 14, blk); });
    const dial = c.part('toaster dial', null, [40, ty + 30, 30], P => {
      P.cyl(0, 0, 0, 10, 9, 5, blk, 12, [PI / 2, 0, 0]);
      P.box(0, 5, 5.4, 2.4, 9, 1.4, cream);
    });
    const steam = c.puff('toast steam', 10, P => P.ball(0, 0, 0, 1, 1, 1, 'f4f0ea', 9, 6));
    const PERIOD = 9;
    let tau = 5;
    return S => {
      tau += S.dt;
      if (tau > PERIOD || (S.jolt > .8 && tau > 4.2)) tau = 0;
      const fl = min(1, tau), arc = tau < 1 ? 4 * fl * (1 - fl) : 0, down = smooth(3.6, 4, tau);
      slices.forEach((n, i) => {
        n.pos[1] = ty + 75 + 78 * arc * (i ? .86 : 1) - 32 * down;
        n.rot[0] = tau < 1 ? (i ? -.7 : .7) * sin(PI * fl) : 0;
        n.rot[2] = tau < 1 ? (i ? .3 : -.25) * sin(PI * fl) : 0;
      });
      lever.pos[1] = ty + 70 - 40 * down;
      dial.rot[2] = -2.4 * down * (1 - clamp((tau - 4) / (PERIOD - 4), 0, 1));
      drift(steam, S, {x: 0, y: ty + 104, z: -6, period: 3.2, rise: 90, dz: 10, spread: 70, size: 8, alpha: .34 * (tau < 3 ? 1 - tau / 3 : 0) + .1 * down});
    };
  };

  // ------------------------------------------------------------ rooftops
  // A cedar water tower on iron stilts above a brick block rising from the
  // canal: spinning turbine vents, a cat weathervane, a blinking aviation
  // light and a black cat dangling its tail from the catwalk.
  SETS.rooftops = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const brick = '7b3a30', brickD = '5e2b24', stone = 'b8a38a', iron = '2d3038', cedar = 'a7764b', cedarD = '7d5434', cat = '18171c';
    S.box(0, 6, 0, 258, 22, 218, '45403e');
    S.box(0, 92, 0, 250, 166, 210, brick);
    S.box(0, 178, 0, 264, 10, 224, stone);
    for (const [x, z, w, d] of [[0, 104, 250, 6], [0, -104, 250, 6], [122, 0, 6, 210], [-122, 0, 6, 210]]) S.box(x, 192, z, w, 18, d, brickD);
    if (!t1) for (let k = 1; k < 9; k++) S.box(0, 9 + k * 18.4, 105.3, 250.4, 1.3, .8, brickD);
    const lit = [1, 0, 1, 0, 1, 1];
    [[-80, 62], [0, 62], [80, 62], [-80, 132], [0, 132], [80, 132]].forEach(([x, y], i) => {
      S.box(x, y, 105.6, 42, 54, 3, '3b2c28');
      S.box(x, y - 29, 107.5, 48, 5, 8, stone);
      S.box(x, y + 29, 106.5, 46, 6, 5, stone);
      (lit[i] ? Gl : S).box(x, y, 107.4, 34, 46, 1.2, lit[i] ? (i % 2 ? 'ffb760' : 'ffd98a') : '1b2433');
      S.box(x, y, 108.3, 2, 46, 1, '3b2c28');
      S.box(x, y + 4, 108.3, 34, 2, 1, '3b2c28');
    });
    if (hi) {
      for (const y of [92, 162]) {
        S.box(-80, y, 126, 76, 3, 38, iron);
        for (const h of [0, 18]) S.rod([-118, y + h, 145], [-42, y + h, 145], 1.2, iron, 4);
        for (const x of [-118, -80, -42]) S.rod([x, y, 145], [x, y + 18, 145], 1.2, iron, 4);
      }
      S.beam([-60, 94, 126], [-104, 160, 126], 14, 2, iron);
      S.box(30, 205, -82, 44, 44, 34, brickD);
      for (const s of [-1, 1]) S.cyl(30 + s * 10, 227, -82, 7, 6, 18, 'b5603a', 8);
    }
    // Iron stilts, catwalk and the cedar tank.
    const R0 = 62, R1 = 50, top = 330, Ry = y => R0 + (R1 - R0) * (y - 183) / (top - 183);
    const C = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    for (const [sx, sz] of C) S.rod([sx * R0, 183, sz * R0], [sx * R1, top, sz * R1], 4.5, iron, 6);
    if (!t1) for (let i = 0; i < 4; i++) {
      const A = C[i], B = C[(i + 1) % 4];
      for (const [y0, y1] of [[190, 258], [258, 324]]) {
        S.rod([A[0] * Ry(y0), y0, A[1] * Ry(y0)], [B[0] * Ry(y1), y1, B[1] * Ry(y1)], 1.6, iron, 4);
        S.rod([B[0] * Ry(y0), y0, B[1] * Ry(y0)], [A[0] * Ry(y1), y1, A[1] * Ry(y1)], 1.6, iron, 4);
      }
    }
    S.cyl(0, top, 0, 98, 98, 5, '3a3d45', 24);
    S.lathe(0, top + 5, 0, [[72, 0], [75, 10], [75, 100], [72, 110]], cedar, 24);
    if (!t1) for (let k = 0; k < 18; k++) { const a = k * TAU / 18; S.box(75.4 * cos(a), top + 55, 75.4 * sin(a), 2.6, 96, 1.6, cedarD, [0, -a - PI / 2, 0]); }
    for (const y of [18, 44, 70, 96]) S.torus(0, top + 5 + y, 0, 76.4, 1.8, iron, undefined, 28, 4);
    S.cyl(0, top + 113, 0, 84, 6, 60, '4f4440', 20);
    S.cyl(0, top + 172, 0, 6, 3, 14, iron, 8);
    if (!t1) {
      for (let k = 0; k < 16; k++) { const a = k * TAU / 16; S.rod([96 * cos(a), top + 5, 96 * sin(a)], [96 * cos(a), top + 30, 96 * sin(a)], 1.2, iron, 4); }
      S.torus(0, top + 30, 0, 96, 1.4, iron, undefined, 32, 4);
      S.torus(0, top + 18, 0, 96, 1, iron, undefined, 32, 3);
      for (const z of [18, 42]) S.rod([114, 183, z], [100, top, z], 1.6, iron, 4);
      for (let k = 0; k < 10; k++) { const y = 196 + k * 14, x = 114 - 14 * (y - 183) / (top - 183); S.rod([x, y, 18], [x, y, 42], 1.1, iron, 3); }
    }
    // The rooftop cat on the catwalk, eyes catching the light.
    S.ball(0, top + 18, 86, 11, 14, 10, cat, 8, 5);
    S.ball(0, top + 36, 89, 9, 8.5, 8.5, cat, 8, 5);
    for (const s of [-1, 1]) {
      S.cyl(s * 5, top + 41, 88, 3.6, 0, 8, cat, 5, [0, 0, -s * .3]);
      Gl.ball(s * 3.4, top + 37, 96.6, 1.7, 1.4, 1, 'e9ff7a', 6, 3);
    }
    S.rod([-90, 183, -70], [-90, 300, -70], 2, iron, 5);
    if (!t1) for (let k = 0; k < 4; k++) S.rod([-114 + k * 3, 262 + k * 10, -70], [-66 - k * 3, 262 + k * 10, -70], 1.2, iron, 4);
    // Moving pieces.
    const ctail = c.part('rooftop cat tail', null, [8, top + 8, 92], P => P.tube([[0, 0, 0], [6, -2, 8], [8, -18, 12], [4, -36, 14]], [2.6, 2.4, 2.2, 1.8], cat, 5));
    const beacon = c.part('aviation light', null, [-90, 304, -70], P => P.ball(0, 0, 0, 5, 5, 5, 'ff3242', 8, 5));
    const vents = [[-96, 74], [96, 74], [92, -78]].map(([x, z]) => {
      S.cyl(x, 183, z, 14, 13, 22, '9aa1a8', 10);
      return c.part('turbine vent', null, [x, 205, z], P => {
        const n = t1 ? 6 : 10;
        for (let k = 0; k < n; k++) {
          const a = k * TAU / n, p = (r, y, d) => [cos(a + d) * r, y, sin(a + d) * r];
          P.tube([p(14, 0, 0), p(19, 10, .35), p(15, 21, .7), p(4, 28, 1)], 2, 'c6ccd2', 3);
        }
        P.cyl(0, 0, 0, 15, 15, 3, '9aa1a8', 10);
        P.ball(0, 28, 0, 6, 4, 6, '9aa1a8', 8, 4);
      });
    });
    const catShape = [[-10, 0], [12, 0], [13, 6], [10, 14], [12, 22], [13, 30], [10, 27], [7, 30], [5, 24], [4, 14], [-2, 10], [-12, 12], [-16, 6]];
    const vane = c.part('weathervane', null, [0, top + 186, 0], P => {
      P.rod([0, -4, 0], [0, 10, 0], 1.6, iron, 4);
      P.box(0, 0, 0, 64, 2.4, 2.4, iron);
      P.cyl(32, 0, 0, 5, 0, 12, iron, 4, [0, 0, -PI / 2]);
      for (const s of [-1, 1]) P.tri2([-32, 0, 0], [-42, s * 8, 0], [-38, 0, 0], iron);
      P.ext(catShape, 2, iron, [-4, 2, 0], undefined, undefined, [1.4, 1.4, 1]);
    });
    let spin = 0, vaneA = 0;
    return S => {
      const t = S.t, kick = min(1, S.jolt);
      spin += S.dt * (2.2 + 9 * kick + 4 * S.win);
      vents.forEach((n, i) => { n.rot[1] = spin * (1 + i * .13) + i; });
      vaneA = ease(vaneA, .7 * sin(t * .11) + .25 * sin(t * .37) + 1.6 * kick * sin(t * 3), 1.5, S.dt);
      vane.rot[1] = vaneA;
      beacon.emissive = .1 + 1.2 * pulse(wrap01(t / 1.6), 0, .25);
      ctail.rot[0] = .18 * sin(t * 1.4);
      ctail.rot[2] = .25 * sin(t * .9) + .4 * S.win * sin(t * 6);
    };
  };

  // ------------------------------------------------------------ harbor
  // A Dutch double drawbridge on stone piers. Overhead balance beams and
  // chains lift the leaves on a timetable so a little tug can steam
  // through. Gates and signal lamps follow the cycle; a keeper's hut smokes.
  SETS.harbor = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const stone = '8d8a84', stoneD = '6d6a66', stoneL = 'a7a39b', iron = '2c3340', plank = '7a5536', green = '2e5e57', white = 'eee8dc', red = 'b8343a';
    const dY = 64;
    for (const s of [-1, 1]) {
      const px = s * 115;
      S.box(px, 0, 0, 90, 128, 120, stone);
      S.box(px, 66, 0, 96, 6, 126, stoneL);
      S.cyl(px, -64, 60, 45, 45, 128, stone, 4, [0, PI / 4, 0]);
      if (!t1) {
        for (let k = 0; k < 6; k++) S.box(px, -20 + k * 14, 60.4, 90.4, 1.4, 1, stoneD);
        for (let k = 0; k < 5; k++) S.box(px + s * 42, -16 + k * 16, 60.6, 7, 12, 1.4, k % 2 ? stoneL : stoneD);
      }
      S.box(s * 195, dY - 3, 0, 70, 8, 74, plank);
      for (const z of [-34, 34]) S.box(s * 195, dY - 12, z, 70, 12, 4, green);
      S.box(s * 265, 0, 0, 70, 128, 156, stone);
      S.box(s * 265, 66, 0, 76, 6, 162, stoneL);
      // Portal posts carrying the balance-beam axle.
      for (const z of [-40, 40]) S.box(s * 78, dY + 68, z, 9, 136, 9, green);
      S.box(s * 78, dY + 130, 0, 12, 8, 92, green);
      for (const z of [-40, 40]) S.rod([s * 78, dY + 4, z], [s * 108, dY + 4, z * .4], 2, green, 4);
      if (!t1) for (const z of [-36, 36]) {
        S.rod([s * 160, dY + 18, z], [s * 230, dY + 18, z], 1.4, white, 4);
        for (let k = 0; k < 4; k++) S.rod([s * (160 + k * 23), dY, z], [s * (160 + k * 23), dY + 18, z], 1.2, white, 4);
      }
      for (const z of [-62, 62]) {
        S.cyl(s * 290, 69, z, 7, 6, 12, iron, 8);
        S.ball(s * 290, 82, z, 8, 4, 8, iron, 8, 3);
      }
    }
    // Keeper's hut on the left quay and a lamp post on the right.
    S.box(-265, 96, -52, 56, 54, 46, 'd9cdb4');
    S.cyl(-265, 123, -52, 44, 4, 26, red, 4, [0, PI / 4, 0]);
    S.box(-265, 92, -28.6, 24, 18, 2, '3b3a3a');
    Gl.box(-265, 92, -27.4, 20, 14, 1.2, 'ffcf7a');
    S.box(-252, 140, -60, 8, 26, 8, '3b3a3a');
    S.rod([290, 69, 30], [290, 160, 30], 2.4, iron, 6);
    lantern(S, Gl, 290, 158, 30, 1.2);
    if (hi) {
      for (let k = 0; k < 3; k++) {
        const x = 248 + (k % 2) * 30 + floor(k / 2) * 15, y = 69 + floor(k / 2) * 26, z = -50;
        S.box(x, y + 1, z, 28, 2, 40, '6d4a2a');
        for (let j = 0; j < 3; j++) S.torus(x, y + 13, z - 14 + j * 14, 12, 1.1, '6d4a2a', [PI / 2, 0, 0], 10, 3);
        S.rod([x, y + 25, z - 20], [x, y + 25, z + 20], 1, '6d4a2a', 3);
      }
      S.rod([-300, 69, 50], [-300, 140, 50], 2, plank, 5);
      S.rod([-230, 69, 50], [-230, 140, 50], 2, plank, 5);
      for (let k = 0; k < 7; k++) S.rod([-300, 72 + k * 10, 50], [-230, 72 + k * 10 + 4 * sin(k), 50], .6, '4f6a5e', 3);
      for (let k = -3; k <= 3; k++) S.rod([-265 + k * 10, 138, 50], [-265 + k * 10 + 3, 72, 50], .6, '4f6a5e', 3);
      for (let k = 0; k < 4; k++) S.torus(-238, 70 + k * 3.6, -10, 15 - k * 1.4, 2.4, 'c2a06a', undefined, 14, 4);
    }
    // Leaves, balance beams, chains, gates and signals.
    const leaves = [], frames = [], chains = [], gates = [];
    for (const s of [-1, 1]) {
      leaves.push(c.part('bridge leaf', null, [s * 70, dY, 0], P => {
        P.box(-s * 35, -3, 0, 70, 8, 74, plank);
        for (const z of [-34, 34]) P.box(-s * 35, -12, z, 70, 12, 4, green);
        if (!t1) for (let k = 0; k < 6; k++) P.box(-s * (6 + k * 12), 1.4, 0, 1.4, .6, 72, '5d3f27');
        for (const z of [-36, 36]) {
          P.rod([0, 18, z], [-s * 70, 18, z], 1.4, white, 4);
          for (let k = 0; k < 3; k++) P.rod([-s * (10 + k * 25), 0, z], [-s * (10 + k * 25), 18, z], 1.2, white, 4);
        }
      }));
      frames.push(c.part('balance beam', null, [s * 78, dY + 136, 0], P => {
        for (const z of [-50, 50]) P.box(0, 0, z, 156, 7, 6, white);
        for (const x of [-70, 70]) P.box(x, 0, 0, 6, 7, 106, white);
        for (const z of [-50, 50]) { P.rod([-70, 0, z], [0, 14, z], 1.4, white, 4); P.rod([70, 0, z], [0, 14, z], 1.4, white, 4); }
        P.box(s * 66, -10, 0, 24, 22, 70, '3a4a4a');
      }));
      chains.push(c.part('bridge chains', null, [s * 70 - s * 70, dY, 0], P => {
        for (const z of [-34, 34]) P.rod([0, 0, z], [0, 136, z], 1.1, iron, 4);
      }));
      gates.push(c.part('barrier gate', null, [s * 168, dY + 12, -37], P => {
        const m = P.mark();
        P.box(0, 0, 37, 4, 4, 74, white);
        P.paint(m, p => floor((p[2] + 37) / 12.4) % 2 ? red : null);
        P.box(0, 0, 0, 7, 7, 7, iron);
      }));
      S.box(s * 168, dY + 6, -40, 8, 12, 8, iron);
    }
    const lamp = [['ff3242', -30], ['57f27a', -14]].map(([k, z]) => {
      S.box(78, dY + 146, z, 6, 4, 6, iron);
      return c.part('signal lamp', null, [78, dY + 154, z], P => P.ball(0, 0, 0, 5, 5, 5, k, 8, 5));
    });
    const tugSt = [{z: -44, w: 15, d: 16, y: 14}, {z: -30, w: 19, d: 18, y: 13}, {z: 10, w: 19, d: 18, y: 13}, {z: 34, w: 12, d: 15, y: 16}, {z: 46, w: 2, d: 10, y: 18}];
    const tug = c.part('channel tug', null, [0, 0, -260], P => {
      loft(P, tugSt, 8, '2f4f6f', plank, '8e2f2f', 3);
      P.box(0, 26, -8, 24, 22, 30, 'e8e0cf');
      P.box(0, 38, -8, 28, 3, 34, '1e2b44');
      P.cyl(0, 38, -18, 5, 5, 22, 'e0b13f', 8);
      P.cyl(0, 58, -18, 5.2, 5.2, 5, '1c1c22', 8);
      P.rod([0, 38, 8], [0, 120, 8], 1.4, '2a2a30', 4);
      P.tri2([0, 116, 8], [0, 104, 8], [-20, 110, 8], 'e2b23c');
      for (const z of [-20, 4]) for (const s of [-1, 1]) P.torus(s * 19, 9, z, 4, 2, '1d1d21', [0, 0, PI / 2], 8, 3);
    });
    const dinghy = hi ? c.part('moored dinghy', null, [-112, 0, 96], P => {
      loft(P, [{z: -26, w: 12, d: 9, y: 8}, {z: 0, w: 15, d: 11, y: 7}, {z: 22, w: 9, d: 9, y: 10}, {z: 30, w: 1, d: 6, y: 12}], 6, 'e8dcc2', '7a5536', '3b6a6a', 2);
      P.box(0, 6, -4, 26, 2, 7, '7a5536');
      P.rod([-10, 7, -10], [-30, 2, 16], 1, '9a7a52', 3);
      P.tube([[0, 10, 30], [2, 30, 18], [2, 62, -34]], .9, 'c2a06a', 3);
    }) : null;
    const smoke = c.puff('keeper smoke', 9, P => P.ball(0, 0, 0, 1, 1, 1, 'd8d2ce', 8, 5));
    return S => {
      const t = S.t, u = t % 42, hold = S.win > .5;
      const lift = hold ? 1 : smooth(5, 11, u) * (1 - smooth(25, 31, u));
      const gate = hold ? 1 : smooth(1, 3, u) * (1 - smooth(31, 33, u));
      const th = 1.2 * lift + .012 * min(1, S.jolt) * sin(t * 30);
      [-1, 1].forEach((s, i) => {
        leaves[i].rot[2] = -s * th;
        frames[i].rot[2] = -s * th;
        chains[i].pos[0] = s * 70 - s * 70 * cos(th);
        chains[i].pos[1] = dY + 70 * sin(th);
        gates[i].rot[0] = -(PI / 2) * (1 - gate);
      });
      const busy = lift > .01 || gate > .5;
      lamp[0].emissive = busy ? .3 + 1.1 * pulse(wrap01(t / 1.2), 0, .5) : .05;
      lamp[1].emissive = busy ? .05 : 1.1;
      tug.visible = !hold && u > 8 && u < 27;
      tug.pos[2] = -260 + 380 * clamp((u - 8) / 19, 0, 1);
      tug.pos[1] = S.water + 1.2 * sin(t * 2.1);
      tug.rot[2] = .03 * sin(t * 1.6);
      if (dinghy) {
        dinghy.pos[1] = S.water + 1.4 * sin(t * 1.5) + 3 * S.splash * sin(t * 6);
        dinghy.rot[0] = .04 * sin(t * 1.1); dinghy.rot[2] = .06 * sin(t * 1.3 + 1);
        dinghy.rot[1] = .1 * sin(t * .2);
      }
      drift(smoke, S, {x: -252, y: 156, z: -60, period: 6, rise: 110, dx: -20, dz: -30, size: 6, grow: 1.6, alpha: .38});
    };
  };

  // ------------------------------------------------------------ lounge
  // Grandma's rocking chair on a braided rug, facing the match: a knitted
  // throw, a half-finished scarf, the yarn basket, a reading lamp with a
  // steaming cup and a cat tree with a dangling toy mouse.
  SETS.lounge = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const oak = '7a4a2e', oakD = '5a3420', plaid = 'b0413e', throwC = 'e0b45a', cream = 'f3efe6';
    if (t1) S.cyl(0, 0, 10, 150, 150, 2, '9c5a48', 24);
    else {
      ['9c5a48', 'd6a85c', '4f7f86', 'b8695a', 'e3cfa6', '6b4f7a'].forEach((k, i) => S.torus(0, 1.5, 10, 140 - i * 22, 9, k, undefined, 40 - i * 4, 4, [1, .3, .86]));
      S.cyl(0, 0, 10, 22, 22, 2.6, '9c5a48', 12);
    }
    const tx = -105, tz = -18;
    S.lathe(tx, 0, tz, [[24, 0], [20, 4], [7, 12], [5, 60], [8, 92], [5, 96]], oakD, 12);
    S.cyl(tx, 96, tz, 34, 34, 5, oak, 18);
    S.lathe(tx + 8, 101, tz - 6, [[14, 0], [13, 6], [6, 22], [5, 40]], 'c9b48a', 12);
    S.rod([tx + 8, 140, tz - 6], [tx + 8, 168, tz - 6], 1.6, 'b89a5a', 5);
    Gl.cyl(tx + 8, 150, tz - 6, 30, 16, 30, 'ffd9a0', 14);
    S.cyl(tx - 14, 101, tz + 14, 11, 11, 1.6, cream, 12);
    S.cyl(tx - 14, 102.6, tz + 14, 6, 8, 10, cream, 12);
    S.torus(tx - 5, 108, tz + 14, 3.4, 1.2, cream, [0, 0, PI / 2], 8, 3);
    // Yarn basket with needles.
    S.lathe(95, 0, 36, [[26, 0], [32, 10], [34, 30], [36, 34]], 'b08a55', 14);
    if (!t1) for (let k = 0; k < 3; k++) S.torus(95, 8 + k * 9, 36, 30 + k * 1.6, 1.4, '8a6a3e', undefined, 16, 3);
    S.torus(95, 34, 36, 35, 2.4, '8a6a3e', undefined, 16, 4);
    [[86, 34, 30, 14, 'c2443e'], [104, 32, 40, 13, '4f7f86'], [94, 36, 48, 12, 'e0b45a'], [100, 44, 28, 11, '7d5ea0']].forEach(([x, y, z, r, k], i) => {
      S.ball(x, y, z, r, r, r, k, 10, 6);
      if (hi) for (let j = 0; j < 2; j++) S.torus(x, y, z, r * .98, .9, k, [i + j * 1.3, j * .7, i * .5], 14, 3);
    });
    S.rod([92, 40, 30], [70, 80, 10], 1, 'd8d8d8', 4);
    S.rod([96, 42, 32], [82, 86, 8], 1, 'd8d8d8', 4);
    for (const p of [[70, 80, 10], [82, 86, 8]]) S.ball(p[0], p[1], p[2], 2.4, 2.4, 2.4, 'c2443e', 6, 3);
    let mouse = null;
    if (hi) {
      // Footstool and the cat tree.
      S.ball(-10, 30, 112, 34, 10, 26, '4f7f86', 12, 5);
      for (const a of [-1, 1]) for (const b of [-1, 1]) S.rod([-10 + a * 24, 0, 112 + b * 16], [-10 + a * 22, 24, 112 + b * 14], 2.4, oak, 5);
      const cx = -140, cz = -40;
      S.cyl(cx, 0, cz, 46, 46, 8, '8a7b6a', 16);
      S.cyl(cx, 8, cz, 11, 11, 190, 'c9ad7a', 10);
      const sp = [];
      for (let k = 0; k <= 60; k++) { const a = k * .7; sp.push([cx + 11.6 * cos(a), 12 + k * 1.6, cz + 11.6 * sin(a)]); }
      S.tube(sp, 1.4, 'a88a5a', 3);
      S.cyl(cx, 110, cz, 38, 38, 8, '8a7b6a', 16);
      S.cyl(cx, 198, cz, 34, 30, 8, '8a7b6a', 16);
      S.torus(cx, 210, cz, 28, 7, '8a7b6a', undefined, 16, 5);
      S.rod([cx + 26, 206, cz + 12], [cx + 34, 200, cz + 14], 1, '2a2a2e', 3);
      mouse = c.part('toy mouse', null, [cx + 34, 200, cz + 14], P => {
        P.rod([0, 0, 0], [0, -60, 0], .5, 'e8e0d0', 3);
        P.ball(0, -66, 0, 5, 4.4, 8, '9a9aa2', 8, 4);
        for (const s of [-1, 1]) P.ball(s * 3.6, -62, 4, 2.4, 2.4, 1, 'e88a96', 6, 3);
        P.tube([[0, -66, -8], [3, -70, -14], [0, -74, -18]], .6, 'e88a96', 3);
      });
    }
    // The rocking chair rolls on its curved runners about the arc centre.
    const RR = 150, F = -RR;
    const chair = c.part('rocking chair', null, [0, RR, 0], P => {
      for (const s of [-1, 1]) {
        const arc = [];
        for (let k = 0; k <= 8; k++) { const a = -.5 + k / 8; arc.push([s * 42, -(RR - 5) * cos(a), (RR - 5) * sin(a)]); }
        P.tube(arc, 5, oakD, 5);
        P.rod([s * 42, F + 10, -38], [s * 40, F + 62, -34], 3.6, oak, 6);
        P.rod([s * 42, F + 10, 38], [s * 40, F + 62, 34], 3.6, oak, 6);
        P.tube([[s * 40, F + 62, -36], [s * 41, F + 140, -52], [s * 40, F + 196, -64]], 3.6, oak, 6);
        P.tube([[s * 40, F + 104, -44], [s * 44, F + 108, 0], [s * 44, F + 100, 34]], 3.4, oak, 6);
        P.rod([s * 44, F + 62, 34], [s * 44, F + 100, 34], 2.6, oak, 5);
        P.ball(s * 40, F + 199, -65, 4.6, 4.6, 4.6, oakD, 6, 4);
      }
      P.box(0, F + 64, 0, 88, 6, 76, oak);
      P.tube([[-40, F + 190, -62], [0, F + 196, -66], [40, F + 190, -62]], 4, oak, 6);
      for (let k = -2; k <= 2; k++) P.rod([k * 14, F + 66, -36], [k * 14, F + 188, -62], 1.8, oak, 4);
      P.ball(0, F + 71, 2, 40, 7, 34, plaid, 10, 5);
      P.box(0, F + 150, -51, 84, 72, 4, throwC, [-.206, 0, 0]);
      P.box(0, F + 190, -58, 86, 8, 14, throwC, [-.206, 0, 0]);
      if (!t1) for (let k = 0; k < 4; k++) P.box(0, F + 122 + k * 16, -54.5 + k * 3.3, 84.6, 4, 1.4, k % 2 ? plaid : cream, [-.206, 0, 0]);
      P.box(16, F + 76, 22, 30, 3, 40, 'c2443e', [0, .3, 0]);
      P.rod([2, F + 78, 34], [34, F + 80, 6], .9, 'd8d8d8', 3);
    });
    const steam = c.puff('tea steam', 7, P => P.ball(0, 0, 0, 1, 1, 1, 'f4f0ea', 8, 5));
    let amp = .07, ph = 0;
    return S => {
      const t = S.t, kick = min(1, S.jolt);
      amp = ease(amp, .07 + .16 * kick + .1 * S.win + .05 * S.cheer, kick > .3 ? 3 : .3, S.dt);
      ph += S.dt * (1.6 + 1.2 * S.win);
      chair.rot[0] = amp * sin(ph);
      if (mouse) {
        mouse.rot[0] = .25 * sin(t * 1.9) + .4 * kick * sin(t * 6);
        mouse.rot[2] = .15 * sin(t * 1.3);
      }
      drift(steam, S, {x: tx - 14, y: 114, z: tz + 14, period: 4, rise: 50, dx: 8, spread: 6, size: 3.4, alpha: .3});
    };
  };

  // ------------------------------------------------------------ market
  // A coin-op kiddie ride by the entrance: a grinning orange fish bucking
  // on its spring with chasing marquee bulbs. Every blast feeds it a coin.
  SETS.market = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const red = 'c43c4a', chrome = 'c9d0d6', ink = '1c1a22', orange = 'f07a2b', fin = 'e85a1e', cream = 'f6e7c8';
    S.cyl(0, 0, 0, 78, 74, 30, red, 22);
    S.torus(0, 30, 0, 75, 3.4, chrome, undefined, 28, 4);
    S.cyl(0, 30, 0, 72, 72, 2, 'b8bec4', 22);
    if (!t1) for (let k = -2; k <= 2; k++) for (const r of [.785, -.785]) S.box(k * 22, 32.2, 0, 2.4, .4, 132 - abs(k) * 30, '9aa0a6', [0, r, 0]);
    S.box(0, 4, 77, 70, 8, 16, chrome);
    S.box(58, 50, 60, 26, 100, 24, red);
    S.box(58, 101, 60, 30, 4, 28, chrome);
    S.box(58, 76, 72.4, 4, 14, 1.4, ink);
    Gl.box(58, 90, 72.6, 14, 6, 1.2, '7dff9a');
    S.cyl(0, 32, 0, 9, 9, 30, chrome, 10);
    const coil = [];
    for (let k = 0; k <= 24; k++) { const a = k * .8; coil.push([13 * cos(a), 34 + k * 1.1, 13 * sin(a)]); }
    S.tube(coil, 2, '3a3a40', 4);
    if (hi) {
      crate(S, -112, 0, -36, 46, 'b58a55', '7a5532', .2);
      crate(S, -108, 46, -38, 40, 'c2965f', '7a5532', -.3);
      for (let k = 0; k < 6; k++) S.ball(-120 + (k % 3) * 12, 90 + floor(k / 3) * 8, -44 + (k % 2) * 12, 7, 7, 7, ['e8432f', 'f2c94c', '8fcf4a'][k % 3], 8, 4);
      for (const s of [-1, 1]) S.box(100, 32, 90 + s * 6, 34, 64, 2, 'f2c230', [s * .18, 0, 0]);
      S.box(100, 64, 90, 30, 4, 6, 'f2c230');
      S.ball(94, 48, 96.4, 3.4, 3.4, 1, ink, 6, 3);
      S.beam([96, 44, 96.4], [102, 32, 96.4], 2, 1, ink);
      S.beam([102, 32, 96.4], [112, 26, 96.4], 2, 1, ink);
      S.beam([102, 32, 96.4], [96, 22, 96.4], 2, 1, ink);
      S.beam([98, 40, 96.4], [90, 36, 96.4], 2, 1, ink);
      S.box(100, 18, 96.4, 26, 1.4, 1, ink);
      S.cyl(-92, 0, 82, 16, 19, 30, '3f6fb5', 12);
      S.box(-92, 32, 82, 30, 6, 14, '2b2a30');
      S.rod([-92, 30, 84], [-74, 150, 70], 2, 'c9d0d6', 5);
      for (let k = 0; k < 6; k++) S.tube([[-92 + (k - 2.5) * 3, 30, 84], [-90 + (k - 2.5) * 4, 14, 86 + k], [-88 + (k - 2.5) * 5, 2, 88]], 1.6, 'e6dcc6', 3);
    }
    const bulbs = [0, 1].map(j => c.part('marquee bulbs', null, [0, 0, 0], P => {
      for (let k = j; k < 24; k += 2) { const a = k * TAU / 24; P.ball(80 * cos(a), 16, 80 * sin(a), 3.6, 3.6, 3.6, j ? 'ffd36a' : 'ff7a5a', 6, 4); }
    }, {glow: .9}));
    const beacon = c.part('ride beacon', null, [58, 103, 60], P => { P.cyl(0, 0, 0, 6, 5, 10, 'ff9a2a', 10); P.ball(0, 10, 0, 5, 3, 5, 'ff9a2a', 8, 3); });
    const fish = c.part('rocking fish', null, [0, 62, 0], P => {
      const m = P.mark();
      P.lathe(0, 24, 0, [[0, -82], [26, -74], [44, -46], [50, -8], [45, 28], [30, 56], [10, 70], [0, 72]], orange, 16, [PI / 2, 0, 0], [1.02, 1, .82]);
      P.paint(m, p => p[1] < 12 ? cream : null);
      for (const [z, R] of [[-8, 50.5], [28, 45.5]]) P.torus(0, 24, z, R, 3, cream, [PI / 2, 0, 0], 20, 4, [1.02, 1, .83]);
      for (const s of [-1, 1]) {
        P.ball(s * 33, 40, 42, 13, 13, 11, 'fbfaf4', 10, 6);
        P.ball(s * 41, 40, 47, 6, 6.5, 4, ink, 8, 4);
        P.ball(s * 43, 43, 49, 1.8, 1.8, 1, 'ffffff', 5, 3);
        P.tri2([s * 44, 18, 0], [s * 72, 4, -14], [s * 48, 10, -26], fin);
        P.rod([s * 46, 10, 4], [s * 62, 8, 4], 2, chrome, 4);
      }
      P.tube([[-16, 16, 66], [0, 10, 71], [16, 16, 66]], 2.6, 'a32436', 4);
      P.ext([[0, 0], [40, 0], [26, 34], [6, 30]], 3, fin, [0, 60, -10], [0, PI / 2, 0]);
      P.ball(0, 64, -6, 24, 7, 30, '7a1d2a', 10, 5);
      P.rod([0, 62, 26], [0, 80, 26], 2, chrome, 4);
      P.tube([[-22, 74, 28], [-14, 80, 26], [14, 80, 26], [22, 74, 28]], 2.6, chrome, 5);
      for (const s of [-1, 1]) P.ball(s * 22, 74, 28, 3.4, 3.4, 3.4, ink, 6, 3);
    });
    const tail = c.part('fish tail', fish, [0, 24, -80], P => P.ext([[0, 0], [30, -26], [38, -20], [16, 0], [38, 20], [30, 26]], 4, fin, [0, 0, 0], [0, PI / 2, 0]));
    let run = 3, idle = 0, ph = 0;
    return S => {
      const t = S.t;
      if (S.jolt > .7 || S.cheer > .8) run = max(run, 8);
      idle += S.dt;
      if (idle > 24) { idle = 0; run = max(run, 6); }
      run = max(0, run - S.dt);
      const A = min(1.4, smooth(0, 1.2, run) + S.win);
      ph += S.dt * (2.4 + 1.4 * A);
      fish.rot[0] = .13 * A * sin(ph) + .02 * sin(t * .7);
      fish.rot[2] = .09 * A * sin(ph * .7 + 1);
      fish.pos[1] = 62 + 4 * A * abs(sin(ph));
      tail.rot[1] = (.25 + .3 * A) * sin(t * 4 + ph);
      const chase = floor(t * (A > .1 ? 6 : 1.5)) % 2;
      bulbs[0].emissive = chase ? 1.1 : .15;
      bulbs[1].emissive = chase ? .15 : 1.1;
      beacon.emissive = A > .1 ? .4 + .8 * pulse(wrap01(t * 1.5), 0, .5) : .1;
    };
  };

  // ------------------------------------------------------------ bath
  // A turned robe stand with a hooded cat-ear bathrobe that sways at every
  // blast, a striped towel, bath candles and a scale whose needle creeps
  // up with the damage dealt.
  SETS.bath = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const wood = '8a5a3a', chrome = 'c9d2d8', robe = 'f2a7b5', robe2 = 'f9e4dc', teal = '3fa7a0', enamel = 'eee9df';
    S.box(0, 1, 30, 170, 2, 110, '7fc7c0');
    if (!t1) {
      for (let k = -8; k <= 8; k++) for (const s of [-1, 1]) S.box(k * 10, .8, 30 + s * 59, 2.4, 1.6, 10, 'e9f6f4');
      for (let k = 0; k < 3; k++) S.box(0, 2.2, 6 + k * 24, 150, .6, 4, 'e9f6f4');
    }
    for (let k = 0; k < 3; k++) {
      const a = k * TAU / 3 - PI / 2;
      S.tube([[0, 14, 0], [cos(a) * 30, 8, sin(a) * 30], [cos(a) * 54, 3, sin(a) * 54]], [6, 5, 4], wood, 5);
      S.ball(cos(a) * 56, 3, sin(a) * 56, 6, 4, 6, wood, 6, 3);
    }
    S.lathe(0, 0, 0, [[12, 0], [14, 14], [7, 24], [6, 120], [8, 128], [5.5, 136], [5.5, 300], [8, 308], [5, 316], [9, 330], [0, 342]], wood, 12);
    for (let k = 0; k < 4; k++) {
      const a = k * PI / 2, x = cos(a), z = sin(a);
      S.tube([[x * 5, 318, z * 5], [x * 18, 322, z * 18], [x * 26, 318, z * 26], [x * 27, 308, z * 27]], 2, chrome, 4);
      S.ball(x * 27, 307, z * 27, 3, 3, 3, chrome, 6, 3);
    }
    S.box(-30, 258, 0, 4, 100, 46, teal, [0, 0, .06]);
    S.box(-27, 314, 0, 8, 6, 46, teal);
    for (const y of [222, 230]) S.box(-29, y, 0, 4.6, 3, 46.4, 'f3efe6', [0, 0, .06]);
    // Scale.
    S.box(100, 4, 70, 70, 8, 76, enamel);
    S.box(100, 8.5, 66, 64, 1, 60, 'd9e2e1');
    S.cyl(100, 8, 92, 13, 13, 2.4, 'f6f4ee', 16);
    S.torus(100, 10.4, 92, 13, 1.4, chrome, undefined, 16, 3);
    for (let k = 0; k < 9; k++) { const a = -PI * .8 + k * PI * .2; S.box(100 + 10 * sin(a), 10.6, 92 - 10 * cos(a), 1, .4, 2.6, '2a2a2e', [0, -a, 0]); }
    // Bath candles in glass.
    [[-70, 70], [-52, 92], [-84, 96]].forEach(([x, z], i) => {
      S.cyl(x, 0, z, 7, 7, 14 + i * 4, 'f4ead8', 10);
      Gl.ball(x, 16 + i * 4, z, 2, 3.4, 2, 'ffc861', 6, 3);
    });
    if (hi) {
      S.lathe(-100, 0, -40, [[24, 0], [30, 30], [32, 52], [34, 56]], 'cfb48a', 14);
      for (let k = 0; k < 4; k++) S.torus(-100, 8 + k * 12, -40, 27 + k * 1.8, 1.3, 'a88a5a', undefined, 16, 3);
      S.tube([[-118, 56, -24], [-124, 46, -16], [-126, 30, -12]], 4, 'e86449', 5);
      S.tube([[-86, 56, -22], [-80, 44, -14], [-82, 34, -8]], 4, '4f7f86', 5);
      S.ball(-100, 52, -40, 26, 8, 24, 'f3efe6', 10, 4);
      for (const z of [-104, -76]) S.rod([60, 0, z], [60, 150, z], 2.4, chrome, 6);
      for (let k = 0; k < 6; k++) S.rod([60, 20 + k * 25, -104], [60, 20 + k * 25, -76], 1.6, chrome, 4);
      S.box(60, 112, -90, 6, 60, 30, 'f9e4dc');
      S.box(60, 82, -90, 6.4, 4, 30.4, teal);
    }
    const robeN = c.part('bathrobe', null, [0, 314, 26], P => {
      P.ball(0, -18, 2, 26, 22, 14, robe, 10, 6);
      for (const s of [-1, 1]) {
        P.cyl(s * 15, -6, 2, 9, 0, 16, robe, 6, [0, 0, -s * .4]);
        P.cyl(s * 14.6, -5, 5, 5, 0, 10, robe2, 5, [0, 0, -s * .4]);
      }
      P.ball(0, -44, 10, 50, 22, 22, robe, 12, 6);
      P.lathe(0, -250, 10, [[50, 0], [54, 30], [52, 120], [46, 180], [44, 206]], robe, 16, undefined, [1, 1, .42]);
      for (const s of [-1, 1]) {
        P.beam([s * 22, -40, 30], [s * 6, -150, 31.5], 12, 4, robe2);
        P.tube([[s * 44, -44, 10], [s * 56, -110, 12], [s * 54, -170, 14]], [16, 15, 14], robe, 8);
        P.torus(s * 54, -172, 14, 14, 3.4, robe2, undefined, 12, 4);
        P.box(s * 26, -170, 32, 30, 26, 3, robe2);
      }
      P.torus(0, -246, 10, 51, 3.4, robe2, undefined, 20, 4, [1, 1, .44]);
    });
    const belt = c.part('robe belt', robeN, [0, -122, 31], P => {
      P.torus(0, 0, -21, 52, 2.6, robe2, undefined, 20, 4, [1, 1, .45]);
      for (const s of [-1, 1]) {
        P.tube([[s * 3, 0, 1], [s * 9, -40, 4], [s * 7, -82, 4]], 3, robe2, 4);
        P.ball(s * 7, -86, 4, 4, 6, 4, 'e98ba0', 6, 3);
      }
      P.ball(0, 0, 2, 7, 5, 4, robe2, 8, 4);
    });
    const needle = c.part('scale needle', null, [100, 11, 92], P => { P.box(0, 0, -5, 1.2, .8, 11, 'c22d38'); P.ball(0, 0, 0, 1.8, 1, 1.8, '2a2a2e', 6, 3); });
    let amp = .02, gauge = 0;
    return S => {
      const t = S.t, kick = min(1, S.jolt);
      amp = ease(amp, .02 + .13 * kick + .06 * S.win, kick > .2 ? 4 : .4, S.dt);
      robeN.rot[0] = amp * sin(t * 1.7) + .01 * sin(t * .5);
      robeN.rot[2] = amp * .6 * sin(t * 1.2 + 1);
      belt.rot[0] = amp * 1.8 * sin(t * 1.7 - .6) + .03 * sin(t * 2.3);
      belt.rot[2] = amp * sin(t * 1.9);
      gauge = ease(gauge, min(4.6, S.hits * .14) + .3 * kick * sin(t * 21), 3, S.dt);
      needle.rot[1] = 2.5 - clamp(gauge, 0, 5);
    };
  };

  // ------------------------------------------------------------ aquarium
  // Tank ornaments on a sand bar: a brass-bound treasure chest whose lid
  // bursts open at a blast, a copper diving helmet trailing its air hose,
  // a scuttling crab, an anchor in the sand and two strings of bubbles.
  SETS.aquarium = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const wood = '8f5a33', woodD = '6a3f22', bronze = 'b38a3c', copper = 'b8733d', brass = 'd2a548';
    const m0 = S.mark();
    S.lathe(0, 0, 0, [[175, -40], [168, 2], [140, 12], [90, 20], [0, 24]], 'd8b77a', 20);
    S.paint(m0, p => p[1] < 4 ? 'b89a62' : null);
    if (hi) for (let k = 0; k < 26; k++) {
      const a = k * 2.399, r = 30 + (k * 53) % 130;
      S.ball(r * cos(a), 22 - r * .07, r * sin(a), 4 + k % 4, 2.4, 4 + k % 3, ['9a8f86', 'c9b8a2', '7d8a8e', 'e2d3bb'][k % 4], 6, 3, undefined, true);
    }
    const cx = -30, cz = 20, cy = 20;
    S.box(cx, cy + 28, cz, 112, 56, 72, wood);
    if (!t1) for (let k = 0; k < 3; k++) S.box(cx, cy + 9 + k * 19, cz + 36.5, 112.4, 1.6, 1, woodD);
    for (const x of [-44, 44]) S.box(cx + x, cy + 28, cz, 8, 57, 73.4, bronze);
    S.box(cx, cy + 50, cz + 37, 18, 18, 2, bronze);
    S.box(cx, cy + 48, cz + 38.4, 5, 8, 1, '2a1a10');
    for (let k = 0; k < (t1 ? 6 : 14); k++)
      Gl.ball(cx - 44 + (k * 37) % 88, cy + 56 + (k % 3) * 3, cz - 26 + (k * 23) % 52, 7, 4, 7, k % 5 ? 'f2c24a' : 'e85a8a', 8, 4);
    const hx = 85, hy = 22, hz = -30;
    S.lathe(hx, hy, hz, [[48, 0], [46, 10], [34, 22], [26, 26]], copper, 16);
    S.ball(hx, hy + 58, hz, 40, 40, 40, copper, 14, 9);
    S.torus(hx, hy + 56, hz + 38, 17, 4, brass, [PI / 2, 0, 0], 16, 5);
    Gl.ball(hx, hy + 56, hz + 37, 15, 15, 3, '8fe3e8', 12, 4);
    for (const k of [-1, 0, 1]) S.rod([hx + k * 7, hy + 42, hz + 41], [hx + k * 7, hy + 70, hz + 41], 1.2, brass, 4);
    for (const s of [-1, 1]) {
      S.torus(hx + s * 37, hy + 60, hz, 11, 3, brass, [0, 0, PI / 2], 12, 4);
      S.ball(hx + s * 37.5, hy + 60, hz, 2.5, 9, 9, '7fcfd6', 8, 4);
    }
    for (let k = 0; k < (t1 ? 6 : 12); k++) { const a = k * TAU / (t1 ? 6 : 12); S.ball(hx + 41 * cos(a), hy + 13, hz + 41 * sin(a), 2.6, 2.6, 2.6, brass, 5, 3); }
    S.cyl(hx, hy + 96, hz, 6, 5, 8, brass, 8);
    S.tube([[hx, hy + 86, hz - 22], [hx + 20, hy + 104, hz - 50], [hx + 50, hy + 60, hz - 70], [hx + 62, 18, hz - 74]], 5, '3a3a3a', 6);
    if (hi) {
      S.rod([-120, 10, -60], [-110, 110, -64], 5, '4a4f55', 6);
      S.rod([-138, 98, -63], [-84, 102, -65], 3.6, '4a4f55', 6);
      S.tube([[-150, 30, -56], [-136, 14, -58], [-120, 10, -60], [-102, 14, -62], [-88, 30, -64]], 4.4, '4a4f55', 6);
      S.torus(-110, 120, -64, 9, 2.4, '4a4f55', [PI / 2, 0, 0], 12, 3);
      for (let k = 0; k < 4; k++) S.torus(-104 + k * 12, 20 - k * 1.5, -40 + k * 8, 5, 1.6, '4a4f55', [k % 2 ? PI / 2 : 0, k, 0], 8, 3);
      [[40, 18, 80, 5], [-140, 14, 40, 6], [140, 10, -60, 5], [-60, 16, -110, 4]].forEach(([x, y, z, n], j) => {
        for (let k = 0; k < n; k++) {
          const a = k * 2.4 + j, h = 60 + 30 * sin(k * 3 + j);
          const p0 = [x + 4 * cos(a), y, z + 4 * sin(a)], p1 = [x + 14 * cos(a), y + h * .5, z + 14 * sin(a)], p2 = [x + 8 * cos(a + .6), y + h, z + 8 * sin(a + .6)];
          S.tri2(p0, [p0[0] + 6, p0[1], p0[2]], p1, k % 2 ? '3f8f4f' : '5aa85a');
          S.tri2(p1, [p1[0] + 5, p1[1], p1[2]], p2, k % 2 ? '5aa85a' : '7cc46a');
        }
      });
    }
    const half = [];
    for (let k = 0; k <= 10; k++) { const a = PI * k / 10; half.push([-(36 - 36 * cos(a)), 22 * sin(a)]); }
    const lid = c.part('chest lid', null, [cx, cy + 56, cz - 36], P => {
      P.ext(half, 112, wood, [0, 0, 0], [0, PI / 2, 0], woodD);
      for (const x of [-44, 44]) P.ext(half.map(([u, v]) => [-36 + (u + 36) * 1.04, v * 1.08]), 8, bronze, [x, 0, 0], [0, PI / 2, 0]);
      P.box(0, 6, 72.6, 16, 14, 2, bronze);
    });
    const crab = c.part('crab', null, [0, 22, 80], P => {
      P.ball(0, 9, 0, 16, 7, 12, 'd9502e', 10, 5);
      for (const s of [-1, 1]) {
        for (let k = -1; k <= 1; k++) P.tube([[s * 12, 7, k * 6], [s * 22, 11, k * 8], [s * 28, 0, k * 10]], 1.6, 'c2431f', 3);
        P.tube([[s * 9, 9, 9], [s * 16, 14, 18], [s * 14, 16, 26]], 2.4, 'd9502e', 4);
        P.ball(s * 14, 17, 29, 6, 4.6, 6, 'e0623a', 8, 4);
        P.rod([s * 5, 12, 9], [s * 6, 20, 10], 1, 'c2431f', 3);
        P.ball(s * 6, 21, 10, 2.2, 2.2, 2.2, '1c1720', 6, 3);
      }
    });
    const bubbles = c.puff('ornament bubbles', 22, P => P.ball(0, 0, 0, 1, 1, 1, 'cdeef6', 8, 5));
    const helmetB = bubbles.slice(0, 12), chestB = bubbles.slice(12);
    let lidT = 0, open = 0;
    return S => {
      const t = S.t;
      if (S.jolt > .6) lidT = 2.5;
      lidT = max(0, lidT - S.dt);
      const want = max(pulse(wrap01(t / 16), .55, .85), lidT > 0 ? 1 : 0, S.win);
      open = ease(open, want, want > open ? 7 : 1.6, S.dt);
      lid.rot[0] = -1.15 * open - .04 * open * sin(t * 9);
      crab.pos[0] = 70 * sin(t * .33);
      crab.rot[1] = .25 * sin(t * .9);
      crab.pos[1] = 22 + 1.2 * abs(sin(t * 9)) + 18 * min(1, S.jolt) * abs(sin(t * 4));
      drift(helmetB, S, {x: hx, y: hy + 104, z: hz, period: 3.8, rise: 120, spread: 6, size: 3.6, grow0: .7, grow: .6, alpha: .55});
      drift(chestB, S, {x: cx, y: cy + 62, z: cz, period: 2.6, rise: 90, spread: 60, size: 4.4, grow0: .7, grow: .5, alpha: .6, gate: open});
    };
  };

  // ------------------------------------------------------------ winter
  // A nutcracker sentry on a snow island, saluting beside his striped box,
  // jaw snapping at every bang, plume bobbing, parcels and candy canes in
  // the drift.
  SETS.winter = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const snow = 'eef6ff', red = 'c22d3a', gold = 'e0b13f', black = '1a1a22', white = 'f6f6f2', skin = 'f3d2b5';
    const m0 = S.mark();
    S.lathe(0, 0, 0, [[150, -40], [146, 0], [130, 12], [96, 24], [40, 32], [0, 34]], snow, 20);
    S.paint(m0, p => p[1] < 3 ? 'bcd9ea' : null);
    if (hi) for (let k = 0; k < 9; k++) {
      const a = k * 2.399 + 1, r = 60 + (k * 37) % 70;
      S.ball(r * cos(a), 30 - r * .1, r * sin(a), 18 + k % 3 * 6, 8, 16, snow, 8, 4, [0, a, 0], true);
    }
    const sx = -62, sz = -34, sy = 26;
    for (let k = 0; k < 6; k++) S.box(sx - 37.5 + k * 15, sy + 70, sz - 34, 15, 140, 4, k % 2 ? white : red);
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) S.box(sx + s * 40, sy + 70, sz - 24 + k * 15, 4, 140, 15, k % 2 ? white : red);
    S.box(sx, sy + 2, sz - 4, 84, 4, 64, 'a8b6c2');
    S.cyl(sx, sy + 140, sz - 4, 66, 4, 48, red, 4, [0, PI / 4, 0]);
    S.cyl(sx, sy + 140, sz - 4, 70, 40, 22, snow, 4, [0, PI / 4, 0]);
    S.ball(sx, sy + 192, sz - 4, 6, 6, 6, gold, 8, 5);
    S.rod([sx + 42, sy + 124, sz + 30], [sx + 56, sy + 124, sz + 30], 1.6, black, 4);
    S.rod([sx + 56, sy + 124, sz + 30], [sx + 56, sy + 118, sz + 30], .9, black, 4);
    lantern(S, Gl, sx + 56, sy + 100, sz + 30, 1);
    if (hi) {
      [[-30, 22, 96, 36, red, gold], [6, 22, 104, 26, '2a7f62', white], [-18, 58, 98, 22, '3a6fc4', gold]].forEach(([x, y, z, s, k, rib]) => {
        const r = [0, x * .01, 0];
        S.box(x, y + s / 2, z, s, s, s, k, r);
        S.box(x, y + s / 2, z, s + .8, s + .8, 5, rib, r);
        S.box(x, y + s / 2, z, 5, s + .8, s + .8, rib, r);
        for (const g of [-1, 1]) S.torus(x + g * 5, y + s + 3, z, 5, 1.6, rib, [PI / 2, 0, g * .5], 10, 3);
      });
      [[104, 14, 40], [92, 18, -52], [-112, 16, 44]].forEach(([x, y, z]) => {
        const p = [[0, 0], [0, 20], [0, 40], [0, 58], [4, 66], [12, 68], [18, 62]];
        for (let i = 0; i < p.length - 1; i++) S.tube([[x + p[i][0], y + p[i][1], z], [x + p[i + 1][0], y + p[i + 1][1], z]], 3.6, i % 2 ? white : red, 6);
      });
      for (const s of [-1, 1]) S.tube([[-140, 22, 10 + s * 18], [-90, 20, 10 + s * 18], [-80, 30, 10 + s * 18], [-86, 38, 10 + s * 18]], 2, gold, 4);
      for (let k = 0; k < 5; k++) S.box(-120 + k * 10, 34, 10, 7, 3, 44, '8a5a3a');
    }
    const body = c.part('nutcracker', null, [40, 30, 26], P => {
      for (const s of [-1, 1]) {
        P.cyl(s * 15, 0, 4, 13, 12, 34, black, 10);
        P.ball(s * 15, 4, 12, 12, 7, 16, black, 8, 4);
        P.cyl(s * 15, 34, 0, 12, 13, 74, white, 10);
        P.ball(s * 34, 196, 0, 15, 6, 15, gold, 10, 5);
        if (!t1) for (let k = -2; k <= 2; k++) P.rod([s * (34 + 13 * cos(k * .4)), 194, 13 * sin(k * .4)], [s * (34 + 14 * cos(k * .4)), 182, 14 * sin(k * .4)], .9, gold, 3);
        P.ball(s * 10, 243, 22, 6, 5, 3, white, 8, 4);
        P.ball(s * 10, 243, 24.4, 3, 3.4, 1.4, '3a6fc4', 6, 4);
        P.ball(s * 10, 243, 25.4, 1.4, 1.8, .8, black, 5, 3);
        P.ball(s * 15, 232, 21, 5, 3.6, 2, 'e86a72', 6, 3);
        P.box(s * 10, 252, 23, 12, 3, 3, black, [0, 0, -s * .2]);
      }
      P.lathe(0, 100, 0, [[40, 0], [36, 26], [33, 60], [36, 92], [26, 104]], red, 16);
      P.torus(0, 128, 0, 35.4, 4, black, undefined, 18, 4);
      P.box(0, 128, 36, 14, 11, 4, gold);
      for (let k = 0; k < 5; k++) P.ball(0, 142 + k * 11, 34.8, 2.8, 2.8, 2, gold, 6, 4);
      P.cyl(0, 200, 0, 14, 14, 12, skin, 10);
      P.ball(0, 236, 0, 27, 32, 26, skin, 12, 8);
      P.cyl(0, 236, 24, 6, 1, 14, 'efc09e', 8, [PI / 2, 0, 0]);
      P.tube([[-16, 228, 22], [-6, 225, 27], [0, 227, 28], [6, 225, 27], [16, 228, 22]], 3.6, white, 5);
      P.cyl(0, 258, 0, 29, 32, 80, black, 14);
      P.ball(0, 338, 0, 32, 10, 32, black, 12, 5);
      P.cyl(0, 262, 0, 29.6, 29.6, 8, gold, 14);
      P.ball(0, 296, 31, 9, 11, 3, gold, 8, 4);
      P.box(0, 220, 21, 20, 8, 6, '4a1a1a');
    });
    const jaw = c.part('nutcracker jaw', body, [0, 222, 8], P => {
      P.box(0, -4, 14, 26, 10, 8, skin);
      P.box(0, 0, 18.6, 18, 2.6, 1.2, white);
      P.ball(0, -16, 12, 22, 14, 16, white, 10, 5);
      P.ball(0, -28, 14, 14, 10, 10, white, 8, 4);
    });
    const arm = side => c.part('nutcracker arm', body, [side * 36, 192, 0], P => {
      P.tube([[0, 0, 0], [side * 4, -40, 4], [side * 2, -80, 8]], [9, 8.5, 8], red, 7);
      P.torus(side * 2, -78, 8, 8.6, 2.4, gold, undefined, 10, 3);
      P.ball(side * 2, -86, 8, 8, 8, 8, white, 8, 5);
      if (side < 0) {
        P.box(side * 2, -86, 16, 4, 4, 14, gold);
        P.rod([side * 2, -88, 18], [side * 4, -150, 70], 1.6, 'd9dde2', 4);
      }
    });
    const armR = arm(1), armL = arm(-1);
    const plume = c.part('busby plume', body, [0, 344, 0], P => {
      P.ball(0, 10, 0, 8, 16, 8, red, 8, 5);
      P.ball(0, 24, -3, 6, 12, 6, white, 8, 4);
    });
    return S => {
      const t = S.t, kick = min(1, S.jolt);
      const sal = max(S.win, pulse(wrap01(t / 14), .1, .4));
      armR.rot[0] = -2.5 * sal;
      armR.rot[2] = .55 * sal;
      armL.rot[0] = -.15 * sin(t * .6) - .9 * S.win;
      const crack = kick + .5 * S.cheer;
      jaw.rot[0] = .35 * max(pulse(wrap01(t / 6), 0, .15), min(1, crack) * abs(sin(t * 14)));
      body.rot[2] = .02 * sin(t * .8) + .06 * S.win * sin(t * 4);
      body.rot[1] = .15 * sin(t * .23);
      plume.rot[0] = .1 * sin(t * 2.1) + .2 * kick * sin(t * 11);
      plume.rot[2] = .08 * sin(t * 1.7);
    };
  };

  // ------------------------------------------------------------ orbit
  // A deep-space radio dish on an asteroid shard. It idly sweeps the sky,
  // snaps round to every blast and spins in triumph at the end. A control
  // hut with a turning radar bar, fuel tanks and a blinking mast.
  SETS.orbit = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const rock = ['5a5468', '6f6880', '4a4558'], conc = 'b9bcc6', white = 'e8ecf2', steel = '7c8594', ink = '1d1f2a', amber = 'ffb347';
    [[0, -10, 0, 150, 60, 130], [-80, 20, -30, 80, 50, 70], [70, 10, 50, 90, 46, 70], [20, 40, -60, 70, 40, 60], [-40, 30, 70, 60, 30, 50]]
      .forEach(([x, y, z, rx, ry, rz], i) => S.ball(x, y, z, rx, ry, rz, rock[i % 3], 10, 6, [0, i * 1.3, .1 * i], true));
    if (hi) for (let k = 0; k < 10; k++) { const a = k * 2.4, r = 40 + (k * 31) % 90; S.ball(r * cos(a), 44 - r * .1, r * sin(a), 6 + k % 3 * 3, 4, 6, rock[(k + 1) % 3], 6, 3, [0, a, 0], true); }
    S.cyl(0, 40, 0, 52, 46, 14, conc, 18);
    S.cyl(0, 54, 0, 36, 30, 110, conc, 16);
    S.torus(0, 164, 0, 32, 3, steel, undefined, 18, 4);
    const hx = -105, hz = 25, hy = 48;
    S.box(hx, hy + 2, hz, 90, 6, 70, ink);
    S.box(hx, hy + 26, hz, 80, 52, 60, white);
    S.ball(hx, hy + 52, hz, 34, 24, 26, steel, 12, 6);
    for (let k = -1; k <= 1; k++) Gl.box(hx + k * 22, hy + 32, hz + 30.6, 14, 12, 1.2, amber);
    for (const s of [-1, 1]) {
      const z = 40 + s * 22;
      S.cyl(60, 62, z, 16, 16, 70, white, 12, [0, 0, -PI / 2]);
      for (const x of [60, 130]) S.ball(x, 62, z, 9, 16, 16, white, 10, 5);
      for (const x of [74, 116]) S.box(x, 50, z, 6, 16, 22, steel);
      S.box(95, 62, z + s * 16.2, 50, 3, .8, 'c84a3a');
    }
    S.rod([40, 70, -70], [40, 260, -70], 2.4, steel, 5);
    if (!t1) for (const [x, z] of [[0, -40], [80, -50], [40, -110]]) S.rod([40, 250, -70], [x, 74, z], .7, steel, 3);
    if (hi) {
      for (let k = 0; k < 3; k++) {
        S.box(-60 + k * 30, 70, 100, 26, 2, 34, '274083', [-.5, 0, 0]);
        S.rod([-60 + k * 30, 58, 100], [-60 + k * 30, 68, 100], 1.4, steel, 3);
      }
      S.tube([[hx + 40, hy + 6, hz], [-40, 60, 10], [-30, 60, 0]], 2.2, ink, 4);
    }
    const az = c.part('dish turntable', null, [0, 164, 0], P => {
      P.cyl(0, 0, 0, 44, 44, 12, steel, 18);
      for (const s of [-1, 1]) P.box(s * 50, 46, 0, 12, 80, 30, white);
      P.box(0, 20, -36, 50, 26, 20, ink);
    });
    const dish = c.part('radio dish', az, [0, 80, 0], P => {
      P.cyl(0, -8, 0, 14, 14, 30, steel, 10);
      P.rod([-50, 0, 0], [50, 0, 0], 5, steel, 8);
      P.both(Q => Q.lathe(0, 22, 0, [[2, 0], [30, 3.2], [60, 12.9], [85, 25.8], [112, 44.8]], white, 24));
      P.torus(0, 66.8, 0, 112, 2.6, steel, undefined, 32, 4);
      if (!t1) for (let k = 0; k < 6; k++) { const a = k * PI / 3; P.rod([0, 18, 0], [cos(a) * 100, 53.7, sin(a) * 100], 1.6, steel, 4); }
      for (let k = 0; k < 3; k++) { const a = k * TAU / 3 + PI / 2; P.rod([cos(a) * 108, 65, sin(a) * 108], [0, 92, 0], 1.6, steel, 4); }
      P.cyl(0, 84, 0, 10, 6, 16, ink, 10);
      P.box(0, -30, 0, 40, 30, 30, ink);
    });
    const radar = c.part('hut radar', null, [hx, hy + 76, hz], P => { P.rod([0, 0, 0], [0, 8, 0], 2, steel, 4); P.box(0, 10, 0, 46, 5, 6, white); });
    const beacon = c.part('mast beacon', null, [40, 264, -70], P => P.ball(0, 0, 0, 5, 5, 5, 'ff3242', 8, 5));
    let yaw = 0, elev = .8;
    return S => {
      const t = S.t, L = S.look;
      let wy = .6 * sin(t * .07), we = .8 + .25 * sin(t * .11);
      if (t - S.boomT < 3) { wy = atan2(L[0], L[2]); we = clamp(PI / 2 - atan2(L[1] - 244, hypot(L[0], L[2])), .35, 1.25); }
      if (S.win > .5) yaw += S.dt * 1.5;
      else { const d = atan2(sin(wy - yaw), cos(wy - yaw)); yaw += d * min(1, S.dt * (t - S.boomT < 3 ? 2.6 : .6)); }
      elev = ease(elev, S.win > .5 ? .5 + .3 * sin(t * 2) : we, 1.4, S.dt);
      az.rot[1] = yaw;
      dish.rot[0] = elev;
      radar.rot[1] = t * 2.4;
      beacon.emissive = .1 + 1.2 * pulse(wrap01(t / 1.4), 0, .2);
    };
  };

  // ------------------------------------------------------------ pirates
  // A kraken surfacing beside a skerry and a reared-up shipwreck bow: six
  // suckered arms curl and thrash at blasts, one slams down on a big hit,
  // a bell buoy rocks in the swell.
  SETS.pirates = function (c) {
    const S = c.solid, Gl = c.glow, hi = c.hi, t1 = c.tier > 0;
    const rock = ['4b4540', '5a524b', '3e3934'], plum = '7b2f4f', plumD = '5a1f3a', wood = '5c3b26', woodD = '3f2819';
    [[-80, -14, -60, 90, 50, 70], [-20, -20, -90, 70, 40, 60], [-120, -10, 10, 50, 36, 50], [40, -24, -110, 60, 34, 46]]
      .forEach(([x, y, z, rx, ry, rz], i) => S.ball(x, y, z, rx, ry, rz, rock[i % 3], 10, 6, [0, i * 1.7, .12], true));
    if (hi) for (let k = 0; k < 14; k++) { const a = k * 2.4; S.ball(-80 + 70 * cos(a), 10 + (k % 4) * 6, -60 + 50 * sin(a), 3, 2, 3, 'cfc7b8', 5, 3); }
    S.sub({pos: [-95, -36, -55], rot: [-.6, .5, .22]}, Q => {
      loft(Q, [{z: -40, w: 40, d: 30, y: 40}, {z: 20, w: 38, d: 30, y: 40}, {z: 70, w: 26, d: 26, y: 44}, {z: 100, w: 6, d: 18, y: 48}], 8, wood, woodD, '2f3a30', 18);
      if (!t1) for (let k = 0; k < 4; k++) Q.rod([-36 + k * 3, 40, -40 + k * 6], [-44 + k * 4, 62 + k * 5, -46 + k * 4], 2.4, woodD, 4);
      Q.rod([0, 40, 40], [0, 150, 30], 5, woodD, 6);
      Q.rod([0, 120, 30], [40, 112, 30], 3, woodD, 5);
      Q.both(R => {
        R.b.tri([2, 118, 32], [38, 110, 32], [10, 70, 36], col('d8ccb0'));
        R.b.tri([10, 70, 36], [38, 110, 32], [30, 80, 40], col('cbbd9c'));
      });
      Q.ball(0, 50, 104, 6, 8, 6, 'c9a46a', 8, 4);
    });
    S.rod([-130, 18, 20], [-130, 110, 20], 2.4, woodD, 5);
    S.rod([-130, 104, 20], [-116, 104, 20], 1.6, woodD, 4);
    lantern(S, Gl, -116, 78, 20, 1.3);
    const head = c.part('kraken', null, [50, -8, 20], P => {
      P.ball(0, 22, 0, 62, 34, 58, plum, 14, 7);
      P.ball(0, 76, -22, 48, 74, 44, plum, 14, 8, [-.4, 0, 0]);
      if (hi) for (let k = 0; k < 12; k++) { const a = k * 2.4, h = 40 + (k * 17) % 90; P.ball(sin(a) * 40, h + 20, -22 + cos(a) * 34 - h * .2, 5 + k % 3 * 2, 4, 3, 'a24d6e', 6, 3); }
      for (const s of [-1, 1]) {
        P.ball(s * 30, 40, 40, 16, 15, 11, 'f2c53d', 10, 6);
        P.box(s * 31, 40, 50.5, 16, 3.2, 2, '1c1720');
        P.ball(s * 30, 54, 38, 19, 7, 14, plumD, 10, 4, [0, 0, s * .25]);
      }
    });
    const ang = t1 ? [-1.1, -.35, .35, 1.1] : [-1.3, -.78, -.26, .26, .78, 1.3];
    const segs = t1 ? 2 : 3, Ls = [80, 64, 50], Rs = [17, 12, 8, 3], cups = hi ? 4 : 2;
    const arms = ang.map((a, i) => {
      let parent = head;
      const chain = [];
      for (let j = 0; j < segs; j++) {
        const L = Ls[j], r0 = Rs[j], r1 = j === segs - 1 ? 3 : Rs[j + 1];
        const n = c.part('kraken arm', parent, j ? [0, Ls[j - 1], 0] : [sin(a) * 66, 4, 12 + cos(a) * 52], P => {
          P.tube([[0, 0, 0], [0, L * .5, 0], [0, L, 0]], [r0, (r0 + r1) / 2, r1], plum, 8);
          if (j === segs - 1) P.ball(0, L, 0, r1, r1 * 1.4, r1, plum, 6, 3);
          for (let k = 0; k < cups; k++) {
            const f = (k + .5) / cups, r = r0 + (r1 - r0) * f;
            P.ball(0, L * f, r * .82, r * .42, r * .42, r * .3, 'e7b9c4', 6, 3);
          }
        });
        chain.push(n); parent = n;
      }
      return {a, chain, ph: i * 1.3};
    });
    const buoy = c.part('bell buoy', null, [175, 0, 130], P => {
      P.cyl(0, -16, 0, 22, 20, 26, 'b8343a', 12);
      P.cyl(0, 10, 0, 20, 14, 6, '1c1720', 12);
      for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4; P.rod([cos(a) * 14, 16, sin(a) * 14], [cos(a) * 5, 60, sin(a) * 5], 1.6, '2a2a30', 4); }
      P.lathe(0, 30, 0, [[11, 0], [9, 6], [7, 16], [4, 20], [0, 21]], 'c9953c', 10);
      P.cyl(0, 60, 0, 6, 1, 8, '2a2a30', 6);
    });
    let slap = -9, slapI = 0, look = 0;
    return S => {
      const t = S.t, kick = min(1, S.jolt), A = .18 + .45 * kick + .25 * S.win + .2 * S.splash;
      if (S.jolt > .9 && t - slap > 2.2) { slap = t; slapI = (slapI + 2) % arms.length; }
      head.pos[1] = -8 + S.water + 5 * sin(t * .8) + 4 * kick;
      head.rot[2] = .05 * sin(t * .5);
      head.rot[0] = .04 * sin(t * .63);
      look = ease(look, clamp(atan2(S.look[0] - 50, S.look[2] - 20), -.5, .5), 1, S.dt);
      head.rot[1] = look;
      arms.forEach((arm, i) => {
        // Slap: rear back for 0.8 s, then slam forward onto the water.
        const f = i === slapI ? (t - slap) / 1.4 : 1;
        const sl = f >= 1 ? 0 : f < .55 ? -.9 * sin(PI * f / .55) : 1.15 * sin(PI * (f - .55) / .45);
        arm.chain.forEach((n, j) => {
          const w = sin(t * (1.1 + .15 * i) + arm.ph + j * .8);
          if (!j) {
            n.rot[0] = cos(arm.a) * .45 + A * .35 * w + sl;
            n.rot[2] = -sin(arm.a) * .55 + A * .25 * cos(t * .9 + arm.ph);
          } else {
            n.rot[0] = .32 + .12 * j + A * .6 * w + S.win * .4 * sin(t * 3 + i);
            n.rot[2] = .2 * A * cos(t * 1.3 + arm.ph + j);
          }
        });
      });
      buoy.pos[1] = S.water + 3 * sin(t * 1.4) + 4 * S.splash * sin(t * 5);
      buoy.rot[0] = .12 * sin(t * 1.1);
      buoy.rot[2] = .1 * sin(t * .9 + 1);
    };
  };

  // ============================================================ placement
  // Every anchor sits on the water outside the play rectangle, in a gap of
  // the existing panorama and Ultra elevations, facing the arena centre.
  // r: plan radius, h: height above the water (culling, LOS and shadows).
  const PLACES = {
    abbey: (W, D) => ({x: W+206, z:D+170, r:221, h:628}),
    tavern: (W, D) => ({x: -495, z: D - 115, r: 480, h: 440}),
    backyard: () => ({x: -245, z: -245, r: 250, h: 540}),
    kitchen: () => ({x: -230, z: -230, r: 175, h: 320}),
    rooftops: () => ({x: -250, z: -250, r: 170, h: 540}),
    harbor: (W, D) => ({x: W + 230, z: D + 250, r: 320, h: 240}),
    lounge: (W, D) => ({x: W + 204, z: D - 420, r: 170, h: 220}),
    market: () => ({x: -190, z: -190, r: 140, h: 160}),
    bath: () => ({x: -215, z: -215, r: 130, h: 350}),
    aquarium: () => ({x: -205, z: -205, r: 180, h: 200}),
    winter: W => ({x: W + 41, z: -159, r: 150, h: 380}),
    orbit: () => ({x: -240, z: -240, r: 190, h: 330}),
    pirates: () => ({x: -217, z: -217, r: 230, h: 300}),
  };

  // ============================================================ assembly
  function create(view) {
    const st = view.state, L = st.level;
    const id = L.id || st.cfg?.level || L.theme;
    const where = PLACES[id], make = SETS[id];
    if (!where || !make) return null;
    const spot = where(L.width, L.depth);
    const low = view.quality === 'low', ultra = !!view.ultra && !low;
    const lods = low ? (id==='tavern'?[.32]:[.55, .45, .38]) : [ultra ? 1.2 : 1];
    let kit = null;
    for (let tier = 0; tier < lods.length; tier++) {
      kit = assemble(view, id, spot, make, {low, ultra, tier:low&&id==='tavern'?2:tier, lod: lods[tier]});
      if (!low || (kit.c.tris <= LOW_TRIS && kit.c.main.children.length <= RIG_CAP)) break;
    }
    return finalize(view, kit, spot, low);
  }

  function assemble(view, id, spot, make, q) {
    const {MeshBuilder: MB, Node} = global.CT3D, L = view.state.level;
    const root = new Node('worldlife ' + id);
    const yaw = atan2(L.width / 2 - spot.x, L.depth / 2 - spot.z);
    root.pos = [spot.x, L.waterLevel, spot.z]; root.rot = [0, yaw, 0];
    const sb = new MB(), gb = new MB();
    const c = {view, id, low: q.low, hi: !q.low, ultra: q.ultra, tier: q.tier, lod: q.lod, root, spot,
      solid: pen(sb, q.lod), glow: pen(gb, q.lod), groups: [], parts: [], puffs: [], tris: 0};
    const group = name => { const g = new Node('worldlife ' + name); root.add(g); c.groups.push(g); return g; };
    c.main = group('rig');
    // On Low every moving part shares one bound rig (one draw).
    c.group = name => q.low ? c.main : group(name);
    c.part = (name, parent, pivot, draw, o = {}) => {
      const b = new MB(); draw(pen(b, q.lod));
      const n = new Node(name, b.build());
      n.pos = pivot.slice(); if (o.rot) n.rot = o.rot.slice();
      n.emissive = o.glow || 0;
      (parent || c.main).add(n);
      c.parts.push(n); c.tris += b.triCount;
      return n;
    };
    c.puff = (name, count, draw) => {
      if (q.low) return [];
      const b = new MB(); draw(pen(b, q.lod));
      const mesh = b.build(), list = [];
      for (let i = 0; i < count; i++) {
        const n = new Node(name, mesh);
        n.userData.instance = true; n.castShadow = false; n.alpha = .3; n.emissive = .22; n.visible = false;
        root.add(n); list.push(n);
      }
      c.tris += b.triCount * count; c.puffs.push(...list);
      return list;
    };
    const tick = make(c) || (() => {});
    // Low: fold the lamps into the set if the rig could not be bound.
    if (q.low && c.main.children.length > RIG_CAP && gb.triCount) { sb.merge(gb); gb.v.length = 0; }
    if (sb.triCount) { c.set = new Node('worldlife set', sb.build()); root.add(c.set); }
    if (gb.triCount) {
      c.lamps = new Node('worldlife lamps', gb.build());
      c.lamps.emissive = .9; c.lamps.castShadow = false; root.add(c.lamps);
    }
    c.tris += sb.triCount + gb.triCount;
    return {c, tick, yaw};
  }

  // Shadows only where the sun throws them away from the arena.
  function shadowSafe(view, spot) {
    const sd = view.env?.sunDir, L = view.state.level;
    if (!Array.isArray(sd) || !(sd[1] > .2)) return false;
    const tx = spot.x - sd[0] * spot.h / sd[1], tz = spot.z - sd[2] * spot.h / sd[1];
    const off = (x, z) => x < -40 || z < -40 || x > L.width + 40 || z > L.depth + 40;
    const cx = L.width / 2, cz = L.depth / 2;
    return off(spot.x, spot.z) && off(tx, tz) && hypot(tx - cx, tz - cz) > hypot(spot.x - cx, spot.z - cz);
  }

  function worldBox(n) {
    const m = n.worldMatrix(), a = n.mesh.data, e = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let k = 0; k < a.length; k += 9) for (let d = 0; d < 3; d++) {
      const v = m[d] * a[k] + m[d + 4] * a[k + 1] + m[d + 8] * a[k + 2] + m[d + 12];
      if (v < e[d]) e[d] = v;
      if (v > e[d + 3]) e[d + 3] = v;
    }
    return e;
  }

  function finalize(view, kit, spot, low) {
    const {c, tick, yaw} = kit, G = global.CT3D, L = view.state.level;
    view.root.add(c.root);
    const shade = !low && shadowSafe(view, spot);
    const base = L.waterLevel;
    const sphere = [spot.x, base + spot.h * .45, spot.z, hypot(spot.r, spot.h * .6) + 40];
    for (const n of [c.set, c.lamps]) {
      if (!n) continue;
      n.userData.box = worldBox(n);
      n.userData.backdrop = !low;
      if (n === c.set) n.castShadow = shade;
    }
    for (const g of c.groups) {
      if (!g.children.length) { c.root.remove(g); continue; }
      const batch = G.bindParts ? G.bindParts(g) : null;
      if (batch) {
        batch.name = 'worldlife rig';
        batch.castShadow = shade;
        batch.userData.bounds = sphere.slice();
      } else g.traverse(n => { if (n.mesh) { n.castShadow = shade; n.userData.bounds = sphere.slice(); } });
    }
    for (const n of c.puffs) n.userData.bounds = sphere.slice();
    view.track(c.root);
    const S = {t: view.clock || 0, dt: 0, water: 0, jolt: 0, cheer: 0, gasp: 0, splash: 0, win: 0, won: false,
      overT: -1e9, boomT: -1e9, boomP: null, look: [0, 120, 900], hits: 0, booms: 0};
    return {quality: view.quality, root: c.root, tick, spot, yaw, base, S, id: c.id,
      meshes: (() => { const m = new Set(); c.root.traverse(n => { if (n.mesh) m.add(n.mesh); }); return m; })()};
  }

  function teardown(view, W) {
    if (!W || !W.root) return;
    view.root.remove(W.root);
    for (const m of W.meshes) {
      view.meshes?.delete?.(m);
      try { view.renderer?.disposeMesh?.(m); } catch (_) { /* context already gone */ }
    }
  }

  // ============================================================ per frame
  function toLocal(W, p) {
    const dx = p[0] - W.spot.x, dz = p[2] - W.spot.z, c = cos(W.yaw), s = sin(W.yaw);
    return [c * dx - s * dz, p[1] - W.base, s * dx + c * dz];
  }

  function mood(view, W, dt, events) {
    const S = W.S, st = view.state, turn = st.turn || {}, L = st.level, t = S.t;
    S.jolt = max(0, S.jolt - dt * 1.5);
    S.cheer = max(0, S.cheer - dt * .3);
    S.gasp = max(0, S.gasp - dt * .45);
    S.splash = max(0, S.splash - dt * .8);
    if (Array.isArray(events)) for (const e of events) {
      if (!e || typeof e !== 'object') continue;
      const at = Number.isFinite(e.x) && Number.isFinite(e.z) ? [e.x, Number.isFinite(e.y) ? e.y : L.waterLevel, e.z] : null;
      switch (e.e) {
        case 'boom': {
          const k = clamp((Number(e.r) || 30) / 70, .35, 1);
          S.jolt = min(1.6, S.jolt + k); S.cheer = min(1, S.cheer + .55 * k);
          S.boomT = t; S.booms++;
          if (at) S.boomP = at;
          break;
        }
        case 'dmg':
          S.cheer = min(1, S.cheer + .25 + min(.5, (Number(e.amount) || 10) / 80)); S.hits++;
          break;
        case 'die': case 'drown':
          S.gasp = 1; S.cheer = 1;
          if (at) { S.boomP = at; S.boomT = t; }
          break;
        case 'splash':
          S.splash = min(1, S.splash + (e.big ? .8 : .35));
          break;
        case 'over':
          S.overT = t;
          break;
      }
    }
    if (turn.phase === 'over' && turn.winner >= 0) S.won = true;
    S.win = ease(S.win, S.won || t - S.overT < 6 ? 1 : 0, 2.5, dt);
    let p = null;
    if (t - S.boomT < 2.4 && S.boomP) p = S.boomP;
    else {
      const cat = st.cats?.find?.(k => k.id === turn.catId && k.alive);
      if (cat && Number.isFinite(cat.x)) p = [cat.x, cat.y, cat.z];
    }
    if (p) {
      const q = toLocal(W, p);
      for (let i = 0; i < 3; i++) S.look[i] = ease(S.look[i], q[i], 4, dt);
    }
    const water = view.island?.water ?? turn.waterLevel ?? L.waterLevel;
    S.water = Number.isFinite(water) ? water - L.waterLevel : 0;
  }

  // Hide the landmark when the lens is inside it or when it would stand
  // between the camera and the active cat or the marked target.
  function blocked(view, W) {
    const e = view.camera?.pos;
    if (!e) return false;
    const sp = W.spot, y0 = W.base - 20, y1 = W.base + sp.h + 20;
    const dx = sp.x - e[0], dz = sp.z - e[2];
    if (dx * dx + dz * dz < (sp.r * .8) ** 2 && e[1] < y1 + 60) return true;
    const st = view.state, turn = st.turn || {}, pts = [];
    const cat = st.cats?.find?.(k => k.id === turn.catId && k.alive);
    if (cat) pts.push([cat.x, cat.y, cat.z]);
    if (Array.isArray(turn.target)) pts.push(turn.target);
    for (const p of pts) {
      const vx = p[0] - e[0], vy = p[1] - e[1], vz = p[2] - e[2], l2 = vx * vx + vz * vz;
      if (!(l2 > 1)) continue;
      const k = (dx * vx + dz * vz) / l2;
      if (k <= 0 || k >= 1) continue;
      const Y = e[1] + k * vy;
      if (Y < y0 || Y > y1) continue;
      if ((dx - vx * k) ** 2 + (dz - vz * k) ** 2 < (sp.r * .85) ** 2) return true;
    }
    return false;
  }

  function step(view, W, dt, events) {
    const S = W.S;
    dt = Number.isFinite(dt) ? clamp(dt, 0, .1) : 0;
    S.t = view.clock || 0; S.dt = dt;
    mood(view, W, dt, events);
    W.root.visible = !blocked(view, W);
    if (W.root.visible) W.tick(S);
  }

  CT.worldLife = function (view, dt, events) {
    if (!view || view.disposed || !view.ready || !view.root || !view.state?.level || !global.CT3D) return;
    let W = view.worldLife;
    if (W === false) return;
    try {
      if (!W || W.quality !== view.quality) {
        if (W) teardown(view, W);
        W = view.worldLife = create(view) || false;
        if (!W) return;
      }
      step(view, W, dt, events);
    } catch (err) {
      try { if (W && W.root) W.root.visible = false; } catch (_) { /* ignore */ }
      view.worldLife = false;
      if (global.console) console.warn('worldLife disabled:', err);
    }
  };
  // Diagnostics for integration tests; never needed at runtime.
  CT.worldLife.places = () => Object.keys(PLACES);
})(typeof window !== 'undefined' ? window : globalThis);

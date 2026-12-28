/* Clawtillery — mini 3D engine (WebGL2, no dependencies)
 * Exposes global CT3D = { V3, M4, MeshBuilder, Mesh, Node, Renderer }
 * Conventions: right-handed, Y up, play plane is z = 0, camera looks from +Z.
 * Colors are [r,g,b] in 0..1. Angles in radians. Rotation order: X, then Y, then Z.
 */
'use strict';
(function (global) {
  // ---------------------------------------------------------------- vectors
  const V3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  };

  // --------------------------------------------------------------- matrices (column-major)
  const M4 = {
    ident() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    },
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far), m = new Float32Array(16);
      m[0] = f / aspect; m[5] = f; m[10] = (far + near) * nf; m[11] = -1; m[14] = 2 * far * near * nf;
      return m;
    },
    ortho(l, r, b, t, n, f) {
      const m = new Float32Array(16);
      m[0] = 2 / (r - l); m[5] = 2 / (t - b); m[10] = -2 / (f - n);
      m[12] = -(r + l) / (r - l); m[13] = -(t + b) / (t - b); m[14] = -(f + n) / (f - n); m[15] = 1;
      return m;
    },
    lookAt(eye, tgt, up) {
      const z = V3.norm(V3.sub(eye, tgt)), x = V3.norm(V3.cross(up, z)), y = V3.cross(z, x);
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
        -V3.dot(x, eye), -V3.dot(y, eye), -V3.dot(z, eye), 1]);
    },
    // rotation matrix rows for R = Rz * Ry * Rx
    rot3(r) {
      const cx = Math.cos(r[0]), sx = Math.sin(r[0]), cy = Math.cos(r[1]), sy = Math.sin(r[1]), cz = Math.cos(r[2]), sz = Math.sin(r[2]);
      return [
        cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
        sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
        -sy, cy * sx, cy * cx,
      ];
    },
    trs(p, r, s) {
      const R = M4.rot3(r || [0, 0, 0]); s = s || [1, 1, 1]; p = p || [0, 0, 0];
      return new Float32Array([
        R[0] * s[0], R[3] * s[0], R[6] * s[0], 0,
        R[1] * s[1], R[4] * s[1], R[7] * s[1], 0,
        R[2] * s[2], R[5] * s[2], R[8] * s[2], 0,
        p[0], p[1], p[2], 1]);
    },
    point(m, p) {
      const x = p[0], y = p[1], z = p[2], w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
    },
    normal3(m) { // inverse-transpose of upper 3x3
      const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
      const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
      const det = a * A + b * B + c * C || 1e-9, id = 1 / det;
      return new Float32Array([
        A * id, B * id, C * id,
        -(b * i - c * h) * id, (a * i - c * g) * id, -(a * h - b * g) * id,
        (b * f - c * e) * id, -(a * f - c * d) * id, (a * e - b * d) * id]);
    },
    invert(m) {
      const inv = new Float32Array(16);
      inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
      inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
      inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
      inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
      inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
      inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
      inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
      inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
      inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
      inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
      inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
      inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
      inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
      inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
      inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
      inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
      let det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
      det = det ? 1 / det : 0;
      for (let i = 0; i < 16; i++) inv[i] *= det;
      return inv;
    },
  };

  // --------------------------------------------------------------- mesh data
  class Mesh {
    constructor(data) { this.data = data || new Float32Array(0); this.count = this.data.length / 9; this.dirty = true; this.vao = null; this.vbo = null; }
    setData(data) { this.data = data; this.count = data.length / 9; this.dirty = true; }
  }

  // Ear-clipping triangulation of a simple 2D polygon [[x,y],...]; returns index triples.
  function triangulate(poly) {
    const n = poly.length; if (n < 3) return [];
    let area = 0;
    for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    const idx = []; for (let i = 0; i < n; i++) idx.push(area > 0 ? i : n - 1 - i);
    const out = []; let guard = 0;
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const inside = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
    while (idx.length > 3 && guard++ < 10000) {
      let clipped = false;
      for (let i = 0; i < idx.length; i++) {
        const i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length];
        const a = poly[i0], b = poly[i1], c = poly[i2];
        if (cross(a, b, c) <= 1e-12) continue;
        let ok = true;
        for (const j of idx) { if (j === i0 || j === i1 || j === i2) continue; if (inside(poly[j], a, b, c)) { ok = false; break; } }
        if (!ok) continue;
        out.push([i0, i1, i2]); idx.splice(i, 1); clipped = true; break;
      }
      if (!clipped) break;
    }
    if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
    return out;
  }

  // Transform helper for builder primitives: o = { pos:[x,y,z], rot:[x,y,z], scale:[x,y,z] | number }
  function makeXf(o) {
    o = o || {};
    const p = o.pos || [0, 0, 0], r = o.rot || [0, 0, 0];
    const s = typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] : (o.scale || [1, 1, 1]);
    const R = M4.rot3(r);
    return {
      p(v) {
        const x = v[0] * s[0], y = v[1] * s[1], z = v[2] * s[2];
        return [R[0] * x + R[1] * y + R[2] * z + p[0], R[3] * x + R[4] * y + R[5] * z + p[1], R[6] * x + R[7] * y + R[8] * z + p[2]];
      },
      n(v) {
        const x = v[0] / s[0], y = v[1] / s[1], z = v[2] / s[2];
        return V3.norm([R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z]);
      },
    };
  }

  /* MeshBuilder: accumulates triangles (pos, normal, color). All primitive methods
   * take a color and optional transform opts { pos, rot, scale, flat }.
   * Methods return `this` for chaining. Call build() to get a Mesh. */
  class MeshBuilder {
    constructor() { this.v = []; }
    get triCount() { return this.v.length / 27; }
    vert(p, n, c) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2]); return this; }
    tri(a, b, c, col, na, nb, nc) {
      if (!na) { const n = V3.norm(V3.cross(V3.sub(b, a), V3.sub(c, a))); na = nb = nc = n; }
      const ca = Array.isArray(col[0]) ? col[0] : col, cb = Array.isArray(col[0]) ? col[1] : col, cc = Array.isArray(col[0]) ? col[2] : col;
      return this.vert(a, na, ca).vert(b, nb, cb).vert(c, nc, cc);
    }
    quad(a, b, c, d, col) { this.tri(a, b, c, col); return this.tri(a, c, d, col); }
    // generic grid surface: fn(u,v) -> [x,y,z] in local space, u,v in 0..1; smooth normals by finite difference unless flat
    _surface(fn, nu, nv, col, o) {
      const xf = makeXf(o), flat = o && o.flat;
      const P = (u, v) => xf.p(fn(u, v));
      const N = (u, v, inner = false) => {
        const e = 1e-3, a = fn(Math.min(u + e, 1), v), b = fn(Math.max(u - e, 0), v), c = fn(u, Math.min(v + e, 1)), d = fn(u, Math.max(v - e, 0));
        let n = V3.cross(V3.sub(a, b), V3.sub(c, d));
        // At a pole the ring shrinks to a point. Step beside it, so its normal agrees with the surface around it.
        if (V3.len(n) < 1e-9) return inner ? xf.n(fn(u, v)) : N(u, v < 0.5 ? v + 0.01 : v - 0.01, true);
        return xf.n(V3.norm(n));
      };
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const u0 = i / nu, u1 = (i + 1) / nu, v0 = j / nv, v1 = (j + 1) / nv;
        const a = P(u0, v0), b = P(u1, v0), c = P(u1, v1), d = P(u0, v1);
        if (flat) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
        else {
          const na = N(u0, v0), nb = N(u1, v0), nc = N(u1, v1), nd = N(u0, v1);
          this.tri(a, b, c, col, na, nb, nc); this.tri(a, c, d, col, na, nc, nd);
        }
      }
      return this;
    }
    // ellipsoid via scale; o.seg (around, default 14), o.ring (default 10)
    sphere(r, col, o) {
      o = o || {};
      return this._surface((u, v) => {
        const th = u * Math.PI * 2, ph = v * Math.PI;
        return [r * Math.sin(ph) * Math.cos(th), -r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)];
      }, o.seg || 14, o.ring || 10, col, o);
    }
    // axis-aligned box centered at origin
    box(w, h, d, col, o) {
      const xf = makeXf(o), x = w / 2, y = h / 2, z = d / 2;
      const P = (a, b, c) => xf.p([a, b, c]);
      const faces = [
        [[x, -y, -z], [x, y, -z], [x, y, z], [x, -y, z]], [[-x, -y, z], [-x, y, z], [-x, y, -z], [-x, -y, -z]],
        [[-x, y, -z], [-x, y, z], [x, y, z], [x, y, -z]], [[-x, -y, z], [-x, -y, -z], [x, -y, -z], [x, -y, z]],
        [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], [[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]],
      ];
      for (const f of faces) this.quad(P(...f[0]), P(...f[1]), P(...f[2]), P(...f[3]), col);
      return this;
    }
    // frustum along +Y from y=0 to y=h; r0 bottom radius, r1 top radius; o.seg, o.caps (default true)
    cylinder(r0, r1, h, col, o) {
      o = o || {};
      const seg = o.seg || 12, xf = makeXf(o), flat = !!o.flat;
      const slope = (r0 - r1) / h;
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const p00 = xf.p([r0 * c0, 0, r0 * s0]), p10 = xf.p([r0 * c1, 0, r0 * s1]), p01 = xf.p([r1 * c0, h, r1 * s0]), p11 = xf.p([r1 * c1, h, r1 * s1]);
        if (flat) { this.tri(p00, p01, p11, col); this.tri(p00, p11, p10, col); }
        else {
          const n0 = xf.n(V3.norm([c0, slope, s0])), n1 = xf.n(V3.norm([c1, slope, s1]));
          this.tri(p00, p01, p11, col, n0, n0, n1); this.tri(p00, p11, p10, col, n0, n1, n1);
        }
        if (o.caps !== false) {
          if (r1 > 0) this.tri(xf.p([0, h, 0]), p11, p01, col);
          if (r0 > 0) this.tri(xf.p([0, 0, 0]), p00, p10, col);
        }
      }
      return this;
    }
    cone(r, h, col, o) { return this.cylinder(r, 0, h, col, o); }
    // capsule along +Y centered at origin: total length len (including caps), radius r
    capsule(r, len, col, o) {
      o = o || {};
      const half = Math.max(0, len / 2 - r);
      return this._surface((u, v) => {
        const th = u * Math.PI * 2; let y, rr;
        if (v < 0.35) { const ph = v / 0.35 * Math.PI / 2; y = -half - r * Math.cos(ph); rr = r * Math.sin(ph); }
        else if (v > 0.65) { const ph = (v - 0.65) / 0.35 * Math.PI / 2; y = half + r * Math.sin(ph); rr = r * Math.cos(ph); }
        else { y = -half + (v - 0.35) / 0.3 * 2 * half; rr = r; }
        return [rr * Math.cos(th), y, rr * Math.sin(th)];
      }, o.seg || 12, o.ring || 12, col, o);
    }
    // torus in XZ plane: major radius R, tube radius r
    torus(R, r, col, o) {
      o = o || {};
      return this._surface((u, v) => {
        const a = u * Math.PI * 2, b = v * Math.PI * 2;
        return [(R + r * Math.cos(b)) * Math.cos(a), r * Math.sin(b), (R + r * Math.cos(b)) * Math.sin(a)];
      }, o.seg || 18, o.ring || 8, col, o);
    }
    // surface of revolution around Y: profile [[radius, y], ...] bottom to top
    lathe(profile, col, o) {
      o = o || {};
      const n = profile.length - 1;
      return this._surface((u, v) => {
        const t = v * n, i = Math.min(Math.floor(t), n - 1), f = t - i;
        const r = profile[i][0] + (profile[i + 1][0] - profile[i][0]) * f, y = profile[i][1] + (profile[i + 1][1] - profile[i][1]) * f;
        const th = u * Math.PI * 2;
        return [r * Math.cos(th), y, r * Math.sin(th)];
      }, o.seg || 14, Math.max(n * 2, 2), col, o);
    }
    // extrude simple 2D polygon (XY) along Z, from -depth/2 to +depth/2. o.sideCol for side color.
    extrude(poly, depth, col, o) {
      o = o || {};
      const xf = makeXf(o), z = depth / 2, tris = triangulate(poly), side = o.sideCol || col;
      for (const t of tris) {
        const a = poly[t[0]], b = poly[t[1]], c = poly[t[2]];
        this.tri(xf.p([a[0], a[1], z]), xf.p([b[0], b[1], z]), xf.p([c[0], c[1], z]), col);
        this.tri(xf.p([a[0], a[1], -z]), xf.p([c[0], c[1], -z]), xf.p([b[0], b[1], -z]), col);
      }
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        this.quad(xf.p([a[0], a[1], -z]), xf.p([b[0], b[1], -z]), xf.p([b[0], b[1], z]), xf.p([a[0], a[1], z]), side);
      }
      return this;
    }
    // tube along a 3D path [[x,y,z],...]; radius number or array per point; o.seg (default 8)
    tube(path, radius, col, o) {
      o = o || {};
      const seg = o.seg || 8, xf = makeXf(o), rings = [];
      let side = null, carried = false;
      for (let i = 0; i < path.length; i++) {
        const p = path[i], t = V3.norm(V3.sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
        let up = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        let a = V3.norm(V3.cross(t, up));
        // Near the vertical, up changes and the ring would jump by up to half a turn and pinch the tube.
        // From then on each ring keeps the direction of the one before it.
        if (side) {
          const kept = V3.sub(side, V3.scale(t, V3.dot(side, t)));
          if (V3.len(kept) > 0.1 && (carried || V3.dot(V3.norm(kept), a) < 0.75)) { a = V3.norm(kept); carried = true; }
        }
        side = a;
        const b = V3.cross(a, t), r = Array.isArray(radius) ? radius[i] : radius, ring = [];
        for (let k = 0; k <= seg; k++) {
          const th = k / seg * Math.PI * 2, n = V3.add(V3.scale(a, Math.cos(th)), V3.scale(b, Math.sin(th)));
          ring.push([xf.p(V3.add(p, V3.scale(n, r))), xf.n(n)]);
        }
        rings.push(ring);
      }
      for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) {
        const A = rings[i][k], B = rings[i][k + 1], C = rings[i + 1][k + 1], D = rings[i + 1][k];
        this.tri(A[0], B[0], C[0], col, A[1], B[1], C[1]); this.tri(A[0], C[0], D[0], col, A[1], C[1], D[1]);
      }
      return this;
    }
    // append another builder's triangles, transformed by opts
    merge(other, o) {
      const xf = makeXf(o), v = other.v;
      for (let i = 0; i < v.length; i += 9) {
        const p = xf.p([v[i], v[i + 1], v[i + 2]]), n = xf.n([v[i + 3], v[i + 4], v[i + 5]]);
        this.vert(p, n, [v[i + 6], v[i + 7], v[i + 8]]);
      }
      return this;
    }
    mark() { return this.v.length; }
    // recolor vertices added since `from`: fn(pos[3], normal[3], color[3]) -> new color or undefined
    paint(from, fn) {
      const v = this.v;
      for (let i = from; i < v.length; i += 9) {
        const c = fn([v[i], v[i + 1], v[i + 2]], [v[i + 3], v[i + 4], v[i + 5]], [v[i + 6], v[i + 7], v[i + 8]]);
        if (c) { v[i + 6] = c[0]; v[i + 7] = c[1]; v[i + 8] = c[2]; }
      }
      return this;
    }
    build() { return new Mesh(new Float32Array(this.v)); }
  }

  /* Scene node. Transform = translate(pos) * rotate(rot: X then Y then Z) * scale.
   * Material-ish fields (not inherited): tint [r,g,b] multiplier, emissive 0..1,
   * alpha 0..1 (<1 drawn after opaque), unlit, castShadow. `visible` is inherited. */
  class Node {
    constructor(name, mesh) {
      this.name = name || ''; this.mesh = mesh || null; this.children = []; this.parent = null;
      this.pos = [0, 0, 0]; this.rot = [0, 0, 0]; this.scale = [1, 1, 1];
      this.visible = true; this.tint = null; this.emissive = 0; this.alpha = 1; this.unlit = false; this.castShadow = true;
      this.userData = {};
    }
    add(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } return this; }
    remove(n) { const i = this.children.indexOf(n); if (i >= 0) { this.children.splice(i, 1); n.parent = null; } return this; }
    find(name) {
      if (this.name === name) return this;
      for (const c of this.children) { const r = c.find(name); if (r) return r; }
      return null;
    }
    traverse(fn) { fn(this); for (const c of this.children) c.traverse(fn); }
    clone() { // deep copy, meshes shared
      const n = new Node(this.name, this.mesh);
      n.pos = this.pos.slice(); n.rot = this.rot.slice(); n.scale = this.scale.slice();
      n.visible = this.visible; n.tint = this.tint && this.tint.slice(); n.emissive = this.emissive; n.alpha = this.alpha;
      n.unlit = this.unlit; n.castShadow = this.castShadow; n.userData = Object.assign({}, this.userData);
      for (const c of this.children) n.add(c.clone());
      return n;
    }
    worldMatrix() { const l = M4.trs(this.pos, this.rot, this.scale); return this.parent ? M4.mul(this.parent.worldMatrix(), l) : l; }
  }

  // Bind a fixed set of opaque rigid parts once. Their normal node transforms
  // and visibility still drive the pose. Later attachments draw independently.
  const capacity=32;
  // Four unorm bytes per vertex. Pack joint family and a 5-bit second
  // influence into the fourth byte. Same palette and draws at both LODs.
  function packSkin(mesh,layout,pieces){
    if(!layout)return;
    const skin=mesh.skin=new Uint8Array(mesh.count*4);
    let at=0;
    for(let i=0;i<pieces.length;i++){
      const m=pieces[i],kind=layout[i],end=at+4*m.count;
      if(kind){
        if(m.masks)skin.set(m.masks,at);
        for(let j=at+3;j<end;j+=4)skin[j]=kind*32+Math.round(skin[j]*31/255);
      }
      at=end;
    }
  }
  function bindParts(root) {
    const parts=[];
    let length=0;
    root.traverse(n=>{
      if(n.mesh && n.alpha===1 && !n.unlit && n.castShadow) {
        parts.push(n); length+=n.mesh.data.length;
      }
    });
    if(!length || parts.length>capacity) return;
    const mesh=new Mesh(new Float32Array(length));
    mesh.slots=new Uint8Array(mesh.count);
    const batch=new Node('rig',mesh);
    batch.userData.parts=new Array(parts.length);
    if(root.userData.expression){
      const ids=['','legFL','legFR','legBL','legBR','head','mouth','open mouth'];
      const layout=parts.map(n=>Math.max(0,ids.indexOf(n.name)));
      packSkin(mesh,layout,parts.map(n=>n.mesh));
      batch.userData.skinLayout=layout;
      const skull=parts.find(n=>n.name==='head');
      batch.userData.skull=skull?skull.scale.slice():[1,1,1];
      batch.userData.spine=parts.findIndex(n=>n.name==='body');
      batch.userData.expression=root.userData.expression;
    }
    let start=0;
    parts.forEach((n,i)=>{
      const end=start+n.mesh.data.length;
      mesh.data.set(n.mesh.data,start);
      mesh.slots.fill(i,start/9,end/9);
      n.userData.joint={batch,i};
      start=end;
    });
    root.add(batch);
    return batch;
  }

  // --------------------------------------------------------------- shaders
  const VS_BATCH = `
layout(location=3) in float aSlot;
layout(location=4) in vec4 aTissue;
uniform vec4 uLips,uBrow;
uniform vec3 uSkull;
uniform int uSpine;
uniform int uBatch;
uniform mat4 uBones[28];
int slot(){return uBatch==1 ? int(aSlot) : gl_InstanceID;}
// Shared by the depth, colour and water passes. Both bone transforms
// receive the same point expressed in their own rest frames.
vec3 flex(vec3 p, mat4 m, out float share){
  share=0.;
  if(uBatch!=1 || uSpine<0) return (m*vec4(p,1.)).xyz;
  int encoded=int(aTissue.w*255.+.5), region=encoded>>5;
  if(region==0)return (m*vec4(p,1.)).xyz;
  share=float(encoded&31)/31.;
  vec3 rest=vec3(0.);
  if(region<=4){
    rest=vec3(region<=2?9.58:-5.63,-1.,(region&1)==1?4.19:-4.19);
  }else if(region==5){
    rest=vec3(7.4,2.7,0.);
    float chin=aTissue.x, pad=aTissue.y, arch=aTissue.z;
    float side=p.z>0.?1.:-1.;
    float lift=(side>0.?uBrow.x:uBrow.y)*arch;
    float curl=uBrow.z*(.7+.3*side*uBrow.w);
    p.x+=.27*pad*uLips.y-.16*chin*uLips.x-.20*lift;
    p.y+=chin*(-.65*uLips.x+.16*uLips.w)+.84*lift+
        pad*(curl*.49-.10*uLips.w+.09*uLips.z);
    p.z+=pad*(side*(curl*.22+.15*uLips.z)-.09*p.z*uLips.y);
  }else{
    // Match the inside of the lower jaw to the upper lip at each corner.
    float s=clamp(p.z*.49,-1.,1.);
    float lip=clamp(1.02-p.y,0.,1.);
    float rise=s*s*lip*(.33*uBrow.z+.18*uBrow.w*s+.11*uLips.z);
    // A round vowel rolls both lip corners down and smooths the two
    // muzzle lobes into one arch. Keep the centre under the nose fixed.
    float edge=abs(s), bow=4.*edge*(1.-edge);
    float purse=uLips.y*smoothstep(.04,.31,uLips.x);
    rise+=lip*(purse*(.245*bow-.6*s*s)+.155*uLips.w*bow);
    // Keep the hinge seam closed as the jaw flattens at a consonant.
    if(region==7)rise/=max(.055,.055+.98*uLips.x);
    p.y+=rise;
  }
  vec3 world=(m*vec4(p,1.)).xyz;
  if(share>0.){
    vec3 bindPoint=(region==5?uSkull*p:p)+rest;
    world=mix(world,(uBones[uSpine]*vec4(bindPoint,1.)).xyz,share);
  }
  return world;
}`;
  // Geometry and reflected light share the same travelling wave phases.
  const SEA = `
uniform highp int uRippleCount;
uniform vec4 uRipples[6];
vec3 wavePhase(vec2 p,float t){
  return vec3(dot(p,vec2(.024,.012))+t*1.41,dot(p,vec2(.035,-.044))-t*1.57,
              dot(p,vec2(.063,.036))+t*1.86);
}
float front(vec4 hit){return (8.+hit.z*(106.-14.*hit.z))*(.69+.31*hit.w);}
`;
  const VS_MAIN = `#version 300 es
${SEA}
${VS_BATCH}
uniform mat3 uNormals[28];
uniform vec4 uPaint[28];
out vec2 vMaterial;
out vec3 vLocal;
flat out vec3 vFinish;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol;
uniform mat4 uModel, uVP, uShadowVP; uniform mat3 uNrmM; uniform float uTime, uWave;
uniform vec4 uClimate;
out vec3 vN; out vec3 vC; out vec3 vW; out vec4 vS;
void main(){
  vec4 w = uModel * vec4(aPos, 1.0);
  vLocal=aPos;
  vFinish=vec3(0.);
  vN = normalize(uNrmM * aNrm); vC = aCol; vMaterial=vec2(0.,1.);
  if(uBatch!=0){
    int i=slot();
    mat4 m=uBones[i];
    if(m[3].w==0.){gl_Position=vec4(0.,0.,2.,1.);return;}
    float share;
    w=vec4(flex(aPos,m,share),1.);
    vec3 surfaceN=uNormals[i]*aNrm;
    if(share>0.)surfaceN=mix(surfaceN,uNormals[uSpine]*aNrm,share);
    vN=normalize(surfaceN);
    vC*=uPaint[i].rgb;
    vMaterial=vec2(m[0].w,uPaint[i].a);
    vFinish=vec3(m[1].w,m[2].w,0.);
    if(m[1].w==3.){
      // Ripple only the trailing, unpinned ends of the team scarf.
      float flap=smoothstep(3.,10.,-aPos.x);
      w.y+=flap*sin(uTime*6.-aPos.x*.54+w.z*.04)*.84;
      w.z+=flap*cos(uTime*9.3+aPos.x*.35)*.48;
    }
  }
  if (uWave > 0.0) {
    vec2 p=w.xz-uClimate.xy*.52;
    float lift=dot(sin(wavePhase(p,uTime)),vec3(2.35,1.31,.86));
    for(int i=0;i<uRippleCount;i++){
      vec4 r=uRipples[i];
      float d=length(w.xz-r.xy)-front(r);
      if(abs(d+5.)>33.)continue;
      float crest=1.-smoothstep(.0,17.,abs(d));
      float trough=1.-smoothstep(.0,19.,abs(d+17.));
      lift+=(crest*3.4-trough*1.8)*r.w*(1.-smoothstep(.08,2.46,r.z));
    }
    w.y+=lift*uWave;
  }
  vW = w.xyz; vS = uShadowVP * w;
  gl_Position = uVP * w;
}`;
  // A small shading path for WebGL software implementations. Keep scene
  // geometry, animated poses, depth, water motion and team colours identical.
  const FOREGROUND = `// Make a soft-edged window only in the foreground terrain between
// the lens and the local subject. Depth and shadows stay intact elsewhere.
uniform vec4 uFollow;
void clearForeground(vec3 p, vec3 eye) {
  if(uFollow.w<.01)return;
  vec3 axis=uFollow.xyz-eye;
  float span=max(.01,dot(axis,axis));
  vec3 d=p-eye;
  float along=dot(d,axis)/span;
  if(along<=0.||along>=1.)return;
  float r=length(d-axis*along);
  float mask=1.-smoothstep(8.5,15.,r/max(.14,along));
  mask*=smoothstep(1.,6.,(1.-along)*sqrt(span))*uFollow.w;
  float grain=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
  if(mask>grain)discard;
}`;
  const DISTRICT = `
// Map finishes stay on the remaining voxels. All distances are in world units.
// Shared by the hardware and recovery renderers, including the shadowed side.
uniform int uSetting;
uniform vec4 uFacades[25];
uniform float uCornices[25];
float lot(vec2 q){
  vec3 p=fract(q.xyx*vec3(.1031,.103,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float ink(float d,float halfSize,float aa){
  return 1.-smoothstep(halfSize-aa,halfSize+aa,abs(d));
}
float inlay(vec2 q,vec2 size,float aa){
  return 1.-smoothstep(-aa,aa,max(abs(q.x)-size.x,abs(q.y)-size.y));
}
// Excavated faces from the mesher: red carries a constant tag per face with
// the blue ratio, blue the continuous cut depth. Cardboard stays negative.
float unpackCut(inout vec3 c){
  float tag=floor((c.r+1.)*.25);
  if(tag<1.)return 0.;
  float amount=clamp(c.b,0.,1.);
  c.r-=4.*tag;
  c.b=(tag-1.)/64.*(c.r+c.g);
  return amount;
}
float mastMask(vec3 p){
  if(uSetting!=11)return 0.;
  vec2 q=p.xz-(p.x<800.?vec2(294.,717.):vec2(1306.,883.));
  return (1.-smoothstep(17.,21.,length(q)))*smoothstep(176.,185.,p.y);
}
// Solid timber, using the same coordinates as the decks in levels.js.
float timberMask(vec3 p,vec3 tone){
  vec2 q=abs(p.xz-800.);
  if(uSetting==12){
    // Both oxblood and teal upholstery continue over the rounded lip.
    // Ratios survive vertex AO and distinguish the ramp and brass foot.
    return (tone.g<.39*tone.r || tone.g>1.5*tone.r)?0.:1.;
  }
  if(uSetting==5)return smoothstep(.04,.16,tone.r-tone.b);
  if(uSetting!=11)return 0.;
  if(q.x>295.)return 1.;
  // Gangways and jetties reach onto the island. The rest is sand and soil.
  float walk=134.+.1144*max(0.,q.x-165.);
  float gangway=ink(q.y,34.,2.)*smoothstep(131.,137.,q.x)*ink(p.y-walk+11.,15.,2.);
  float jetty=inlay(q-vec2(0.,322.),vec2(128.,63.),2.)*(1.-smoothstep(133.,136.,p.y));
  return max(gangway,jetty);
}
// The inside of the original material: split fibres or settled layers.
vec3 crossSection(vec3 base,vec3 p,vec3 n,float wood,float unit){
  float aa=clamp(unit*.68,.18,2.4);
  float near=1.-smoothstep(.6,3.4,unit);
  float side=mix(1.,.4,smoothstep(.55,.95,abs(n.y)));
  float h=p.y+3.4*sin(p.x*.031+p.z*.019)+1.7*sin(p.z*.083-p.x*.027);
  float tone=lot(vec2(floor(h/12.)+40.,4.));
  float seam=ink(mod(h,12.)-1.,.8,aa);
  bool soil=uSetting==1||uSetting==4||uSetting==8||uSetting==11;
  vec3 bed=soil?mix(base,mix(vec3(.28,.165,.115),vec3(.63,.41,.22),tone),.58):base*mix(.74,1.08,tone);
  if(uSetting==9)bed=base*mix(vec3(.66,.78,.9),vec3(1.02,1.04,1.06),tone);
  vec3 earth=mix(base*.9,bed,side)*(1.-.24*seam*near);
  if(wood<.01)return earth;
  // Fibres follow the mast upwards, ship decks lengthwise and boards along X.
  bool post=mastMask(p)>.5,ship=uSetting==11;
  float along=post?p.y:ship?p.z:p.x;
  float across=post?p.x+.8*p.z:(ship?p.x:p.z)+.9*p.y;
  float fibre=across*.41;
  float strand=floor(fibre);
  float splinter=lot(vec2(strand,floor(along/21.+7.*lot(vec2(strand,3.)))));
  float groove=ink(abs(fract(fibre)-.5)-.5,.09,aa*.41);
  float ply=post?0.:lot(vec2(floor(p.y/11.),9.))-.5;
  vec3 torn=mix(base*.7,base*1.2+vec3(.13,.078,.034),clamp(.55+.45*ply+.8*near*(splinter-.5),0.,1.));
  torn*=1.-.34*near*groove;
  return mix(earth,torn,wood);
}
vec3 neighborhood(inout vec3 base,vec3 p,vec3 n,float unit){
  vec3 glow=vec3(0.);
  float aa=clamp(unit*.68,.18,2.4);
  float near=1.-smoothstep(.72,3.8,unit);
  float top=smoothstep(.57,.89,n.y);
  vec2 xz=p.xz;
  if(uSetting==3){
    // Project windows on the four original walls only. A crater or a chimney
    // must not acquire a new window when the terrain behind it is carved out.
    ivec2 grid=ivec2(clamp(floor((xz-100.)/300.),vec2(0.),vec2(4.)));
    int index=grid.x+5*grid.y;
    vec4 bounds=uFacades[index];
    vec2 local=xz-bounds.xy;
    vec2 gap=abs(abs(local)-bounds.zw);
    bool side=gap.x<gap.y;
    float u=side?local.y:local.x;
    float down=uCornices[index]-p.y;
    float wall=(1.-smoothstep(1.6,6.,min(gap.x,gap.y)))*smoothstep(.78,.97,max(abs(n.x),abs(n.z)));
    wall*=smoothstep(-1.,3.,down)*(1.-smoothstep(-12.,-3.,abs(u)-(side?bounds.w:bounds.z)));
    // Tinted slate and small zinc fasteners along alternating laps.
    vec2 tile=xz+vec2(32.*floor(xz.y/32.),0.);
    vec2 g=mod(tile,vec2(64.,32.));
    float tint=lot(floor(tile/vec2(64.,32.)));
    float peg=ink(length(vec2(min(g.x,64.-g.x)-6.,g.y-7.)),1.18,aa);
    base=mix(base,base*mix(vec3(.81,.88,1.04),vec3(1.17,1.09,1.03),tint)+
             vec3(.34,.26,.12)*peg*near,top);
    // Narrow flues are outside the facade planes and above the roofline.
    float flue=(1.-top)*smoothstep(5.,14.,-down)*(1.-smoothstep(.2,.52,abs(n.y)));
    if(flue>.001){
      vec2 brickUV=vec2(u+floor(p.y/8.)*8.,p.y);
      vec2 tileGap=abs(mod(brickUV+vec2(8.,4.),vec2(16.,8.))-vec2(8.,4.));
      float grout=ink(min(tileGap.x,tileGap.y),.52,aa);
      base=mix(base,vec3(.39,.21,.23)+vec3(.14,.11,.08)*grout,flue*near*.85);
    }
    if(wall>.001){
      float clay=lot(vec2(float(index),1.));
      vec3 brick=mix(vec3(.32,.23,.33),vec3(.57,.34,.28),clay);
      float row=floor(down/9.);
      vec2 joint=abs(mod(vec2(u+11.*row,down)+vec2(11.,4.5),vec2(22.,9.))-vec2(11.,4.5));
      float mortar=ink(min(joint.x,joint.y),.5,aa);
      vec3 face=mix(base,brick,.47)*(1.+near*(.11*mortar+.12*(lot(vec2(floor((u+11.*row)/22.),row))-.5)));
      vec2 q=vec2(mod(u+26.,52.)-26.,mod(down,60.)-34.);
      float floorID=floor(down/60.);
      float key=float(index)*17.+float(side)*9.+step(0.,side?local.x:local.y)*4.;
      float chance=lot(vec2(floor((u+26.)/52.)+key,floorID+7.));
      float glass=inlay(q,vec2(9.4,13.4),aa);
      float crossbar=max(ink(q.x,.82,aa),ink(q.y+4.,1.,aa));
      float frame=inlay(q,vec2(12.,16.),aa);
      float sill=inlay(q-vec2(0.,16.8),vec2(14.,1.4),aa);
      float edge=ink(mod(down,60.)-6.,1.55,aa);
      face=mix(face,vec3(.78,.57,.45),.58*edge);
      face=mix(face,vec3(.12,.115,.22),frame);
      face=mix(face,vec3(.77,.63,.54),sill);
      face+=vec3(.14,.11,.08)*inlay(q+vec2(0.,16.),vec2(13.,1.2),aa);
      float light=smoothstep(.34,.46,chance);
      vec3 lamp=mix(vec3(1.1,.49,.15),vec3(1.17,.82,.39),fract(chance*8.));
      if(chance>.91)lamp=vec3(.23,.66,.85);
      float shade=1.-.56*(1.-smoothstep(-.8,.8,q.y+13.-fract(chance*19.)*13.));
      float pane=glass*(1.-.94*crossbar);
      // Occasionally a house cat watches from behind the glass.
      if(chance>.72&&chance<.86){
        vec2 cat=q-vec2(chance>.79?4.6:-4.6,4.2);
        float ear=ink(abs(cat.x)-2.27,clamp((cat.y+5.9)*.46,0.,1.2),aa);
        float ears=ear*smoothstep(-6.1,-5.75,cat.y)*step(cat.y,-1.7);
        float head=ink(length(cat),3.28,aa);
        float body=ink(length((cat-vec2(0.,6.5))*vec2(.9,.55)),3.78,aa);
        pane*=1.-.94*max(ears,max(head,body));
      }
      vec3 night=mix(vec3(.065,.13,.255),lamp,light);
      glow=wall*(night*pane*shade*.91+lamp*light*.25*exp(-dot(q,q)*.0034));
      base=mix(base,face,wall);
    }
  }else if(uSetting==12){
    // Beer mats, brass and stitching belong to the original surfaces.
    // Mask by elevation so inlays disappear with the wood in an explosion.
    vec2 q=xz-800., a=abs(q);
    vec3 gold=vec3(1.,.674,.23), enamel=vec3(.11,.091,.169);
    float table=length(a-vec2(448.,418.));
    float stool=length(a-vec2(152.,274.));
    float fabric=1.-timberMask(p,base);
    float cushion=fabric*top;
    float boards=top*(1.-fabric);
    // Tufted leather. Fold and brass button meet at a diamond corner.
    if(cushion>.0){
      vec2 uv=a-vec2(152.,274.);
      vec2 cell=mod(vec2(uv.x+uv.y,uv.x-uv.y)*.7071+18.,36.)-18.;
      float d=min(abs(cell.x),abs(cell.y)), pin=length(cell);
      float pad=(1.-smoothstep(76.,80.,stool))*cushion;
      float tuck=1.-smoothstep(0.,6.,d);
      base*=1.+pad*(.084-.235*tuck-.21*ink(d,.48,aa)*near-.42*ink(pin,4.2,aa+1.));
      base=mix(base,gold*(.84+.16*cell.y),pad*ink(pin,1.66,aa)*near);
      base*=1.+cushion*(.13*ink(stool-84.,1.8,aa)-.29*ink(stool-82.,.6,aa));
    }
    float lane=floor(q.y/24.);
    vec2 wood=vec2(q.x+59.*lane,q.y);
    vec2 plank=mod(wood,vec2(177.,24.));
    vec2 seam=min(plank,vec2(177.,24.)-plank);
    float grain=sin(q.y*1.95+1.6*sin(.4*q.y+.051*q.x)+.62*sin(q.x*.124));
    float join=min(seam.x,seam.y);
    float stud=ink(length(seam-vec2(6.,4.)),.92,aa);
    float tone=lot(vec2(lane,floor(wood.x/177.)));
    base*=1.+boards*(.12*(tone-.5)+near*(.028*grain-.36*ink(join,.7,aa)+.09*ink(join-1.6,.6,aa)));
    base=mix(base,gold,.45*stud*boards*near);
    float lip=ink(p.y-187.,3.,aa)+ink(p.y-128.,3.,aa)+ink(p.y-155.,3.,aa);
    base=mix(base,gold,.75*min(1.,lip)*(1.-top));
    vec2 edge=a-vec2(388.,58.);
    float rail=length(max(edge,0.))+min(max(edge.x,edge.y),0.)-43.;
    float bar=ink(p.y-208.,1.5,.65)*top;
    float stripe=ink(rail,2.4,aa)+.67*ink(rail+7.,.85,aa);
    float rim=ink(table-189.,3.2,aa)+.68*ink(table-180.,1.1,aa);
    float stitch=ink(stool-79.,1.4,aa)*smoothstep(-.38,.12,sin(atan(a.y-274.,a.x-152.)*44.));
    float piping=ink(stool-92.,1.35,aa)*top*ink(p.y-176.,3.6,.8);
    float trim=clamp(bar*stripe+ink(p.y-152.,1.6,.65)*top*rim+cushion*stitch+piping,0.,1.);
    base=mix(base,gold,trim);
    glow+=trim*vec3(.13,.05,.01);
    float center=length(q);
    float mat=bar*(1.-smoothstep(75.-aa,75.+aa,center));
    float coaster=ink(p.y-152.,1.5,.65)*top*(1.-smoothstep(115.-aa,115.+aa,table));
    float seal=max(mat,coaster);
    if(seal>.001){
      vec2 uv=mat>.001?q:(a-vec2(448.,418.))*vec2(1.,-1.)*.65;
      float r=length(uv);
      float ring=ink(r-70.,3.,aa)+ink(r-61.,.95,aa);
      uv.x=abs(uv.x);
      float paw=min(length((uv-vec2(0.,14.))*vec2(.73,1.))-19.,length(uv-vec2(17.,21.))-13.);
      paw=min(paw,length((uv-vec2(12.,-23.))*vec2(1.,.76))-9.6);
      paw=min(paw,length((uv-vec2(34.,-6.))*vec2(1.,.79))-8.);
      vec3 crest=mix(enamel,gold,clamp(ring,0.,1.));
      crest=mix(crest,vec3(1.,.827,.51),1.-smoothstep(-aa,aa,paw));
      base=mix(base,crest,.91*seal);
    }
  }else if(uSetting==11&&abs(p.x-800.)>295.){
    // Staggered planks run bow to stern. The circular fittings are flush.
    float home=p.x<800.?294.:1306.;
    vec2 mast=xz-vec2(home,p.x<800.?717.:883.);
    float shaft=(1.-smoothstep(17.,21.,length(mast)))*smoothstep(176.,185.,p.y);
    float lane=floor((p.x-home)/18.);
    vec2 wood=vec2(p.x-home,p.z+51.*lane);
    vec2 plank=mod(wood,vec2(18.,153.));
    vec2 seam=min(plank,vec2(18.,153.)-plank);
    float join=min(seam.x,seam.y);
    float grain=sin(wood.x*2.7+.77*sin(wood.y*.116)+1.4*sin(wood.x*.44+wood.y*.043));
    float end=ink(length(seam-vec2(3.3,4.)),.82,aa);
    float brass=ink(length(seam-vec2(3.3,4.))-.94,.27,aa);
    float tone=lot(vec2(lane,floor(wood.y/153.)));
    vec3 oak=base*mix(vec3(.80,.68,.59),vec3(1.24,1.19,1.02),tone);
    oak*=1.+near*(.067*grain-.58*ink(join,.62,aa)+.185*ink(join-1.28,.44,aa)-.74*end);
    oak+=vec3(.37,.23,.09)*brass*near;
    base=mix(base,oak,top);
    float belt=abs(mod(p.y+4.,23.)-11.5);
    float board=ink(belt,1.05,aa);
    vec3 hull=base*(1.-.48*board+.14*ink(belt-1.7,.45,aa));
    hull=mix(hull,vec3(.98,.58,.21),.84*ink(p.y-150.,2.,aa));
    base=mix(base,hull,(1.-top)*(1.-shaft)*near);
    if(shaft>.01){
      float ring=mod(p.y-179.,74.);
      float cord=ink(ring-14.,7.,aa);
      float binding=ink(abs(ring-14.)-9.,1.75,aa);
      vec3 post=base*1.14+vec3(.15,.077,.045);
      post*=1.+.145*near*sin(dot(mast,vec2(1.14,1.56))+sin(p.y*.067));
      post=mix(post,vec3(.79,.52,.25)*(.81+.19*sin(p.y*2.18+dot(mast,vec2(.36)))),cord);
      post=mix(post,vec3(.18,.22,.27),binding);
      post+=vec3(.61,.39,.15)*ink(abs(ring-14.)-10.3,.52,aa);
      base=mix(base,post,shaft);
      glow+=vec3(.14,.061,.018)*shaft*(.35+cord);
    }
  }
  // Edge inlays are tied to the same grid as the models in levels.js.
  if(uSetting==1){
    // Wavy clay strata, interrupted by pebbles where the turf was blasted.
    float soil=(1.-top)*near;
    float band=p.y+4.*sin(p.x*.031)+3.*sin(p.z*.071);
    float ore=ink(mod(band,23.)-6.,1.45,aa);
    base=mix(base,base*vec3(1.25,1.04,.89)+vec3(.09,.052,.025),ore*soil);
    vec2 sod=xz*.031;
    float meadow=smoothstep(.03,.17,base.g-base.r)*top;
    base*=1.+.065*meadow*sin(sod.x+sin(sod.y*2.))*sin(sod.y+.6);
  }else if(uSetting==2||uSetting==7){
    // Kitchen tile corner lozenges and a two-tone pool mosaic around the bath.
    float bath=float(uSetting==7);
    vec2 q=abs(mod(xz+32.,64.)-32.);
    float diamond=q.x+q.y;
    float glaze=(1.-smoothstep(10.-aa,10.+aa,diamond))*.78;
    float inset=ink(diamond-7.5,.85,aa);
    float rim=max(abs(p.x-800.),abs(p.z-800.));
    float porcelain=bath*smoothstep(458.,474.,rim)*ink(p.y-162.,4.,1.);
    float mask=top*near*mix(1.,porcelain,bath);
    base=mix(base,mix(vec3(.12,.22,.33),vec3(.09,.42,.49),bath),glaze*mask);
    base=mix(base,vec3(.97,.79,.43),inset*mask);
    if(uSetting==7){
      vec2 uv=mod(xz,16.);
      vec2 seam=min(uv,16.-uv);
      float stripe=ink(rim-495.,13.,aa);
      float tile=lot(floor(xz/16.));
      vec3 blue=mix(vec3(.075,.29,.45),vec3(.26,.82,.78),tile);
      blue=mix(blue,vec3(.85,.89,.77),ink(min(seam.x,seam.y),.85,aa));
      base=mix(base,blue,stripe*porcelain*top);
      base=mix(base,vec3(.95,.61,.22),ink(abs(rim-495.)-14.,1.25,aa)*porcelain*top);
    }
  }else if(uSetting==5){
    // The opposing sofas have quilted fabric, the centre table is inlaid.
    float timber=ink(p.y-201.,4.,2.)*ink(p.x-800.,185.,2.);
    vec2 stripe=abs(abs(xz-800.)-vec2(151.,319.));
    float fillet=min(stripe.x,stripe.y);
    float trim=max(ink(fillet,1.6,aa),ink(fillet-6.,.73,aa));
    base=mix(base,vec3(.97,.71,.32),top*timber*trim*.85);
    vec2 diamond=vec2(p.x+p.z,p.x-p.z);
    vec2 q=abs(mod(diamond+24.,48.)-24.);
    float lines=ink(min(q.x,q.y),1.42,aa);
    float tack=ink(length(q),3.7,aa);
    float velvet=top*near*smoothstep(.01,.19,base.b-base.r);
    base*=1.+velvet*(.12-.32*lines-.19*exp(-dot(q,q)*.012));
    base=mix(base,vec3(.87,.64,.31),.82*velvet*tack);
  }else if(uSetting==6){
    // Checkout belt ribs and steel guides stop at the edge of each till.
    vec2 till=xz-vec2(800.,800.);
    till=vec2(till.x-458.*round(till.x/458.),abs(till.y)-584.);
    float belt=top*inlay(till,vec2(94.,69.),aa)*ink(p.y-177.,3.,1.);
    float edge=ink(abs(till.y)-63.,3.2,aa);
    float ribs=ink(mod(till.x,7.)-3.5,.71,aa);
    base*=1.-.26*belt*ribs*near;
    base=mix(base,vec3(.76,.80,.83),edge*belt*.86);
    float track=ink(abs(p.z-800.)-182.,2.15,aa)*ink(p.y-173.,3.,1.);
    glow+=vec3(.08,.47,.39)*top*track;
  }else if(uSetting==9){
    // Foil ribbons and woven gift wrap. White snow stays unpatterned.
    float parcel=smoothstep(146.,156.,p.y);
    float foil=step(.51*base.r,base.g)*step(2.35*base.b,base.r);
    vec3 an=abs(n);
    vec2 wrap=an.y>max(an.x,an.z)?xz:vec2(an.x>an.z?p.z:p.x,p.y);
    // Stagger the pattern across the sides, keep the satin ribbon plain.
    wrap.x+=18.*mod(floor((wrap.y+18.)/36.),2.);
    vec2 q=mod(wrap+18.,36.)-18.;
    vec2 r=vec2(q.x+q.y,q.y-q.x)*.7071;
    float star=max(ink(min(abs(q.x),abs(q.y)),.8,aa),ink(min(abs(r.x),abs(r.y)),.7,aa));
    float print=star*ink(length(q),7.,aa);
    float spot=ink(abs(length(q)-11.),.48,aa)*step(.0,q.x*q.y);
    base=mix(base,vec3(1.,.81,.56),near*parcel*(1.-foil)*(.69*print+.29*spot));
    glow+=vec3(.28,.164,.043)*parcel*foil*(.65+.35*sin(.24*p.x+.071*p.z));
    float rug=ink(p.y-141.,2.8,1.)*top*(1.-smoothstep(165.,169.,length(xz-800.)));
    vec2 ruv=xz-800.;
    float edge=length(ruv*vec2(.988,1.016))-145.;
    float hem=ink(edge-10.,2.,aa)+ink(edge+12.,1.,aa);
    float zig=ink(edge-6.*sin(atan(ruv.y,ruv.x)*48.),1.8,aa);
    base=mix(base,vec3(.98,.68,.34),rug*(.7*hem+.83*zig)*near);
  }else if(uSetting==10){
    // Eight docking platforms, each with a cyan perimeter and four amber gates.
    vec2 d=xz-800.;
    float sector=floor(.5+atan(d.y,d.x)*1.273239545);
    vec2 centre=488.*vec2(cos(.78539816*sector),sin(.78539816*sector));
    bool hub=length(d)<216.;
    vec2 radial=hub?d:d-centre;
    float ring=length(radial)-(hub?90.:71.);
    float slot=min(abs(radial.x),abs(radial.y));
    float gate=ink(slot,11.,aa);
    float mask=ink(ring,2.1,aa)*top;
    base*=1.-.49*ink(ring,5.,aa)*top;
    glow+=mix(vec3(.04,.79,.96),vec3(1.24,.47,.075),gate)*mask;
    glow+=vec3(.013,.18,.26)*ink(ring,7.,aa)*top;
    float led=ink(mod(p.y,28.)-5.,1.45,aa)*(1.-top);
    glow+=vec3(.085,.38,.55)*led*near;
  }
  if(uSetting==13){
    // The stone and the tesserae are sampled at the world point on the
    // destructible mesh. No floating trim is left behind after a blast.
    vec2 d=xz-800.;
    vec2 q=abs(d);
    vec3 gild=vec3(.99,.664,.24);
    vec2 face=vec2(abs(n.x)>abs(n.z)?p.z:p.x,p.y);
    vec2 uv=n.y>.68?xz:face;
    vec2 lintel=abs(d);
    float along=min(lintel.x,lintel.y),across=max(lintel.x,lintel.y);
    // Keep the buttress all one material up to the cap, with a gilt rail.
    if(across>345. && across<618. && along<173.){
      float slope=412.-.6411*(across-338.);
      float offset=d.x*d.y*sign(lintel.x-lintel.y)/max(1.,across);
      float dist=abs(offset-115.-(across-338.)*.0418);
      float rail=(1.-smoothstep(31.,40.,dist))*(1.-smoothstep(6.,16.,abs(p.y-slope)));
      float border=max(ink(dist-26.,1.4,aa),ink(dist-22.,.6,aa));
      base=mix(base,mix(vec3(.085,.397,.441),gild,border),rail*top);
    }
    vec2 cell=n.y>.68?vec2(42.):vec2(45.,19.);
    uv.x+=cell.x*.5*mod(floor(uv.y/cell.y),2.);
    vec2 seam=abs(mod(uv+cell*.5,cell)-cell*.5);
    float joint=ink(min(seam.x,seam.y),.43,aa);
    float patchTone=lot(floor(uv/cell));
    base*=1.+near*(.12*(patchTone-.52)-.31*joint);
    float course=ink(mod(p.y+9.,19.)-9.,1.15,aa);
    float damp=(1.-smoothstep(68.,145.,p.y))*(1.-top);
    float moss=smoothstep(.72,.93,patchTone)*smoothstep(.15,.83,course+damp*.68);
    base=mix(base,vec3(.135,.34,.22),(.19*damp+.58*moss)*near);
    // Warm plinth and cool-weathered chancel. A gradual brass seam replaces
    // mixed material triangles on worn circular parapets.
    float beam=max(abs(d.x),abs(d.y)),width=min(abs(d.x),abs(d.y));
    if(beam>251. && beam<363. && width<152.){
      float goldBand=max(ink(p.y-327.,7.,aa),ink(p.y-249.,6.,aa));
      float channel=ink(mod(width,15.)-7.,2.2,aa)*(1.-top);
      float column=smoothstep(247.,265.,p.y)*(1.-smoothstep(316.,328.,p.y));
      base=mix(base,vec3(.8,.595,.402)*(.98-.15*channel-.09*joint),column);
      base=mix(base,gild,goldBand*.88);
      if(p.y>382. && width<48. && top<.6){
        float diamond=width+abs(p.y-401.)*.78;
        float eye=ink(diamond-14.,1.47,aa);
        base=mix(base,vec3(.049,.248,.292),1.-smoothstep(15.,18.,diamond));
        base=mix(base,gild,max(eye,1.-smoothstep(3.,6.,diamond)));
      }
    }
    float radius=length(d),x=min(q.x,q.y),z=max(q.x,q.y);
    if(top>.01 && p.y>202. && p.y<238. && radius<201.){
      // A brass, lapis and carnelian rose on the crossing.
      float angle=atan(d.y,d.x+.0001);
      vec2 wedge=vec2(cos(mod(angle+.19635,.3927)-.19635),sin(mod(angle+.19635,.3927)-.19635))*radius;
      float lobe=abs(wedge.x-98.)*.32+abs(wedge.y)-15.;
      float inside=smoothstep(29.,33.,radius)*(1.-smoothstep(153.,155.,radius));
      vec3 lapis=mix(vec3(.055,.238,.387),vec3(.58,.13,.24),.5+.5*cos(angle*8.));
      vec3 pane=mix(lapis,vec3(.062,.65,.66),1.-smoothstep(-2.,2.,lobe));
      float enamel=max(ink(radius-160.,1.7,aa),ink(radius-150.,2.,aa));
      enamel=max(enamel,max(ink(radius-36.,2.5,aa),inside*ink(lobe,1.,aa)));
      enamel=max(enamel,ink(radius-183.,1.25,aa));
      base=mix(base,pane,.85*inside*top);
      base=mix(base,gild,enamel*top);glow+=gild*.19*enamel*top;
    }else if(top>.01){
      float outer=length(q-472.);
      float walk=max(ink(x-69.,1.6,aa),ink(x-76.,.75,aa))*(1.-smoothstep(352.,375.,z))*smoothstep(201.,224.,z);
      float rim=length(vec2(x,z-544.));
      float trim=max(walk,max(ink(rim-105.,1.6,aa),ink(rim-88.,1.,aa)))*smoothstep(201.,214.,p.y)*(1.-smoothstep(234.,237.,p.y));
      trim=max(trim,(ink(outer-141.,1.,aa)+ink(outer-136.,1.,aa))*(1.-smoothstep(158.,165.,p.y)));
      base=mix(base,gild,clamp(trim*top,0.,1.));
    }
  }
  // Light refracted through the water picks out shallow rocks and the reef.
  if(uSetting==8||uSetting==4||uSetting==13||(uSetting==11&&abs(p.x-800.)<296.)){
    vec2 sea=(xz+vec2(.36,-.22)*p.y)*.083;
    float t=.58*uTime;
    float depth=uSetting==8?.94:1.-smoothstep(68.,148.,p.y);
    float wave=sin(sea.x+t+.83*sin(sea.y-t))+sin(sea.y+t*.81)+.58*sin(sea.y-sea.x-.75*t);
    float caustic=ink(wave,.075,.09+aa*.07)*near;
    glow+=depth*(.015+.21*caustic)*vec3(.44,.93,.87);
    base*=mix(vec3(1.),vec3(.82,.99,1.08),.65*depth);
  }
  return glow;
}
`;
  // Weapon areas follow the destructible surface, like the capture area.
  // Shared by the hardware and recovery renderers. Costs no draw calls.
  const ZONES = `
uniform int uZoneCount;
uniform vec4 uZones[4],uZoneColors[4];
vec3 zonePaint(vec3 col,vec3 p){
  for(int i=0;i<uZoneCount;i++){
    vec4 zone=uZones[i],tint=uZoneColors[i];
    vec3 d=p-zone.xyz;
    float radial=length(d.xz)-zone.w;
    float width=max(1.6,zone.w*.018),reach=max(66.,zone.w);
    if(radial>width+2.||abs(d.y)>reach+10.)continue;
    float edge=1.-smoothstep(width,width+2.,abs(radial));
    float inside=1.-smoothstep(-2.,.5,radial);
    float band=1.-smoothstep(reach,reach+10.,abs(d.y));
    float pulse=.87+.13*sin(uTime*5.);
    col=mix(col,tint.rgb*1.35,band*tint.a*min(1.,.1*inside+.9*pulse*edge));
  }
  return col;
}
`;
  // Board-space printing survives camera changes, clipping and craters.
  // Filter the small details as the camera rises to the tactical view.
  const CARTON = `
float paperEdge(float d,float aa){return 1.-smoothstep(-aa,aa,d);}
vec3 printedBoard(vec3 local,float unit){
  float height=local.x+64.;
  vec2 uv=local.yz, q=abs(uv);
  float aa=clamp(unit*.6,.045,2.4);
  float detail=1.-smoothstep(.42,1.8,unit);
  float farInk=1.-smoothstep(1.7,5.2,unit);
  vec3 ink=vec3(.18,.087,.085), stock=vec3(.84,.515,.225);
  float edge=min(51.5-q.x,16.5-q.y);
  // Creased long folds, a lighter lip, and exposed corrugated flutes.
  // Surface nets round the top of a steep ramp near cell boundaries.
  // Keep the print intact there and expose fluting only on the cut edge.
  float cut=1.-smoothstep(.32,1.9,height);
  cut*=max(1.-smoothstep(-.25,.78,height),1.-smoothstep(2.4,6.2,edge));
  float wave=sin((uv.x+uv.y)*2.95);
  float flute=paperEdge(abs(height-.91*wave)-.28,aa);
  vec3 layer=mix(vec3(.39,.188,.095),vec3(.89,.571,.28),.25+.75*flute);
  layer+=.14*paperEdge(abs(abs(height)-1.9)-.22,aa);
  vec3 c=mix(stock,layer,cut);
  c*=1.-.33*paperEdge(edge-1.6,aa)+.14*paperEdge(abs(edge-2.2)-.5,aa);
  c*=1.-detail*.23*paperEdge(abs(q.y-10.5)-.27,aa);
  // Two bands of saffron packing tape and directional ink chevrons.
  float tape=paperEdge(abs(q.x-34.)-6.4,aa);
  float chevron=abs(uv.x-sign(uv.x)*34.+abs(mod(uv.y+5.,10.)-5.)*.64-1.5);
  vec3 band=mix(vec3(1.,.787,.265),ink,farInk*.91*paperEdge(chevron-1.62,aa));
  band+=detail*.13*paperEdge(abs(abs(q.x-34.)-5.8)-.5,aa);
  c=mix(c,band,tape);
  // A stamped paw on a cream circular seal.
  float radius=length(uv);
  float pad=length(vec2(uv.x,1.21*(uv.y-2.45)))-4.5;
  pad=min(pad,length(vec2(q.x-2.85,uv.y-3.8))-1.92);
  float toe=min(length((vec2(q.x,uv.y)-vec2(2.42,-4.18))*vec2(1.,.82))-1.79,
                length((vec2(q.x,uv.y)-vec2(6.09,-1.34))*vec2(1.,.86))-1.59);
  float mark=min(min(pad,toe),abs(radius-10.2)-.63);
  vec3 stamp=mix(vec3(1.,.909,.687),ink,paperEdge(mark,aa));
  c=mix(c,stamp,paperEdge(radius-11.65,aa)*(1.-cut));
  vec2 cell=floor(uv*vec2(1.65,5.6)+height*.53);
  float fibre=fract(52.982*fract(dot(cell,vec2(.06711,.005837))))-.5;
  return c*(1.+.118*detail*fibre+.025*sin(uv.y*1.72)*detail);
}
`;
  const FS_CPU = `#version 300 es
precision highp float;
in vec3 vN;in vec3 vC;in vec3 vW;in vec2 vMaterial;
uniform vec3 uSunDir,uSunCol,uAmbTop,uAmbBot,uFogCol,uCamPos,uTint;
uniform float uFogNear,uFogFar,uEmissive,uAlpha,uUnlit,uWave,uGround;
uniform float uTime;
${ZONES}
${DISTRICT}
${FOREGROUND}
${CARTON}
out vec4 o;
void main(){
  if(uGround>.5)clearForeground(vW,uCamPos);
  vec3 n=normalize(vN);
  float wrap=max(0.,dot(n,uSunDir)*.78+.22);
  vec3 light=mix(uAmbBot,uAmbTop,n.y*.5+.5)+uSunCol*(.12+.79*wrap);
  vec3 base=vC;
  float freshCut=uGround>.5?unpackCut(base):0.;
  base*=uTint;
  vec3 glow=vec3(0.);
  if(uGround>.5){
    float unit=max(length(dFdx(vW)),length(dFdy(vW)));
    if(vC.x < -16.)base=printedBoard(vC,unit);
    else{
      vec3 section=freshCut>0.?crossSection(base,vW,n,timberMask(vW,base),unit):base;
      glow=neighborhood(base,vW,n,unit)*(1.-.85*freshCut);
      base=mix(base,section,freshCut);
    }
  }
  vec3 c=base*mix(light,vec3(1.),clamp(uUnlit+vMaterial.x+uEmissive,0.,1.))+glow;
  if(uGround>.5)c=zonePaint(c,vW);
  if(uWave>0.)c=mix(c,uFogCol,.15);
  float fog=smoothstep(uFogNear,uFogFar,distance(vW,uCamPos));
  o=vec4(mix(c,uFogCol,fog),uAlpha*vMaterial.y);
}`;
  const FS_SKY_CPU = `#version 300 es
precision highp float;
in vec2 vUv;
uniform int uDome;
uniform vec3 uTop,uBot;
uniform sampler2D uArtSky;
uniform float uArt,uAspect;
out vec4 o;
void main(){
  vec2 scale=min(vec2(1.),vec2(uAspect/1.75,1.75/uAspect));
  vec2 uv=.5+vec2(1.,-1.)*(vUv-.5)*scale;
  o=uArt>2.5?texture(uArtSky,uv):vec4(mix(uBot,uTop,vUv.y),1.);
  if(uDome==8 && uArt<2.5)o=vec4(mix(vec3(.026,.18,.27),vec3(.12,.59,.65),vUv.y),1.);
}`;
  const FS_MAIN = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vN; in vec3 vC; in vec3 vW; in vec4 vS;
in vec2 vMaterial;
in vec3 vLocal;
flat in vec3 vFinish;
uniform sampler2D uWeave,uProbe,uDetail;
uniform bool uRelief,uCinema,uStrata;
uniform bool uFabric,uLitSet;
uniform bool uCat,uEnamel,uDistant,uSpray;
uniform int uGear;
uniform int uEffect;
uniform vec3 uFlashColor;
uniform vec3 uPubLight,uPubSign,uPubTint;
uniform vec4 uWake;
uniform vec3 uSunDir, uSunCol, uAmbTop, uAmbBot, uFogCol, uCamPos, uTint;
uniform float uFogNear, uFogFar, uEmissive, uAlpha, uUnlit, uWave, uShadowOn, uTime;
uniform sampler2DShadow uShadow;
uniform sampler2D uShore;
uniform sampler2D uMirror;
uniform sampler2D uPigment;
uniform bool uPainted;
uniform vec2 uScreen;
uniform bool uReflecting;
${ZONES}
${FOREGROUND}
${CARTON}
uniform vec2 uShoreSize;
uniform vec2 uFlood;
uniform float uIsland, uWater, uGround;
uniform vec3 uContact[8];
uniform int uContacts;
uniform int uTheme, uBurnCount;
uniform bool uLightweight;
uniform vec4 uBurns[8];
uniform float uCoal[8];
${SEA}
uniform vec3 uSky;
// Integrated horizontal wind, precipitation type, night strength.
uniform vec4 uClimate, uFlash, uGoal;
uniform vec4 uHeading, uHeadingAxis;
uniform vec3 uGoalColor;
out vec4 o;

// Ultra surface library. The grain is attached to world coordinates, so it
// also covers the exposed side of a freshly cut crater, without a UV unwrap.
uniform bool uUltra;
${DISTRICT}
float seed2(vec2 uv){
  vec3 q=fract(uv.xyx*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float field2(vec2 uv){
  vec2 i=floor(uv), f=fract(uv); f=f*f*(3.-2.*f);
  return mix(mix(seed2(i),seed2(i+vec2(1,0)),f.x),mix(seed2(i+vec2(0,1)),seed2(i+1.),f.x),f.y);
}
float satin(float t,float width){
  return .5+.5*cos(t)*(1.-smoothstep(.85,3.8,width));
}
float seamLine(float t,float r,float blur){
  return 1.-smoothstep(max(.0,r-blur),r+blur,abs(t));
}
void paintGround(inout vec3 base,vec2 xz,float up,float near,inout float height){
  // Paint is anchored to the island, not to the triangulation. A new
  // crater keeps the colour bands on its walls and the pattern on its rim.
  if(uPainted){
    bool boards=(uSetting==5||uSetting==6||uSetting==12);
    vec2 sampleUV=boards?xz/vec2(212.,166.):mat2(.93,.368,-.368,.93)*xz/144.;
    vec3 grainRGB=texture(uPigment,sampleUV).rgb;
    float luma=dot(grainRGB,vec3(.26,.64,.10));
    float layer=up*near;
    float relief=0.;
    if(uSetting==1){
      float meadow=smoothstep(.02,.18,base.g-base.r)*smoothstep(.06,.3,base.g-base.b);
      layer*=meadow;
      relief=(luma-.43)*1.21;
      base=mix(base,base*vec3(.89,.998,1.21),layer);
    }else if(uSetting==9){
      layer*=smoothstep(.65,.82,base.b);
      relief=(luma-.742)*.53;
    }else if(boards){
      layer*=smoothstep(.0,.16,base.r-base.b);
      relief=(luma-.34)*(uSetting==12?.36:.62);
    }else{
      layer*=smoothstep(.02,.19,base.g-base.b)*smoothstep(.34,.7,base.g);
      relief=(luma-.72)*.89;
    }
    base*=1.+layer*clamp(relief,-.34,.34);
    height+=layer*relief*.32;
  }
}
void surface(inout vec3 base,inout vec3 n,inout float gloss, float unit,float wood,float fresh){
  vec2 xz=vW.xz;
  float up=smoothstep(.45,.86,n.y);
  vec2 uv=mix(vec2(vW.x+vW.z,vW.y),xz,up);
  float near=1.-smoothstep(.6,2.,unit);
  float fine=near*(1.-smoothstep(.13,.74,unit));
  float broad=field2(xz*.017+vW.y*.014)-.5;
  float small=field2(uv*.15)-.5;
  float grain=field2(uv*1.76)-.5;
  float irregular=field2(uv*.72+small)-.5;
  float height=.075*irregular+.04*grain;
  base*=1.+.098*broad+.047*small+.058*irregular*near+.068*grain*fine;
  if(uSetting==1){
    // Downy turf and warm, pebbly soil. Patches of clover catch cooler light.
    float grass=smoothstep(-.05,.10,base.g-base.r)*smoothstep(.08,.27,base.g-base.b);
    float field=smoothstep(-.25,.25,broad+.33*small+.04*irregular);
    base=mix(base,base*mix(vec3(.56,.87,1.14),vec3(.89,.99,.9),field),grass);
    vec2 tuft=mat2(.8,-.6,.6,.8)*uv*vec2(.31,.59);
    float strands=field2(tuft*vec2(.72,2.1)+broad)-.5;
    base*=1.+grass*near*(.18*strands+.055*small);
    height+=grass*(strands*.17+small*.15);
    base*=1.+(1.-grass)*.09*sin(vW.y*.38+4.*broad+small);
  } else if(uSetting==5){
    // Upholstery with a visible twill and golden running stitches along seams.
    float fabric=smoothstep(-.04,.14,base.b-base.r);
    vec2 uv2=uv+vec2(.18,-.18)*small;
    float warp=satin(uv2.x*6.28,unit*6.28);
    float weft=satin(uv2.y*6.28,unit*6.28);
    float weave=mix(weft,warp,satin((uv2.x+uv2.y)*3.14,unit*4.44));
    vec2 edge=abs(mod(uv+32.,64.)-32.);
    float d=min(edge.x,edge.y);
    float seam=seamLine(d-3.,.43,.2+.65*unit)*smoothstep(.12,.34,sin((edge.x<edge.y?uv.y:uv.x)*1.62));
    base*=1.+fabric*near*((weave-.5)*.24-.24*seamLine(d,.9,unit+.05));
    base=mix(base,vec3(.94,.8,.55),.66*near*seam*fabric*up);
    height+=fabric*((weave-.5)*.082+seam*.26);
    float timber=sin(uv.y*.7+small*.9+4.*broad+sin(uv.x*.034)*.6);
    base*=1.+(1.-fabric)*near*(.05*timber+.08*small);
    gloss=mix(.35,.07,fabric);
  } else if(uSetting==10){
    // Brushed panels with inset corners and thin luminous circuit traces.
    vec2 sheet=uv;sheet.x+=32.*floor(uv.y/32.);
    vec2 edge=abs(mod(sheet+vec2(32.,16.),vec2(64.,32.))-vec2(32.,16.));
    float stud=length(edge-vec2(6.6));
    float lit=seamLine(edge.y-7.,.55,.2+unit*.55)*step(9.,edge.x)*step(.45,seed2(floor(sheet/vec2(64.,32.))));
    base*=1.+.12*sin(uv.y*4.)*fine+.13*seamLine(stud-1.,.34,.26+.5*unit)*near;
    base+=vec3(.07,.59,.78)*lit*up*near;
    height+=.14*seamLine(stud,1.1,.35+unit);
    gloss=.85;
  } else if(uSetting==9){
    float snow=smoothstep(.64,.83,base.b);
    float glint=pow(max(0.,2.*grain),6.)*smoothstep(.36,.86,n.y);
    base+=snow*fine*.38*glint;
    height+=snow*.13*small;
    gloss=.33;
  } else if(uSetting==4||uSetting==11) {
    // Layer sand ripples across the beach. Wood uses long grain instead.
    float sand=(1.-wood)*smoothstep(.02,.19,base.g-base.b)*smoothstep(.31,.67,base.g);
    float windridge=sin(uv.y*.42+sin(uv.x*.058+.4*small)+broad*4.);
    base*=1.+sand*(.045*windridge*near+grain*.16*fine);
    base*=mix(vec3(1.),vec3(.97,.91,.86),sand);
    height+=sand*(.09*windridge+.06*grain);
    gloss=.055;
  } else if(uSetting==3){
    float streak=field2(uv*vec2(.026,.85)+broad+small*.2)-.5;
    base*=1.+.17*streak*near+.1*broad;
    height+=.085*streak;
    gloss=.26;
  } else {
    vec2 edge=abs(mod(xz+32.,64.)-32.);
    float d=min(edge.x,edge.y);
    float tile=seed2(floor(xz/64.));
    // The tavern has boards and the reef has none. No square grid there.
    float laid=uSetting==12||uSetting==8||uSetting==13?0.:up*(1.-fresh);
    height+=.75*laid*smoothstep(0.,4.,d);
    base*=1.+laid*(tile-.5)*.065;
    gloss=(uSetting==7||uSetting==8?.85:.44)*up+.08;
  }
  paintGround(base,xz,up,near*(1.-fresh)*(uSetting==11?1.-wood:uSetting==12?wood:1.),height);
  // Surface-gradient bump mapping. Fade before the pattern can alias.
  vec3 dx=dFdx(vW),dy=dFdy(vW);
  vec3 a=cross(dy,n),b=cross(n,dx);
  float den=dot(dx,a);
  vec3 grad=sign(den)*(dFdx(height)*a+dFdy(height)*b)/max(.000001,abs(den));
  n=normalize(n-clamp(grad,vec3(-.26),vec3(.26))*near*.89);
}
// The shore mask already contains the distance to the new coast.
// Follow that contour instead of radiating from the centre of the arena.
vec3 floodWash(vec3 body,float shore,float chop,float ripple) {
  if(uFlood.y<=0. || shore<.016)return body;
  float t=uFlood.x;
  float rush=smoothstep(.0,.37,t)-smoothstep(.42,1.,t);
  float life=smoothstep(.0,.085,t)*(1.-smoothstep(.58,1.,t))*uFlood.y;
  float wav=.045*chop+.032*ripple;
  float at=shore+wav-.08-.69*rush;
  float crest=1.-smoothstep(.026,.12,abs(at));
  float lace=1.-smoothstep(.009,.058,abs(at+.18-.044*chop));
  float wake=smoothstep(-.24,.0,at)*(1.-smoothstep(.04,.31,at));
  float edge=smoothstep(.016,.09,shore);
  float glint=life*edge*(crest+.57*lace*smoothstep(-.68,.22,ripple));
  vec3 water=mix(body,vec3(.11,.68,.77),life*edge*.6*wake);
  return mix(water,vec3(.95,1.,1.),min(1.,glint));
}
// A travelling crest with two trailing ripples. The same gradients bend
// highlights and real-time reflections. Foam only forms on the first crest.
vec3 waterRings(vec2 world, float rough) {
  vec3 v=vec3(0.);
  for(int i=0;i<uRippleCount;i++){
    vec4 r=uRipples[i];
    vec2 delta=world-r.xy;
    float radius=front(r);
    if(abs(delta.x)>radius+24.||abs(delta.y)>radius+24.)continue;
    float d=length(delta);
    float wave=d-radius+rough*2.7;
    if(wave>19. || wave< -56.)continue;
    float envelope=(1.-smoothstep(.15,2.46,r.z))*smoothstep(-56.,0.,wave)*(1.-smoothstep(0.,19.,wave))*r.w;
    v.xy+=delta/max(d,.01)*(.24*envelope*sin(.216*wave));
    float lip=1.-smoothstep(.8,5.6,abs(wave));
    float backwash=1.-smoothstep(1.,11.,abs(wave+10.));
    v.z+=envelope*(lip*(.68+.21*rough)+backwash*(.24-.15*rough));
  }
  return v;
}
float shadowAt(){
  vec3 p = vS.xyz / vS.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  vec2 t = 1.0 / vec2(textureSize(uShadow, 0)); float s = 0.0;
  float bias=uIsland>.5 ? .00048 : .0012;
  if(uLightweight) {
    // Four hardware PCF comparisons on the 1K map. Fade at the atlas edge.
    vec2 h=t*.57; float z=p.z-(.00064+.00072*(1.-abs(dot(normalize(vN),uSunDir))));
    s=texture(uShadow,vec3(p.xy+h,z))+texture(uShadow,vec3(p.xy-h,z))
      +texture(uShadow,vec3(p.xy+vec2(-h.x,h.y),z))+texture(uShadow,vec3(p.xy+vec2(h.x,-h.y),z));
    vec2 e=min(p.xy,1.-p.xy);
    return mix(1.,.25*s,smoothstep(.0,.075,min(e.x,e.y)));
  }
  if(uUltra){
    float slope=1.-abs(dot(normalize(vN),uSunDir));
    bias=.000156+.00032*slope;
  }
  // A fixed disk replaces the square kernel, using the same nine
  // hardware-filtered shadow comparisons with softer edges.
  const vec2 taps[9]=vec2[9](vec2(0.),vec2(.45,.23),vec2(-.23,.45),vec2(-.45,-.23),
    vec2(.23,-.45),vec2(.91,-.36),vec2(.36,.91),vec2(-.91,.36),vec2(-.36,-.91));
  float spread=uIsland>.5 ? 2.2 : 1.55;
  if(uUltra){
    // A compact contact kernel and a wider penumbra, both in shadow texels.
    float soft=clamp(length(vW-uCamPos)*.004,0.,1.);
    for(int i=0;i<9;i++){
      s+=texture(uShadow,vec3(p.xy+taps[i]*t*(1.9+soft),p.z-bias));
      s+=texture(uShadow,vec3(p.xy+mat2(.92,.39,-.39,.92)*taps[i]*t*(3.25+soft),p.z-bias));
    }
    s*=.5;
  }else for(int i=0;i<9;i++) s+=texture(uShadow,vec3(p.xy+taps[i]*t*spread,p.z-bias));
  if(uIsland<0.5) return s/9.0;
  vec2 edge = min(p.xy,1.0-p.xy);
  return mix(1.0,s/9.0,smoothstep(0.0,0.07,min(edge.x,edge.y)));
}
// Signed normal slopes and high frequency albedo. Reflect into a padded
// tile instead of bleeding into the next material at the texture seams.
vec3 finishSample(float id,vec2 coord){
  vec2 folded=1.-abs(mod(coord,2.)-1.);
  vec2 tile=vec2(mod(id,4.),floor(id*.25));
  vec2 uv=(tile+.016+.968*folded)/vec2(4.,3.);
  vec2 slope=1.-2.*step(1.,mod(coord,2.));
  vec3 s=textureGrad(uWeave,uv,dFdx(coord)/vec2(4.,3.),dFdy(coord)/vec2(4.,3.)).rgb-.5;
  return vec3(s.rg*slope,s.b);
}
vec3 reliefSample(float id,vec2 coord){
  vec2 folded=1.-abs(mod(coord,2.)-1.);
  vec2 uv=(vec2(mod(id,4.),floor(id*.25))+.022+.956*folded)*.25;
  vec3 s=textureGrad(uDetail,uv,dFdx(coord)*.239,dFdy(coord)*.239).rgb-.5;
  return vec3(s.rg*(1.-2.*step(1.,mod(coord,2.))),s.b);
}
vec3 environment(vec3 dir,float lod){
  vec2 uv=vec2(.5+atan(dir.x,dir.z)*.15915494,.5-asin(clamp(dir.y,-1.,1.))*.31830989);
  return textureLod(uProbe,uv,lod).rgb;
}
void main(){
  if(uReflecting && vW.y<uWater-.6)discard;
  if(!uReflecting && uGround>.5)clearForeground(vW,uCamPos);
  vec3 V = normalize(uCamPos - vW);
  vec3 n = normalize(vN);
  if (uWave > 0.0) n = normalize(cross(dFdx(vW), dFdy(vW)));
  if (dot(n, V) < 0.0) n = -n;
  vec3 base = vC;
  float freshCut=uGround>.5?unpackCut(base):0.;
  base*=uTint;
  // At both stair landings the wooden ramp and the rounded stool
  // overlap. Clip their top colours to a continuous brass piping.
  if(uGround>.5 && uSetting==12 && vW.y>170. && abs(vN.y)>.6 && freshCut<.01){
    vec2 side=vW.xz-800., seat=abs(side)-vec2(152.,274.);
    if(abs(seat.x)<46. && abs(abs(seat.y)-88.)<42.){
      bool padded=timberMask(vW,base)<.5;
      vec3 leather=side.x*side.y>0.?vec3(181.,45.,66.):vec3(25.,115.,115.);
      vec3 oak=vec3(138.,80.,56.);
      float dist=length(seat);
      vec3 dye=dist<93.?leather:oak;
      base*=dye/(padded?leather:oak);
    }
  }
  float wood=uGround>.5?timberMask(vW,base):0.;
  // Sample the material before the print, grade and contact lights alter it.
  bool winter=uSetting==9 && uGround>.5;
  bool snowbank=winter && base.g>base.r*1.04 && base.r>base.g*.80 && base.b<base.g*1.18;
  bool textile=(uSetting==12 && uGround>.5 && wood<.5) || (winter && !snowbank && base.b>.61*base.r && base.g>.53*base.r && base.b>base.g);
  bool goldWrap=winter && base.g>.51*base.r && base.r>2.35*base.b;
  bool meadow=(uSetting==1||uSetting==11) && base.g>base.r*1.015 && base.g>base.b*1.18;
  bool sand=(uSetting==4||uSetting==11) && wood<.5 && !meadow && base.g>base.b*1.08 && base.g>.4;
  vec3 districtGlow=vec3(0.);
  float opacity=uAlpha*vMaterial.y;
  float gloss=.28;
  float finish=vFinish.x,wear=vFinish.y;
  bool fur=finish==1.||finish==5.,glass=finish==2.;
  float wet=max(0.,-wear);
  if(uFabric && (fur||finish==3.||finish==7.)){
    vec2 weave=vec2(vLocal.z+.63*vLocal.x,vLocal.y-.41*vLocal.x);
    vec3 nap=finishSample(fur?0.:11.,weave*(fur?.079:.151));
    float near=1.-smoothstep(74.,237.,length(vW-uCamPos));
    // Hair runs away from the nose, then down along the jaw. Keep detail
    // anchored to the model. Fade it before strands become subpixel.
    base*=1.+nap.z*near*(fur?.1:.63);
    if(fur && !uLightweight){
      vec2 flow=vec2(vLocal.z+.43*vLocal.x,vLocal.y-.29*vLocal.x);
      float fan=abs(vLocal.z);
      if(finish==5.)flow=vec2(vLocal.y+.21*fan-.31*vLocal.x+.048*fan*fan,vLocal.z-.44*vLocal.x);
      float bend=field2(flow*vec2(2.8,.85))-.5;
      float hair=field2(flow*vec2(19.,2.7)+vec2(1.7*bend,.0))-.5;
      float fine=field2(flow*vec2(37.,5.8)+vec2(2.9*bend,.0))-.5;
      float fade=1.-smoothstep(27.,94.,length(vW-uCamPos));
      base*=1.+near*(.087*bend+.128*hair)+fade*.094*fine;
    }
    vec3 tangent=normalize(cross(n,abs(n.y)>.94?vec3(1.,0.,0.):vec3(0.,1.,0.)));
    if(!uLightweight)n=normalize(n+(.34*nap.x*tangent+.23*nap.y*cross(tangent,n))*near*(fur?.18:1.));
    if(wear>.005){
      float grime=field2(vLocal.xy*.27+vLocal.z*.21);
      float ash=smoothstep(.22,.71,grime+nap.z*.29)*wear;
      base=mix(base,base*.18+vec3(.041,.032,.039),ash);
    }
    base*=1.-wet*.29;
    if(finish==5. && wear>.46 && abs(vLocal.z)>6.){
      // An adhesive strip wrapped across the cheek. Project in skull space.
      vec2 scar=mat2(.84,-.54,.54,.84)*(vLocal.xy-vec2(4.4,3.8));
      vec2 d=abs(scar)-vec2(1.43,.41);
      float plaster=1.-smoothstep(.17,.3,length(max(d,0.)));
      float dotHole=smoothstep(.04,.095,length(fract(scar*2.9)-.5));
      vec3 gauze=mix(vec3(.64,.36,.19),vec3(.98,.79,.53),dotHole);
      if(abs(scar.x)<.54)gauze=vec3(.98,.89,.73);
      base=mix(base,gauze,plaster*smoothstep(.46,.51,wear));
    }
  }
  if(finish==6.||finish==7.){
    bool lens=finish==6.&&vLocal.x>6.8&&vLocal.y<9.5&&abs(vLocal.z)>2.35;
    bool brass=base.r>.72&&base.g>.39&&base.b<.45;
    if(brass)gloss=.74;
    if(lens){
      gloss=.92;
      vec3 dir=reflect(-V,n);
      float slash=1.-smoothstep(.028,.12,abs(dir.y-.43*dir.x-.26));
      base+=vec3(.19,.27,.39)*slash;
      if(uLitSet&&!uLightweight)base+=.14*environment(dir,1.3);
    }else if(!brass&&finish==6.&&uFabric){
      vec3 stitch=finishSample(11.,vLocal.zy*.17+vLocal.x*.045);
      base*=1.+stitch.z*.54;
    }
  }
  if(uGear>1 && !uReflecting){
    float facing=clamp(dot(n,V),0.,1.);
    float edge=pow(1.-facing,2.);
    float range=1.-smoothstep(102.,395.,length(vW-uCamPos));
    vec2 printUV=vLocal.xy+vec2(.51,-.39)*vLocal.z;
    if(uGear==2 && uFabric){
      vec3 strand=finishSample(11.,printUV*.142);
      base*=1.+range*strand.z*.83;
      base+=.14*edge*range*vec3(.99,.88,.71);
      gloss=.1;
    }else if(uGear==3 && uFabric){
      vec3 grain=finishSample(1.,printUV*vec2(.041,.114));
      base*=1.+range*grain.z*.91;
      gloss=.16;
    }else if(uGear==4){
      float wave=sin(vLocal.y*.93+vLocal.z*.44-uTime*3.4);
      vec3 light=mix(vec3(.24,.62,1.),vec3(1.,.51,.18),smoothstep(.2,.52,base.r-base.b));
      base+=range*light*(.21*edge+.08*smoothstep(.86,1.,wave));
      gloss=.61;
    }else if(uGear==5){
      float sheen=pow(max(0.,dot(reflect(-V,n),normalize(vec3(.4,.7,-.55)))),19.);
      base+=range*vec3(.46,.79,.69)*(.38*sheen+.09*edge);
      gloss=.38;
    }
  }
  bool carton=uGround>.5 && vC.x < -16.;
  if(uUltra&&!uLightweight&&uGround>.5&&!carton){
    gloss=.09;
    surface(base,n,gloss,max(length(dFdx(vW)),length(dFdy(vW))),wood,freshCut);
  }
  if(uDistant && uUnlit<.5 && !uEnamel && uEmissive<.34 && !uReflecting){
    // Weathered pigment in local space follows animated set dressing.
    float unit=max(length(dFdx(vW)),length(dFdy(vW)));
    float fade=1.-smoothstep(1.7,6.,unit);
    vec2 planks=vec2(vLocal.x+vLocal.z*.91,vLocal.y+vLocal.z*.183);
    float undercoat=field2(planks*.026)-.5;
    float scuff=field2(planks*vec2(.121,.39)+undercoat)-.5;
    base*=1.+.118*undercoat+.092*fade*scuff;
    if(uUltra){
      float flakes=field2(planks*.724+undercoat*.6);
      float wear=fade*pow(flakes,4.)*clamp(.65+.9*scuff,.0,1.);
      base=mix(base,vec3(.91,.762,.58),.18*wear);
      float tide=1.-smoothstep(uWater-12.,uWater+61.,vW.y+undercoat*23.);
      base*=mix(vec3(1.),vec3(.51,.68,.77),tide);
    }
  }
  if(uGround>0.5) {
    float groundUnit=max(length(dFdx(vW)),length(dFdy(vW)));
    if(carton){base=printedBoard(vC,groundUnit);gloss=.055;}
    else{
      // Surface inlays end at the cut. Below them the material shows its inside.
      vec3 section=freshCut>0.?crossSection(base,vW,normalize(vN),wood,groundUnit):base;
      districtGlow=neighborhood(base,vW,normalize(vN),groundUnit)*(1.-.85*freshCut);
      base=mix(base,section,freshCut);
      gloss*=1.-.7*freshCut;
    }
    if(!carton && !uUltra && uPainted){
      float height=0.;
      float texel=max(length(dFdx(vW)),length(dFdy(vW)));
      float painted=(1.-freshCut)*(uSetting==11?1.-wood:uSetting==12?wood:1.);
      paintGround(base,vW.xz,smoothstep(.45,.86,n.y),painted*(1.-smoothstep(.75,2.8,texel)),height);
      float grain=field2(vW.xz*.97+vW.y*.21)-.5;
      float blades=field2(vW.xz*vec2(.21,.41)+vW.y*.044)-.5;
      base*=1.+(.108*blades+.085*grain)*(1.-.7*wood)*(1.-smoothstep(.45,1.8,texel));
    }
    float wash = sin(vW.x*.055+sin(vW.z*.07))*cos(vW.z*.042+vW.y*.13);
    base *= 1.0 + .035*wash;
    // Fine seams sit inside the broad vertex-colour bands. Fade them
    // before they become subpixel in overview and long chase shots.
    float detail=(1.-smoothstep(220.,720.,length(uCamPos-vW)))*smoothstep(.59,.85,n.y);
    if(!carton && freshCut<.5 && (uTheme==2 || uTheme==3) && uSetting!=9 && !(uUltra&&uSetting==5)){
      vec2 p=vW.xz;
      if(uTheme==3)p.x+=32.*floor(p.y/32.);
      vec2 tile=vec2(64.,uTheme==2?64.:32.);
      vec2 q=mod(p,tile);
      vec2 edge=min(q,tile-q);
      float seam=min(edge.x,edge.y);
      float lip=1.-smoothstep(.4,1.65,abs(seam-4.));
      base*=1.+detail*(.19*lip-.25*(1.-smoothstep(1.3,3.8,seam)));
    }
    if(!carton && !uLightweight && uTheme>0 && detail>.01 && wood<.5 && freshCut<.5){
      vec2 uv=vW.xz*.113;
      vec2 cell=floor(uv);
      vec2 jitter=fract(vec2(dot(cell,vec2(.73,.21)),dot(cell,vec2(.31,.67))));
      vec2 dotUV=(fract(uv)-.24-.52*jitter)*vec2(1.,1.9);
      float fleck=(1.-smoothstep(.045,.15,length(dotUV)))*step(.67,jitter.x);
      base+=detail*fleck*(jitter.y>.47?vec3(.11,.09,.04):vec3(-.085,-.067,-.05));
    }
    for(int i=0;i<uBurnCount;i++){
      vec3 delta=vW-uBurns[i].xyz;
      float radius=max(.01,uBurns[i].w);
      float soot=1.-smoothstep(.81,1.75,dot(delta,delta)/(radius*radius)+.2*wash);
      // On the snowbank the hot rim turns to compacted teal ice. Wrapped parcels still char.
      bool frost=snowbank;
      base=mix(base,frost?base*vec3(.37,.54,.67)+vec3(.05,.085,.16):
               base*vec3(.39,.19,.16)+vec3(.095,.04,.055),soot);
      districtGlow*=1.-soot;
      if(soot>.014 && !carton){
        float band=vW.y*.18+1.24*wash+sin(vW.x*.091+vW.z*.15);
        float strata=.5+.5*sin(band*2.7+.9*cos(band*.6));
        bool timber=wood>.5;
        bool clay=uSetting==1||uSetting==4||uSetting==8||uSetting==11;
        vec3 cut=timber?vec3(.46,.22,.102):clay?mix(vec3(.24,.14,.12),vec3(.57,.306,.13),strata):base*.67;
        if(frost)cut=mix(vec3(.12,.27,.39),vec3(.46,.79,.91),strata);
        float r=length(delta)/radius;
        float lip=soot*smoothstep(.86,1.08,r);
        base=mix(base,cut*(.57+.5*strata),soot*(.63-.3*abs(n.y)));
        float heat=1.-smoothstep(.19,frost?.87:4.7,uCoal[i]);
        if(frost){
          float crack=1.-smoothstep(.02,.07,abs(sin(vW.x*.18+vW.z*.42+band*2.7)));
          base+=vec3(.22,.31,.34)*lip*(.76*crack+.24*strata);
          gloss=max(gloss,.61*soot);
        }
        if(heat>.001 && r<1.38 && vW.y>uWater){
          float v=field2(vW.xz*.17+vW.y*.083);
          float seams=smoothstep(.63,.85,v+strata*.12)*(.6+.4*sin(v*13.+uTime*4.));
          districtGlow+=vec3(1.43,.322,.041)*heat*seams*(.41*soot+lip);
        }
      }
    }
    base *= mix(vec3(.64,.77,.86),vec3(1),smoothstep(uWater-4.,uWater+10.,vW.y));
    for(int i=0;i<uContacts;i++){
      vec3 delta=(vW-uContact[i])*vec3(.066,.095,.066);
      float contact=max(0.,1.-dot(delta,delta));
      base*=1.-.39*contact*contact;
      if(uUltra){
        vec3 site=(vW-uContact[i])*vec3(.043,.106,.043);
        base*=1.-.28*max(0.,1.-dot(site,site));
      }
    }
  }
  if(uFabric && uIsland>.5 && !uReflecting && !carton && (uGround>.5 || uDistant || uEnamel)){
    // Project on the steepest face. All chips, planks and joints stay put
    // when the terrain is remeshed or the camera changes.
    vec3 loc=uGround>.5?vW:vLocal;
    vec3 an=abs(vN);
    bool top=an.y>max(an.x,an.z);
    vec2 uv=top?loc.xz:(an.x>an.z?loc.zy:loc.xy);
    float tile=1.;
    if(uEnamel || uSetting==3 || uSetting==10)tile=2.;
    else if(uSetting==1)tile=top&&freshCut<.5?10.:5.;
    else if(uSetting==2||uSetting==7)tile=7.;
    else if(uSetting==5||uSetting==12)tile=wood>.5?1.:top?3.:11.;
    else if(uSetting==6)tile=top?6.:2.;
    else if(uSetting==8)tile=4.;
    else if(uSetting==13)tile=7.;
    else if(uSetting==9)tile=8.;
    else if(uSetting==11)tile=wood>.5?1.:4.;
    else if(uSetting==4)tile=top?1.:4.;
    if(textile)tile=3.;
    else if(winter && !snowbank)tile=goldWrap?2.:0.;
    else if(meadow)tile=10.;
    else if(sand)tile=4.;
    if(uDistant && uSetting!=13)tile=base.b>base.r?2.:1.;
    vec2 scale=uEnamel&&!uDistant?vec2(28.,38.):(tile==1.)?vec2(89.,169.):vec2(tile==7.?166.:107.);
    // Stretch the grain along masts, ship decks and boards.
    if(uGround>.5 && wood>.5)scale=(top?uSetting==11:mastMask(vW)>.5)?vec2(44.,230.):vec2(230.,44.);
    vec3 micro=finishSample(tile,uv/scale);
    float crisp=1.-smoothstep(320.,uLightweight?680.:1180.,length(vW-uCamPos));
    if(textile)crisp*=.35;
    if(winter && !snowbank && !textile)crisp*=.26;
    if(goldWrap)gloss=.74;
    base*=1.+micro.b*crisp*(uDistant?.31:tile==1.?.59:.42)*(1.-.5*wood)*(1.-.4*freshCut);
    if(!uLightweight){
      vec3 relief=top?vec3(micro.x,0.,micro.y):(an.x>an.z?vec3(0.,micro.y,micro.x):vec3(micro.xy,0.));
      n=normalize(n+relief*(crisp*(tile==1.?.31:.22)*(1.-.45*wood)));
    }
    gloss=max(gloss,(tile==7.||tile==2.?.67:tile==1.?.30:.12)*(.8+micro.z));
  }
  // Match the island's colour palette, adding local relief at a second scale.
  if(uRelief && !uReflecting && uEffect==0 && uUnlit<.5 && uWave<=0.){
    float dist=length(vW-uCamPos);
    bool trim=finish==6. && vLocal.y>=9.5;
    bool metal=finish==4. || ((trim||finish==7.) && base.r>.72 && base.g>.39 && base.b<.45);
    if(fur || trim || metal || finish==3. || finish==7. || uGear>0 || uEnamel){
      float fade=1.-smoothstep(80.,uCinema?390.:246.,dist);
      vec2 uv=vec2(vLocal.z+.75*vLocal.x,vLocal.y-.23*vLocal.x);
      bool fibre=!metal && (fur||trim||finish==3.||finish==7.);
      vec3 grain=reliefSample(fibre?12.:13.,uv*(fibre?vec2(.107,.067):vec2(.049,.088)));
      vec3 T=normalize(cross(n,abs(n.y)>.94?vec3(1.,0.,0.):vec3(0.,1.,0.)));
      base*=1.+grain.b*fade*(fur?.12:fibre?.54:.38);
      n=normalize(n+fade*(T*grain.x+cross(n,T)*grain.y)*(fur?.07:fibre?.31:.24));
      if(fur){
        float velvet=pow(1.-clamp(dot(n,V),0.,1.),3.);
        base+=vec3(1.,.86,.68)*velvet*fade*(.065+.055*grain.b);
      }else if(!fibre)gloss=max(gloss,.39+grain.b*.53);
      if(metal){
        vec3 R=reflect(-V,n);
        float band=1.-smoothstep(.0,.118,abs(R.y-.31*R.z-.19));
        base+=vec3(.39,.21,.062)*band*fade;
      }
    }else if(uStrata){
      vec3 rock=reliefSample(15.,(vW.xz+vW.y*vec2(.31,.73))/37.);
      base*=1.+rock.b*.78;
      n=normalize(n+vec3(rock.x,.25*rock.y,rock.y)*.25);
    }else if(uGround>.5 && !carton && uSetting>0){
      vec3 a=abs(normalize(vN));
      vec2 face=a.x>a.z?vW.zy:vW.xy;
      float edge=1.-smoothstep(.42,.85,a.y);
      vec3 lith=reliefSample(uSetting==13?6.:float(uSetting-1),vW.xz/86.)*mix(1.,.34,wood)*(1.-.65*freshCut);
      if(textile)lith=reliefSample(12.,vW.xz/26.)*.6;
      else if(winter && !snowbank)lith=vec3(0.);
      // Rock belongs to natural ground. Timber, cloth, tiles and metal keep
      // the finish above as their single dominant layer of detail.
      bool natural=uSetting==1||uSetting==4||uSetting==8||uSetting==11;
      float stone=natural?(meadow||sand?0.:1.-wood):uSetting==3?.35:0.;
      vec3 cut=reliefSample(15.,face/vec2(65.,43.))*stone;
      float fade=1.-smoothstep(260.,uCinema?1210.:760.,dist);
      vec3 bump=vec3(lith.x,0.,lith.y);
      vec3 wall=a.x>a.z?vec3(0.,cut.y,cut.x):vec3(cut.xy,0.);
      n=normalize(n+fade*.29*mix(bump,wall,edge));
      base*=1.+fade*.58*mix(lith.b,cut.b,edge);
      float band=sin(.49*vW.y+.72*sin(.092*(vW.x+vW.z))+1.16*cut.b);
      base*=mix(vec3(1.),mix(vec3(.81,.8,.86),vec3(1.09,1.04,.98),smoothstep(-.86,.14,band)),edge*fade*stone*(1.-freshCut));
    }
  }

  vec3 col;
  float sh=1.;
  if(uEffect==2){
    float falloff=max(dot(n,V),0.);
    col=base;
    opacity*=falloff*falloff*falloff*falloff;
  }else if(uEffect==1){
    // The local Y axis follows the shot. Tongues of flame travel down
    // the cone independently, with a bright core and ragged burnt edges.
    float d=clamp(vLocal.y,0.,1.);
    vec2 flow=vec2(d*4.6-uTime*8.,dot(vLocal.xz,vec2(1.87,2.38)));
    float flicker=field2(flow)+.44*field2(flow*2.7-uTime*2.);
    float rim=1.-clamp(dot(n,V),0.,1.);
    float heat=1.04-.62*d+.54*(flicker-.67)-.36*rim;
    col=mix(vec3(.82,.045,.009),vec3(1.64,.42,.017),smoothstep(.17,.61,heat));
    col=mix(col,vec3(1.91,1.56,.74),smoothstep(.54,.91,heat));
    opacity*=smoothstep(.02,.38,heat)*smoothstep(0.,.09,d)*(1.-smoothstep(.68,1.,d));
  }else if(uSpray){
    // Let the submerged skirt disappear into the swell. Highlights travel
    // up the sheet as the rim stretches and folds back onto the water.
    float rim=pow(1.-clamp(dot(n,V),0.,1.),2.);
    float glint=pow(max(0.,dot(n,normalize(uSunDir+V))),48.);
    float lip=smoothstep(.72,.96,base.b);
    float bead=field2(vW.xz*.52+vW.y*.21-uTime*.66);
    float froth=smoothstep(.42,.89,bead+.43*lip);
    if(uRelief){
      vec3 film=reliefSample(14.,vec2((vW.x+.57*vW.z)*.044,vW.y*.062-uTime*.62));
      vec3 lens=normalize(n+vec3(film.x,.45*film.y,film.y)*.45);
      froth=smoothstep(.32,.91,bead+.43*lip+film.b*.71);
      glint+=.55*pow(max(0.,dot(lens,normalize(V+uSunDir))),91.);
      if(uLitSet)base=mix(base,environment(reflect(-V,lens),1.3),.14*rim);
    }
    float thin=smoothstep(.04,.93,base.g);
    col=mix(base*vec3(.39,.84,.99),base,thin);
    col=mix(col,vec3(.94,.99,1.),clamp(.19*rim+.38*lip+.37*froth*thin,0.,.86));
    col+=uSunCol*(.55*glint+.08*rim);
    opacity*=mix(.24,1.,thin)*smoothstep(-2.,1.5,vW.y-uWater);
  }else if (uUnlit > 0.5) col = base;
  else {
    sh = uShadowOn > 0.5 ? shadowAt() : 1.0;
    float nd = max(dot(n, uSunDir), 0.0);
    vec3 amb = mix(uAmbBot, uAmbTop, n.y * 0.5 + 0.5);
    float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0) * 0.22;
    vec3 H = normalize(uSunDir + V);
    float spec = pow(max(dot(n, H), 0.0), uWave > 0.0 ? 90.0 : 36.0) * (uWave > 0.0 ? 0.9 : 0.12) * sh;
    col = base * (amb + uSunCol * nd * sh) + rim * uAmbTop + spec * uSunCol;
    if(uIsland>.5) {
      // Softer terminator, cool reflected skylight and a warm edge on silhouettes.
      col = base * (amb*.92 + uSunCol*(.08+.78*nd*sh)) + rim*mix(uAmbTop,uSunCol,.42) + .58*spec*uSunCol;
      if(!uUltra && uCat){
        float nv=clamp(dot(n,V),0.,1.);
        float wrap=smoothstep(-.31,.69,dot(n,uSunDir));
        col+=base*(.066+.133*nv*(1.-nd*sh));
        col+=vec3(.17,.14,.12)*pow(1.-nv,2.)*(.44+.56*wrap);
        float near=1.-smoothstep(69.,224.,length(vW-uCamPos));
        vec2 hair=vec2(vLocal.x+vLocal.z*.77,vLocal.y+vLocal.z*.27);
        col*=1.+.125*near*(field2(hair*vec2(4.,.97))-.5);
      }
      if(uUltra && !uLightweight && uWave<=0.){
        float up=smoothstep(-.64,.88,n.y);
        float key=clamp(dot(n,uSunDir),-1.,1.);
        float wrap=smoothstep(-.26,.51,key);
        float fill=.12+.27*wrap+.61*nd;
        float nv=clamp(dot(n,V),0.,1.);
        float satinEdge=pow(1.-nv,3.);
        vec3 ambient=mix(uAmbBot*vec3(.8,.71,.87),uAmbTop*vec3(.76,.87,1.),up);
        // Bounce off nearby ground and cool the shadow side of a prop.
        vec3 bounce=vec3(.19,.109,.066)*(1.-up)*(.7+.3*sh);
        float cloud=field2((vW.xz-vW.y*uSunDir.xz-uClimate.xy*.19)*.0034+uTime*.009);
        float shade=1.-.185*smoothstep(.53,.81,cloud);
        float keylight=fill*(.064+.936*sh)*shade;
        vec3 lit=base*(ambient*.91+bounce*.86+uSunCol*(.029+keylight*.80));
        vec3 sky=mix(uSky,uFogCol,.42);
        vec3 edge=mix(sky,uSunCol,smoothstep(.05,.70,key));
        float highlight=pow(max(0.,dot(H,n)),mix(24.,112.,gloss));
        lit+=sh*gloss*highlight*uSunCol*.48;
        lit+=edge*satinEdge*(.098+.115*sh+.08*gloss);
        if(uGround<.5){
          float fuzz=pow(1.-nv,1.85)*(.27+.5*max(0.,dot(-V,uSunDir)));
          lit+=.7*fuzz*mix(sky,uSunCol,sh)*(.38+.62*wrap);
          lit+=base*vec3(.06,.029,.012)*(1.-up);
        }
        if(uEnamel){
          // A strip of sky reflected in slightly pitted enamel and brass.
          vec3 r=reflect(-V,n);
          vec3 worn=vLocal*vec3(19.,23.,11.);
          float grain=field2(worn.xy+worn.z)-.5;
          float brass=smoothstep(.22,.54,base.r-base.b);
          float seam=1.-smoothstep(.0,.125,abs(r.y-.34+.041*grain));
          vec3 tint=mix(vec3(.74,.97,1.),vec3(1.,.73,.32),brass);
          lit*=1.+grain*.095;
          lit+=base*(.087+.14*nv);
          lit+=tint*(.48*pow(max(0.,dot(H,n)),66.)+(.16+.27*brass)*seam*(.31+.69*nv));
          lit+=tint*vec3(.39,.75,.91)*pow(1.-nv,3.)*.25;
          lit*=mix(.62,1.,smoothstep(uWater-6.,uWater+32.,vW.y));
        }
        if(uCat){
          // A broad softbox on the viewer's side keeps dark coats readable,
          // including when the key is behind the actor in sunset scenes.
          float softbox=smoothstep(.04,.97,nv)*(.2+.8*(1.-nd*sh));
          lit+=base*mix(vec3(.26,.26,.27),vec3(.31,.24,.18),up)*softbox;
          lit+=vec3(.023,.024,.044)*softbox;
          float fluff=pow(1.-nv,2.4)*smoothstep(-.86,.68,n.y);
          lit+=mix(uSky,uSunCol,.64)*fluff*(.15+.15*sh);
          float detail=1.-smoothstep(68.,205.,length(vW-uCamPos));
          vec2 hair=vec2(vLocal.x+vLocal.z*.77,vLocal.y+vLocal.z*.27);
          float clumps=field2(hair*vec2(4.,.77))-.5;
          float strand=field2(hair*vec2(12.,2.8)+clumps*.73)-.5;
          lit*=1.+detail*(.065*clumps+.039*strand);
        }
        col=lit;
      }
      // Rain darkens horizontal faces while a dusting of snow catches
      // skylight. Keep the terrain bands and all team colours readable.
      if(uGround>.5 && uClimate.z!=0.) {
        float exposed=smoothstep(.57,.94,n.y)*smoothstep(uWater,uWater+16.,vW.y);
        if(uClimate.z>0.) {
          col*=1.-.13*exposed;
          col+=uSky*exposed*(.052+.22*rim+1.3*spec);
        } else {
          col=mix(col,vec3(.69,.85,.98)*(.73+.38*nd*sh),exposed*.45);
        }
      }
      if(uWave>0. && uLightweight) {
        float ripple=sin(dot(vW.xz-uClimate.xy*.52,vec2(.058,.034))-uTime*1.6);
        float chop=cos(dot(vW.xz,vec2(.084,-.116))+ripple*1.7+uTime*1.4);
        vec2 coast=texture(uShore,(vW.xz+vec2(4.+chop,4.+ripple))/uShoreSize).rg;
        float shore=max(coast.r,1.-coast.g*3.8);
        opacity=mix(1.,uAlpha,smoothstep(.04,.52,shore));
        float fresnel=1.-clamp(V.y+.058*ripple+.034*chop,0.,1.);
        vec3 shallows=mix(base,vec3(.48,.98,.89),uTheme==2?0.:.57);
        col=mix(mix(shallows,base,smoothstep(.04,.96,coast.g))*(.96+.05*ripple+.05*chop),
          mix(uSky,uFogCol,fresnel),.14+.68*fresnel*fresnel*fresnel);
        vec3 rings=waterRings(vW.xz,ripple);
        vec3 wn=normalize(vec3(.062*ripple+.039*chop+rings.x,1.,.056*chop-.036*ripple+rings.y));
        float glitter=pow(max(0.,dot(wn,H)),215.);
        col*=mix(.78,1.,sh);
        col+=uSunCol*(.10*smoothstep(.72,1.,ripple*chop)+.65*glitter)*sh;
        col=mix(col,vec3(.94,1.,1.),max(min(1.,rings.z),smoothstep(.56,.76,shore+.07*ripple)));
        col=floodWash(col,shore,chop,ripple);
      } else if(uWave>0.) {
        vec2 p=vW.xz-uClimate.xy*.52;
        vec3 phase=wavePhase(p,uTime),slopeWave=cos(phase)*uWave;
        vec2 grad=vec2(.0564,.0282)*slopeWave.x+vec2(.04585,-.05764)*slopeWave.y+vec2(.05418,.03096)*slopeWave.z;
        float swell=sin(phase.x)+.62*sin(phase.y);
        float ripple=sin(dot(p,vec2(.07,.058))-uTime*1.81+swell);
        float chop=cos(p.x*.095-p.y*.11+uTime*2.1+ripple+swell);
        float fine=sin(p.x*.174+p.y*.126+chop*1.3+uTime*2.7);
        vec3 rings=waterRings(vW.xz,ripple+.38*chop);
        vec2 slopeSmall=vec2(.026*ripple+.024*chop,.032*ripple-.024*chop+.017*fine);
        vec2 normalXZ=-grad+slopeSmall+rings.xy;
        vec3 frothDetail=vec3(0.);
        if(uRelief){
          frothDetail=reliefSample(14.,p*.014+vec2(.045*ripple,.051*swell)+uTime*vec2(.023,-.017));
          frothDetail*=1.-smoothstep(255.,920.,length(vW-uCamPos));
          normalXZ+=frothDetail.xy*(.091+.029*abs(uClimate.z));
        }
        vec3 N=normalize(vec3(normalXZ.x,1.,normalXZ.y));
        float fresnel=pow(1.-clamp(dot(N,V),0.,1.),3.);
        float glint=pow(max(0.,dot(H,N)),180.);
        vec2 uv=(vW.xz+vec2(chop,ripple)*2.8)/uShoreSize+.5/vec2(textureSize(uShore,0));
        vec2 coast=texture(uShore,uv).rg;
        float shore=max(coast.r,1.-coast.g*3.8);
        opacity=mix(1.,uAlpha,smoothstep(.04,.52,shore));
        vec3 shallow=mix(base,vec3(.42,.98,.86),uTheme==2?0.:.64);
        float wash=shore+.055*ripple+.039*chop+.024*fine+.065*swell;
        float foam=max(rings.z,smoothstep(.57,.74,wash));
        foam+=.57*(1.-smoothstep(.008,.064,abs(wash-.38-.059*swell)))*smoothstep(-.8,.4,chop);
        if(uRelief){
          float lather=smoothstep(.03,.34,frothDetail.z+.17*chop);
          foam=foam*(.88+.48*frothDetail.z)+.49*lather*max(rings.z,smoothstep(.28,.62,shore));
        }
        foam+=.56*smoothstep(.87,.99,fine*ripple)*smoothstep(.14,.55,shore);
        vec3 body=mix(shallow,base,smoothstep(.06,.98,coast.g));
        vec2 screen=gl_FragCoord.xy/uScreen;
        vec2 distortion=vec2(N.x+.018*fine,N.z+.025*swell)*vec2(.114,.23);
        vec3 reflection=texture(uMirror,screen+distortion).rgb;
        float strength=(uTheme==2?.09:.31)+.54*fresnel;
        // A little sky colour makes the lake read in low light.
        body=mix(body,body*vec3(.67,.72,.84)+uSky*.19,uClimate.w);
        col=mix(body*(.77+.22*sh+.028*ripple+.018*chop+.021*swell),reflection,strength);
        col+=uSunCol*(glint*1.32+.14*pow(max(0.,fine*ripple),6.))*sh;
        col=mix(col,vec3(.97,1.,1.)*(.77+.34*sh),clamp(foam,0.,1.));
        if(uUltra) {
          // A nested current flows under the crest, with turquoise shallows,
          // warm reflected light and broken ribbons of foam near the shore.
          float range=length(vW-uCamPos);
          float detail=1.-smoothstep(315.,1270.,range);
          vec2 bend=vec2(ripple+.46*fine,chop+.5*swell);
          vec2 current=p*.058+bend*.23;
          float ridge=field2(current+uTime*.081);
          float caustic=seamLine(ridge-.52,.044,.035);
          float wavelet=field2(p*.21+.4*bend-uTime*.25);
          float crest=smoothstep(.67,.87,wavelet)*smoothstep(.42,.91,ridge);
          float shelf=1.-smoothstep(.08,.78,coast.g);
          // Foam gathers in streaks along the wash line and breaks up into
          // individual bubbles as the front falls back into the trough.
          vec2 foamUV=p*.34+.53*bend+vec2(uTime*.72,-uTime*.33);
          float bubbles=field2(foamUV);
          float froth=.62*wavelet+.38*bubbles;
          float lace=seamLine(froth-.49,.046,.039);
          float churn=max(smoothstep(.26,.64,wash),smoothstep(.04,.44,rings.z));
          foam=foam*(.28+.72*smoothstep(.31,.53,froth))+detail*churn*(.31*lace+.36*smoothstep(.53,.71,froth));
          foam+=smoothstep(1.11,1.62,swell)*seamLine(chop-.42,.17,.22)*smoothstep(.57,.83,wavelet)*detail*.74;
          if(uSetting!=2 && uSetting!=5 && uSetting!=10){
            float veins=field2(current.yx*.83-.23*bend-uTime*.12);
            caustic+=seamLine(veins-.52,.03,.046)*.74;
            body=mix(body*vec3(.32,.74,1.09),vec3(.16,.94,.79),.67*shelf);
            body+=vec3(.25,.23,.13)*caustic*shelf*detail;
            body+=vec3(.025,.16,.13)*smoothstep(.48,1.59,swell)*(.48+.52*ridge);
          }
          if(uSetting==10){
            vec2 starPos=(vW.xz+uClimate.xy*.035)/10.;
            float star=step(.939,seed2(floor(starPos)))*(1.-smoothstep(.014,.104,length(fract(starPos)-.5)));
            body=vec3(.052,.037,.19)+vec3(.125,.042,.28)*field2(p*.005)+vec3(.57,.74,.96)*star;
            foam*=.16;
          }
          if(uWake.z>0.){
            vec2 dp=(vW.xz-uWake.xy)/uWake.z;
            if(dot(dp,dp)<46.){
              float edge=min(length(dp*vec2(.73,.88))-1.22,length(vec2(abs(dp.x)-3.84,dp.y+.75))-.42);
              float wave=sin(edge*13.-uTime*2.7+.86*ripple+.62*bend.x);
              float mask=(1.-smoothstep(.0,1.58,edge))*(.71+.29*uWake.w);
              float swirl=smoothstep(.35,.91,wave)*(.58+.26*ridge+.12*ripple);
              foam=max(foam,mask*(swirl+.46*(1.-smoothstep(.0,.23,edge+.07*ripple))));
              body=mix(body,vec3(.096,.56,.63),mask*.35);
              N.xz+=.033*wave*mask*dp/(.17+length(dp));
            }
          }
          vec2 slope=N.xz*.093+.0032*bend;
          vec3 mirror=texture(uMirror,screen+slope*vec2(.78,1.45)).rgb;
          float fres=pow(1.-clamp(dot(V,N),0.,1.),4.);
          float sheen=(uSetting==2?.115:.23)+fres*.59;
          vec3 lake=body*(.66+.26*sh+.111*ridge+.062*swell);
          col=mix(lake,mirror,sheen);
          float spark=pow(max(0.,dot(H,N)),560.)*(.46+1.84*wavelet);
          col+=uSunCol*sh*(spark+.77*glint+.29*crest*detail+.12*pow(max(0.,dot(H,N)),42.));
          foam=max(foam,.53*seamLine(wash-.28-.11*ridge,.024,.048)*smoothstep(.24,.56,wavelet));
          col=mix(col,vec3(.94,.99,1.)*(.76+.32*sh),clamp(foam,0.,1.));
        }
        col=floodWash(col,shore,chop,ripple);
        if(uClimate.z>0. && !uReflecting && length(vW-uCamPos)<495.){
          vec2 uvRain=vW.xz/27.;
          vec2 id=floor(uvRain);
          float t=fract(dot(id,vec2(.341,.713))+uTime*1.85);
          vec2 drop=fract(uvRain)-.5-.22*sin(id.yx*3.86);
          float ring=1.-smoothstep(.006,.041,abs(length(drop)-.29*t));
          col+=vec3(.32,.44,.56)*ring*(1.-t)*(.35+sh*.65)*(1.-smoothstep(230.,495.,length(vW-uCamPos)));
        }
      }
    }
  }
  if(uUltra && (uDistant||uWave>0.) && uPubLight.y>0.){
    vec3 dp=uPubLight-vW;
    float lantern=1.-smoothstep(9.,210.,length(dp));
    vec3 ds=uPubSign-vW;
    float neon=1.-smoothstep(56.,308.,length(ds));
    float glow=.6+.35*uClimate.w+.06*sin(4.5*uTime);
    if(uWave>0.){
      // Long, broken reflection under the brass window mullions.
      vec2 ray=normalize(uCamPos.xz-uPubLight.xz+vec2(.01));
      float ribbon=dot(dp.xz,vec2(ray.y,-ray.x));
      float spark=field2(vW.xz*vec2(.11,.38)+uTime*.78);
      float width=1.-smoothstep(9.,84.,abs(ribbon+52.*(spark-.5)));
      float run=1.-smoothstep(112.,613.,length(dp.xz));
      col+=mix(vec3(1.,.51,.171),uPubTint,.42)*glow*run*width*(.033+.48*pow(spark,3.));
    }else{
      vec3 warm=vec3(1.,.38,.096)*lantern*lantern;
      vec3 tube=uPubTint*neon*neon;
      col+=glow*(warm*.34+tube*.151)*(.32+.68*base);
    }
  }
  if(uIsland>.5 && uEffect==0 && uUnlit<.5 && !uReflecting){
    if(uSetting==12){
      // Hanging lights over the two parallel rows of tables and the brass bar.
      vec2 q=abs(vW.xz-800.);
      vec2 lamp=q-vec2(448.,418.);
      vec2 bar=vec2(mod(vW.x-80.,240.)-120.,vW.z-800.);
      float spot=min(dot(lamp,lamp)*.83,dot(bar,bar));
      float fal=max(0.,1.-spot/33500.);
      float sparkle=.89+.044*sin(uTime*6.9+floor(vW.x/240.))+.058*sin(uTime*3.1);
      vec3 brass=vec3(1.,.52,.14);
      col+=brass*(.088+base*.37)*fal*fal*sparkle*smoothstep(52.,134.,vW.y)*(.56+.44*sh);
      if(!uLightweight){
        vec2 drift=q-vec2(448.,418.)+sin(vec2(1.12,1.63)*uTime)*7.;
        float shaft=max(0.,1.-dot(drift,drift)/18300.);
        col+=brass*.064*shaft*shaft*smoothstep(95.,269.,vW.y);
      }
    }else if(uSetting==13 && !uLightweight){
      // Refracted pools of coloured light on the stone and on crossing cats.
      vec2 u=(vW.xz+vec2(-.95,2.1)*(156.-vW.y)-800.);
      vec2 radial=abs(u)-vec2(468.,473.);
      float window=length(radial);
      float fall=(1.-smoothstep(121.,182.,window))*smoothstep(111.,155.,vW.y);
      float ray=cos(atan(radial.y,radial.x+.0002)*8.);
      float arch=window+ray*31.;
      float pane=smoothstep(1.,9.,abs(arch-77.))*smoothstep(1.,7.,abs(window-126.));
      vec3 prism=mix(vec3(.08,.72,1.),vec3(1.,.24,.15),smoothstep(-.4,.4,ray));
      prism=mix(prism,vec3(1.,.65,.17),1.-smoothstep(4.,17.,abs(arch-93.)));
      col+=fall*(.04+base*.45)*prism*(.29+.71*pane)*sh;
    }else if(uSetting==8||uSetting==6){
      float reef=sin(dot(vW.xz,vec2(.019,.011))+uTime*.23+.48*sin(vW.y*.03+uTime*.41));
      col+=vec3(.018,.15,.19)*(.26+.64*base)*smoothstep(.45,1.,reef);
    }
    if(!uLightweight && uGround>.5 && uClimate.z>0. && uLitSet && n.y>.68){
      float spot=smoothstep(.36,.79,field2(vW.xz*.021+uClimate.xy*.0004));
      vec3 rainReflection=environment(reflect(-V,n),1.85);
      col=mix(col,rainReflection,spot*.33*pow(1.-clamp(dot(n,V),0.,1.),1.36));
    }
  }
  col+=districtGlow;
  // Paint the capture area onto the destructible surface itself so its
  // contour follows the terrain as bridges and craters change mid-turn.
  if(uGround>.5 && uGoal.w>0.){
    vec3 dp=vW-uGoal.xyz;
    float radial=length(dp.xz)-uGoal.w;
    float boundary=1.-smoothstep(1.05,3.,abs(radial));
    float inside=1.-smoothstep(-2.,.5,radial);
    float band=1.-smoothstep(66.,76.,abs(dp.y));
    float pulse=.82+.13*sin(uTime*4.);
    col=mix(col,uGoalColor*1.35,band*(.095*inside+.88*pulse*boundary));
  }
  if(uGround>.5 && !uReflecting)col=zonePaint(col,vW);
  // Project a short, outlined bearing onto terrain (+1) or ferry (-1).
  // Depth testing hides it behind the shooter, walls and other props.
  if(uIsland>.5 && !uReflecting && uGround*uHeading.w>.5){
    vec3 dp=vW-uHeading.xyz;
    if(abs(dp.y)<19. && dot(dp.xz,dp.xz)<4300. && n.y>.48){
      vec2 dir=uHeadingAxis.xy;
      float along=dot(dp.xz,dir),side=abs(dot(dp.xz,vec2(-dir.y,dir.x)));
      float split=uHeadingAxis.z,tip=min(54.-14.*split,uHeadingAxis.w-3.);
      float lane=abs(side-21.*split),stripe=along+lane*1.2;
      float front=max(abs(stripe-tip)*.66-1.28,lane-6.);
      float back=max(abs(stripe-tip+9.)*.66-.98,lane-5.);
      float ticks=max(max(side-.76,abs(mod(along-10.,9.)-4.5)-2.55),along-tip+18.);
      float mark=min(ticks,min(front,back));
      float ink=1.-smoothstep(.38,1.35,mark);
      float fill=1.-smoothstep(-.45,.42,mark);
      float gain=smoothstep(10.,16.,along)*(1.-smoothstep(11.,19.,abs(dp.y)));
      vec3 paint=mix(vec3(.018,.035,.075),front<=back && front<=ticks?vec3(1.35,.8,.14):vec3(1.15,1.12,.87),fill);
      col=mix(col,paint,.88*gain*ink);
    }
  }
  if(uIsland>.5 && uFlash.w>0.){
    vec3 impact=uFlash.xyz-vW;
    float light=1.-smoothstep(0.,uFlash.w,length(impact));
    float face=clamp(dot(n,impact)/max(1.,length(impact)),0.,1.);
    if(uEffect==0)col+=uFlashColor*light*light*(.34+face*1.64);
  }
  if(uLitSet && uIsland>.5 && !uReflecting && uUnlit<.5 && uEffect==0 && uWave<.01){
    // Wide lobes sample prefiltered radiance. Only dynamic shadows depend
    // on terrain, so craters never reveal shadows of deleted geometry.
    float falloff=1.-smoothstep(220.,785.,length(vW-uCamPos));
    vec3 bounce=environment(n,5.25);
    col=col*(.91+.14*bounce)+base*bounce*.105;
    if(!uLightweight && (uEnamel||finish==4.||gloss>.24)){
      vec3 sheen=environment(reflect(-V,n),uEnamel||finish==4.?1.6:3.1);
      float fresnel=pow(1.-clamp(dot(n,V),0.,1.),3.);
      float intensity=finish==4.?.61:uEnamel?.43:.31*gloss;
      col+=falloff*(.24+.92*fresnel)*intensity*sheen;
    }
  }
  if((uEffect==3||uEffect==4)&&uLitSet){
    bool beer=uEffect==4;
    vec3 refl=reflect(-V,n);
    float h=vLocal.y;
    float edge=pow(1.-clamp(dot(n,V),0.,1.),2.);
    float pane=pow(max(0.,cos(atan(refl.z,refl.x)*7.+.094*sin(h*21.))),43.);
    vec3 room=environment(refl,beer?1.8:1.);
    float label=beer?step(.81,abs(vLocal.z))*step(h,.665):step(.151,h)*step(h,.445);
    float froth=beer?smoothstep(.77,.85,h):0.;
    float lacquer=(1.-label)*(1.-froth);
    if(beer){
      float brass=1.-smoothstep(.0,.018,min(abs(h-.038),abs(h-.747))-.026);
      col+=mix(vec3(1.,.51,.114),vec3(.94,.8,.6),brass)*(.045+.16*brass)*pane;
      col+=vec3(.15,.077,.016)*smoothstep(.16,.78,h)*lacquer;
      col+=froth*.078*field2(vLocal.xz*26.+uTime*.19);
    }else{
      col+=vec3(.12,.063,.012)*smoothstep(.5,.53,h)*(1.-smoothstep(.54,.55,h));
      opacity*=1.-.17*lacquer;
    }
    col+=room*(.12+.57*edge+.37*pane)*lacquer;
  }
  if(glass){
    vec3 r=reflect(-V,n);
    float fresnel=pow(1.-clamp(dot(n,V),0.,1.),3.);
    vec3 windowLight=uLitSet?environment(r,1.3):mix(uSky,uSunCol,.5+.5*r.y);
    float glint=pow(max(0.,dot(r,normalize(vec3(.47,.71,.49)))),56.);
    col+=windowLight*(.055+.24*fresnel)+vec3(1.,.95,.81)*.61*glint;
  }else if(fur && wet>.01){
    col+=vec3(.77,.91,1.)*wet*pow(max(0.,dot(reflect(-V,n),uSunDir)),21.)*.46;
  }
  col += base * (uEmissive+vMaterial.x);
  float d = length(uCamPos - vW);
  float f = clamp((d - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
  if(!uLightweight && !uReflecting && uIsland>.5){
    // Recent crater centres continue to illuminate nearby faces after the initial flash.
    if(uBurnCount>0 && uEffect==0 && uUnlit<.5){
      for(int i=0;i<min(uBurnCount,3);i++){
        if(uCoal[i]>1.24)break;
        vec3 L=uBurns[i].xyz-vW;
        L.y+=uBurns[i].w*.36;
        float fall=1.-smoothstep(0.,max(1.,uBurns[i].w*2.35),length(L));
        float hot=fall*fall*(1.-smoothstep(.06,1.24,uCoal[i]));
        col+=vec3(1.,.32,.066)*hot*(.12+.56*max(0.,dot(n,L/max(.01,length(L)))));
      }
    }

  }

  float haze=f*f;
  if(uIsland>.5 && uTheme==4){
    float mist=1.-smoothstep(uWater+30.,uWater+510.,vW.y);
    haze=mix(haze,sqrt(f),.42*mist);
  }
  if(uIsland>.5 && uTheme==4 && uUnlit>.5)haze*=.3;
  if(uUltra) {
    float blue=smoothstep(185.,1420.,d)*.145;
    vec3 aerial=mix(uFogCol,uSky,.36);
    col=mix(col,aerial,blue);
    haze*=.79;
  }
  if(uLightweight && !uReflecting && uIsland>.5) {
    // In-line finish on the low preset. No extra framebuffers or reflection.
    col=mix(col,mix(uFogCol,uSky,.32),smoothstep(230.,1680.,d)*.135);
    col=col*vec3(1.054,1.041,1.012)+vec3(-.018,-.012,.013);
    col-=max(vec3(0.),col-.86)*.22;
  }
  if(uCat){
    // Separate distant silhouettes against the sea, also without a post pass.
    float outline=1.-clamp(dot(n,V),0.,1.);
    float edgeLight=outline*outline*smoothstep(82.,355.,d);
    col+=mix(uSky,uSunCol,.64)*edgeLight*.24;
    haze*=.72;
  }
  col = mix(col, uFogCol, haze);
  o = vec4(col, opacity);
}`;
  const VS_DEPTH = `#version 300 es
${VS_BATCH}
layout(location=0) in vec3 aPos; uniform mat4 uModel, uVP;
void main(){
  mat4 m=uModel;
  if(uBatch!=0) m=uBones[slot()];
  float share;
  gl_Position=m[3].w==0. ? vec4(0.,0.,2.,1.) : uVP*vec4(flex(aPos,m,share),1.);
}`;
  const FS_DEPTH = `#version 300 es
precision mediump float; out vec4 o; void main(){ o = vec4(1.0); }`;
  const VS_SKY = `#version 300 es
out vec2 vUv; void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.9999, 1.0); }`;
  const FS_SKY = `#version 300 es
precision highp float; in vec2 vUv; uniform vec3 uTop, uBot, uSunCol; uniform vec2 uSunScr; uniform float uAspect; out vec4 o;
uniform mat4 uInv;
uniform vec3 uEye, uLight;
uniform float uIsland, uClock;
uniform int uDome;
uniform sampler2D uArtSky;
uniform float uArt;
uniform vec4 uClimate;
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float puff(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}

// A second deck of clouds with a light-facing edge. Offset the density
// lookup along the sun to shade the underside and break up the horizon.
vec2 cloudPlane(vec2 x){
  float n=.53*puff(x)+.27*puff(2.07*x+18.1)+.14*puff(4.23*x)+.06*puff(8.76*x);
  return vec2(n,smoothstep(.43,.64,n+.1*abs(uClimate.z)));
}
// The panorama covers a 180 degree arc. Blend the two overlapping
// endpoints before repeating so the reflection shares exactly the same seam.
vec3 paintedHorizon(vec3 ray,vec3 sky,float sun){
  float orbit=step(1.5,uArt);
  // Advect both ends of the panorama with integrated wind, even on Low.
  float flow=dot(uClimate.xy,vec2(.000027,.000014));
  float heading=atan(ray.x,ray.z)*.318309886+.16+mix(.00125*uClock+flow,.00019*uClock,orbit);
  float h=asin(clamp(ray.y,-1.,1.));
  float u=fract(heading)*.854;
  float v=mix(.87,.675,orbit)-h*mix(.81,.66,orbit);
  if(uDome==9||uDome==12)v-=.104*(1.-smoothstep(.0,.75,h));
  vec3 art=textureLod(uArtSky,vec2(u,v),0.).rgb;
  if(u<.146)art=mix(textureLod(uArtSky,vec2(u+.854,v),0.).rgb,art,smoothstep(0.,.146,u));
  float horizon=smoothstep(-.075,.095,h);
  float zenith=1.-smoothstep(.59,.999,h);
  float light=(.65+.35*orbit)*(1.-.49*abs(uClimate.z));
  vec3 airy=art*(.96+.06*ray.y)+uSunCol*(.31*exp(-5.*sun)+.72*exp(-23.*sun));
  vec3 color=mix(airy,art*.78+sky*.25,orbit);
  return mix(sky,color,light*horizon*zenith*(1.-exp(-sun*sun*152.)));
}
vec3 skyDetail(vec3 sky,vec3 ray,float sun){
  float moon=uClimate.w;
  float angle=atan(ray.x-uLight.x,ray.y-uLight.y);
  float raylight=.5+.3*cos(angle*8.)+.16*cos(angle*23.+1.9);
  sky+=uSunCol*raylight*.105*exp(-sun*4.4);
  if(uDome==10){
    vec2 p=ray.xy*3.1+ray.zy*1.5;
    float nebula=puff(p*1.8+puff(p*4.))*puff(p*2.7);
    vec3 space=mix(vec3(.016,.03,.127),vec3(.195,.126,.42),.55+.45*ray.y);
    space+=nebula*nebula*vec3(.53,.19,.66);
    vec2 loc=ray.xy*164.+ray.zy*69.;
    vec2 sub=fract(loc)-.5;
    float spark=step(.937,hash(floor(loc)))*(1.-smoothstep(.028,.16,length(sub)));
    sky=mix(sky,space,.65)+vec3(.78,.89,1.)*spark;
  }else if(ray.y>.006){
    vec2 p=ray.xz*(1.9/(ray.y+.105))-uClimate.xy*.00096+vec2(.004,.00074)*uClock;
    vec2 sunward=normalize(uLight.xz+vec2(.001));
    vec2 f=cloudPlane(p);
    float lit=cloudPlane(p-sunward*.19).y;
    float rim=max(f.y-lit,0.);
    float shade=clamp(.19+.57*f.x-.53*lit,0.,1.);
    vec3 dark=mix(uTop,uBot,.55)*vec3(.94,.94,1.05);
    vec3 cloud=mix(dark,mix(uSunCol,uBot,.34),shade);
    cloud+=uSunCol*(.54*rim+.26*exp(-sun*3.7));
    float opacity=smoothstep(.006,.17,ray.y)*f.y;
    sky=mix(sky,cloud,opacity*(.94-.34*moon));
    vec2 cirrus=vec2(dot(p,vec2(.51,.21)),p.y*5.);
    sky+=uSunCol*pow(puff(cirrus*1.63),4.)*.14*(1.-opacity)*smoothstep(.02,.36,ray.y);
  }
  return sky;
}
void main(){
  if(uArt>2.5){
    vec2 scale=min(vec2(1.),vec2(uAspect/1.75,1.75/uAspect));
    vec2 uv=.5+vec2(1.,-1.)*(vUv-.5)*scale*.95;
    uv.x+=.018*sin(uClock*.27);
    vec2 d=vec2(.0016,.0028);
    vec3 plate=texture(uArtSky,uv).rgb*.32;
    plate+=.17*(texture(uArtSky,uv+d).rgb+texture(uArtSky,uv-d).rgb+
      texture(uArtSky,uv+vec2(d.x,-d.y)).rgb+texture(uArtSky,uv+vec2(-d.x,d.y)).rgb);
    o=vec4(plate,1.);return;
  }
  if(uIsland>.5){
    vec4 farPoint=uInv*vec4(vUv*2.-1.,0.,1.);
    vec3 ray=normalize(farPoint.xyz/farPoint.w-uEye);
    if(uDome==8){
      // Continuous surface seen from below. Keep the shafts in world space while aiming.
      float h=smoothstep(-.28,.94,ray.y);
      vec3 deep=mix(vec3(.022,.14,.24),vec3(.055,.54,.63),h);
      vec2 p=ray.xz/(.54+max(0.,ray.y));
      float t=uClock*.31;
      vec2 flow=vec2(sin(6.*p.y+t)+.5*sin(17.*p.x-t),cos(8.*p.x-t*.6));
      float ripple=sin(21.*p.x+flow.x+t)+cos(16.*p.y+flow.y-t);
      float lace=1.-smoothstep(.0,.11,abs(ripple));
      float beam=dot(ray,normalize(vec3(-.25,.84,-.32)));
      float line=dot(ray.xz,vec2(23.,-17.))+ray.y*4.+flow.y*.3;
      float shafts=.45+.21*sin(line+t*.6)+.25*sin(2.6*line-t*.7)+.09*sin(7.*line+t);
      deep+=vec3(.14,.46,.39)*(shafts*(.14+.7*h)+h*h*(.24*lace+.048*ripple));
      deep+=vec3(.65,.84,.64)*(.55*pow(max(0.,beam),16.)+.3*pow(max(0.,beam),100.));
      o=vec4(deep,1.);return;
    }
    vec3 sky=mix(uBot,uTop,smoothstep(-.075,.62,ray.y));
    float sun=length(ray-uLight);
    sky+=uSunCol*(.32*exp(-5.*sun)+.7*exp(-23.*sun)+1.-smoothstep(.044,.048,sun));
    if(uClimate.w>0. && ray.y>.04){
      vec2 star=ray.xz*(63./(ray.y+.33));
      float pick=hash(floor(star));
      float spot=1.-smoothstep(.015,.13,length(fract(star)-.5));
      float twinkle=.74+.24*sin(uClock*1.9+pick*127.);
      sky+=uClimate.w*step(.954,pick)*spot*twinkle*smoothstep(.04,.31,ray.y);
    }
    if(uDome!=0)sky=skyDetail(sky,ray,sun);
    else if(ray.y>.025 && uIsland<1.5){
      vec2 p=ray.xz*(2.4/(ray.y+.09))+vec2(uClock*.005,0.)-uClimate.xy*.0011;
      float f=.64*puff(p)+.25*puff(p*2.3)+.11*puff(p*5.2);
      float cloud=smoothstep(.57,.65,f+.12*abs(uClimate.z))*smoothstep(.025,.20,ray.y);
      sky=mix(sky,mix(uBot,uSunCol,.44)*(.86+.18*smoothstep(.6,.73,f)),cloud*.72);
    }
    if(uArt>.5)sky=paintedHorizon(ray,sky,sun);
    o=vec4(sky,1.);
    return;
  }
  vec3 c = mix(uBot, uTop, smoothstep(0.0, 1.0, vUv.y));
  vec2 d = (vUv - uSunScr) * vec2(uAspect, 1.0); float l = length(d);
  c += uSunCol * (smoothstep(0.06, 0.045, l) * 0.8 + exp(-l * 6.0) * 0.25);
  o = vec4(c, 1.0);
}`;
  const VS_PART = `#version 300 es
layout(location=0) in vec2 aCorner; layout(location=1) in vec4 aPosSize; layout(location=2) in vec4 aCol;
uniform mat4 uV, uP; out vec2 vUv; out vec4 vCol;
void main(){ vec4 vp = uV * vec4(aPosSize.xyz, 1.0); vp.xy += aCorner * aPosSize.w; vUv = aCorner; vCol = aCol; gl_Position = uP * vp; }`;
  const FS_PART = `#version 300 es
precision mediump float; in vec2 vUv; in vec4 vCol; out vec4 o;
void main(){ float r = length(vUv); if (r > 1.0) discard; float a = vCol.a * smoothstep(1.0, 0.35, r); o = vec4(vCol.rgb, a); }`;

  // A single instanced pass, depth-tested against the live scene. Repeat a
  // world-space cube around the camera, fading before each wrapping seam.
  const VS_WEATHER = `#version 300 es
uniform mat4 uV, uP;
uniform vec3 uEye;
uniform vec2 uWind;
uniform float uTime, uVisibility;
uniform vec4 uClimate;
out vec2 vUV;
out float vAlpha;
vec3 seed(float n) {
  vec3 p=fract(vec3(n)*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.xxy+p.yzz)*p.zyx);
}
void main() {
  vec3 id=seed(float(gl_InstanceID)+1.);
  bool rain=uClimate.z>0.;
  float t=uTime+id.y*37.;
  vec3 center=480.*id;
  center.xz+=uClimate.xy*(rain?2.45:.83);
  center.y-=t*(rain?385.+90.*id.x:26.+17.*id.x);
  if(!rain)center.xz+=vec2(sin(t*1.2),cos(t*1.7))*6.;
  vec3 delta=mod(center-uEye+240.,480.)-240.;
  float d=length(delta);
  vAlpha=uVisibility*smoothstep(21.,66.,d)*(1.-smoothstep(185.,238.,d));
  vAlpha*=rain?.49:(.52+.37*id.x);
  const vec2 quad[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));
  vUV=quad[gl_VertexID];
  vec4 p=uV*vec4(delta+uEye,1.);
  if(rain) {
    // Orient drops along their velocity even when looking steeply down.
    vec3 fall=mat3(uV)*vec3(.94*uWind.x,-4.5,.94*uWind.y);
    vec2 side=vec2(-fall.y,fall.x)/max(.01,length(fall.xy));
    p.xyz+=fall*(.66+.48*id.y)*min(1.,d/130.)*vUV.y;
    p.xy+=side*(.09+d*.0012)*vUV.x;
  } else p.xy+=vUV*(.48+.92*id.z);
  gl_Position=uP*p;
}`;
  const FS_WEATHER = `#version 300 es
precision highp float;
in vec2 vUV;
in float vAlpha;
out vec4 o;
void main(){
  o=vec4(.9,.96,1.,vAlpha*(1.-smoothstep(.15,1.,dot(vUV,vUV))));
}`;

  // Submit without waiting for the GPU process. Requesting COMPILE_STATUS
  // or enumerating uniforms immediately after link blocks the UI thread.
  function link(gl, vs, fs) {
    const p=gl.createProgram(), attached=[];
    try {
      for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
        const s=gl.createShader(type);
        attached.push(s);
        gl.shaderSource(s,src);gl.compileShader(s);gl.attachShader(p,s);
      }
      gl.linkProgram(p);
      return {p,attached};
    }catch(error){
      gl.deleteProgram(p);throw error;
    }finally{
      for(const s of attached)gl.deleteShader(s);
    }
  }
  function finishLink(gl,{p,attached}) {
    if(!gl.getProgramParameter(p,gl.LINK_STATUS)){
      const message=[gl.getProgramInfoLog(p),...attached.map(s=>gl.getShaderInfoLog(s))].filter(Boolean).join('\n');
      gl.deleteProgram(p);
      throw new Error(message||'WebGL program failed to link');
    }
    for(const s of attached)gl.detachShader(p,s);
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  function compile(gl,vs,fs){return finishLink(gl,link(gl,vs,fs));}

  // Integrate an expanding 3D density field up to the nearest solid surface.
  // All distances inside the volume are relative to the radius of this blast.
  const FS_BLAST = `#version 300 es
precision highp float;
precision highp sampler3D;
precision highp sampler2D;
in vec2 vUv;
out vec4 o;
uniform sampler3D uNoise;
uniform sampler2D uDepth, uScene;
uniform mat4 uView;
uniform vec4 uLens,uCenter;
uniform vec3 uHeat,uSmoke;
uniform float uAge,uFade,uSeed;
uniform int uSteps;
vec4 cells(vec3 p){
  vec3 f=fract(p);
  return textureLod(uNoise,(floor(p)+f*f*(3.-2.*f)+.5)/32.,0.);
}
void main(){
  vec3 ray=normalize(vec3((vUv*2.-1.)*uLens.xy,-1.));
  float z=uLens.w/(texture(uDepth,vUv).r*2.-1.+uLens.z);
  float r=uCenter.w;
  vec3 center=(uView*vec4(uCenter.xyz,1.)).xyz/r;
  float mid=dot(ray,center);
  vec3 lateral=mid*ray-center;
  float edge=length(lateral);
  float wall=z/(-ray.z*r);
  if(mid<0. || wall<mid-2.1)discard;
  float t=uAge;
  float spread=1.-exp(-9.8*t);
  float size=.22+.85*spread+.15*t;
  float limit=size*1.52;
  // A refracting pressure front. Shift only background samples, never
  // objects closer to the lens than the blast, or the aiming overlay.
  float ring=edge-(.19+1.96*(1.-exp(-6.3*t)))+.027*sin(lateral.x*9.+lateral.y*7.+t*19.);
  float pulse=(1.-smoothstep(.15,.43,t))*(1.-smoothstep(.012,.14,abs(ring)));
  pulse*=smoothstep(mid-.44,mid+.06,wall)*uFade;
  if(edge>limit && pulse<.002)discard;
  vec4 fog=vec4(0.);
  if(edge<limit){
    float halfSpan=sqrt(max(0.,limit*limit-edge*edge));
    float entry=max(.01,mid-halfSpan), stop=min(wall,mid+halfSpan);
    float stride=(stop-entry)/float(uSteps);
    float jitter=texelFetch(uNoise,ivec3(ivec2(gl_FragCoord.xy)%32,17),0).r;
    vec3 travel=transpose(mat3(uView))*ray;
    vec3 pos=transpose(mat3(uView))*(ray*(entry+stride*jitter)-center)/size;
    float cool=smoothstep(.08,.98,t);
    float falloff=1.-smoothstep(.46,1.44,t);
    for(int i=0;i<uSteps;i++){
      if(stride<=0.||fog.a>.986)break;
      vec3 p=pos;
      pos+=travel*stride/size;
      p.y*=1.11-.22*cool;
      float rad=length(p);
      if(rad>1.49)continue;
      // Roll the outer skin back as the plume rises. The two noise fields
      // move at different speeds so the burning pockets open and close.
      vec3 q=p+vec3(uSeed,.47*rad-t*1.24,uSeed*.8);
      vec4 eddy=cells(q*2.35);
      q+=.29*(eddy.xyz-.5);
      vec4 small=cells(q*5.31+vec3(0.,-t*1.46,0.));
      // Detail is bounded by [-.76,.76] around its midpoint. Air whose
      // highest possible density stays under -.04 contributes no opacity.
      float coarse=dot(eddy.xw-.5,vec2(.49,.34))+.42*(small.x-.5);
      float body=.86-rad+.074*sin(p.y*6.+t*4.)-.24*cool;
      if(body+coarse<-.231)continue;
      vec4 veins=cells(q*13.7+small.xyz*.96);
      float detail=veins.r+.52*(cells(q*29.7+veins.xyz*1.35).b-.5);
      float turbulence=coarse+.25*(detail-.5);
      float density=body+turbulence;
      if(density<=-.04)continue;
      float burn=1.-.55*rad+turbulence*.88+.61*(small.g-.5)+.42*(detail-.5)-cool*1.12-.25*t;
      float lit=smoothstep(.18,.37,burn);
      vec3 fire=mix(uHeat*.42,uHeat*1.49,smoothstep(.03,.41,burn));
      fire=mix(fire,vec3(1.86,1.33,.46),smoothstep(.39,.79,burn));
      fire=mix(fire,vec3(2.15,1.94,1.54),smoothstep(.77,1.13,burn));
      vec3 ash=uSmoke*(.32+.57*eddy.y+.56*small.b+.31*p.y+detail*.36);
      ash+=vec3(.29,.25,.23)*smoothstep(-.43,.91,p.y)*(.11+.89*small.g);
      ash+=uHeat*max(0.,.39-.3*p.y-.61*cool)*(.4+.53*detail);
      float opacity=1.-exp(-stride*10.8*smoothstep(-.04,.17,density));
      fog+=vec4(mix(ash,fire,lit),1.)*(opacity*(1.-fog.a));
    }
    fog*=uFade*falloff;
  }
  if(pulse>.002){
    vec2 shift=normalize(lateral.xy+vec2(.0001))*vec2(uLens.y/uLens.x,1.)*.012*pulse;
    vec3 refractCol=textureLod(uScene,vUv+shift,0.).rgb;
    refractCol+=vec3(.16,.13,.09)*(1.-smoothstep(.0,.043,abs(ring)));
    fog+=vec4(refractCol,1.)*((1.-fog.a)*pulse*.63);
  }
  o=fog;
}`;
  const FS_OVER = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uLayer;
void main(){ o=texture(uLayer,vUv); }`;

  // Optional high quality finish. Operate on the engine's display-space
  // colours, keeping midtones intact and rolling off bright highlights.
  const FS_GLOW = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uImage;
uniform vec2 uStep;
uniform float uExtract;
void main(){
  vec3 c=texture(uImage,vUv).rgb*.227;
  for(int i=-1;i<=1;i+=2){
    vec2 d=float(i)*uStep;
    c+=texture(uImage,vUv+1.385*d).rgb*.3162+texture(uImage,vUv+3.23*d).rgb*.0703;
  }
  if(uExtract>.5)c*=smoothstep(.78,1.22,dot(c,vec3(.27,.59,.14)));
  o=vec4(c,1.);
}`;
  // Integrate light in the air between the eye and the first opaque
  // surface. A ray is linear in the orthographic shadow map. Reuse the
  // horizontal glow buffer once the vertical convolution has finished.
  const FS_SCATTER = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
precision highp sampler2D;
in vec2 vUv; out vec4 o;
uniform sampler2D uDepth;
uniform sampler2DShadow uShadow;
uniform mat4 uView,uLight;
uniform vec4 uLens;
uniform vec3 uSun,uEye;
uniform int uTaps;
uniform float uTime;
void main(){
  float z=uLens.w/(2.*texture(uDepth,vUv).r-1.+uLens.z);
  vec3 ray=transpose(mat3(uView))*vec3((vUv*2.-1.)*uLens.xy,-1.);
  float span=min(960.,z*length(ray));
  ray=normalize(ray);
  float phase=max(0.,dot(ray,uSun));
  float forward=phase*phase;
  float volume=smoothstep(52.,520.,span);
  // Broken cloud cover projected along the sunlight. Sky apertures drift
  // slowly over the map while solid objects cut through the shafts.
  vec2 slope=uSun.xz/max(uSun.y,.17);
  vec2 uv=uEye.xz-slope*uEye.y+vec2(.72,-.34)*uTime;
  vec2 duv=span*(ray.xz-ray.y*slope);
  vec3 eye=(uLight*vec4(uEye,1.)).xyz*.5+.5;
  vec3 delta=(uLight*vec4(ray,0.)).xyz*(.5*span);
  // Fixed interleaving breaks up marching bands without frame noise.
  float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
  float open=0., body=0., exposed=0.;
  float inv=1./float(uTaps);
  for(int j=0;j<uTaps;++j){
    float t=(float(j)+jitter)*inv;
    vec3 uvz=eye+t*delta;
    vec3 rim=min(uvz,1.-uvz);
    float valid=smoothstep(.002,.074,min(min(rim.x,rim.y),rim.z));
    float light=texture(uShadow,uvz-vec3(0.,0.,.00024));
    // The sky above the silhouettes stays clear of ground mist.
    float height=uEye.y+t*span*ray.y;
    float density=(1.-smoothstep(290.,620.,height))*(1.-.56*t)*valid;
    vec2 p=uv+t*duv;
    float veil=.46*cos(dot(p,vec2(.021,-.014)))+.32*sin(dot(p,vec2(.009,.029)))
      +.22*cos(dot(p,vec2(.064,.021)));
    exposed+=light*density;
    open+=light*density*(.081+1.12*smoothstep(.22,.69,veil));
    body+=density;
  }
  float lit=(.36+.56*forward+1.24*forward*forward*forward);
  float gain=volume*inv*1.39;
  // A small opening in a dark ceiling is much more visible than
  // the same volume of air over an evenly lit, open deck.
  float shade=1.-exposed/max(.0001,body);
  float slit=exposed*shade*shade*(2.18+.65*forward);
  o=vec4(clamp(gain*(open*lit*.50+slit),0.,1.),clamp(gain*body,0.,1.),0.,min(z/1024.,1.));
}`;
  const FS_FINISH = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uImage, uGlow;
precision highp sampler2D;
uniform sampler2D uDepth;
uniform vec4 uLens;
uniform int uGrade;
uniform float uPortraitDepth;
uniform int uPhotoLook;
uniform vec4 uInset;
uniform sampler2D uScatter;
uniform vec4 uAir;
vec2 atmosphere(float z){
  // Reject neighbours across silhouettes rather than painting the far
  // haze over whiskers and the near side of a crater.
  vec2 size=vec2(textureSize(uScatter,0)),grid=vUv*size-.5, f=fract(grid);
  ivec2 at=ivec2(floor(grid));
  vec3 sum=vec3(0.);
  for(int j=0;j<4;j++){
    ivec2 d=ivec2(j&1,j>>1);
    vec2 k=mix(1.-f,f,vec2(d));
    vec4 s=texelFetch(uScatter,clamp(at+d,ivec2(0),ivec2(size)-1),0);
    float dz=abs(s.a-z)/(z*.16+.011);
    float w=(k.x*k.y+.14)/(1.+dz*dz*4.);
    sum+=vec3(s.rg,1.)*w;
  }
  return sum.rg/max(.13,sum.z);
}
uniform bool uUltra;
// Invert just the perspective projection. Coordinates are in view space,
// so the radius and rejection distance are measured in world units.
vec3 positionAt(vec2 uv){
  float z=uLens.w/(texture(uDepth,uv).r*2.-1.+uLens.z);
  return vec3((uv*2.-1.)*uLens.xy,-1.)*z;
}
// Ink only the near side of a depth break. Taking the second difference
// rejects continuous slopes. The effect fades before the map overview.
float silhouette(vec2 texel){
  float z=-positionAt(vUv).z;
  if(z>900.) return 0.;
  float pixel=z*texel.y*uLens.y*2.;
  vec2 x=vec2(texel.x,0.), y=vec2(0.,texel.y);
  vec2 farDepth=vec2(-positionAt(vUv+x).z-positionAt(vUv-x).z,
                     -positionAt(vUv+y).z-positionAt(vUv-y).z);
  float edge=max(farDepth.x,farDepth.y)-2.*z;
  float width=max(.52,pixel*4.);
  return smoothstep(width,width*3.,edge)*(1.-smoothstep(325.,900.,z));
}
float occlusion(vec2 texel){
  vec3 p=positionAt(vUv);
  vec3 dx=dFdx(p),dy=dFdy(p);
  float scale=-p.z*texel.y*uLens.y*2.;
  if(p.z < -1450. || max(abs(dx.z),abs(dy.z))>scale*12.) return 0.;
  vec3 n=normalize(cross(dx,dy));
  float radius=uUltra?clamp(-p.z*.087,9.,38.):clamp(-p.z*.048,6.,24.);
  float turn=6.283*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
  vec2 dir=vec2(cos(turn),sin(turn));
  float sum=0.;
  int taps=uUltra?32:12;
  for(int i=0;i<taps;i++){
    float r=(float(i)+1.)/float(taps);
    vec2 offset=round(dir*(1.+r*r*min(uUltra?98.:56.,radius/scale)))*texel;
    vec3 v=positionAt(vUv+offset)-p;
    float d2=dot(v,v);
    sum+=max(0.,(dot(n,v)-.045)*inversesqrt(d2+.001)-.095)*max(0.,1.-d2/(radius*radius));
    dir=mat2(-.7374,.6755,-.6755,-.7374)*dir;
  }
  return min(.48,sum*(uUltra?.048:.115))*(1.-smoothstep(780.,1450.,-p.z));
}
void main(){
  vec2 texel=1./vec2(textureSize(uImage,0));
  vec4 scene=texture(uImage,vUv);
  vec3 c=scene.rgb;
  vec3 a=texture(uImage,vUv+texel*vec2(.55,.55)).rgb;
  vec3 b=texture(uImage,vUv+texel*vec2(-.55,.55)).rgb;
  vec3 d=texture(uImage,vUv-texel*vec2(.55,.55)).rgb;
  vec3 e=texture(uImage,vUv-texel*vec2(-.55,.55)).rgb;
  vec3 l=vec3(.27,.59,.14);
  vec2 grad=vec2(dot(a-d,l),dot(b-e,l));
  c=mix(c,(a+b+d+e)*.25,.58*smoothstep(.1,.45,length(grad)));
  // The cut-in has a separate lens, near plane and depth clear. Keep
  // main-camera depth effects off its image and blend out on the rim.
  vec2 panelD=max(uInset.xy-gl_FragCoord.xy,gl_FragCoord.xy-uInset.zw);
  float outside=uInset.z>0.?smoothstep(0.,8.,max(panelD.x,panelD.y)):1.;
  if(uGrade>0 && outside>0.){
    c*=1.-outside*occlusion(texel)*vec3(1.,.96,.84);
    if(uPortraitDepth>0.){
      // A stopped-down lens around the winning cat. Reject near samples on
      // the far side of the silhouette so fur colour never bleeds into sky.
      float blur=smoothstep(23.,139.,-positionAt(vUv).z-uPortraitDepth);
      if(blur>.01){
        vec2 radius=texel*clamp(.0043/texel.y,2.1,12.)*blur;
        vec2 dir=vec2(1.,0.);
        vec3 sum=c;
        float weight=1.;
        for(int j=0;j<16;j++){
          dir=mat2(-.7374,.6755,-.6755,-.7374)*dir;
          vec2 uv=vUv+dir*radius*sqrt((float(j)+.5)/16.);
          float farField=smoothstep(18.,55.,-positionAt(uv).z-uPortraitDepth);
          sum+=texture(uImage,uv).rgb*farField;
          weight+=farField;
        }
        c=mix(c,sum/weight,.93*blur);
      }
    }
    // Do not ink depth discontinuities hidden behind translucent spray.
    float contrast=(uPortraitDepth>0.?1.-smoothstep(20.,120.,-positionAt(vUv).z-uPortraitDepth):1.)*smoothstep(.016,.09,max(length(a-d),length(b-e)))*smoothstep(.26,.75,scene.a);
    c=mix(c,vec3(.07,.045,.125),outside*contrast*(uUltra?.53*silhouette(texel*1.33):.43*silhouette(texel)));
  }
  if(uAir.a>0. && outside>0.){
    float z=clamp(-positionAt(vUv).z/1024.,0.,1.);
    vec2 air=atmosphere(z)*outside*uAir.a;
    c=c*(1.-.086*air.y)+vec3(.008,.015,.029)*air.y+uAir.rgb*(.53*air.x);
  }
  c+=texture(uGlow,vUv).rgb*(uUltra?.103:.14);
  vec3 extra=max(c-.77,vec3(0));
  c=min(c,vec3(.77))+extra/(1.+extra*3.85);
  float lum=dot(c,l);
  c=mix(vec3(lum),c,1.045);
  float lit=smoothstep(.15,.83,lum);
  if(uGrade==1) c=c*mix(vec3(.96,.99,1.075),vec3(1.062,1.003,.94),lit)+vec3(.012,.006,.009);
  else if(uGrade==2) c=c*mix(vec3(1.035,.96,1.01),vec3(1.054,1.01,.935),lit)+vec3(.018,.006,.014);
  else if(uGrade==3) c=c*mix(vec3(.92,.91,1.04),vec3(1.09,1.01,.96),lit)+vec3(.018,.008,.042);
  else if(uGrade==4) c=mix(c,vec3(lum),.07)*vec3(1.,1.02,1.035)+vec3(.005,.019,.024);
  else c=mix(vec3(lum),c,1.07/1.045)*vec3(1.025,1.,.992)+vec3(.006,.003,.014);
  if(uUltra) {
    // Gentler highlight roll-off and a cool lower curve for painted materials.
    c=(c-.4)*1.087+.396;
    c+=vec3(.009,.013,.024)*(1.-smoothstep(.09,.39,lum));
    c=mix(c,vec3(dot(c,l)),.035);
    c=max(c,vec3(.018,.021,.036));
  }
  vec2 q=vUv-.5;
  if(uGrade>0){
    // A restrained print curve leaves the scene lights in charge of colour.
    float grass=smoothstep(.03,.31,c.g-max(c.r,c.b)*.86);
    float y=dot(c,l);
    c=mix(vec3(y),c,.965-.12*grass);
    c*=mix(vec3(.94,.99,1.03),vec3(1.025,.992,.962),smoothstep(.2,.8,y));
    c=(c-.345)*1.096+.312;
    c+=vec3(.014,.032,.049)*(1.-smoothstep(.04,.44,y));
    c.r+=.018*grass;
    c.g-=.012*grass;
    // Seawater reflects cool skylight. The taproom has blue shadows under brass.
    if(uGrade==21)c+=vec3(-.027,.023,.047)*(1.-smoothstep(.14,.66,y));
    if(uGrade==22)c+=mix(vec3(-.013,.003,.035),vec3(.058,.002,-.04),smoothstep(.17,.8,y));
    c=max(c,vec3(.016,.03,.046));
  }
  // Optional replay stock, in the same pass as the match colour grade.
  if(uPhotoLook!=0){
    float grey=clamp(dot(c,l),0.,1.);
    float lift=smoothstep(.09,.88,grey);
    if(uPhotoLook==1){
      c=mix(vec3(grey),c,.87)*mix(vec3(.91,.97,1.08),vec3(1.13,1.012,.81),lift);
      c+=vec3(.047,.016,.018);
    }else if(uPhotoLook==2){
      c=mix(vec3(.035,.044,.072),vec3(1.,.976,.914),.38*grey+.62*lift);
    }else{
      c=mix(vec3(grey),c,.84)*mix(vec3(.68,.87,1.16),vec3(1.05,.986,1.04),lift);
      c+=vec3(.012,.036,.058)*(1.-lift);
    }
    c*=1.-.33*smoothstep(.055,.43,dot(q,q));
  }
  c*=1.-.26*smoothstep(.08,.51,dot(q,q));
  o=vec4(c,1.);
}`;

  function planes(m) {
    const result=[];
    for (let i=0;i<3;i++) for (const sign of [-1,1]) {
      const a=m[3]+sign*m[i], b=m[7]+sign*m[4+i], c=m[11]+sign*m[8+i];
      result.push([a,b,c,m[15]+sign*m[12+i],Math.hypot(a,b,c)]);
    }
    return result;
  }
  function outside(bounds, frustum) {
    if (!bounds || !frustum) return false;
    for (const p of frustum)
      if (p[0]*bounds[0]+p[1]*bounds[1]+p[2]*bounds[2]+p[3] < -bounds[3]*p[4]) return true;
    return false;
  }
  function culled(n,frustum) {
    const b=n.userData.box;
    if(b && frustum) for(const p of frustum)
      if(p[0]*b[p[0]>0?3:0]+p[1]*b[p[1]>0?4:1]+p[2]*b[p[2]>0?5:2]+p[3]<0)return true;
    return outside(n.userData.bounds,frustum);
  }

  // Gather only visible instances, separately for the sun and the camera.
  // Mesh identity is the batch key for opt-in single-material props and FX.
  function batches(list,frustum,depth) {
    // Emissive and tint are instance attributes. uUnlit is shared by the entire draw.
    const lit=[new Map(),new Map()],unlit=[new Map(),new Map()],result=[];
    for(const it of list) {
      const n=it.n;
      // Obstructing cats fade only for the viewing camera. Their bodies
      // are still opaque from the point of view of the sun.
      if((depth && (!n.castShadow || (n.alpha<1 && !n.userData.hero))) || culled(n,frustum))continue;
      if(!n.userData.instance) { result.push(it); continue; }
      const groups=(!depth&&n.unlit?unlit:lit)[n.alpha<1?1:0];
      let group=groups.get(n.mesh);
      if(!group || group.length===capacity) {
        group=[];
        groups.set(n.mesh,group);
        result.push({...it,instances:group});
      }
      group.push(it);
    }
    return result;
  }

  /* Renderer.render(roots, camera, env, opts)
   *  roots: array of Node
   *  camera: { pos:[x,y,z], target:[x,y,z], fov (rad), near, far }
   *  env: { skyTop, skyBottom, sunDir (towards sun), sunColor, ambientTop, ambientBottom,
   *         fogColor, fogNear, fogFar, shadowCenter:[x,y,z], shadowRadius }
   *  opts: { time, particles: [{x,y,z,size,r,g,b,a,add}] } */
  // Opt-in only. Sample every animation callback, including frames skipped
  // by the GPU cap. Ignore occasional hitches and require stable windows.
  function syncFrameRate(clock, now, cap) {
    if (!Number.isFinite(cap) || cap <= 0) throw new RangeError('cap must be a positive number');
    const dt = now - clock.last;
    clock.last = now;
    // Not measured: the first tick, duplicate/backwards timestamps, long hitches, suspend/tab resume.
    if (dt > 0 && dt < 100) {
      clock.dts ??= [];
      clock.dts.push(dt);
      clock.span = (clock.span ?? 0) + dt;
    }
    if (clock.span >= 1000) { // check ~1 s windows: cheap, and 1 ms timer rounding stays below 0.1 %
      const dts = clock.dts;
      const median = dts.slice().sort((a, b) => a - b)[Math.floor(dts.length / 2)];
      const steady = dts.filter((d) => Math.abs(d - median) <= median * 0.2 + 1); // +1 ms: rounding
      if (steady.length >= dts.length * 0.75) { // isolated dropped frames pass, VRR/jank does not
        const hz = Math.round((1000 * steady.length) / steady.reduce((sum, d) => sum + d, 0));
        if (hz === clock.candidate) clock.hz = hz; // switch only after two windows agree
        clock.candidate = hz;
        clock.unstable=0;
      }else{
        clock.candidate=undefined;
        clock.unstable=(clock.unstable||0)+1;
        if(clock.unstable>=2)clock.hz=undefined;
      }
      clock.dts = [];
      clock.span = 0;
    }
    const hz = clock.hz;
    if (hz === undefined) return cap; // refresh rate not confirmed yet
    if (clock.allow72 === true && cap === 60 && Math.abs(hz - 144) <= 2) return 72; // explicit opt-in
    if (hz <= cap) return hz; // the display itself is the limit
    const fps = hz / Math.ceil(hz / cap); // whole-divisor rate, never above cap
    return fps >= 60 ? fps : cap; // 75 Hz / 2 = 37.5 or 144 Hz / 3 = 48 are not worth it: keep cap
  }
  // Adapters at or below the RX 6600 XT, which itself runs the Low budget.
  // Some browsers report a generic GTX "or similar" even for faster cards.
  const weakGPU=new RegExp([
    String.raw`RX\s*(?:6[3-6][05]0|5[3-7]00|[45][5-9]0)[MS]?(?:\s*XT)?\b`,
    String.raw`RTX\s*(?:20[56]0|[345]050)`,
    String.raw`GTX(?!.*or similar)|GeForce\s*(?:GT\b|MX)`,
    String.raw`Intel(?!.*Arc\S*\s+[AB][57]\d\d)`,
    String.raw`Radeon(?:\(TM\))?\s+(?:(?:RX\s+)?Vega\s+\d+\s+|R\d\s+|\d{3}M\s+)?Graphics`,
    String.raw`Adreno|\bMali|Basic Render`
  ].join('|'),'i');
  // Development benchmarking only, created by Renderer.setGpuTiming(true).
  // Results arrive a few frames late. Poll a fixed ring of reused queries once
  // per drawn frame and skip a sample rather than ever waiting for the GPU.
  const gpuSlots=8;
  class GpuTimer {
    constructor(gl,canvas) {
      this.gl=gl;this.canvas=canvas;
      this.queries=[];
      // Render scale of each query in flight. NaN voids its result.
      this.slotScale=new Float32Array(gpuSlots);
      this.ms=new Float32Array(360);this.scale=new Float32Array(360);
      // Queries of a lost context are already gone. Never delete or reuse them.
      this.forget=()=>{
        this.ext=undefined;this.queries.length=0;
        this.head=this.pending=0;this.open=false;
      };
      this.forget();this.reset();
      canvas.addEventListener?.('webglcontextlost',this.forget);
    }
    reset() {
      this.used=this.next=0;
      this.skipped=this.conflicts=this.disjoint=0;
      this.slotScale.fill(NaN);
    }
    // Extension objects die with their context, so look it up again after a loss.
    ready() {
      const gl=this.gl;
      if(gl.isContextLost()){this.forget();return false;}
      if(this.ext===undefined){
        const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
        this.ext=ext&&gl.getQuery(ext.TIME_ELAPSED_EXT,ext.QUERY_COUNTER_BITS_EXT)!==0?ext:null;
        // Reading the flag clears it. Ignore anything before the first sample.
        if(this.ext)gl.getParameter(ext.GPU_DISJOINT_EXT);
      }
      return !!this.ext;
    }
    poll() {
      const gl=this.gl;
      let ready=0;
      while(ready<this.pending && gl.getQueryParameter(this.queries[(this.head+ready)%gpuSlots],gl.QUERY_RESULT_AVAILABLE))ready++;
      if(!ready)return;
      // A clock or power change invalidates everything still in the ring.
      if(gl.getParameter(this.ext.GPU_DISJOINT_EXT)){this.disjoint++;this.slotScale.fill(NaN);}
      for(;ready>0;ready--){
        const slot=this.head,scale=this.slotScale[slot];
        this.head=(slot+1)%gpuSlots;this.pending--;
        if(!(scale>0))continue;
        const ns=gl.getQueryParameter(this.queries[slot],gl.QUERY_RESULT);
        if(!Number.isFinite(ns)||ns<0)continue;
        this.ms[this.next]=ns/1e6;this.scale[this.next]=scale;
        this.next=(this.next+1)%this.ms.length;
        this.used=Math.min(this.used+1,this.ms.length);
      }
    }
    begin(scale) {
      if(!this.ready())return;
      this.poll();
      const gl=this.gl,target=this.ext.TIME_ELAPSED_EXT;
      // Only one elapsed-time query may be open per context. Yield to others.
      if(gl.getQuery(target,gl.CURRENT_QUERY)){this.conflicts++;return;}
      if(this.pending===gpuSlots){this.skipped++;return;}
      const slot=(this.head+this.pending)%gpuSlots;
      const query=this.queries[slot]||(this.queries[slot]=gl.createQuery());
      if(!query)return;
      this.slotScale[slot]=scale;
      gl.beginQuery(target,query);
      this.open=true;
    }
    end(complete) {
      if(!this.open)return;
      this.open=false;
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      if(!complete)this.slotScale[(this.head+this.pending)%gpuSlots]=NaN;
      this.pending++;
    }
    dispose() {
      this.canvas.removeEventListener?.('webglcontextlost',this.forget);
      if(!this.gl.isContextLost())for(const query of this.queries)if(query)this.gl.deleteQuery(query);
      this.forget();
    }
  }
  class Renderer {
    constructor(canvas, options) {
      options = options || {};
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference:options.powerPreference||'default', preserveDrawingBuffer: !!options.preserveDrawingBuffer });
      if (!gl) throw new Error('WebGL2 is not available in this browser.');
      this.gl = gl;
      this.generation=Symbol('WebGL resource owner');
      const debug=gl.getExtension('WEBGL_debug_renderer_info');
      this.software=!!debug&&/swiftshader|llvmpipe|software adapter/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
      this._completion=options.parallel && gl.getExtension('KHR_parallel_shader_compile')?.COMPLETION_STATUS_KHR;
      this._links=[];
      if(!this._completion)this.programsReady(false);
      this.skyVao = gl.createVertexArray();
      this.shadowSize = options.shadowSize || 2048;
      this._makeShadow(gl);
      // particles
      this.partVao = gl.createVertexArray(); gl.bindVertexArray(this.partVao);
      const corner = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, corner);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.partBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
      gl.bindVertexArray(null);
      this.partData = new Float32Array(8 * 4096);
      this.view = M4.ident(); this.proj = M4.ident(); this.vp = M4.ident();
      this.nativeRatio=this.pixelRatio = Math.min(window.devicePixelRatio || 1, options.maxPixelRatio || 2);
      this.stats = { draws: 0, tris: 0 };
      this.bones=new Float32Array(capacity*16);
      this.normals=new Float32Array(capacity*9);
      this.paint=new Float32Array(capacity*4);
      this.shadows = options.shadows !== false;
    }
    // Only the interactive shell opts into deferred linking. Direct
    // renderers used by captures and offline tests remain synchronous.
    programsReady(post,wait=false){
      if(this.main && (!post||this._glow) && !this._links.length)return true;
      const gl=this.gl, jobs=this._links;
      if(!jobs.length){
        const start=(key,vs,fs)=>{
          if(this._completion)jobs.push({key,...link(gl,vs,fs)});
          else this[key]=compile(gl,vs,fs);
        };
        if(post&&!this._glow)this._hdr=!!gl.getExtension('EXT_color_buffer_float');
        if(!this.main){
          start('main',VS_MAIN,this.software?FS_CPU:FS_MAIN);
          start('depth',VS_DEPTH,FS_DEPTH);
          start('sky',VS_SKY,this.software?FS_SKY_CPU:FS_SKY);
          start('part',VS_PART,FS_PART);
          start('weather',VS_WEATHER,FS_WEATHER);
        }
        if(post&&!this._glow){
          start('_glow',VS_SKY,FS_GLOW);
          start('_finish',VS_SKY,FS_FINISH);
          start('_scatter',VS_SKY,FS_SCATTER);
          start('_blast',VS_SKY,FS_BLAST);
          start('_over',VS_SKY,FS_OVER);
        }
        if(!jobs.length)return true;
        gl.flush();
        if(!wait)return false;
      }
      if(!wait && jobs.some(j=>!gl.getProgramParameter(j.p,this._completion)))return false;
      const linked={};
      try{
        while(jobs.length){
          const job=jobs.shift();
          linked[job.key]=finishLink(gl,job);
        }
        Object.assign(this,linked);
      }catch(error){
        for(const program of Object.values(linked))gl.deleteProgram(program.p);
        for(const job of jobs)gl.deleteProgram(job.p);
        jobs.length=0;
        throw error;
      }
      // Quality may have changed from Low to High during initial compile.
      return !post || !!this._glow || this.programsReady(true,wait);
    }
    _makeShadow(gl) {
      this.shadowTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      this.shadowFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
      gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    setQuality(request) {
      const gl=this.gl;
      let quality=request;
      const info=gl.getExtension('WEBGL_debug_renderer_info');
      const adapter=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'';
      this.software=/swiftshader|llvmpipe|software adapter/i.test(adapter);
      // Allow native UHD on desktop flagship cards. Do not spend the extra
      // budget on supersampling smaller screens or on a recovering context.
      this.uhd=/\bRTX [45]090\b/i.test(adapter) && !/laptop|mobile/i.test(adapter);
      const cinema=request==='cinematic'&&!this.software&&!this.recovering;
      const cinemaChanged=!!this.cinematic!==cinema;
      this.cinematic=cinema;
      if(cinema)quality='ultra';
      else if(this.software)quality='low';
      else if(request==='auto'){
        // Keep this entirely local. Unknown adapters use the Medium budget.
        quality=weakGPU.test(adapter)?'low':
          /(?:RTX\s*3060|RX\s*67[05]0)/i.test(adapter)?'medium':
          /(?:RTX [345]0[89]0|RX [679]900|RX 9070)/i.test(adapter)?'ultra':
          /(?:RTX (?:2080 Ti|[345]070|5060)|RX (?:6800|7[78]00|9060))/i.test(adapter)?'high':'medium';
      }
      if(!['low','medium','high','ultra'].includes(quality))quality='high';
      const size=Math.min(Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 1024,quality==='ultra'?4096:quality==='high'?2048:quality==='medium'?1536:1024);
      if(this.shadowSize!==size){
        gl.deleteTexture(this.shadowTex);gl.deleteFramebuffer(this.shadowFbo);
        this.shadowSize=size;this._makeShadow(gl);
      }
      if(this.quality!==quality||cinemaChanged){
        this._meter=null;this._gpuTimer?.reset();
        this.disposePost();
        this.scaleStep=0;this.pacing=null;
      }
      this.nextFrame=0;
      this.shadows=!this.software && !this.recovering;
      this.quality=quality;
      return quality;
    }
    resize() {
      const c = this.canvas, w = Math.floor(c.clientWidth * this.pixelRatio), h = Math.floor(c.clientHeight * this.pixelRatio);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    }
    _upload(mesh) {
      const gl = this.gl;
      // After a context reset, even shared art may still hold invalid VAOs.
      if(mesh.ownerGL!==this.generation){
        mesh.ownerGL=this.generation;
        mesh.vao=mesh.vbo=mesh.slotBuffer=mesh.skinBuffer=null;
      }
      const updated=!!mesh.vao;
      if (!mesh.vao) {
        mesh.vao = gl.createVertexArray(); mesh.vbo = gl.createBuffer();
        gl.bindVertexArray(mesh.vao); gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
        if(mesh.slots) {
          mesh.slotBuffer=gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER,mesh.slotBuffer);
          gl.bufferData(gl.ARRAY_BUFFER,mesh.slots,gl.STATIC_DRAW);
          gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3,1,gl.UNSIGNED_BYTE,false,1,0);
          if(mesh.skin){
            mesh.skinBuffer=gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER,mesh.skinBuffer);
            gl.bufferData(gl.ARRAY_BUFFER,mesh.skin,gl.STATIC_DRAW);
            gl.enableVertexAttribArray(4);gl.vertexAttribPointer(4,4,gl.UNSIGNED_BYTE,true,4,0);
          }
        }
        gl.bindVertexArray(null);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
      // Mark updated buffers as streaming. Immutable scenery and poses
      // still use the one-off allocation path, including after a reset.
      gl.bufferData(gl.ARRAY_BUFFER,mesh.data,updated?gl.DYNAMIC_DRAW:gl.STATIC_DRAW);
      mesh.dirty = false;
    }
    disposeMesh(mesh) {
      if(mesh && mesh.ownerGL!==this.generation)return;
      if(mesh && mesh.slotBuffer) { this.gl.deleteBuffer(mesh.slotBuffer); mesh.slotBuffer=null; }
      if(mesh?.skinBuffer){this.gl.deleteBuffer(mesh.skinBuffer);mesh.skinBuffer=null;}
      if (mesh && mesh.vao) { this.gl.deleteVertexArray(mesh.vao); this.gl.deleteBuffer(mesh.vbo); mesh.vao = null; mesh.vbo = null; mesh.dirty = true; }
    }
    _collect(roots) {
      const list = [];
      const walk = (n, parentM) => {
        if (!n.visible) return;
        const m = parentM ? M4.mul(parentM, M4.trs(n.pos, n.rot, n.scale)) : M4.trs(n.pos, n.rot, n.scale);
        const joint=n.userData.joint;
        if(joint)joint.batch.userData.parts[joint.i]={n,m};
        else if (n.mesh && n.mesh.count > 0) {
          const parts=n.userData.parts;
          if(parts) {
            list.push({n,m,parts:parts.slice()});
            parts.fill(null);
          } else list.push({ n, m });
        }
        for (const c of n.children) walk(c, m);
      };
      for (const r of roots) if (r) walk(r, null);
      return list;
    }
    _submit(it,u,depth) {
      const gl=this.gl, mesh=it.n.mesh, entries=it.parts||it.instances;
      gl.uniform1i(u.uBatch,it.parts?1:it.instances?2:0);
      if(entries) {
        if(it.parts){
          const pose=it.n.userData.expression;
          gl.uniform1i(u.uSpine,pose?it.n.userData.spine:-1);
          if(pose){
            gl.uniform3fv(u.uSkull,it.n.userData.skull);
            gl.uniform4fv(u.uLips,pose.lips);
            gl.uniform4fv(u.uBrow,pose.brows);
          }
        }
        for(let i=0;i<entries.length;i++) {
          const entry=entries[i];
          if(!entry) { this.bones[16*i+15]=0; continue; }
          const {n,m}=entry;
          this.bones.set(m,i*16);
          if(depth)continue;
          // Affine transforms have a spare bottom row for per-part glow.
          this.bones[i*16+3]=n.emissive;
          this.bones[i*16+7]=n.userData.finish||0;
          this.bones[i*16+11]=n.userData.wear||0;
          this.normals.set(M4.normal3(m),9*i);
          this.paint.set(n.tint||[1,1,1],4*i);
          this.paint[4*i+3]=n.alpha;
        }
        gl.uniformMatrix4fv(u['uBones[0]'],false,this.bones);
        if(!depth) {
          gl.uniformMatrix3fv(u['uNormals[0]'],false,this.normals);
          gl.uniform4fv(u['uPaint[0]'],this.paint);
        }
      }
      gl.bindVertexArray(mesh.vao);
      if(it.instances)gl.drawArraysInstanced(gl.TRIANGLES,0,mesh.count,it.instances.length);
      else gl.drawArrays(gl.TRIANGLES,0,mesh.count);
    }
    // Each context owns at most one sky and one terrain paint texture.
    // Upload from the render thread only, so a late decode cannot touch
    // the next view or write to a lost context.
    prepareIsland(island) {
      if(this.software||this.recovering)return;
      this.requestPainting(island.skyStyle,3);
      this.requestPainting(island.pigment,4);
      this.requestPainting('atlas',5);
      this.requestPainting(island.probe,6);
    }
    requestPainting(key,unit) {
      const library=unit===7?global.CTPremiere:unit===5?global.CTForge:unit===6?global.CTForge?.probes:
        global.CT?.StagePaint?.[key]?global.CT.StagePaint:global.CT?.Paint;
      if(!key||!library?.[key]||!global.Image)return null;
      const slotName=unit===7?'_detail':unit===5?'_weave':unit===6?'_probe':unit===4?'_groundArt':'_panorama';
      let slot=this[slotName];
      if(slot?.key!==key || (slot.retryAt && performance.now()>=slot.retryAt)){
        if(slot?.texture)this.gl.deleteTexture(slot.texture);
        const retry=slot?.key===key;
        slot=this[slotName]={key,img:new global.Image(),texture:null,retryAt:0};
        slot.img.fetchPriority='high';
        if(!retry)slot.img.onerror=()=>{slot.retryAt=performance.now()+4000};
        slot.img.src=library[key];
      }
      return slot;
    }
    bindPainting(key,unit) {
      const slot=this.requestPainting(key,unit);
      if(!slot?.img.complete||!slot.img.naturalWidth)return false;
      const gl=this.gl, ground=unit!==3;
      gl.activeTexture(gl.TEXTURE0+unit);
      if(!slot.texture){
        slot.texture=gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D,slot.texture);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,slot.img);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,ground?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
        for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,ground?gl.MIRRORED_REPEAT:gl.CLAMP_TO_EDGE);
        if(ground)gl.generateMipmap(gl.TEXTURE_2D);
      }else gl.bindTexture(gl.TEXTURE_2D,slot.texture);
      gl.activeTexture(gl.TEXTURE0);
      return true;
    }
    disposePost() {
      for(const key of ['_weave','_probe','_detail']){
        if(this[key]?.texture)this.gl.deleteTexture(this[key].texture);
        this[key]=null;
      }
      if(this._noise3D)this.gl.deleteTexture(this._noise3D);
      this._noise3D=null;
      if(this._panorama?.texture)this.gl.deleteTexture(this._panorama.texture);
      this._panorama=null;
      if(this._groundArt?.texture)this.gl.deleteTexture(this._groundArt.texture);
      this._groundArt=null;
      // A new map or preset starts with a fresh resolution backoff.
      this.raiseAfter=6;this.raisedAt=null;
      this.disposeTargets();
    }
    // Size-dependent buffers only. Loaded artwork survives a resize.
    disposeTargets() {
      if (!this._targets) return;
      const gl=this.gl;
      for (const t of this._targets) {
        gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo);
        if (t.depth) gl.deleteTexture(t.depth);
      }
      this._targets=null;
    }
    _preparePost(w,h,ultra) {
      if (this._targets && this._targets[0].w===w && this._targets[0].h===h && this._ultraTargets===ultra) return;
      this._ultraTargets=ultra;
      const gl=this.gl;
      if(!this._glow)this.programsReady(true,true);
      this.disposeTargets();
      this._targets=[];
      for (let i=0;i<4;i++) {
        if (i===1) { w=Math.max(1,w>>2); h=Math.max(1,h>>2); }
        if (i===3 && ultra){
          const mirror=this.cinematic?.75:.5;
          w=Math.max(1,Math.floor(this._targets[0].w*mirror));h=Math.max(1,Math.floor(this._targets[0].h*mirror));
        }
        const t={w,h,tex:gl.createTexture(),fbo:gl.createFramebuffer()};
        gl.bindTexture(gl.TEXTURE_2D,t.tex);
        gl.texStorage2D(gl.TEXTURE_2D,1,this._hdr?gl.RGBA16F:gl.RGBA8,w,h);
        for (const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);
        for (const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER,t.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t.tex,0);
        if (!i || i===3) {
          t.depth=gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D,t.depth);
          gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,w,h);
          for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,p,gl.NEAREST);
          for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
          gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,t.depth,0);
        }
        this._targets.push(t);
      }
    }
    _drawBlasts(blasts,cam,ultra) {
      const gl=this.gl,scene=this._targets[0],layer=this._targets[3];
      // The water has already sampled its reflection. Reuse that target
      // for pre-multiplied fire and smoke at half or quarter resolution.
      gl.bindFramebuffer(gl.FRAMEBUFFER,layer.fbo);
      gl.viewport(0,0,layer.w,layer.h);
      gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.skyVao);
      gl.useProgram(this._blast.p);
      const u=this._blast.u,m=this.proj;
      gl.uniformMatrix4fv(u.uView,false,this.view);
      gl.uniform4f(u.uLens,1/m[0],1/m[5],m[10],m[14]);
      gl.uniform1i(u.uSteps,ultra?44:19);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,scene.tex);gl.uniform1i(u.uScene,0);
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,scene.depth);gl.uniform1i(u.uDepth,1);
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,null);
      if(!this._noise3D){
        const noise=new Uint8Array(32*32*32*4);
        let seed=81237;
        for(let i=0;i<noise.length;i++){
          seed=(Math.imul(seed,1664525)+1013904223)>>>0;
          noise[i]=seed>>>24;
        }
        this._noise3D=gl.createTexture();
        gl.bindTexture(gl.TEXTURE_3D,this._noise3D);
        gl.texImage3D(gl.TEXTURE_3D,0,gl.RGBA8,32,32,32,0,gl.RGBA,gl.UNSIGNED_BYTE,noise);
        gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      }else gl.bindTexture(gl.TEXTURE_3D,this._noise3D);
      gl.uniform1i(u.uNoise,2);
      for(const b of blasts){
        const fade=Math.min(1,Math.max(0,(V3.len(V3.sub(cam.pos,b.center))/b.r-.59)*1.8));
        if(fade<.01)continue;
        gl.uniform4f(u.uCenter,...b.center,b.r);
        gl.uniform1f(u.uFade,fade);gl.uniform1f(u.uSeed,b.seed);
        gl.uniform1f(u.uAge,b.age);
        gl.uniform3fv(u.uHeat,b.hot);gl.uniform3fv(u.uSmoke,b.soot);
        gl.drawArrays(gl.TRIANGLES,0,3);
        this.stats.draws++;this.stats.tris++;
      }
      gl.bindTexture(gl.TEXTURE_3D,null);
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,null);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,layer.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER,scene.fbo);
      gl.viewport(0,0,scene.w,scene.h);
      gl.useProgram(this._over.p);gl.uniform1i(this._over.u.uLayer,0);
      gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES,0,3);this.stats.draws++;this.stats.tris++;
      gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);
      gl.clearColor(0,0,0,1);
    }
    _composite(grade,portraitDepth,amount,light,sun,eye,tint,time,look) {
      const gl=this.gl, [scene,a,b]=this._targets;
      gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.skyVao);
      gl.viewport(0,0,a.w,a.h);
      gl.useProgram(this._glow.p);
      const u=this._glow.u;
      gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u.uImage,0);
      for (const [src,dest,x,y] of [[scene,a,1,0],[a,b,0,1]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER,dest.fbo);
        gl.bindTexture(gl.TEXTURE_2D,src.tex);
        gl.uniform2f(u.uStep,x/a.w,y/a.h); gl.uniform1f(u.uExtract,x);
        gl.drawArrays(gl.TRIANGLES,0,3);
      }
      if(amount){
        const p=this._scatter, loc=p.u, m=this.proj;
        gl.bindFramebuffer(gl.FRAMEBUFFER,a.fbo);
        gl.useProgram(p.p);
        gl.bindTexture(gl.TEXTURE_2D,scene.depth);
        gl.uniform1i(loc.uDepth,0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D,this.shadowTex);
        gl.uniform1i(loc.uShadow,1);
        gl.uniformMatrix4fv(loc.uView,false,this.view);
        gl.uniformMatrix4fv(loc.uLight,false,light);
        gl.uniform4f(loc.uLens,1/m[0],1/m[5],m[10],m[14]);
        gl.uniform1f(loc.uTime,time);
        gl.uniform3fv(loc.uSun,sun); gl.uniform3fv(loc.uEye,eye);
        gl.uniform1i(loc.uTaps,this.cinematic?36:this._ultraTargets?24:16);
        gl.drawArrays(gl.TRIANGLES,0,3);
        gl.activeTexture(gl.TEXTURE0);
        this.stats.draws++; this.stats.tris++;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null); gl.viewport(0,0,scene.w,scene.h);
      gl.useProgram(this._finish.p);
      gl.bindTexture(gl.TEXTURE_2D,scene.tex); gl.uniform1i(this._finish.u.uImage,0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,b.tex); gl.uniform1i(this._finish.u.uGlow,1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D,scene.depth);
      gl.uniform1i(this._finish.u.uDepth,2);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D,amount?a.tex:null);
      gl.uniform1i(this._finish.u.uScatter,amount?3:0);
      gl.uniform4f(this._finish.u.uAir,tint[0],tint[1],tint[2],amount);
      gl.activeTexture(gl.TEXTURE2);
      const inset=this.lastCutIn;
      if(inset){
        const {x,y,w,h,border}=inset, b=2*border;
        gl.uniform4f(this._finish.u.uInset,x-b,y-b,x+w+b,y+h+b);
      }else gl.uniform4f(this._finish.u.uInset,0,0,0,0);
      gl.uniform1i(this._finish.u.uGrade,grade||0);
      gl.uniform1f(this._finish.u.uPortraitDepth,portraitDepth||0);
      gl.uniform1i(this._finish.u.uPhotoLook,look||0);
      gl.uniform1i(this._finish.u.uUltra,this._ultraTargets?1:0);
      const m=this.proj;
      gl.uniform4f(this._finish.u.uLens,1/m[0],1/m[5],m[10],m[14]);
      gl.drawArrays(gl.TRIANGLES,0,3);
      this.stats.draws+=3; this.stats.tris+=3;
      gl.bindTexture(gl.TEXTURE_2D,null); gl.activeTexture(gl.TEXTURE0); gl.enable(gl.DEPTH_TEST);
    }
    // A long run of missed frames can reduce just the 3D buffer. Never
    // resize the HUD, adjust game time, or react to a single explosion.
    paceLow(now){
      if(this.quality!=='low'||this.software||!Number.isFinite(now)||global.document?.hidden||
         this.frameLimit>0&&this.frameLimit<60){
        this.pacing=null;return;
      }
      const c=this.pacing;
      if(!c||now<=c.last||now-c.last>128){
        this.pacing={last:now,start:now,count:0,quick:0,slow:0};
        return;
      }
      c.last=now;c.count++;
      const span=now-c.start;
      if(span<1700)return;
      const frame=span/c.count;
      c.slow=frame>19.65?c.slow+1:0;c.quick=frame<17.45?c.quick+1:0;
      if(c.slow>=2 && this.scaleStep<2){
        // VSync hides the headroom at 60 fps. Wait four times as long after
        // a failed attempt instead of cycling between two resolutions.
        if(this.raisedAt!=null){
          this.raiseAfter=now-this.raisedAt<30000?Math.min(96,(this.raiseAfter||6)*4):6;
          this.raisedAt=null;
        }
        this.scaleStep++;c.slow=0;
      }else if(c.quick>=(this.raiseAfter||6) && this.scaleStep>0){
        this.scaleStep--;c.quick=0;this.raisedAt=now;
      }
      c.start=now;c.count=0;
    }
    // Submitted scenes only. Do not equate callback frequency with scene rate.
    recordFrame(t){
      const m=this._meter||(this._meter={samples:new Float32Array(360),last:null,frames:0,used:0,next:0});
      if(m.last!==null && t>m.last){
        m.samples[m.next]=t-m.last;
        m.next=(m.next+1)%m.samples.length;
        m.used=Math.min(m.used+1,m.samples.length);
      }
      m.last=t;m.frames++;
    }
    frameStats(){
      const m=this._meter,n=m?.used||0;
      const spans=n?m.samples.slice(0,n).sort():[];
      const elapsed=spans.reduce((a,b)=>a+b,0);
      return {frames:m?.frames||0,samples:n,fps:elapsed?Math.round(n*10000/elapsed)/10:0,
        p95ms:n?Math.round(spans[Math.ceil(n*.95)-1]*10)/10:0,
        maxMs:n?Math.round(spans[n-1]):0,width:this.canvas.width,height:this.canvas.height,
        quality:this.cinematic?'cinematic':this.quality};
    }

    // Development benchmarking only. Off by default and never used by the game.
    // Enabling again starts a new window. Returns whether timing is available.
    setGpuTiming(enabled){
      if(!enabled){this._gpuTimer?.dispose();this._gpuTimer=null;return false;}
      if(this._gpuTimer)this._gpuTimer.reset();
      else this._gpuTimer=new GpuTimer(this.gl,this.canvas);
      return this._gpuTimer.ready();
    }
    // Allocates and sorts a copy of the window. Call it occasionally, not per frame.
    // Scales are linear and relative to nativeRatio, including its DPI cap.
    gpuTimingStats(){
      const timer=this._gpuTimer,available=!!timer&&timer.ready();
      if(available)timer.poll();
      const n=timer?.used||0,round=v=>Math.round(v*1000)/1000;
      const ms=n?timer.ms.slice(0,n).sort():[],scales=n?timer.scale.slice(0,n).sort():[];
      const mean=a=>n?round(a.reduce((x,y)=>x+y,0)/n):0;
      const at=q=>n?round(ms[Math.ceil(n*q)-1]):0;
      return {enabled:!!timer,available,samples:n,
        avgMs:mean(ms),medianMs:at(.5),p95ms:at(.95),maxMs:at(1),
        renderScale:round(this.pixelRatio/this.nativeRatio),avgScale:mean(scales),
        minScale:n?round(scales[0]):0,maxScale:n?round(scales[n-1]):0,
        scaleStep:this.scaleStep||0,width:this.canvas.width,height:this.canvas.height,
        quality:this.cinematic?'cinematic':this.quality,
        pending:timer?.pending||0,skipped:timer?.skipped||0,
        conflicts:timer?.conflicts||0,disjoint:timer?.disjoint||0};
    }

    static syncFrameRate(clock,now,cap){return syncFrameRate(clock,now,cap);}
    frameDue(now) {
      // Advance the deadline, not the last wake-up. A 144 Hz display needs
      // alternating intervals for 60 fps. Drop debt after a stall or tab switch.
      const cap=this.software?30:this.frameLimit||(this.quality==='low'?60:this.quality==='medium'?90:120);
      const fps=this.syncClock&&!this.software?syncFrameRate(this.syncClock,now,cap):cap;
      const step=1000/fps;
      if(this.nextFrame && now+.6<this.nextFrame)return false;
      if(!this.nextFrame || now-this.nextFrame>=step)this.nextFrame=now;
      this.nextFrame+=step;
      return true;
    }
    render(roots, cam, env, opts) {
      const timer=this._gpuTimer;
      if(!timer)return this._renderFrame(roots,cam,env,opts);
      // Close the query even if a draw throws, and void that partial sample.
      try{return this._renderFrame(roots,cam,env,opts);}
      finally{timer.end(this.drewFrame);}
    }
    _renderFrame(roots, cam, env, opts) {
      opts = opts || {};
      const gl = this.gl;
      // Only throttle scene draws. Input, simulation and LAN keep ticking.
      this.drewFrame=false;
      if(this.quality&&!this.frameDue(opts.frameTime??performance.now()))return;
      if(!this.main || this._links.length)this.programsReady(!!opts.post,true);
      const ultra=!!opts.island?.ultra||!!opts.portrait;
      if(this.quality){
        const {clientWidth:w,clientHeight:h}=this.canvas;
        // Bound scene and mirror allocations independently of desktop DPI.
        // Leave the separate text/controls canvas at its native pixel density.
        const nativePixels=w*h*this.nativeRatio*this.nativeRatio;
        const ultraPixels=this.cinematic&&!this.recovering?8294400:this.uhd && !this.recovering?Math.min(8294400,Math.max(5308416,nativePixels)):5308416;
        if(opts.island&&!ultra)this.paceLow(opts.frameTime);
        const lowCap=[2073600,1587600,1166400][this.scaleStep||0];
        const maxPixels=this.software?172800:ultra?ultraPixels:this.quality==='low'?lowCap:this.quality==='medium'?2073600:3686400;
        this.pixelRatio=Math.min(this.nativeRatio*(ultra?(this.cinematic?2:1.55):1),Math.sqrt(maxPixels/Math.max(1,w*h)),6144/Math.max(1,w,h));
      }
      this.resize();
      const W = this.canvas.width, H = this.canvas.height, aspect = W / Math.max(H, 1);
      const island=opts.island, shadows=(this.shadows || opts.forceShadows) && opts.shadows!==false;
      if (opts.post && (!W || !H)) return;
      this._gpuTimer?.begin(this.pixelRatio/this.nativeRatio);
      this.view = M4.lookAt(cam.pos, cam.target, cam.up || [0, 1, 0]);
      this.proj = M4.perspective(cam.fov || 0.8, aspect, cam.near || 5, cam.far || 8000);
      this.vp = M4.mul(this.proj, this.view);
      const list = this._collect(roots);
      for (const it of list) if (it.n.mesh.dirty || it.n.mesh.ownerGL!==this.generation) this._upload(it.n.mesh);
      this.stats.draws = 0; this.stats.tris = 0;
      const climate=env.climate || [0,0,0,0];
      const sunDir = V3.norm(env.sunDir || [0.4, 0.8, 0.45]);
      // ---- shadow pass
      let shadowVP = M4.ident();
      if (shadows) {
        const c = env.shadowCenter || cam.target, R = env.shadowRadius || 1200;
        const eye = V3.add(c, V3.scale(sunDir, R * 2));
        const lv = M4.lookAt(eye, c, Math.abs(sunDir[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0]);
        shadowVP = M4.mul(M4.ortho(-R, R, -R, R, 1, R * 4), lv);
        // Quantize translation to the shadow texel grid so small camera
        // motion doesn't make the contact edge shimmer on the terrain.
        if (island) {
          const snap=this.shadowSize*.5;
          for(const i of [12,13])shadowVP[i]=Math.round(shadowVP[i]*snap)/snap;
        }
        const lightPlanes=island && planes(shadowVP);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
        gl.viewport(0, 0, this.shadowSize, this.shadowSize);
        gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 4);
        gl.useProgram(this.depth.p); gl.uniformMatrix4fv(this.depth.u.uVP, false, shadowVP);
        for (const it of batches(list,lightPlanes,true)) {
          gl.uniformMatrix4fv(this.depth.u.uModel, false, it.m);
          this._submit(it,this.depth.u,true);
          this.stats.draws++; this.stats.tris+=it.n.mesh.count/3*(it.instances?.length||1);
        }
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      const reflect=opts.post && island && !island.lightweight;
      if (opts.post) {
        this._preparePost(W,H,ultra);
        gl.bindFramebuffer(gl.FRAMEBUFFER,this._targets[reflect?3:0].fbo);
      }
      const mirror=reflect && this._targets[3];
      gl.viewport(0, 0, reflect?mirror.w:W, reflect?mirror.h:H);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      // ---- sky
      gl.disable(gl.DEPTH_TEST); gl.useProgram(this.sky.p);
      const painting=opts.plate||island?.skyStyle;
      const hasSky=(opts.plate||island&&!this.software&&!this.recovering)&&this.bindPainting(painting,3);
      gl.uniform1i(this.sky.u.uArtSky,3);
      gl.uniform1f(this.sky.u.uArt,hasSky?opts.plate?3:(painting==='cobalt'?2:1):0);
      gl.uniform1f(this.sky.u.uIsland,island?.lightweight?2:island?1:0);
      gl.uniform1i(this.sky.u.uDome,island?.setting===8?8:ultra&&island?(island.setting||1):0);
      if (island||opts.plate) {
        gl.uniform3fv(this.sky.u.uLight,sunDir);
        gl.uniform4fv(this.sky.u.uClimate,climate);
        gl.uniform1f(this.sky.u.uClock,opts.time||0);
      }
      gl.uniform3fv(this.sky.u.uTop, env.skyTop || [0.35, 0.6, 0.95]); gl.uniform3fv(this.sky.u.uBot, env.skyBottom || [0.85, 0.92, 1]);
      gl.uniform3fv(this.sky.u.uSunCol, env.skySunColor || [1, 0.95, 0.8]);
      const sp = M4.point(this.vp, V3.add(cam.pos, V3.scale(sunDir, 1000)));
      const sunVisible = V3.dot(V3.norm(V3.sub(cam.target, cam.pos)), sunDir) > 0;
      gl.uniform2f(this.sky.u.uSunScr, sunVisible ? sp[0] * 0.5 + 0.5 : -5, sunVisible ? sp[1] * 0.5 + 0.5 : -5);
      gl.uniform1f(this.sky.u.uAspect, aspect);
      const sky=(vp,eye)=>{
        gl.disable(gl.DEPTH_TEST); gl.useProgram(this.sky.p);
        if(island){
          gl.uniformMatrix4fv(this.sky.u.uInv,false,M4.invert(vp));
          gl.uniform3fv(this.sky.u.uEye,eye);
        }
        gl.bindVertexArray(this.skyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.stats.draws++; this.stats.tris++;
        gl.enable(gl.DEPTH_TEST);
      };
      if(!reflect)sky(this.vp,cam.pos);
      // ---- main
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
      const P = this.main, u = P.u; gl.useProgram(P.p);
      gl.uniformMatrix4fv(u.uVP, false, this.vp); gl.uniformMatrix4fv(u.uShadowVP, false, shadowVP);
      gl.uniform3fv(u.uSunDir, sunDir); gl.uniform3fv(u.uSunCol, env.sunColor || [1, 0.95, 0.85]);
      gl.uniform3fv(u.uAmbTop, env.ambientTop || [0.45, 0.5, 0.6]); gl.uniform3fv(u.uAmbBot, env.ambientBottom || [0.25, 0.22, 0.2]);
      gl.uniform3fv(u.uFogCol, env.fogColor || env.skyBottom || [0.8, 0.88, 1]);
      gl.uniform1f(u.uFogNear, env.fogNear || 1500); gl.uniform1f(u.uFogFar, env.fogFar || 6000);
      gl.uniform4fv(u.uFollow,env.followWindow||[0,0,0,0]);
      gl.uniform4fv(u.uWake,env.wake||[0,0,0,0]);
      gl.uniform3fv(u.uPubLight,env.pubLight||[0,0,0]);
      gl.uniform3fv(u.uPubSign,env.pubSign||[0,0,0]);
      gl.uniform3fv(u.uPubTint,env.pubTint||[0,0,0]);
      gl.uniform3fv(u.uCamPos, cam.pos); gl.uniform1f(u.uTime, opts.time || 0);
      gl.uniform1f(u.uShadowOn, shadows ? 1 : 0);
      gl.uniform1f(u.uIsland,island?1:0); gl.uniform1i(u.uShore,1);
      gl.uniform1i(u.uLightweight,island?.lightweight?1:0);
      gl.uniform1i(u.uUltra,ultra?1:0);
      if(opts.plate)gl.uniform3fv(u.uSky,env.skyTop);
      gl.uniform1i(u.uSetting,island?.setting||0);
      if(island?.setting===3 && island.facades){
        gl.uniform4fv(u['uFacades[0]'],island.facades);
        gl.uniform1fv(u['uCornices[0]'],island.cornices);
      }
      gl.uniform1i(u.uPigment,4);
      const artwork=!this.software&&!this.recovering;
      gl.uniform1i(u.uDetail,7);
      gl.uniform1i(u.uCinema,this.cinematic&&!this.recovering?1:0);
      gl.uniform1i(u.uRelief,artwork&&(this.quality==='ultra'||this.quality==='high')&&this.bindPainting('atlas',7)?1:0);
      gl.uniform1i(u.uWeave,5);gl.uniform1i(u.uProbe,6);
      gl.uniform1i(u.uFabric,artwork&&this.bindPainting('atlas',5)?1:0);
      gl.uniform1i(u.uLitSet,artwork&&this.bindPainting(island?.probe,6)?1:0);
      gl.uniform1i(u.uPainted,!this.software && !this.recovering && !opts.portrait && this.bindPainting(island?.pigment,4)?1:0);
      gl.uniform2f(u.uScreen,W,H); gl.uniform1i(u.uMirror,2);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D,null);
      if (island) {
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,island.shore);
        gl.uniform2fv(u.uShoreSize,island.size); gl.uniform3fv(u.uSky,env.skyTop);
        gl.uniform1f(u.uWater,island.water);
        gl.uniform2f(u.uFlood,island.floodPhase||0,island.floodStrength||0);
        gl.uniform4fv(u.uClimate,climate);
        gl.uniform4fv(u.uFlash,env.flash||[0,0,0,0]);
        gl.uniform3fv(u.uFlashColor,env.flashColor||[1,.53,.145]);
        gl.uniform4fv(u.uGoal,env.goal||[0,0,0,0]);
        gl.uniform3fv(u.uGoalColor,env.goalColor||[1,.74,.1]);
        const zones=env.zones;
        gl.uniform1i(u.uZoneCount,zones?.count||0);
        if(zones?.count){
          gl.uniform4fv(u['uZones[0]'],zones.areas);
          gl.uniform4fv(u['uZoneColors[0]'],zones.colors);
        }
        gl.uniform4fv(u.uHeading,island.heading||[0,0,0,0]);
        if(island.heading?.[3])gl.uniform4fv(u.uHeadingAxis,island.headingAxis);
        gl.uniform1i(u.uContacts,island.count);
        gl.uniform1i(u.uTheme,island.theme||0);
        gl.uniform1i(u.uRippleCount,island.rippleCount||0);
        if(island.rippleCount)gl.uniform4fv(u['uRipples[0]'],island.ripples);
        gl.uniform1i(u.uBurnCount,island.burnCount||0);
        if(island.burnCount){
          gl.uniform4fv(u['uBurns[0]'],island.burns);
          gl.uniform1fv(u['uCoal[0]'],island.burnAge);
        }
        if (island.count) gl.uniform3fv(u['uContact[0]'],island.contact);
      }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex); gl.uniform1i(u.uShadow, 0);
      const transparent = [];
      const cameraPlanes=island && planes(this.vp);
      const draw = (it) => {
        const n = it.n;
        gl.uniform1i(u.uCat,n.userData.hero?1:0);
        gl.uniform1i(u.uSpray,n.userData.spray?1:0);
        gl.uniform1i(u.uStrata,n.userData.strata?1:0);
        gl.uniform1i(u.uEffect,n.userData.flame?1:n.userData.aura?2:n.userData.vessel||0);
        gl.uniform1i(u.uDistant,n.userData.backdrop?1:0);
        const gear=this.quality==='low'?0:n.userData.weaponFinish||0;
        gl.uniform1i(u.uGear,gear);
        gl.uniform1i(u.uEnamel,(ultra&&n.userData.enamel)||gear===1?1:0);
        gl.uniform1f(u.uGround,island && n.userData.terrain?1:n.userData.ferry?-1:0);
        gl.uniformMatrix4fv(u.uModel, false, it.m); gl.uniformMatrix3fv(u.uNrmM, false, M4.normal3(it.m));
        gl.uniform3fv(u.uTint, !it.instances && n.tint || [1, 1, 1]); gl.uniform1f(u.uEmissive, it.instances?0:n.emissive || 0);
        gl.uniform1f(u.uAlpha, it.instances?1:n.alpha); gl.uniform1f(u.uUnlit, n.unlit ? 1 : 0); gl.uniform1f(u.uWave, n.userData.wave || 0);
        this._submit(it,u,false);
        this.stats.draws++; this.stats.tris += n.mesh.count / 3 * (it.instances?.length||1);
      };
      if(reflect){
        // Reflect the world about the live water plane, keeping screen X/Y
        // aligned for a direct lookup. Clip submerged fragments in FS_MAIN.
        const flip=M4.ident(), eye=cam.pos.slice();
        flip[5]=-1; flip[13]=2*island.water; eye[1]=flip[13]-eye[1];
        const vp=M4.mul(this.vp,flip), frustum=planes(vp);
        sky(vp,eye);
        gl.useProgram(P.p); gl.uniform1i(u.uReflecting,1);
        gl.uniformMatrix4fv(u.uVP,false,vp); gl.uniform3fv(u.uCamPos,eye);
        gl.uniform1i(u.uLightweight,1); gl.uniform1f(u.uShadowOn,0);
        for(const it of list){
          const data=it.n.userData;
          if((data.terrain || data.backdrop || (ultra && data.hero)) && !culled(it.n,frustum))draw(it);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,this._targets[0].fbo);
        gl.viewport(0,0,W,H); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        sky(this.vp,cam.pos);
        gl.useProgram(P.p); gl.uniform1i(u.uReflecting,0);
        gl.uniformMatrix4fv(u.uVP,false,this.vp); gl.uniform3fv(u.uCamPos,cam.pos);
        gl.uniform1i(u.uLightweight,0); gl.uniform1f(u.uShadowOn,shadows?1:0);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D,mirror.tex); gl.activeTexture(gl.TEXTURE0);
      }
      // Opaque foreground gets the first chance to fill depth. The horizon
      // can then use early depth rejection. Alpha still follows painter order.
      const opaque=batches(list,cameraPlanes,false);
      for(const it of opaque){
        if(it.n.alpha<1)transparent.push(it);
        else if(!it.n.userData.backdrop)draw(it);
      }
      for(const it of opaque)if(it.n.userData.backdrop&&it.n.alpha>=1)draw(it);
      const drawTransparent=items=>{
        if(!items.length)return;
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        for (const it of items) {
          if(island && it.n.userData.wave)gl.depthMask(true);
          // Keep the remaining visibility of the opaque surface in the
          // scene alpha channel. The ink pass reads it alongside the depth.
          if(it.n.userData.spray)gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
          draw(it);
          if(it.n.userData.spray)gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
          if(island && it.n.userData.wave)gl.depthMask(false);
        }
        gl.depthMask(true); gl.disable(gl.BLEND);
      };
      drawTransparent(transparent);
      if(reflect && env.blasts?.length)this._drawBlasts(env.blasts,cam,ultra);
      // Rain and snow share the scene's depth without allocating buffers.
      if (island && env.precipitation>0) {
        const {p,u}=this.weather;
        gl.useProgram(p);
        gl.uniformMatrix4fv(u.uV,false,this.view);
        gl.uniformMatrix4fv(u.uP,false,this.proj);
        gl.uniform3fv(u.uEye,cam.pos);
        gl.uniform1f(u.uTime,opts.time||0);
        gl.uniform1f(u.uVisibility,env.precipitation);
        gl.uniform4fv(u.uClimate,env.climate);
        gl.uniform2fv(u.uWind,env.wind);
        gl.enable(gl.BLEND); gl.depthMask(false);
        gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(this.skyVao);
        const count=island.lightweight?820:this.cinematic?3280:2050;
        gl.drawArraysInstanced(gl.TRIANGLES,0,6,count);
        this.stats.draws++; this.stats.tris+=2*count;
        gl.depthMask(true); gl.disable(gl.BLEND);
      }
      // ---- particles
      const parts = opts.particles;
      const particles=(view,projection)=>{
        if(!parts?.length)return;
        gl.useProgram(this.part.p);
        gl.uniformMatrix4fv(this.part.u.uV, false, view); gl.uniformMatrix4fv(this.part.u.uP, false, projection);
        gl.enable(gl.BLEND); gl.depthMask(false); gl.bindVertexArray(this.partVao);
        for (const additive of [false, true]) {
          let k = 0; const D = this.partData;
          for (const p of parts) {
            if (!!p.add !== additive || k >= 4096) continue;
            const o = k * 8; D[o] = p.x; D[o + 1] = p.y; D[o + 2] = p.z || 0; D[o + 3] = p.size;
            D[o + 4] = p.r; D[o + 5] = p.g; D[o + 6] = p.b; D[o + 7] = p.a; k++;
          }
          if (!k) continue;
          gl.blendFunc(gl.SRC_ALPHA, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
          gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf); gl.bufferData(gl.ARRAY_BUFFER, D.subarray(0, k * 8), gl.DYNAMIC_DRAW);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, k);
          this.stats.draws++; this.stats.tris+=2*k;
        }
        gl.depthMask(true); gl.disable(gl.BLEND);
      };
      particles(this.view,this.proj);
      // Only for a significant blast that the main camera could not show.
      // Reuse the current frame's geometry in a small scissored viewport.
      // No new framebuffer, render loop, shadows, reflections or simulation.
      this.lastCutIn=null;
      if(opts.cutIn && island && W>=300 && H>=180){
        const shot=opts.cutIn, lens=M4.lookAt(shot.pos,shot.target,[0,1,0]);
        const ratio=W/Math.max(1,this.canvas.clientWidth);
        const w=Math.round(Math.min(W*.28,H*.42,Math.max(160*ratio,W*.211)));
        const h=Math.round(w*.61), x=Math.round(W*.017), y=H-h-Math.round(H*.171);
        // Keep decorative geometry directly in front of this secondary
        // lens from concealing the crater. The main view is never clipped.
        const near=Math.max(1.3,V3.len(V3.sub(shot.target,shot.pos))*.48);
        const projection=M4.perspective(shot.fov,w/h,near,1750);
        const vp=M4.mul(projection,lens);
        const border=Math.max(1,Math.round(2*ratio));
        gl.enable(gl.SCISSOR_TEST);
        try{
          gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.disable(gl.BLEND);
          const rim=(padding,r,g,b)=>{
            gl.scissor(x-padding,y-padding,w+2*padding,h+2*padding);
            gl.clearColor(r,g,b,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
          };
          rim(2*border,.05,.058,.105);
          rim(border,1,.77,.32);
          gl.viewport(x,y,w,h);gl.scissor(x,y,w,h);
          sky(vp,shot.pos);
          // The smoke composite used a colour texture on unit 0. Even with
          // shadows off, a sampler2DShadow must see a comparison texture.
          // The reflection target doubles as a smoke buffer. This pass
          // uses the lightweight water shader and the original shore map.
          gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,null);
          gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,island.shore);
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.shadowTex);
          gl.useProgram(P.p);gl.uniformMatrix4fv(u.uVP,false,vp);
          gl.uniform3fv(u.uCamPos,shot.pos);
          gl.uniform4fv(u.uFollow,[0,0,0,0]);
          gl.uniform1i(u.uLightweight,1);gl.uniform1i(u.uUltra,0);
          gl.uniform1f(u.uShadowOn,0);
          const visible=batches(list,planes(vp),false);
          transparent.length=0;
          for(const it of visible){
            if(it.n.userData.backdrop)continue;
            if(it.n.alpha<1)transparent.push(it);else draw(it);
          }
          drawTransparent(transparent);
          particles(lens,projection);
          this.lastCutIn={vp,x,y,w,h,border};
        }finally{
          gl.depthMask(true);gl.disable(gl.BLEND);
          gl.disable(gl.SCISSOR_TEST);gl.viewport(0,0,W,H);
          gl.clearColor(0,0,0,1);
        }
      }
      if(opts.post){
        const shafts=shadows && this.sunbeams!==false && !this.recovering && !this.software &&
          island && island.setting!==10 && !island.lightweight && !island.medium && !opts.portrait &&
          (ultra||this.quality==='high') && sunDir[1]>.08;
        const amount=shafts?(island.shaftStrength??1)*(1-.68*climate[3])*(1+.19*Math.abs(climate[2])):0;
        this._composite(island?.grade?10+island.grade:island?.theme,island?.portraitDepth,
          amount,shadowVP,sunDir,cam.pos,env.sunColor||[1,.95,.85],opts.time||0,opts.photoLook);
      }
      gl.bindVertexArray(null);
      this.drewFrame=true;
      this.recordFrame(opts.frameTime??performance.now());
    }
    // world -> CSS pixel coordinates of the canvas; returns [x, y, depth] (depth > 1 = behind)
    project(p) {
      const q = M4.point(this.vp, p);
      return [(q[0] * 0.5 + 0.5) * this.canvas.clientWidth, (1 - (q[1] * 0.5 + 0.5)) * this.canvas.clientHeight, q[2]];
    }
    // CSS pixel -> point on the plane z = planeZ
    screenToPlane(sx, sy, planeZ) {
      planeZ = planeZ || 0;
      const inv = M4.invert(this.vp);
      const nx = sx / this.canvas.clientWidth * 2 - 1, ny = 1 - sy / this.canvas.clientHeight * 2;
      const a = M4.point(inv, [nx, ny, -1]), b = M4.point(inv, [nx, ny, 1]);
      const t = (planeZ - a[2]) / ((b[2] - a[2]) || 1e-9);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, planeZ];
    }
  }

  global.CT3D = { V3, M4, Mesh, MeshBuilder, Node, Renderer, triangulate, bindParts, packSkin };
})(typeof window !== 'undefined' ? window : globalThis);

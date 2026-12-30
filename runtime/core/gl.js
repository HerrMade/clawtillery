/* Clawtillery - CPU geometry and camera math for Unreal.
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
    constructor(data) { this.data = data || new Float32Array(0); this.count = this.data.length / 9; this.dirty = true; }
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

  class Renderer {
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
    project(p) {
      const q = M4.point(this.vp, p);
      return [(q[0] * 0.5 + 0.5) * this.canvas.clientWidth, (1 - (q[1] * 0.5 + 0.5)) * this.canvas.clientHeight, q[2]];
    }
  }

  global.CT3D = { V3, M4, Mesh, MeshBuilder, Node, Renderer, triangulate, bindParts, packSkin };
})(typeof window !== 'undefined' ? window : globalThis);

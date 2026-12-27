/* Clawtillery — destructible 3D voxel terrain (density volume).
 * World box: x in [0,W], y in [0,H], z in [0,D]; y is up. Density >= ISO (128) is solid.
 * Meshing is done by CT.TerrainMesher (game/mesher.js); this file is data + physics queries only. */
'use strict';
(function (global) {
  const CT = global.CT;
  const ISO = 128;
  const SLOPE = 16; // density units per world unit across the surface

  // sample directions for sphere tests (unit-ish)
  const DIRS = [];
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) { const v = [0, 0, 0]; v[a] = s; DIRS.push(v); }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) DIRS.push([x * 0.577, y * 0.577, z * 0.577]);
  for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { DIRS.push([x * 0.707, y * 0.707, 0]); DIRS.push([x * 0.707, 0, y * 0.707]); DIRS.push([0, x * 0.707, y * 0.707]); }

  class Terrain {
    constructor(W, H, D, cell) {
      this.W = W; this.H = H; this.D = D; this.C = cell || 8;
      this.nx = Math.ceil(W / this.C) + 1; this.ny = Math.ceil(H / this.C) + 1; this.nz = Math.ceil(D / this.C) + 1;
      this.d = new Uint8Array(this.nx * this.ny * this.nz);
      // Only new solid samples belong to a player-built board. Do not
      // recolour the island below it or allocate a second density grid.
      this.carton = new Map();
      this.K = 16; // cells per chunk edge
      this.cx = Math.ceil((this.nx - 1) / this.K); this.cy = Math.ceil((this.ny - 1) / this.K); this.cz = Math.ceil((this.nz - 1) / this.K);
      this.dirty = new Set();
      this.version = 0;
      this.ISO = ISO;
    }
    idx(i, j, k) { return (k * this.ny + j) * this.nx + i; }
    chunkId(a, b, c) { return (c * this.cy + b) * this.cx + a; }
    // chunk id -> sample index range (inclusive) {i0,j0,k0,i1,j1,k1}
    chunkBounds(id) {
      const a = id % this.cx, b = Math.floor(id / this.cx) % this.cy, c = Math.floor(id / (this.cx * this.cy)), K = this.K;
      return { i0: a * K, j0: b * K, k0: c * K, i1: Math.min(a * K + K, this.nx - 1), j1: Math.min(b * K + K, this.ny - 1), k1: Math.min(c * K + K, this.nz - 1) };
    }
    allChunks() { const n = this.cx * this.cy * this.cz, out = []; for (let i = 0; i < n; i++) out.push(i); return out; }
    // fn(x,y,z) -> signed distance-ish (positive = solid), world units. Optional fn.column(x,z) speeds up
    generate(fn) {
      this.carton.clear();
      const C = this.C, nx = this.nx, ny = this.ny, nz = this.nz, d = this.d;
      for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
        const x = i * C, z = k * C;
        const col = fn.column ? fn.column(x, z) : null;
        for (let j = 0; j < ny; j++) {
          let v;
          if (i === 0 || k === 0 || i === nx - 1 || k === nz - 1 || j === ny - 1) v = 0;
          else v = CT.clamp(Math.round(ISO + fn(x, j * C, z, col) * SLOPE), 0, 255);
          d[(k * ny + j) * nx + i] = v;
        }
      }
      for (const id of this.allChunks()) this.dirty.add(id);
      this.version++;
    }
    s(i, j, k) {
      if (i < 0 || k < 0 || i >= this.nx || k >= this.nz || j >= this.ny) return 0;
      if (j < 0) return 0;
      return this.d[(k * this.ny + j) * this.nx + i];
    }
    density(x, y, z) {
      const C = this.C, fx = x / C, fy = y / C, fz = z / C;
      const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), tx = fx - i, ty = fy - j, tz = fz - k;
      if (i < 0 || j < 0 || k < 0 || i >= this.nx - 1 || j >= this.ny - 1 || k >= this.nz - 1) return 0;
      const nx = this.nx, nxy = nx * this.ny, d = this.d, b = (k * this.ny + j) * nx + i;
      const c000 = d[b], c100 = d[b + 1], c010 = d[b + nx], c110 = d[b + nx + 1];
      const c001 = d[b + nxy], c101 = d[b + nxy + 1], c011 = d[b + nxy + nx], c111 = d[b + nxy + nx + 1];
      const x00 = c000 + (c100 - c000) * tx, x10 = c010 + (c110 - c010) * tx, x01 = c001 + (c101 - c001) * tx, x11 = c011 + (c111 - c011) * tx;
      const y0 = x00 + (x10 - x00) * ty, y1 = x01 + (x11 - x01) * ty;
      return y0 + (y1 - y0) * tz;
    }
    solid(x, y, z) { return this.density(x, y, z) >= ISO; }
    normal(x, y, z) { // outward (toward empty)
      const e = 4;
      const gx = this.density(x - e, y, z) - this.density(x + e, y, z);
      const gy = this.density(x, y - e, z) - this.density(x, y + e, z);
      const gz = this.density(x, y, z - e) - this.density(x, y, z + e);
      const l = Math.hypot(gx, gy, gz);
      return l < 1e-6 ? [0, 1, 0] : [gx / l, gy / l, gz / l];
    }
    sphereHit(x, y, z, r) {
      if (this.solid(x, y, z)) return true;
      for (const v of DIRS) if (this.solid(x + v[0] * r, y + v[1] * r, z + v[2] * r)) return true;
      return false;
    }
    sphereNormal(x, y, z, r) {
      let nx = 0, ny = 0, nz = 0;
      for (const v of DIRS) if (this.solid(x + v[0] * r, y + v[1] * r, z + v[2] * r)) { nx -= v[0]; ny -= v[1]; nz -= v[2]; }
      const l = Math.hypot(nx, ny, nz);
      return l < 1e-6 ? this.normal(x, y, z) : [nx / l, ny / l, nz / l];
    }
    _markDirty(i0, j0, k0, i1, j1, k1) {
      const K = this.K, cl = (v, n) => CT.clamp(v, 0, n - 1);
      for (let c = cl(Math.floor((k0 - 1) / K), this.cz); c <= cl(Math.floor((k1 + 1) / K), this.cz); c++)
        for (let b = cl(Math.floor((j0 - 1) / K), this.cy); b <= cl(Math.floor((j1 + 1) / K), this.cy); b++)
          for (let a = cl(Math.floor((i0 - 1) / K), this.cx); a <= cl(Math.floor((i1 + 1) / K), this.cx); a++) this.dirty.add(this.chunkId(a, b, c));
      this.version++;
    }
    _range(x, y, z, rx, ry, rz) {
      const C = this.C;
      return [Math.max(1, Math.floor((x - rx) / C)), Math.max(0, Math.floor((y - ry) / C)), Math.max(1, Math.floor((z - rz) / C)),
        Math.min(this.nx - 2, Math.ceil((x + rx) / C)), Math.min(this.ny - 2, Math.ceil((y + ry) / C)), Math.min(this.nz - 2, Math.ceil((z + rz) / C))];
    }
    carve(x, y, z, r) {
      const C = this.C, m = r + C * 2, [i0, j0, k0, i1, j1, k1] = this._range(x, y, z, m, m, m);
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dd = Math.hypot(i * C - x, j * C - y, k * C - z), v = ISO + (dd - r) * SLOPE, q = (k * this.ny + j) * this.nx + i;
        if (v < this.d[q]) {
          this.d[q] = CT.clamp(Math.round(v), 0, 255);
          if (this.d[q] < ISO && this.carton.size) this.carton.delete(q);
        }
      }
      this._markDirty(i0, j0, k0, i1, j1, k1);
      this.observeEdit?.('carve',x,y,z,r);
    }
    // add a solid box (half sizes hx,hy,hz) rotated by yaw around Y then pitch around its local Z
    addBox(x, y, z, hx, hy, hz, yaw, pitch, cardboard=false) {
      const C = this.C, m = Math.hypot(hx, hy, hz) + C * 2, [i0, j0, k0, i1, j1, k1] = this._range(x, y, z, m, m, m);
      const cy = Math.cos(yaw || 0), sy = Math.sin(yaw || 0), cp = Math.cos(pitch || 0), sp = Math.sin(pitch || 0);
      const board=cardboard ? {x,y,z,cy,sy,cp,sp} : null;
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = i * C - x, py = j * C - y, pz = k * C - z;
        // into local frame: forward = (cos yaw, 0, sin yaw)
        let lx = px * cy + pz * sy, lz = -px * sy + pz * cy, ly = py;
        const tx = lx * cp + ly * sp; ly = -lx * sp + ly * cp; lx = tx;
        const qx = Math.abs(lx) - hx, qy = Math.abs(ly) - hy, qz = Math.abs(lz) - hz;
        const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
        const v = ISO - out * SLOPE, q = (k * this.ny + j) * this.nx + i;
        if (v > this.d[q]) {
          const density=CT.clamp(Math.round(v),0,255);
          if(board && this.d[q]<ISO && density>=ISO)this.carton.set(q,board);
          this.d[q]=density;
        }
      }
      this._markDirty(i0, j0, k0, i1, j1, k1);
      this.observeEdit?.('addBox',x,y,z,hx,hy,hz,yaw,pitch,cardboard);
    }
    // highest surface y at (x,z), or -1
    topAt(x, z) { for (let y = this.H - 4; y > 0; y -= 3) if (this.solid(x, y, z)) return y + 2; return -1; }
    // surface samples where empty meets solid going downward: [{x,y,z,nx,ny,nz}]
    surfacePoints(step) {
      step = step || 16; const out = [], C = this.C;
      for (let z = step; z < this.D - step; z += step) for (let x = step; x < this.W - step; x += step) {
        let prev = false;
        for (let y = this.H - C; y > 0; y -= C / 2) {
          const cur = this.solid(x, y, z);
          if (cur && !prev) {
            let lo = y, hi = y + C / 2; for (let t = 0; t < 5; t++) { const m = (lo + hi) / 2; if (this.solid(x, m, z)) lo = m; else hi = m; }
            const n = this.normal(x, lo, z); out.push({ x, y: lo, z, nx: n[0], ny: n[1], nz: n[2] });
          }
          prev = cur;
        }
      }
      return out;
    }
    // ray march; returns {x,y,z,dist} of first solid point or null
    rayCast(o, dir, maxDist) {
      const step = this.C * 0.4; let t = 0, inside = this.solid(o[0], o[1], o[2]);
      if (inside) return { x: o[0], y: o[1], z: o[2], dist: 0 };
      for (t = step; t < (maxDist || 5000); t += step) {
        const x = o[0] + dir[0] * t, y = o[1] + dir[1] * t, z = o[2] + dir[2] * t;
        if (y < -50 && dir[1] < 0) return null;
        if (this.solid(x, y, z)) {
          let lo = t - step, hi = t;
          for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (this.solid(o[0] + dir[0] * m, o[1] + dir[1] * m, o[2] + dir[2] * m)) hi = m; else lo = m; }
          return { x: o[0] + dir[0] * hi, y: o[1] + dir[1] * hi, z: o[2] + dir[2] * hi, dist: hi };
        }
      }
      return null;
    }
  }
  CT.Terrain = Terrain;
})(typeof window !== 'undefined' ? window : globalThis);

/* Smooth surface nets. A chunk owns the three lattice edges starting at
 * each of its samples (half-open bounds). A one-cell apron on the negative
 * sides gives both neighbours exactly the same vertices along a seam. */
'use strict';
(function ({ CT, CT3D }) {
  const edges = [];
  for (let i = 0; i < 8; ++i)
    for (const axis of [1, 2, 4]) if (!(i & axis)) edges.push(i, i | axis);

  // A wall about one cell thick can put its front and its back into the same cell. One shared vertex
  // would pinch both to the middle of the wall, so every sheet in such a cell gets a vertex of its own.
  const edgeOf = new Int8Array(64).fill(-1);
  for (let e = 0; e < edges.length; e += 2) edgeOf[edges[e] * 8 + edges[e + 1]] = edgeOf[edges[e + 1] * 8 + edges[e]] = e / 2;
  // The corners of the six faces, in order around each face.
  const faces = [];
  for (const [u, v, w] of [[1, 2, 4], [2, 4, 1], [4, 1, 2]])
    for (const base of [0, w]) faces.push([base, base | u, base | u | v, base | v]);

  // Links the crossed edges of a cell into sheets, returns how many there are and fills sheet[edge].
  const root = new Int8Array(12), sheet = new Int8Array(12);
  const find = e => { while (root[e] !== e) e = root[e]; return e; };
  function sheets(solid, joined) {
    for (let e = 0; e < 12; e++) root[e] = e;
    for (let f = 0; f < 6; f++) {
      const c = faces[f], ring = c.map((a, i) => edgeOf[a * 8 + c[(i + 1) & 3]]);
      const cut = ring.filter((e, i) => solid(c[i]) !== solid(c[(i + 1) & 3]));
      if (cut.length === 2) root[find(cut[0])] = find(cut[1]);
      // Two solid corners across. Both cells at this face see the same four samples and so agree.
      else if (cut.length === 4) {
        const around = joined(c) === solid(c[0]) ? 1 : 0;
        for (const i of [around, around + 2])
          root[find(ring[(i + 3) & 3])] = find(ring[i]);
      }
    }
    let count = 0;
    sheet.fill(-1);
    for (let e = 0; e < 12; e++) {
      if (solid(edges[2 * e]) === solid(edges[2 * e + 1])) continue;
      const r = find(e);
      if (sheet[r] < 0) sheet[r] = count++;
      if (r !== e) sheet[e] = sheet[r];
    }
    return count;
  }
  // Corner patterns that can hold more than one sheet. All others take the short way.
  const several = new Uint8Array(256);
  for (let mask = 0; mask < 256; mask++) {
    const solid = c => !!(mask >> c & 1);
    if (sheets(solid, () => true) > 1 || sheets(solid, () => false) > 1) several[mask] = 1;
  }

  // First density seen per terrain. A second view or a quality change on the
  // same island still recognises every crater that was cut in the meantime.
  const originals = new WeakMap();

  class TerrainMesher {
    // A joining mirror can receive edits before there is a first frame.
    static preserve(terrain){
      if(!originals.has(terrain))originals.set(terrain,terrain.d.slice());
    }
    constructor(terrain, theme, columnsPerTile=4) {
      // Group more columns per draw on Low. Collision cells and the dirty
      // chunk budget stay unchanged, even after a burst of terrain edits.
      this.tileSpan=columnsPerTile*terrain.K;
      this.terrain = terrain;
      this.theme = theme;
      const n = terrain.K + 1;
      // One vertex per cell, then the further ones of cells with several sheets (at most four each).
      // The last ones are scratch for the pieces of a face with several materials.
      this.points = new Float32Array(n ** 3 * 36 + 90);
      this.cuts = new Float32Array(n ** 3 * 4 + 10);
      this.scratch = n ** 3 * 36;
      this.forks = new Int32Array(n ** 3);
      this.forked = new Int32Array((n ** 3 + 1) * 12);
      this.extra = n ** 3 * 9;
      // Palette index per vertex, only for themes with crisp materials.
      this.tones = theme?.crisp ? new Uint8Array(n ** 3 * 4) : null;
      this.output = new Float32Array(terrain.K ** 3 * 3 * 54);
      this.samples = new Float32Array(8);
      this.offset = [9, 9 * n, 9 * n * n];
      // The terrain belongs to the simulation. Keep our own change history
      // so multiple views can consume the same dirty set without clearing it.
      this.previous = terrain.d.slice();
      let original = originals.get(terrain);
      if (!original || original.length !== terrain.d.length)
        originals.set(terrain, original = terrain.d.slice());
      this.original = original;
      this.previousCarton = new Map(terrain.carton);
      // Reuse the mesher's density history for a stable, read-only view of the current
      // batch. Normals and AO must sample the same cut as the vertex positions.
      this.surface = Object.assign(Object.create(Object.getPrototypeOf(terrain)),terrain,
        {d:this.previous,carton:this.previousCarton});
      this.words = new Uint32Array(terrain.d.buffer,terrain.d.byteOffset,terrain.d.length>>>2);
      this.oldWords = new Uint32Array(this.previous.buffer,0,this.words.length);
      this.version = terrain.version;
      this.pending = new Set(terrain.allChunks());
      this.total = this.pending.size;
      this.built = new Set();
      // Chunks of the current crater still to do, and the finished ones that wait for them.
      this.wave = new Set();
      this.staged = new Map();
      this.whole = false;
      this.nodes = new Map();
      this.tiles = new Map();
      this.empty = new Float32Array(0);
      this.tops = new Int16Array(terrain.nx*terrain.nz).fill(-1);
      this.root = new CT3D.Node('island');
    }

    invalidate() {
      const t = this.terrain;
      if (this.version === t.version) return;
      this.version = t.version;
      const {d, nx, ny, K, cx, cy, cz} = t, before = this.previous;
      const changed=new Map();
      // dirty can still contain the entire initial build. Scan contiguous
      // words, decoding coordinates only where density actually changed.
      const check=(q,materialOnly=false)=>{
        if(!materialOnly && d[q]===before[q]) return;
        before[q]=d[q];
        const i=q%nx, j=Math.floor(q/nx)%ny, k=Math.floor(q/(nx*ny));
        this.tops[k*nx+i]=-1;
        if(!t.dirty.has(t.chunkId(Math.floor(i/K),Math.floor(j/K),Math.floor(k/K)))) return;
        // Include AO neighbours and all lower chunks in the same column.
        for(let c=Math.max(0,Math.floor((k-4)/K)); c<=Math.min(cz-1,(k+4)/K); ++c)
          for(let a=Math.max(0,Math.floor((i-4)/K)); a<=Math.min(cx-1,(i+4)/K); ++a) {
            const column=t.chunkId(a,0,c);
            changed.set(column,Math.max(changed.get(column)||0,Math.floor((j+4)/K)));
          }
      };
      const words=this.words, old=this.oldWords;
      for(let i=0;i<words.length;i++) if(words[i]!==old[i]) {
        const q=i*4;
        check(q); check(q+1); check(q+2); check(q+3);
      }
      for(let q=words.length*4;q<d.length;q++) check(q);
      // A seek or a rebuild can replace a board without changing density.
      if(t.carton.size || this.previousCarton.size){
        for(const [q,b] of t.carton)if(this.previousCarton.get(q)!==b)check(q,true);
        for(const q of this.previousCarton.keys())if(!t.carton.has(q))check(q,true);
        this.surface.carton=this.previousCarton=new Map(t.carton);
      }
      for(const [column,top] of changed)
        for(let b=0;b<=Math.min(cy-1,top);b++) this.pending.add(column+b*cx);
    }

    update(eye, budget = 6) {
      const end = performance.now() + budget;
      if (!this.wave.size) this.invalidate();
      if (!this.pending.size) return 1;
      const t = this.terrain, size=t.K*t.C;
      if (!this.wave.size) this.wave = new Set(this.pending);
      const order = Array.from(this.wave, id => {
        const a=id%t.cx, b=Math.floor(id/t.cx)%t.cy, c=Math.floor(id/(t.cx*t.cy));
        return {id, d: ((a+.5)*size-eye[0])**2 + ((b+.5)*size-eye[1])**2 + ((c+.5)*size-eye[2])**2};
      }).sort((a,b)=>a.d-b.d);
      for (const {id} of order) {
        this.staged.set(id,this.buildChunk(id));
        this.built.add(id);
        this.pending.delete(id);
        this.wave.delete(id);
        if (performance.now() >= end) break;
      }
      const left = this.pending.size;
      const progress = left || t.version!==this.version ? Math.min(.999,this.built.size / this.total) : 1;
      // A crater spans several chunks and may take more than one budget. New chunks beside old ones leave
      // sharp holes between them, so all appear at once. What is dug meanwhile waits for the next round, so
      // steady digging still shows. Only the first build of a map appears piece by piece.
      if (this.whole && this.wave.size) return progress;
      if (!left) this.whole=true;
      this.publish();
      return progress;
    }

    publish() {
      const t = this.terrain, dirty=new Set();
      for (const [id,data] of this.staged) {
        let node = this.nodes.get(id);
        if (!node && data.length) {
          node = new CT3D.Node('chunk'+id, new CT3D.Mesh(data));
          // Keep the editable chunks small. Share a draw across nearby
          // columns, including stacked floors, in both camera and light passes.
          const {i0,k0} = t.chunkBounds(id), span=this.tileSpan;
          const key=Math.floor(i0/span)+t.cx*Math.floor(k0/span);
          let tile=this.tiles.get(key);
          if(!tile) {
            tile=new CT3D.Node('tile'+key,new CT3D.Mesh());
            tile.userData.terrain=true;
            tile.chunks=[];
            this.tiles.set(key,tile);
            this.root.add(tile);
          }
          node.tile=tile;
          tile.chunks.push(node);
          this.nodes.set(id,node);
        } else if (node) node.mesh.setData(data);
        if(node) {
          dirty.add(node.tile);
          let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
          for(let p=0;p<data.length;p+=9) {
            const x=data[p],y=data[p+1],z=data[p+2];
            if(x<x0)x0=x; if(x>x1)x1=x;
            if(y<y0)y0=y; if(y>y1)y1=y;
            if(z<z0)z0=z; if(z>z1)z1=z;
          }
          node.box=[x0,y0,z0,x1,y1,z1];
        }
      }
      this.staged.clear();
      for(const tile of dirty) {
        let length=0;
        const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
        for(const n of tile.chunks) {
          length+=n.mesh.data.length;
          for(let i=0;i<3;i++) {
            box[i]=Math.min(box[i],n.box[i]); box[i+3]=Math.max(box[i+3],n.box[i+3]);
          }
        }
        const data=tile.mesh.data.length===length?tile.mesh.data:new Float32Array(length);
        let offset=0;
        for(const n of tile.chunks) { data.set(n.mesh.data,offset); offset+=n.mesh.data.length; }
        tile.mesh.setData(data);
        tile.userData.box=length?box:null;
      }
    }

    top(i,k) {
      const {d,nx,ny,ISO}=this.surface, index=k*nx+i;
      let j=this.tops[index];
      if(j>=0)return j;
      j=ny-1;
      let q=(k*ny+j)*nx+i;
      while(j>0 && d[q]<ISO) { j--; q-=nx; }
      return this.tops[index]=j;
    }

    // Highest crossing in the interpolated vertical column, including roofs
    // above caves. Start just inside a cliff to avoid losing its top edge.
    depth(x,y,z) {
      const {d,nx,ny,C,ISO} = this.surface;
      x/=C; z/=C;
      const i=Math.floor(x), k=Math.floor(z), u=x-i, v=z-k, stride=nx*ny;
      const start=Math.min(ny-1,1+Math.max(this.top(i,k),this.top(i+1,k),this.top(i,k+1),this.top(i+1,k+1)));
      let q=(k*ny+start)*nx+i, last=0;
      for (let j=start; j>=0 && j*C>=y-C; --j,q-=nx) {
        const a=d[q]*(1-u)+d[q+1]*u, b=d[q+stride]*(1-u)+d[q+stride+1]*u;
        const s=a+(b-a)*v;
        if (s>=ISO) return Math.max(0,(j+(s-ISO)/(s-last))*C-y);
        last=s;
      }
      return 0;
    }

    // How much matter was removed above this point, 0..1. Comparing both
    // densities at the same spot keeps intact corners at exactly zero.
    cutAmount(i,j,k,u,v,w) {
      const {nx,ny}=this.terrain, o=this.original, s=this.samples;
      const q=(k*ny+j)*nx+i, layer=nx*ny;
      let value=0;
      for(let c=0;c<8;c++) {
        const lost=o[q+(c&1)+(c&2?nx:0)+(c&4?layer:0)]-s[c];
        if(lost)value+=lost*(c&1?u:1-u)*(c&2?v:1-v)*(c&4?w:1-w);
      }
      const a=Math.max(0,Math.min(1,(value-10)/80));
      return a*a*(3-2*a);
    }

    // Offset for the red slot of an excavated face, or 0. It is constant per
    // face and holds the blue ratio, which frees the blue slot for the cut.
    cutTag(...quad) {
      const m=this.points, cuts=this.cuts;
      let most=0, warm=0, blue=0;
      for(const v of quad) {
        most=Math.max(most,cuts[v/9]);
        warm+=m[v+6]+m[v+7]; blue+=m[v+8];
      }
      return most<.004 ? 0 : 4*(1+Math.min(127,Math.round(64*blue/Math.max(.001,warm))));
    }

    // Both faces of an edge walk it in the same direction and find the same point, so no crack opens between them.
    turned(p,q) {
      const m=this.points;
      return (m[p]-m[q]||m[p+1]-m[q+1]||m[p+2]-m[q+2])>0;
    }

    // Where the material changes on the way from corner p to corner q, 0..1.
    border(p,q) {
      if(this.turned(p,q)) return 1-this.border(q,p);
      const m=this.points, at=this.theme.crisp.at;
      const tone=this.tones[p/9];
      let from=0, to=1;
      for(let n=0;n<6;n++) {
        const f=(from+to)/2;
        if(at(m[p]+(m[q]-m[p])*f,m[p+1]+(m[q+1]-m[p+1])*f,m[p+2]+(m[q+2]-m[p+2])*f)===tone)from=f; else to=f;
      }
      return (from+to)/2;
    }

    // Scratch vertex number n: the point f of the way from p to q, in one material. Scaling by the palette
    // ratio keeps the shade and AO of each corner.
    mark(n,p,q,f,tone) {
      if(this.turned(p,q)) return this.mark(n,q,p,1-f,tone);
      const m=this.points, {palette}=this.theme.crisp, v=this.scratch+n*9;
      const to=palette[tone], one=palette[this.tones[p/9]], two=palette[this.tones[q/9]];
      for(let c=0;c<6;c++) m[v+c]=m[p+c]+(m[q+c]-m[p+c])*f;
      for(let c=0;c<3;c++) {
        const a=one===to?m[p+6+c]:m[p+6+c]*to[c]/one[c], b=two===to?m[q+6+c]:m[q+6+c]*to[c]/two[c];
        m[v+6+c]=a+(b-a)*f;
      }
      this.cuts[v/9]=this.cuts[p/9]+(this.cuts[q/9]-this.cuts[p/9])*f;
      return v;
    }

    // Cut a triangle along the border of its materials. One material per face left teeth as long as a cell.
    split(p,q,r,emit) {
      const {tones}=this, a=tones[p/9], b=tones[q/9], c=tones[r/9];
      if(a===b && b===c) { emit(p,q,r); return; }
      if(a===b) { this.split(r,p,q,emit); return; }
      if(a===c) { this.split(q,r,p,emit); return; }
      // Corner p stands alone.
      const f=this.border(p,q), g=this.border(p,r);
      if(b===c) {
        emit(p,this.mark(0,p,q,f,a),this.mark(1,p,r,g,a));
        const u=this.mark(2,p,q,f,b), v=this.mark(3,p,r,g,b);
        emit(u,q,r); emit(u,r,v);
        return;
      }
      // Three materials meet in the middle of the triangle.
      const h=this.border(q,r), m=this.points, corner=[p,q,r], way=[f,h,1-g];
      for(let n=0;n<3;n++) {
        const o=corner[n], next=corner[(n+1)%3], last=corner[(n+2)%3], tone=tones[o/9];
        const u=this.mark(0,o,next,way[n],tone), v=this.mark(1,last,o,way[(n+2)%3],tone);
        const w=this.mark(2,o,next,way[n],tone), x=this.mark(3,next,last,way[(n+1)%3],tone);
        for(let k=0;k<9;k++) m[w+k]=(m[u+k]+m[v+k]+m[x+k])/3;
        this.cuts[w/9]=(this.cuts[u/9]+this.cuts[v/9]+this.cuts[x/9])/3;
        emit(o,u,w); emit(o,w,v);
      }
    }

    // The vertex a face uses in cell p for the lattice edge from corner a to corner b.
    at(p,a,b) {
      const fork=this.forks[p/9];
      return fork ? this.forked[fork*12+edgeOf[a*8+b]] : p;
    }

    // Whether triangle p,q,r clearly points against the surface normal at one of its corners.
    // Slivers without a visible area have no direction worth comparing.
    folded(p,q,r) {
      const m=this.points, x=m[p], y=m[p+1], z=m[p+2];
      const ax=m[q]-x, ay=m[q+1]-y, az=m[q+2]-z, bx=m[r]-x, by=m[r+1]-y, bz=m[r+2]-z;
      const gx=ay*bz-az*by, gy=az*bx-ax*bz, gz=ax*by-ay*bx;
      const worst=Math.min(gx*m[p+3]+gy*m[p+4]+gz*m[p+5],
        gx*m[q+3]+gy*m[q+4]+gz*m[q+5], gx*m[r+3]+gy*m[r+4]+gz*m[r+5]);
      if(worst>=0) return false;
      const size=gx*gx+gy*gy+gz*gz;
      return size>1 && worst*worst>.04*size;
    }

    vertex(p,i,j,k) {
      const s=this.samples, ISO=this.terrain.ISO;
      let mask=0;
      for(let c=0;c<8;c++) if(s[c]>=ISO)mask|=1<<c;
      this.forks[p/9]=0;
      const count=several[mask] ? sheets(c=>s[c]>=ISO,c=>s[c[0]]+s[c[1]]+s[c[2]]+s[c[3]]>=4*ISO) : 1;
      if(count<2) { this.place(p,i,j,k,-1); return; }
      const fork=this.forks[p/9]=++this.forkCount;
      for(let n=0;n<count;n++) {
        const at=n ? this.extra+9*this.extras++ : p;
        for(let e=0;e<12;e++) if(sheet[e]===n)this.forked[fork*12+e]=at;
        this.place(at,i,j,k,n);
      }
    }

    // One vertex at the mean crossing of a sheet, or of the whole cell for only=-1.
    place(p,i,j,k,only) {
      const s=this.samples, t=this.surface, C=t.C;
      let x=0,y=0,z=0,n=0;
      for (let e=0; e<edges.length; e+=2) {
        if(only>=0 && sheet[e/2]!==only) continue;
        const a=edges[e], b=edges[e+1];
        if ((s[a]>=t.ISO)===(s[b]>=t.ISO)) continue;
        const f=(t.ISO-s[a])/(s[b]-s[a]);
        x+=(a&1) + ((a^b)===1 ? f : 0);
        y+=((a>>1)&1) + ((a^b)===2 ? f : 0);
        z+=(a>>2) + ((a^b)===4 ? f : 0);
        ++n;
      }
      this.cuts[p/9]=this.cutAmount(i,j,k,x/n,y/n,z/n);
      x=(i+x/n)*C; y=(j+y/n)*C; z=(k+z/n)*C;
      // A central difference can reach through a thin wall and sample the opposite
      // surface. Compare it to the gradient of this cell's trilinear density field.
      // Keep smooth normals unless they disagree by more than 45 degrees.
      let [u,v,w]=t.normal(x,y,z);
      const X=x/C-i,Y=y/C-j,Z=z/C-k;
      const gx=((s[0]-s[1])*(1-Y)+(s[2]-s[3])*Y)*(1-Z)+((s[4]-s[5])*(1-Y)+(s[6]-s[7])*Y)*Z;
      const gy=((s[0]-s[2])*(1-X)+(s[1]-s[3])*X)*(1-Z)+((s[4]-s[6])*(1-X)+(s[5]-s[7])*X)*Z;
      const gz=((s[0]-s[4])*(1-X)+(s[1]-s[5])*X)*(1-Y)+((s[2]-s[6])*(1-X)+(s[3]-s[7])*X)*Y;
      const mag=Math.sqrt(gx*gx+gy*gy+gz*gz);
      if(mag>1e-6 && gx*u+gy*v+gz*w<Math.SQRT1_2*mag) {
        u=gx/mag; v=gy/mag; w=gz/mag;
      }
      const depth=this.depth(x-u*2,y,z-w*2);
      const tone=this.tones?this.theme.crisp.at(x,y,z):undefined;
      if(this.tones)this.tones[p/9]=tone;
      const col=this.theme.terrainColor(x,y,z,depth,v,v<.6,tone);
      // Sample an axis-aligned cross lifted off the surface. Concave corners,
      // overhangs and tunnels occlude more of this local sky than flat faces.
      const a=x+u*C,b=y+v*C,c=z+w*C,r=2*C;
      const occ=t.density(a+r,b,c)+t.density(a-r,b,c)+t.density(a,b+r,c)
        +t.density(a,b-r,c)+t.density(a,b,c+r)+t.density(a,b,c-r);
      const ao=1-Math.max(0,occ-220)*.00036;
      const m=this.points;
      m[p]=x; m[p+1]=y; m[p+2]=z;
      m[p+3]=u; m[p+4]=v; m[p+5]=w;
      m[p+6]=col[0]*ao; m[p+7]=col[1]*ao; m[p+8]=col[2]*(ao*.82+.18);
    }

    buildChunk(id) {
      const t=this.surface, {d,nx,ny,ISO}=t, layer=nx*ny;
      const {i0,j0,k0,i1,j1,k1}=t.chunkBounds(id);
      // ISO is bit 7. Check four samples at a time, including the apron.
      // A uniformly solid volume is just as cheap to discard as empty air.
      const x0=Math.max(0,i0-1),y0=Math.max(0,j0-1),z0=Math.max(0,k0-1);
      const bit=d[(z0*ny+y0)*nx+x0]&128, mask=bit?0x80808080|0:0;
      let mixed=false;
      scan: for(let k=z0;k<=k1;k++) for(let j=y0;j<=j1;j++) {
        const row=(k*ny+j)*nx, end=row+i1;
        let q=row+x0;
        for(;q<=end && (q&3);q++) if((d[q]&128)!==bit){mixed=true;break scan;}
        for(;q+3<=end;q+=4) if((this.oldWords[q>>>2]&0x80808080)!==mask){mixed=true;break scan;}
        for(;q<=end;q++) if((d[q]&128)!==bit){mixed=true;break scan;}
      }
      if(!mixed)return this.empty;
      const s=this.samples, m=this.points, off=this.offset;
      let out=this.output;
      let cursor=0;
      this.forkCount=this.extras=0;
      // Paper takes the material of the solid endpoint for both triangles of
      // a surface-net face. No new geometry, z-fighting or extra draw calls.
      // For paper only, the RGB slots carry (height-64, length, width)
      // in board space. The negative range is reserved by the ground shader.
      const put = (p,b,tag) => {
        if(!b){
          for(let n=0;n<9;++n)out[cursor++]=m[p+n];
          if(tag){out[cursor-3]+=tag;out[cursor-1]=this.cuts[p/9];}
          return;
        }
        for(let n=0;n<6;++n)out[cursor++]=m[p+n];
        const x=m[p]-b.x,y=m[p+1]-b.y,z=m[p+2]-b.z,u=x*b.cy+z*b.sy;
        out[cursor++]=y*b.cp-u*b.sp-64;
        out[cursor++]=u*b.cp+y*b.sp;
        out[cursor++]=z*b.cy-x*b.sy;
      };
      const emit = (p,q,r) => {
        const tag=this.cutTag(p,q,r);
        put(p,null,tag); put(q,null,tag); put(r,null,tag);
      };
      const tones=this.tones;
      for (let k=Math.max(0,k0-1); k<k1; ++k) for (let j=Math.max(0,j0-1); j<j1; ++j) {
        const row=(k*ny+j)*nx, base=(k-k0+1)*off[2]+(j-j0+1)*off[1];
        for (let i=Math.max(0,i0-1); i<i1; ++i) {
          const q=row+i, h=q+layer, solid=d[q]>=ISO;
          if ((d[q+1]>=ISO)===solid && (d[q+nx]>=ISO)===solid && (d[q+nx+1]>=ISO)===solid &&
              (d[h]>=ISO)===solid && (d[h+1]>=ISO)===solid && (d[h+nx]>=ISO)===solid && (d[h+nx+1]>=ISO)===solid) continue;
          s[0]=d[q]; s[1]=d[q+1]; s[2]=d[q+nx]; s[3]=d[q+nx+1];
          s[4]=d[h]; s[5]=d[h+1]; s[6]=d[h+nx]; s[7]=d[h+nx+1];
          const p=base+(i-i0+1)*9;
          this.vertex(p,i,j,k);
          if (i<i0 || j<j0 || k<k0) continue;
          for (let axis=0; axis<3; ++axis) {
            if ((s[1<<axis]>=ISO)===solid || (!i && axis!==0) || (!j && axis!==1) || (!k && axis!==2)) continue;
            const u=(axis+(solid?1:2))%3, v=(axis+(solid?2:1))%3, a=off[u], b=off[v], U=1<<u, V=1<<v, W=1<<axis;
            const p0=this.at(p,0,W), pa=this.at(p-a,U,U|W), pb=this.at(p-b,V,V|W), pc=this.at(p-a-b,U|V,7);
            // The common buffer fits two triangles per quad. A three-way
            // material split may emit six per triangle on a dense edited tile.
            if(tones && cursor+12*27>out.length) {
              const larger=new Float32Array(out.length*2);
              larger.set(out);
              out=this.output=larger;
            }
            // The face runs p0,pa,pc,pb and is cut from p0 to pc. If that folds a triangle and the other
            // diagonal folds none, start one corner later. The outline, and so every seam, stays the same.
            const turn=(this.folded(p0,pa,pc) || this.folded(p0,pc,pb)) && !this.folded(pa,pc,pb) && !this.folded(pa,pb,p0);
            const c0=turn?pa:p0, c1=turn?pc:pa, c2=turn?pb:pc, c3=turn?p0:pb;
            const box=t.carton.size?t.carton.get(solid?q:q+(axis===0?1:axis===1?nx:layer)):null;
            if(tones!==null && !box && (tones[pa/9]!==tones[p0/9] || tones[pb/9]!==tones[p0/9] || tones[pc/9]!==tones[p0/9])) {
              this.split(c0,c1,c2,emit); this.split(c0,c2,c3,emit);
              continue;
            }
            const tag=box?0:this.cutTag(p0,pa,pb,pc);
            put(c0,box,tag); put(c1,box,tag); put(c2,box,tag);
            put(c0,box,tag); put(c2,box,tag); put(c3,box,tag);
          }
        }
      }
      return out.slice(0,cursor);
    }
  }
  CT.TerrainMesher=TerrainMesher;
})(typeof window !== 'undefined' ? window : globalThis);

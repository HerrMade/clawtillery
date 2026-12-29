'use strict';
// Houses, walls and hills of the backdrop in Ultra. While the core builds a backdrop, stage() swaps the
// drawing calls of its mesh builder: boxes get worn edges, round shapes more sides, and walls carry a
// material. Sizes, places and the random stream stay with the core, so the match is the same in every
// grade. Nothing here touches the ground, the cats or anything that can be hit.
const {MeshBuilder,V3,M4}=CT3D;
const {sin,cos,abs,min,max,floor,round,hypot,PI}=Math,TAU=2*PI;
// The same order as the wall pictures in Tools/BuildMaterials.py. Glass, gloss (lacquer, icing) and bare steel have no picture.
const KINDS={brick:1,roof:2,board:3,plaster:4,block:5,leaf:6,cloth:7,metal:8,rock:9,glass:10,gloss:11,steel:12};
// A wall picture spans 128 units and holds ten boards. ClawStage.cpp splits the packed colours again.
const SPAN=128,BOARD=SPAN/10,STEP=4;
const clamp=(x,a,b)=>min(b,max(a,x));
// Colour, material and the place on the wall share the three colour numbers of a vertex: the fraction
// below 2 is the colour, the rest counts materials in red and quarter units in green and blue.
const pack=(c,kind,s,t)=>[min(c[0],1)+2*kind,min(c[1],1)+2*round(s*STEP),min(c[2],1)+2*round(t*STEP)];
const start=(...v)=>floor(min(...v)/SPAN)*SPAN;
// A stable number from a place, instead of a draw from the random stream.
const dice=(x,y=0,z=0,k=0)=>{const n=sin(x*12.9898+y*78.233+z*37.719+k*4.581)*43758.5453;return n-floor(n);};
// Colours that the core only uses for timber: beams, planks, fences, crates, barrels, furniture. Copper, brick,
// cake, cardboard and cloth have similar tones, so a rule by hue would nail boards onto them.
const TIMBER=new Set(('734332 74462f 774435 754136 4f3026 87502f 955c38 8a5637 8f5a33 9c6439 83492f 8d5041 a95d28 c67d36 '+
  'a75e3f cf834e e8985c f4b475 efac6e b9663c bd6b40 d9864d b86832 b97b51 bb7550 bc7149 bb6946 b76e48 cb7250 ca7844 '+
  'c87851 e26a4c f38950 6b2f2a').split(' '));
const woody=c=>TIMBER.has(c.map(v=>round(v*255).toString(16).padStart(2,'0')).join(''));
const place=o=>{
  const p=o?.pos||[0,0,0],R=M4.rot3(o?.rot||[0,0,0]);
  const turn=v=>[R[0]*v[0]+R[1]*v[1]+R[2]*v[2],R[3]*v[0]+R[4]*v[1]+R[5]*v[2],R[6]*v[0]+R[7]*v[1]+R[8]*v[2]];
  return {turn,at:v=>{const q=turn(v);return [q[0]+p[0],q[1]+p[1],q[2]+p[2]];},seed:dice(p[0],p[1],p[2])};
};
const plain={};
for(const name of ['tri','box','cylinder','sphere','torus','tube','extrude','lathe'])plain[name]=MeshBuilder.prototype[name];

// Triangle with a given place on the wall for every corner. Turned over if it faces away from n.
// colours gives every corner its own colour. A stage has some hundred thousand of these, so nothing is allocated here.
function clad(b,[A,B,C],[k,l,m],colour,kind,marks,colours) {
  const ax=B[0]-A[0],ay=B[1]-A[1],az=B[2]-A[2],bx=C[0]-A[0],by=C[1]-A[1],bz=C[2]-A[2];
  const away=(ay*bz-az*by)*(k[0]+(l[0]+m[0]))+(az*bx-ax*bz)*(k[1]+(l[1]+m[1]))+(ax*by-ay*bx)*(k[2]+(l[2]+m[2]))<0;
  const [P,Q,R]=marks,s0=kind?floor(min(P[0],Q[0],R[0])/SPAN)*SPAN:0,t0=kind?floor(min(P[1],Q[1],R[1])/SPAN)*SPAN:0;
  corner(b.v,A,k,colours?colours[0]:colour,kind,P,s0,t0);
  if(away)corner(b.v,C,m,colours?colours[2]:colour,kind,R,s0,t0);
  corner(b.v,B,l,colours?colours[1]:colour,kind,Q,s0,t0);
  if(!away)corner(b.v,C,m,colours?colours[2]:colour,kind,R,s0,t0);
}
function corner(v,p,n,c,kind,mark,s0,t0) {
  if(kind)v.push(p[0],p[1],p[2],n[0],n[1],n[2],min(c[0],1)+2*kind,min(c[1],1)+2*round((mark[0]-s0)*STEP),min(c[2],1)+2*round((mark[1]-t0)*STEP));
  else v.push(p[0],p[1],p[2],n[0],n[1],n[2],c[0],c[1],c[2]);
}
const none=[[0,0],[0,0],[0,0]];
// Round shapes have no place on a wall picture. Kinds without a picture only need their number.
function coated(b,col,draw) {
  const from=b.v.length,kind=KINDS[col.kind]||0;
  draw();
  if(kind>=KINDS.glass)for(let i=from+6;i<b.v.length;i+=9)if(b.v[i]<2)b.v[i]=min(b.v[i],1)+2*kind;
  return b;
}
// Boards run along the longer side of a surface. Anything narrow is cut from a single board.
function grain(width,seed) {
  const board=floor(seed*10),shift=seed*977%SPAN;
  if(width>2.1*BOARD)return (across,along)=>[across+width/2+board*BOARD,along+shift];
  const fit=min(1,.88*BOARD/width);
  return (across,along)=>[(board+.5)*BOARD+across*fit,along+shift];
}
const craft={
  tri(a,b,c,col,na,nb,nc) {
    const kind=KINDS[col.kind];
    if(!kind||na)return plain.tri.call(this,a,b,c,col,na,nb,nc);
    // Flat surface: level lines and the way up decide the place, so neighbours continue the pattern.
    const n=V3.norm(V3.cross(V3.sub(b,a),V3.sub(c,a))),l=hypot(n[0],n[2]);
    const level=l>.02?[-n[2]/l,0,n[0]/l]:[1,0,0],up=l>.02?[-n[1]*n[0]/l,l,-n[1]*n[2]/l]:[0,0,-1];
    // An upright triangle in the colour of the roof is a gable. It gets boards instead of tiles.
    clad(this,[a,b,c],[n,n,n],col,kind===KINDS.roof&&abs(n[1])<.2?KINDS.board:kind,[a,b,c].map(p=>[V3.dot(p,level),V3.dot(p,up)]));
    return this;
  },
  box(w,h,d,col,o) {
    if(o?.scale)return plain.box.call(this,w,h,d,col,o);
    const size=[w,h,d],least=min(w,h,d),most=max(w,h,d);
    const kind=KINDS[col.kind]||(most>=14&&woody(col)?KINDS.board:0);
    const r=least<1.2||most<9?0:clamp(least*.1,.25,2.6),{turn,at,seed}=place(o);
    const axes=[0,1,2].map(i=>turn([0,1,2].map(k=>+(k===i)))),longest=size.indexOf(most);
    // Corner of the side i. The other sides end earlier and leave room for the worn edge.
    const corner=(i,s)=>s.map((v,k)=>v*(size[k]/2-(k===i?0:r)));
    const normal=(i,s)=>V3.scale(axes[i],s[i]);
    for(let i=0;i<3;i++)for(const s of [-1,1]) {
      const [j,k]=[0,1,2].filter(a=>a!==i),n=V3.scale(axes[i],s);
      const signs=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>{const v=[0,0,0];v[i]=s;v[j]=a;v[k]=b;return v;});
      const local=signs.map(v=>corner(i,v)),points=local.map(at);
      let side=kind,marks;
      if(kind===KINDS.roof&&n[1]<.2)side=0;
      if(side===KINDS.board) {
        const along=longest!==i&&most>=1.8*size[longest===j?k:j]?longest:i!==1?1:size[j]>size[k]?j:k;
        const across=along===j?k:j,lay=grain(size[across],dice(seed,i,s));
        marks=local.map(v=>lay(v[across],v[along]));
      } else if(side) {
        const l=hypot(n[0],n[2]),level=l>.02?[-n[2]/l,0,n[0]/l]:[1,0,0],up=l>.02?[-n[1]*n[0]/l,l,-n[1]*n[2]/l]:[0,0,-1];
        marks=points.map(p=>[V3.dot(p,level),V3.dot(p,up)]);
      }
      for(const t of [[0,1,2],[0,2,3]])clad(this,t.map(q=>points[q]),[n,n,n],col,side,side?t.map(q=>marks[q]):none);
    }
    if(!r)return this;
    const edge=(...v)=>clad(this,v.map(([i,s])=>at(corner(i,s))),v.map(([i,s])=>normal(i,s)),col,0,none);
    for(const [i,j,k] of [[0,1,2],[1,2,0],[2,0,1]])for(const a of [-1,1])for(const b of [-1,1]) {
      const low=[0,0,0],high=[0,0,0];
      low[i]=high[i]=a;low[j]=high[j]=b;low[k]=-1;high[k]=1;
      edge([i,low],[i,high],[j,high]);edge([i,low],[j,high],[j,low]);
    }
    for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])edge([0,[x,y,z]],[1,[x,y,z]],[2,[x,y,z]]);
    return this;
  },
  // Towers, posts and cones. Few-sided roofs are meant to have edges and keep them.
  cylinder(r0,r1,h,col,o) {
    const reach=max(r0,r1),sides=o?.seg||12;
    if(o?.scale||o?.flat||sides<7)return plain.cylinder.call(this,r0,r1,h,col,o);
    const seg=max(sides,reach>=70?32:reach>=26?24:reach>=9?16:sides);
    const kind=KINDS[col.kind]||(max(h,2*reach)>=14&&woody(col)?KINDS.board:0);
    if(!kind)return plain.cylinder.call(this,r0,r1,h,col,{...o,seg});
    const {turn,at,seed}=place(o),slant=hypot(h,r0-r1),lean=(r0-r1)/h,board=kind===KINDS.board&&reach<34;
    // A whole number of pictures around a wall, or one board bent around a post.
    const round_=max(1,round(TAU*reach/SPAN))*SPAN,middle=(floor(seed*10)+.5)*BOARD,rows=clamp(Math.ceil(slant/40),1,8);
    const point=(i,j)=>{
      const a=i/seg*TAU,t=j/rows,r=r0+(r1-r0)*t,c=cos(a),s=sin(a);
      return {p:at([r*c,h*t,r*s]),n:turn(V3.norm([c,lean,s])),m:[board?middle+.42*BOARD*s:i/seg*round_,slant*t+(board?seed*977%SPAN:0)]};
    };
    for(let i=0;i<seg;i++)for(let j=0;j<rows;j++) {
      const q=[point(i,j),point(i,j+1),point(i+1,j+1),point(i+1,j)];
      for(const t of [[0,1,2],[0,2,3]]) {
        const [a,b,c]=t.map(k=>q[k]);
        if(r1<=0&&j===rows-1&&t[1]===1)continue;
        if(r0<=0&&j===0&&t[1]===2)continue;
        clad(this,[a.p,b.p,c.p],[a.n,b.n,c.n],col,kind,[a.m,b.m,c.m]);
      }
    }
    if(o?.caps!==false)for(const [r,y] of [[r0,0],[r1,h]])if(r>0) {
      const n=turn([0,y?1:-1,0]);
      for(let i=0;i<seg;i++)clad(this,[at([0,y,0]),point(i,y?rows:0).p,point(i+1,y?rows:0).p],[n,n,n],col,0,none);
    }
    return this;
  },
  sphere(r,col,o) {
    const s=o?.scale,reach=r*(Array.isArray(s)?max(...s):s||1),fine=reach>150?[30,18]:reach>40?[20,12]:reach>14?[14,9]:reach>4?[9,6]:[0,0];
    return coated(this,col,()=>plain.sphere.call(this,r,col,{...o,seg:max(o?.seg||14,fine[0]),ring:max(o?.ring||10,fine[1])}));
  },
  torus(R,r,col,o) {
    return coated(this,col,()=>plain.torus.call(this,R,r,col,{...o,seg:max(o?.seg||18,R>=60?40:R>=25?24:0),ring:max(o?.ring||8,r>=8?10:0)}));
  },
  tube(path,radius,col,o) {
    return coated(this,col,()=>plain.tube.call(this,path,radius,col,{...o,seg:max(o?.seg||8,max(...[radius].flat())>=8?12:0)}));
  },
  lathe(profile,col,o) {
    return coated(this,col,()=>plain.lathe.call(this,profile,col,{...o,seg:max(o?.seg||16,32)}));
  },
  extrude(poly,depth,col,o) {
    const xs=poly.map(p=>p[0]),ys=poly.map(p=>p[1]),wide=max(...xs)-min(...xs),tall=max(...ys)-min(...ys);
    if(o?.scale||col.kind||max(wide,tall)<14||!woody(col))return coated(this,col,()=>plain.extrude.call(this,poly,depth,col,o));
    // One board per picket or plank, sawn to the outline.
    const from=this.v.length,upright=tall>=wide,lay=grain(upright?wide:tall,place(o).seed);
    const p=o?.pos||[0,0,0],R=M4.rot3(o?.rot||[0,0,0]),mid=[(max(...xs)+min(...xs))/2,(max(...ys)+min(...ys))/2];
    plain.extrude.call(this,poly,depth,col,o);
    const v=this.v;
    for(let i=from;i<v.length;i+=27) {
      const marks=[0,9,18].map(k=>{
        const q=[0,1,2].map(a=>v[i+k+a]-p[a]),x=R[0]*q[0]+R[3]*q[1]+R[6]*q[2]-mid[0],y=R[1]*q[0]+R[4]*q[1]+R[7]*q[2]-mid[1];
        return upright?lay(x,y):lay(y,x);
      });
      const s0=start(...marks.map(m=>m[0])),t0=start(...marks.map(m=>m[1]));
      marks.forEach((m,k)=>pack(col,KINDS.board,m[0]-s0,m[1]-t0).forEach((c,a)=>{v[i+9*k+6+a]=c;}));
    }
    return this;
  }
};

// Value noise and its ridged sum. Both are smooth, so the hills get smooth normals.
const lattice=(i,j,k)=>{let h=Math.imul(i,374761393)^Math.imul(j,668265263)^Math.imul(k,1274126177);h=Math.imul(h^h>>>13,1103515245);return ((h^h>>>16)>>>0)/4294967296;};
function noise(x,y,k) {
  const i=floor(x),j=floor(y),f=x-i,g=y-j,u=f*f*f*(f*(f*6-15)+10),v=g*g*g*(g*(g*6-15)+10);
  const a=lattice(i,j,k),b=lattice(i+1,j,k),c=lattice(i,j+1,k),d=lattice(i+1,j+1,k);
  return 2*(a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v)-1;
}
const cloud=(x,y,k,n=4)=>{let s=0,w=.5;for(let i=0;i<n;i++){s+=w*noise(x,y,k+i);[x,y]=[1.62*x+1.21*y,1.62*y-1.21*x];w*=.5;}return s;};
const ridge=(x,y,k,n=5)=>{let s=0,w=.5,g=1;for(let i=0;i<n;i++){const q=(1-abs(noise(x,y,k+i)))**2*g;s+=w*q;g=clamp(q*1.6,0,1);[x,y]=[1.62*x+1.21*y,1.62*y-1.21*x];w*=.5;}return s;};
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const blend=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const lit=(c,l)=>c.map(v=>clamp(v*l,0,1));

// Height field on a disc without the part that always faces away from play. high(x,z) works in units from the middle, paint gets place, height and slope.
function mound(b,[x,y,z],[w,d],high,paint,seg,rings) {
  const reach=j=>(j/rings)**.85,point=(i,j)=>{
    const a=i/seg*TAU,r=reach(j),X=w*r*cos(a),Z=d*r*sin(a),e=max(w,d)/160,H=high(X,Z);
    const n=V3.norm([(high(X-e,Z)-high(X+e,Z))/(2*e),1,(high(X,Z-e)-high(X,Z+e))/(2*e)]);
    return [[x+X,y+H,z+Z],n,paint(X,H,Z,n[1])];
  };
  const grid=Array.from({length:rings+1},(_,j)=>Array.from({length:j?seg:1},(_,i)=>point(i,j)));
  for(let j=0;j<rings;j++)for(let i=0;i<seg;i++) {
    if(sin((i+.5)/seg*TAU)<-.55)continue;
    const k=(i+1)%seg,inner=q=>grid[j][j?q:0],A=inner(i),B=grid[j+1][i],C=grid[j+1][k],D=inner(k);
    b.vert(...A).vert(...C).vert(...B);
    if(j)b.vert(...A).vert(...D).vert(...C);
  }
}
const land={
  // Wooded or grassy hill inside the old ellipsoid, a little lower at the rim, so nothing on it hovers.
  hill(b,pos,[w,h,d],colour,{soil,rough=.2}={}) {
    const seed=1+floor(1e6*dice(...pos)),f=2.4/max(w,d);
    const high=(X,Z)=>{
      const r=min(1,(X/w)**2+(Z/d)**2),dome=(1-r)**.62;
      return h*dome*(1+rough*(ridge(X*f*1.2,Z*f*1.2,seed)-.55)+rough*.4*cloud(X*f*4,Z*f*4,seed+9));
    };
    const earth=soil||lit(blend(colour,[.36,.29,.22],.6),.82);
    mound(b,pos,[w,d],high,(X,H,Z,up)=>{
      const patch=cloud(X*f*4,Z*f*4,seed+21),tuft=cloud(X*f*17,Z*f*17,seed+33,3);
      const cliff=smooth(.80,.55,up+.10*tuft);
      return blend(lit(colour,1+.38*patch+.30*tuft),lit(earth,1+.5*tuft),cliff);
    },48,13);
  },
  // Round treetop or bush of many leafy clumps. pos is the middle, as for the old ellipsoid.
  treetop(b,[x,y,z],[w,h,d],colour) {
    const seed=1+floor(1e6*dice(x,y,z)),[seg,rings]=z>-700?[36,18]:[24,14],clumps=z>-700?70:44;
    const heads=Array.from({length:clumps},(_,i)=>{
      const q=-1+2*(i+.2+.6*dice(seed,i))/clumps,a=i*2.39996+.7*dice(seed,i,1),r=Math.sqrt(1-q*q);
      return [[r*cos(a),q,r*sin(a)],.85+.3*dice(seed,i,2),.80+.40*dice(seed,i,3)];
    });
    const wide=2.1/Math.sqrt(clumps),round_=max(1,round(TAU*(w+d)/2/SPAN))*SPAN;
    const at=(i,j)=>{
      const a=i/seg*TAU,q=.04+j/rings*(PI-.08),n=[sin(q)*cos(a),-cos(q),sin(q)*sin(a)];
      let best=0,tone=.8;
      for(const [c,size,own] of heads) {
        const k=1-((n[0]-c[0])**2+(n[1]-c[1])**2+(n[2]-c[2])**2)/(wide*size)**2;
        if(k>best){best=k;tone=own;}
      }
      const leaf=noise(n[0]*9+n[1]*5,n[2]*9-n[1]*6,seed);
      return {n,k:.80+.23*Math.sqrt(best)+.03*leaf,shade:(.34+.66*best**.7)*tone*(.80+.32*n[1])*(1+.22*leaf)};
    };
    const spot=(i,j)=>{const {k,n}=at(i,j);return [x+n[0]*w*k,y+n[1]*h*k,z+n[2]*d*k];};
    const grid=Array.from({length:rings+1},(_,j)=>Array.from({length:seg},(_,i)=>{
      const {n,shade}=at(i,j),t=V3.norm(V3.cross(V3.sub(spot(i+.6,j),spot(i-.6,j)),V3.sub(spot(i,min(j+.6,rings)),spot(i,max(j-.6,0)))));
      // Leaves scatter light, so the clumps shade softer than a solid lump would.
      return [spot(i,j),V3.norm(V3.add(V3.dot(t,n)<0?V3.scale(t,-1):t,V3.scale(n,.7))),lit(colour,shade)];
    }));
    for(let j=0;j<rings;j++)for(let i=0;i<seg;i++) {
      // Nobody walks behind the backdrop, so the far side stays open.
      if(sin((i+.5)/seg*TAU)<-.5)continue;
      // Leaves of the picture hang downwards. A whole number of pictures runs around the tree.
      const leaf=(u,v)=>{const [p,n,c]=grid[v][u%seg];return [p,n,pack(c,KINDS.leaf,u/seg*round_,(rings-v)/rings*PI*h)];};
      const [A,B,C,D]=[leaf(i,j),leaf(i+1,j),leaf(i+1,j+1),leaf(i,j+1)];
      b.vert(...A).vert(...C).vert(...B).vert(...A).vert(...D).vert(...C);
    }
  },
  // Fruit, lamps and pebbles of the backdrop. Cats and tools use the same call of the core and keep their shape.
  oval(b,pos,size,colour,seg,ring) {
    if(!open||max(...size)<=4)return false;
    craft.sphere.call(b,1,colour,{pos,seg,ring,scale:size});
    return true;
  },
  // Three ivy leaves with five lobes in place of one flat triangle, hanging in front of the wall at z.
  ivy(b,[x,y,z],size,colour) {
    const half=[[0,1],[.27,.60],[.66,.50],[.50,.14],[.56,-.22],[.20,-.24],[0,-.06]],rim=[...half,...half.slice(1,6).reverse().map(([u,v])=>[-u,v])];
    for(let i=0;i<3;i++) {
      const q=k=>dice(x+i,y,z,k)-.5,big=size*(.62+.35*q(1)),turn=1.5*q(2)+(i-1)*.5,C=cos(turn),D=sin(turn);
      const ox=x+(i-1)*size*.62+size*.3*q(3),oy=y-size*(.05+.5*q(4)),oz=z+4+i*3+4*q(5),dip=.25+.5*q(6),tone=.85+.5*q(7);
      const at=([u,v],lift)=>[ox+big*(u*C+v*D),oy-big*(v*C-u*D),oz+big*(lift+dip*.3*v)];
      const mid=at([0,.16],.16),n=(u,v)=>V3.norm([u*C*.8+v*D*.3,.35-v*C*.3,1]);
      const middle=lit(colour,tone*1.25),edge=lit(colour,tone*.8);
      for(let k=0;k<rim.length;k++) {
        const p=rim[k],r=rim[(k+1)%rim.length],[A,B]=[at(p,0),at(r,0)];
        b.vert(mid,n(0,.16),middle).vert(A,n(...p),edge).vert(B,n(...r),edge);
      }
    }
  },
  // Blade of reed: a folded ribbon that narrows and bends over. lean tips it to the side.
  reed(b,[x,y,z],tall,lean,colour) {
    // Turned more or less towards the board, so no blade shows only its edge.
    const a=(dice(x,y,z)<.5?1:-1)*PI/2+1.5*(dice(y,z,x)-.5),dx=cos(a),dz=sin(a),bend=tall*(.10+.16*dice(z,x,y)),rows=5;
    const at=(t,s)=>{
      const w=4.2*(1-t**2.2)*(.7+.6*t*(1-t)*2),g=tall*t,o=bend*t*t;
      return [x-sin(lean)*g+dx*o+dz*w*s,y+cos(lean)*g*(1-.10*t*t),z+dz*o-dx*w*s+tall*.12*t+(s?0:-1.1)];
    };
    for(const side of [-1,1])for(let j=0;j<rows;j++) {
      const [t,u]=[j/rows,(j+1)/rows],P=[at(t,0),at(t,side),at(u,side),at(u,0)];
      const tone=[t,t,u,u].map(k=>lit(colour,.55+.65*k));
      let n=V3.norm(V3.cross(V3.sub(P[1],P[0]),V3.sub(P[3],P[0])));
      for(const face of [1,-1]) {
        const N=V3.scale(n,face),order=face>0?[0,1,2,0,2,3]:[0,2,1,0,3,2];
        // Thin blades let light through, so both sides lean towards the sky.
        for(const k of order)b.vert(P[k],V3.norm(V3.add(N,[0,.6,0])),tone[k]);
      }
    }
  },
  // Distant conifer: whorls of drooping boughs around a trunk, some of them longer than others.
  // full: a Christmas tree of the board, wide enough to carry the baubles of the core.
  conifer(b,[x,y,z],tall,yaw,snow,full) {
    const seed=1+floor(1e6*dice(x,y,z)),whorls=9,tips=11,bark=[.23,.15,.10];
    for(let i=0;i<6;i++) {
      const p=k=>{const a=k/6*TAU;return [[x+cos(a)*tall*.026,y,z+sin(a)*tall*.026],[cos(a),0,sin(a)],bark];};
      b.vert(...p(i)).vert([x,y+tall*.9,z],[0,1,0],bark).vert(...p(i+1));
    }
    for(let j=0;j<whorls;j++) {
      const t=j/(whorls-1),reach=tall*(full?.28*(1-t)**.8+.05:.225*(1-t)**.85+.022),top=y+tall*(.20+.80*t),drop=tall*(.115-.045*t);
      const rim=Array.from({length:2*tips},(_,i)=>{
        const a=yaw+(i+j*.7)/(2*tips)*TAU,long=i%2?.62:.86+.28*dice(seed,j,i),r=reach*long;
        return {a,r,low:top-drop*(i%2?.62:1)*(.85+.3*dice(seed,i,j)),deep:i%2};
      });
      const at=(s,k)=>[x+cos(s.a)*s.r*k,top+(s.low-top)*k**1.35,z+sin(s.a)*s.r*k];
      const green=lit([.115,.235,.150],.8+.45*dice(seed,j));
      const tone=(s,k)=>{
        const base=lit(green,s.deep?.45+.25*k:.65+.55*k);
        return snow?blend(base,[.86,.92,.97],s.deep?.10:clamp(1.05-.75*k,.2,.85)):base;
      };
      for(let i=0;i<2*tips;i++) {
        const s=rim[i],e=rim[(i+1)%(2*tips)],out=q=>V3.norm([cos(q.a),.75,sin(q.a)]),peak=[x,top+tall*.035*(1-t),z];
        const v=(q,k)=>[at(q,k),out(q),tone(q,k)];
        b.vert(peak,[0,1,0],tone(s,.1)).vert(...v(e,.5)).vert(...v(s,.5));
        b.vert(...v(s,.5)).vert(...v(e,.5)).vert(...v(e,1)).vert(...v(s,.5)).vert(...v(e,1)).vert(...v(s,1));
      }
    }
  },
  // Rocky mountain. Its summit lies in the middle. share is the height where the snow begins.
  peak(b,pos,[w,h,d],colour,{snow,share=.5,sharp=1.05}={}) {
    const f=2.3/max(w,d),first=1+floor(1e6*dice(...pos));
    // The ground pattern whose crest runs through the middle, so the summit sits on a ridge.
    const seed=Array.from({length:14},(_,i)=>first+i*17).reduce((a,k)=>ridge(0,0,k)>ridge(0,0,a)?k:a);
    const crest=ridge(0,0,seed),high=(X,Z)=>{
      const r=min(1,hypot(X/w,Z/d)),spur=ridge(X*f,Z*f,seed)/crest;
      // Nothing rises above the summit: a soft limit instead of a cut.
      return h*(1-r)**sharp*(.56+.44*(spur<.8?spur:.8+.2*Math.tanh((spur-.8)*5))+.07*smooth(0,.2,r)*cloud(X*f*3.1,Z*f*3.1,seed+7));
    };
    mound(b,pos,[w,d],high,(X,H,Z,up)=>{
      const fine=cloud(X*f*8,Z*f*8,seed+3,3),hollow=ridge(X*f,Z*f,seed)-.45;
      const rock=lit(colour,.62+.34*smooth(.25,.8,up)+.40*fine+.42*hollow+.07*sin(H*.05+4*fine));
      if(!snow)return rock;
      const cover=smooth(-.09,.07,H/h-share+.30*fine+.25*hollow)*smooth(.16,.36,up+.12*fine);
      return blend(rock,lit(snow,.92+.12*fine+.10*hollow),cover);
    },64,24);
  }
};

Object.assign(land,require('./Showpieces.cjs')({KINDS,clad,dice,noise,cloud,ridge,smooth,blend,lit,clamp}));

let open=false;
// Runs one part of the core with the calls above. Other builders of the core never see them.
function stage(build) {
  if(!CT.craft||open)return build();
  open=true;
  Object.assign(MeshBuilder.prototype,craft);
  try { return build(); }
  finally { Object.assign(MeshBuilder.prototype,plain);open=false; }
}
// Lit panes and lamps are glass. Without a material they would get the rain streaks of a wall, which look like timber.
function glaze(v) {
  for(let i=6;i<v.length;i+=9)if(v[i]<2)v[i]=min(v[i],1)+2*KINDS.gloss;
}
// Every backdrop comes from a theme or from addUltraSet.
function install() {
  const themeOf=CT.stageTheme,ultra=CT.addUltraSet;
  CT.stageTheme=level=>{
    const theme=themeOf(level)||Art.themes[level.theme];
    return {...theme,buildBackdrop:(...a)=>stage(()=>theme.buildBackdrop(...a))};
  };
  CT.addUltraSet=view=>{
    const out=stage(()=>ultra(view));
    for(const {side} of view.ultraSet?.sides||[])for(const n of side.children)if(n.name==='lamplight')glaze(n.mesh.data);
    return out;
  };
}
module.exports={land,stage,install,craft,plain,KINDS,SPAN,STEP};

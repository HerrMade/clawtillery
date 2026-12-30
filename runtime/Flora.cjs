'use strict';
// Plants and stones modelled in Blender, see Tools/Flora/Flora.py. Only Ultra uses them. Every
// other grade keeps the light shapes of the core. Placement stays with the core as well: the
// models replace meshes and never draw from a random stream, so a match looks and plays the
// same for everyone.
const DATA=require('./Flora.json');
const {trinket,trinkets}=require('./Trinkets.cjs');
const POINT=12,memo=new Map(),meshes=new Map();
// Decodes one model on first use: positions, normals and colours per point, and the triangles.
function model(name) {
  if(!memo.has(name)) {
    const [count,reach,text]=DATA[name],raw=Buffer.from(text,'base64'),points=[];
    for(let i=0;i<count;i++) {
      const k=i*POINT;
      points.push([[0,2,4].map(a=>raw.readInt16LE(k+a)/32767*reach),[6,7,8].map(a=>raw.readInt8(k+a)/127),[9,10,11].map(a=>raw[k+a]/255)]);
    }
    const ids=Array.from({length:(raw.length-count*POINT)/2},(_,i)=>raw.readUInt16LE(count*POINT+i*2));
    memo.set(name,{points,ids});
  }
  return memo.get(name);
}
// The triangles of a model with only a share of its leaves. A leaf is a small piece of its own; larger
// pieces are the core of a bush or the inner skirts of a fir and stay with heart.
const thinned=new Map();
// The leaves stand in the order of a spiral, so an even step would shave whole sides.
const spread=n=>{const v=Math.sin(n*12.9898+4.1)*43758.5453;return v-Math.floor(v);};
function thin(name,share,heart) {
  const key=[name,share,heart].join();
  if(!thinned.has(key)) {
    const {points,ids}=model(name),up=points.map((_,i)=>i),top=i=>up[i]===i?i:up[i]=top(up[i]),seen=new Map(),parts=new Map();
    points.forEach(([p],i)=>{const k=p.join();if(seen.has(k))up[top(i)]=top(seen.get(k));else seen.set(k,i);});
    for(let i=0;i<ids.length;i+=3){up[top(ids[i])]=top(ids[i+1]);up[top(ids[i+2])]=top(ids[i+1]);}
    for(let i=0;i<ids.length;i+=3){const k=top(ids[i]);if(!parts.has(k))parts.set(k,[]);parts.get(k).push(ids[i],ids[i+1],ids[i+2]);}
    let leaf=0;
    thinned.set(key,[...parts.values()].filter(part=>part.length>18?heart:spread(leaf++)<share).flat());
  }
  return thinned.get(key);
}
const unit=n=>{const l=Math.hypot(...n)||1;return n.map(v=>v/l);};
// Appends a model to a mesh builder: scaled per axis, turned about Y and moved. dye may repaint a point.
function plant(b,name,[x,y,z],[sx,sy,sz],yaw=0,dye=c=>c,ids=model(name).ids) {
  const {points}=model(name),c=Math.cos(yaw),s=Math.sin(yaw);
  const done=points.map(([p,n,colour])=>{
    const px=p[0]*sx,pz=p[2]*sz,[nx,ny,nz]=unit([n[0]/sx,n[1]/sy,n[2]/sz]);
    return [[x+px*c+pz*s,y+p[1]*sy,z-px*s+pz*c],[nx*c+nz*s,ny,nz*c-nx*s],dye(colour)];
  });
  for(const i of ids)b.vert(...done[i]);
}
const blend=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const shade=(c,l)=>c.map(v=>Math.min(1,v*l));
const flora={
  // Same arguments as the folded blade of the dioramas: root, heading, reach, rise and half width.
  leaf(b,[x,y,z],heading,reach,rise,half,dark,light,name='blade') {
    if(!rise)rise=.01;
    plant(b,name,[x,y,z],[reach,rise,half],-heading,c=>shade(blend(dark,light,c[0]),c[1]));
  },
  palm:(b,pos,height,yaw)=>plant(b,'palm',pos,[height,height,height],yaw),
  // With a share below one only that part of the leaves grows, for trees that stand in large numbers.
  // Such a fir comes without its inner skirts, and a bush around solid ground can do without its core.
  fir:(b,pos,height,yaw,snow,share=1)=>{
    const name=snow?'firsnow':'fir';
    plant(b,name,pos,[height,height,height],yaw,c=>c,share<1?thin(name,share,false):undefined);
  },
  crown:(b,pos,[w,h,d],yaw,colour,share=1,heart=true)=>plant(b,'bush',pos,[w,h,d],yaw,c=>shade(colour,c[1]*1.12),share<1?thin('bush',share,heart):undefined),
  // Shared mesh of a scattered model.
  mesh(name) {
    if(!meshes.has(name)) {
      const b=new CT3D.MeshBuilder();
      plant(b,name,[0,0,0],[1,1,1]);
      meshes.set(name,b.build());
    }
    return meshes.get(name);
  },
  // The two garden details of a map. Without a model the core builds its own.
  sprout(id,variant) {
    const name={backyard:['marigold'],market:['marigold'],rooftops:['potted'],pirates:['agave'],
      aquarium:['coralgold','coralred'],winter:['sprig','sprig']}[id]?.[variant];
    return name&&flora.mesh(name);
  }
};
const PROPS={grass:'grass',daisy:'daisy',toadstool:'toadstool'};
// Exchanges the scattered plants, stones and small things of a finished view.
function dress(view) {
  const theme=view.state.level.theme,swap=new Map();
  const details={backyard:[,'daisylet','poppy'],harbor:['pebbles']}[theme]||[];
  details.forEach((name,variant)=>swap.set(Art.groundDetail(theme,variant).mesh,flora.mesh(name)));
  if(theme==='kitchen')['sprinkles','biscuit'].forEach((name,variant)=>swap.set(Art.groundDetail(theme,variant).mesh,trinket(name)));
  for(const cell of view.cells.values())for(const p of cell) {
    const fresh=swap.get(p.mesh);
    if(fresh){p.mesh=fresh;view.meshes.add(fresh);}
  }
  for(const {node} of view.props) {
    const fresh=PROPS[node.name]?flora.mesh(PROPS[node.name]):trinkets.includes(node.name)?trinket(node.name):null;
    if(fresh){node.mesh=fresh;view.meshes.add(fresh);}
  }
}
module.exports={flora,dress,model,names:Object.keys(DATA)};

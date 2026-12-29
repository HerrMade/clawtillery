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
const unit=n=>{const l=Math.hypot(...n)||1;return n.map(v=>v/l);};
// Appends a model to a mesh builder: scaled per axis, turned about Y and moved. dye may repaint a point.
function plant(b,name,[x,y,z],[sx,sy,sz],yaw=0,dye=c=>c) {
  const {points,ids}=model(name),c=Math.cos(yaw),s=Math.sin(yaw);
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
  fir:(b,pos,height,yaw,snow)=>plant(b,snow?'firsnow':'fir',pos,[height,height,height],yaw),
  crown:(b,pos,[w,h,d],yaw,colour)=>plant(b,'bush',pos,[w,h,d],yaw,c=>shade(colour,c[1]*1.12)),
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

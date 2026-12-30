'use strict';
// CT.View owns the original camera director, animation clocks, rig poses, and
// terrain meshing. The GPU and all draw calls belong to Unreal.
global.window=globalThis;
for (const name of 'gl art coats forge util matinee express dredge levels terrain rules sim ai mesher view scenery salvage dioramas atmosphere spectacle toyart worldlife armory signatures aftermath'.split(' ')) require('./core/'+name);
const {flora,dress}=require('./Flora.cjs');
const facades=require('./Facades.cjs');
const {furnish}=require('./Props.cjs');
facades.install();
const skip=()=>{};
const MESHER=Symbol('native mesher'),STAGE=Symbol('native stage details'),PARTS=Symbol('parts of props');
// Every entry of level.props goes off when a blast reaches it, see Arcade.blast in core/rules.js.
// Each one wears the same warning band: slanted stripes and plates with a burst. Fixtures, shelf
// bottles and the rest of the scenery never explode and stay bare. The band is ordinary opaque
// geometry around the prop, so walls hide it, and it has no part in collision or damage.
// Lengths are world units. HEIGHT is the middle of the band as a share of the prop, clear of
// handles, labels and badges.
const HEIGHT={barrel:.82,stein:.72,bottle:.51,food:.78,ball:.5,vase:.47,duck:.3,shelf:.66,glass:.5,tree:.175};
const SIGNAL=[1,.76,.06],INK=[.035,.03,.05];
const SPOKES=24,STEP=2*Math.PI/SPOKES;
const SPOKE=Array.from({length:SPOKES},(_,j)=>[Math.cos(j*STEP),Math.sin(j*STEP)]);
// How far a mesh reaches from its axis along each spoke, between two heights.
// grip leaves out the handle of a stein where it stands off, so the band stays on the mug.
function girth({data},[sx,sy,sz],low,high,grip) {
  const reach=new Float64Array(SPOKES);
  const touch=(x,z)=>{
    if(grip&&x>.95&&Math.abs(z)<.1)return;
    for(let j=0;j<SPOKES;j++)reach[j]=Math.max(reach[j],x*sx*SPOKE[j][0]+z*sz*SPOKE[j][1]);
  };
  for(let i=0;i<data.length;i+=27)for(let k=0;k<3;k++) {
    const a=i+9*k,b=i+9*((k+1)%3),from=data[a+1]*sy,to=data[b+1]*sy;
    if(from>=low&&from<=high)touch(data[a],data[a+2]);
    for(const y of [low,high])if((from<y)!==(to<y)) {
      const t=(y-from)/(to-from);
      touch(data[a]+t*(data[b]-data[a]),data[a+2]+t*(data[b+2]-data[a+2]));
    }
  }
  return reach;
}
// Part of a polygon [along, height] beyond an edge, or before it with sign -1.
const clip=(shape,edge,sign)=>shape.flatMap((p,i)=>{
  const q=shape[(i+1)%shape.length],a=sign*(p[0]-edge),b=sign*(q[0]-edge),kept=a>=0?[p]:[];
  if((a<0)!==(b<0))kept.push([edge,p[1]+a/(a-b)*(q[1]-p[1])]);
  return kept;
});
function hazardBand(mesh,scale,kind) {
  // Preserve the signal and its symbol at shooting distance. The actual label
  // (wood, enamel or foil) remains visible below a narrow safety seal.
  const b=new CT3D.MeshBuilder(),h=scale[1],tall=CT.clamp(.081*h,2.4,4.1),size=CT.clamp(.18*h,4.4,6);
  const seal=kind==='barrel'||kind==='stein'?12:kind==='bottle'?6:8;
  // On a low can the plates would stick out at the top, so the whole band moves down a little.
  const mid=Math.min(h*(HEIGHT[kind]??.5),h-.95*size),low=mid-tall/2,grip=kind==='stein',reach=girth(mesh,scale,low,low+tall,grip);
  const fan=(points,color,n)=>{for(let i=2;i<points.length;i++)b.tri(points[0],points[i-1],points[i],color,n,n,n);};
  // Corner j lies between the spokes j and j+1. The rims close the gap where the prop is narrower.
  const corners=SPOKE.map(([c,s],j)=>{
    const near=reach[j]+.5,next=reach[(j+1)%SPOKES]+.5,t=(next-near*Math.cos(STEP))/Math.sin(STEP);
    const x=near*c-t*s,z=near*s+t*c,a=(j+.5)*STEP;
    return {x,z,ix:x-2.2*Math.cos(a),iz:z-2.2*Math.sin(a)};
  });
  // On a box most faces shrink to its rounded edges. The gap of .5 keeps every one longer than zero.
  const faces=corners.map((to,j)=>{
    const from=corners[(j+SPOKES-1)%SPOKES];
    return {from,to,n:[SPOKE[j][0],0,SPOKE[j][1]],len:Math.hypot(to.x-from.x,to.z-from.z)};
  });
  // An even number of stripes, so the pattern closes.
  const around=faces.reduce((sum,f)=>sum+f.len,0),stripe=around/(2*Math.max(4,Math.round(around/14)));
  let start=0;
  for(const {from,to,n,len} of faces) {
    const end=start+len,at=([u,y])=>{
      const t=(u-start)/len;
      return [from.x+t*(to.x-from.x),low+y,from.z+t*(to.z-from.z)];
    };
    for(let k=Math.floor((start-tall)/stripe);k*stripe<end;k++) {
      const u=k*stripe,shape=[[u,0],[u+stripe,0],[u+stripe+tall,tall],[u+tall,tall]];
      fan(clip(clip(shape,start,1),end,-1).map(at),k&1?INK:SIGNAL,n);
    }
    for(const [y,up] of [[low,-1],[low+tall,1]])
      fan([[from.x,y,from.z],[to.x,y,to.z],[to.ix,y,to.iz],[from.ix,y,from.iz]],INK,[0,up,0]);
    start=end;
  }
  // Four plates between the badges of a round prop, or on the faces of a box that are wide enough.
  const face=girth(mesh,scale,mid-size,mid+size,grip);
  for(let j=face[3]<1.15*Math.min(face[0],face[6])?3:0;j<SPOKES;j+=6) {
    if(face[(j+6)%SPOKES]+face[(j+18)%SPOKES]<2*size)continue;
    const [c,s]=SPOKE[j],n=[c,0,s],front=Math.max(face[j],reach[j])+1;
    const at=(u,v,d)=>[c*(front+d)-s*u*size,mid+v*size,s*(front+d)+c*u*size];
    const star=(count,radius,d,color)=>{
      const rim=Array.from({length:count},(_,i)=>{
        const a=(i+.5)*2*Math.PI/count;
        return [radius(i)*Math.cos(a),radius(i)*Math.sin(a)];
      });
      rim.forEach((p,i)=>fan([at(0,0,d),at(...p,d),at(...rim[(i+1)%count],d)],color,n));
      return rim;
    };
    const sign=(d,...points)=>fan(points.map(p=>at(...p,d)),INK,n);
    star(seal,()=>1,0,INK).forEach(([u,v],i,rim)=>{
      const [U,V]=rim[(i+1)%seal],x=(u+U)/2,y=(v+V)/2,len=Math.hypot(x,y);
      fan([at(u,v,0),at(U,V,0),at(U,V,-3),at(u,v,-3)],INK,[-s*x/len,y/len,c*x/len]);
    });
    star(seal===12?16:12,i=>i%2?.59:.88,.45,SIGNAL);
    sign(.85,[-.13,.4],[.13,.4],[.08,-.08],[-.08,-.08]);
    sign(.85,[-.1,-.17],[.1,-.17],[.1,-.37],[-.1,-.37]);
  }
  return b.build();
}
// The band hangs below the mesh of its prop, so it shares its place, its fall and its cover, and
// Sight in Scene.cjs thins both together. Props of the same kind and size share one mesh.
function markHazards(view,scene) {
  const {props}=view.state.level,made=new Map();
  scene.hazards=scene.props.map((root,i)=>{
    const body=root.children[0],{mesh,scale}=body,{kind}=props[i],size=scale.join();
    if(!made.has(mesh))made.set(mesh,new Map());
    const bands=made.get(mesh);
    if(!bands.has(size))bands.set(size,hazardBand(mesh,scale,kind));
    const band=new CT3D.Node('hazard band',bands.get(size));
    band.scale=scale.map(x=>1/x);band.castShadow=false;band.emissive=.1;
    body.add(band);view.track(band);
    return {root,body,band,clear:body.alpha};
  });
}
// The core clears the scenery in front of the cat whose turn it is. A cat thrown behind a counter or a palm
// stayed hidden for her whole flight, although the lens follows her. near keeps the way to her closed, or
// everything between two ends of the map would vanish for a moment. width is the free lane, short its end.
const FLIGHT={near:260,width:6,short:10,step:6};
function clearFlight(view,{props,decals},hide=n=>{n.visible=false;}) {
  const {state,director,camera:{pos}}=view;
  if(view.overview||director.mode!=='knockback')return;
  const cat=state.cats.find(c=>c.id===director.knocked&&c.alive);
  if(!cat)return;
  const way=[cat.x-pos[0],cat.y+4-pos[1],cat.z-pos[2]],far=Math.hypot(...way),end=far-FLIGHT.short;
  if(far>FLIGHT.near||end<=0)return;
  const {level}=state,flat=Math.hypot(way[0],way[2])**2||1;
  const hides=(p,index)=>{
    const dx=p.x-pos[0],dz=p.z-pos[2],t=Math.max(0,Math.min(1,(dx*way[0]+dz*way[2])/flat));
    if(Math.hypot(dx-way[0]*t,dz-way[2]*t)>p.r*1.5+FLIGHT.width)return false;
    for(let d=0;d<end;d+=FLIGHT.step)
      if(CT.Levels.contact(state,...pos.map((v,i)=>v+way[i]*d/far),FLIGHT.width,null,index))return true;
    return false;
  };
  props.forEach((n,i)=>{const node=n.children[0];if(node.visible&&hides(level.props[i],i))hide(node);});
  for(const n of decals) {
    const {cover,branches}=n.userData;
    if(n.visible&&(branches||(cover?[cover]:[])).some(p=>{
      const i=level.fixtures?.indexOf(p)??-1;
      return i>=0&&hides(p,level.props.length+i);
    }))hide(n);
  }
}
// A cat is past a bottle within a few pictures, walking or thrown, and the bottle blinked. What made way for her,
// here or in the core, comes back after it has been out of the way for this many seconds, also when the lens has
// left her by then. A lens that jumps, or the map, shows another place where nothing has to be missing.
const AWAY={hold:.6,cut:90};
function keepAway(view,scene) {
  const {clock,camera:{pos}}=view,away=scene.away||=new Map(),last=scene.lens||pos;
  scene.lens=[...pos];
  if(view.overview||Math.hypot(...pos.map((v,i)=>v-last[i]))>AWAY.cut)away.clear();
  for(const n of [...scene.props.map(p=>p.children[0]),...scene.decals])if(!n.visible)away.set(n,clock);
  clearFlight(view,scene,n=>{n.visible=false;away.set(n,clock);});
  for(const [n,since] of away) {
    if(clock-since<AWAY.hold)n.visible=false;
    else away.delete(n);
  }
}
class NativeView extends CT.View {
  get mesher() { return this[MESHER]; }
  set mesher(mesher) {
    if(mesher&&!mesher.tiles.size) mesher.tileSpan/=2;
    this[MESHER]=mesher;
  }
  // The core mounts the props of a stage with its first update.
  get stageDetails() { return this[STAGE]; }
  set stageDetails(scene) {
    if(scene) {
      this[PARTS]=this.ultra?furnish(this,scene):[];
      markHazards(this,scene);
    }
    this[STAGE]=scene;
  }
  update(...args) {
    super.update(...args);
    this.courtyard?.refresh();
    if(this[STAGE])keepAway(this,this[STAGE]);
    // A prop that broke or lost its ground cannot go off any more. Opacity is not inherited.
    for(const {root,body,band,clear} of this[STAGE]?.hazards||[]) {
      band.visible=root.userData.fall==null;
      band.alpha=body.alpha/clear;
    }
    for(const {body,part,clear} of this[PARTS]||[])part.alpha=body.alpha/clear;
  }
}
// The core clears its scatter from every named map as soon as the stage is up. The meadows of the farm keep theirs,
// planks, straw and brick stay bare, also under the rim of a tuft. Ultra only, like the gardens themselves.
const {gardens}=CT;
CT.gardens=function(view,id) {
  gardens(view,id);
  const lawn={hirnsdorf:4,casa:4,hdorf:4,b54:0,tankstelle:5}[id];
  if(lawn==null)return;
  const {material}=view.state.level;
  const rim=[[0,0],[9,0],[-9,0],[0,9],[0,-9]];
  for(const cell of view.cells.values())for(const p of cell)
    if(rim.every(([x,z])=>material(p.x+x,p.y-2,p.z+z)===lawn))p.diorama=true;
};
// The two landing stages of the pirate island are planks. Pebbles and litter end up there, plants do not grow.
function sweep(view) {
  const {id,material}=view.state.level;
  if(id!=='pirates')return;
  for(const [key,cell] of view.cells) {
    const kept=cell.filter(p=>!(p.grass||p.diorama)||material(p.x,p.y-2,p.z)<2);
    if(kept.length)view.cells.set(key,kept);
    else view.cells.delete(key);
  }
}
function createView(sim,quality='ultra') {
  const renderer={project:CT3D.Renderer.prototype.project,canvas:{clientWidth:1920,clientHeight:1080,width:1920,height:1080},cinematic:quality==='ultra',
    gl:{createTexture:()=>({}),bindTexture:skip,texParameteri:skip,texStorage2D:skip,texSubImage2D:skip,deleteTexture:skip,pixelStorei:skip},
    disposeMesh:skip,disposePost:skip};
  // Read by leaf(), palm() and pine() of the core while the stage is built.
  CT.flora=quality==='ultra'?flora:null;
  CT.craft=quality==='ultra'?facades.land:null;
  const v=new NativeView(renderer,sim,{quality});
  sweep(v);
  v.courtyard=CT.installCourtyard(v);
  if(v.ultra)dress(v);
  v.mesher.update(v.camera.pos,Infinity);
  v.ready=true;
  return v;
}
module.exports={createView,clearFlight,keepAway};
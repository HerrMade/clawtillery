'use strict';
// Water, shore, broken cover and map edge as Unreal receives them, on low and on better graphics.
// Runs the real Host and reads the records and geometry files that ClawStage.cpp draws.
// The shore growth of ClawForeshore.cpp is native and cannot run here. The first test only holds
// the contract it relies on: a flood arrives as one lifted water record, without any new terrain.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {RECORD}=require('../runtime/Scene.cjs');
const {CT,CT3D}=globalThis;
// Every option is fixed, so each run starts from the same island.
const RULES={seed:476,players:4,catsPerTeam:4,bots:0,retreat:5,mode:'classic',scheme:'standard',weather:'auto',
  sky:'auto',safeStart:false,tideRule:'draw',funLoot:false,crateRate:0,suddenDeath:1,voice:'off'};
const WATER=1,TERRAIN=4;
// Half the sea in game units. Twice that is SeaSpan in ClawHinterland.cpp, where the skyline stands.
const HORIZON=11500;

function open(t,level,quality) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-scenery-')),host=new Host(dir);
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  // The calm camera skips the flight over the map, so small details near the cat are drawn as well.
  const frame=(steps,more)=>host.frame({width:1280,height:720,quality,steps,calmCamera:true,...more});
  frame(0,{init:{...RULES,level}});
  const {scene,match:{sim}}=host;
  return {dir,scene,view:scene.view,sim,frame};
}
const settle=({frame})=>{for(let i=0;i<20;i++)frame(4);};
const flags=record=>record.readUInt32LE(76),keyOf=record=>record.readUInt32LE(4);
const records=({scene},flag)=>[...scene.last].filter(([,record])=>flags(record)&flag);
// The last record of a node, or null when Unreal does not draw it.
const sent=({scene},node)=>scene.last.get(scene.instances.get(node))??null;
function sea(game) {
  const found=records(game,WATER);
  assert.equal(found.length,1,'Unreal expects exactly one sea');
  const [[id,record]]=found;
  return {id,record,key:keyOf(record),level:record.readFloatLE(48)};
}
// Ids that a packet moves, adds or removes.
function touched({instances}) {
  const bytes=Buffer.from(instances,'base64'),ids=new Set();
  for(let i=0;i<bytes.length;i+=RECORD)ids.add(bytes.readUInt32LE(i));
  return ids;
}
// Calls visit(x,y,z) for each vertex of a geometry file, placed like Unreal places it.
function vertices({dir},record,visit) {
  const file=fs.readFileSync(path.join(dir,keyOf(record)+'.ctm'));
  const data=new Float32Array(file.buffer.slice(file.byteOffset,file.byteOffset+file.length));
  const m=Array.from({length:12},(_,i)=>record.readFloatLE(8+4*i));
  const at=(i,j)=>m[j]*data[i]+m[3+j]*data[i+1]+m[6+j]*data[i+2]+m[9+j];
  for(let i=0;i<data.length;i+=9)visit(at(i,0),at(i,1),at(i,2));
}
// Loose decoration that Unreal draws right now.
const drawn=game=>[...game.view.props,...game.view.nearby].filter(p=>sent(game,p.node));
// Nothing may stand in the sea or without ground right below its root.
function rooted(game,when) {
  const {terrain,turn}=game.sim,list=drawn(game);
  assert.ok(list.length>0,`${when}: nothing left to check`);
  for(const p of list) {
    const label=`${when}: ${p.node.name} at ${[p.x,p.y,p.z].map(v=>v.toFixed(1))}`;
    assert.ok(p.y>=turn.waterLevel-2,`${label} is under water, sea at ${turn.waterLevel}`);
    assert.ok(Array.from({length:16},(_,k)=>p.y-k/5).some(y=>terrain.solid(p.x,y,p.z)),`${label} floats`);
  }
}
// A free view from the sea on to low ground that the first flood takes, in Unreal units.
function lookout({terrain},strip,water) {
  const crowd=p=>strip.filter(q=>Math.hypot(q.x-p.x,q.z-p.z)<70).length;
  const spots=strip.map(p=>({p,n:crowd(p)})).sort((a,b)=>b.n-a.n);
  for(const {p} of spots)for(let k=0;k<16;k++) {
    const a=k*Math.PI/8,eye=[p.x+110*Math.cos(a),water+45,p.z+110*Math.sin(a)];
    const ray=[p.x-eye[0],p.y-eye[1],p.z-eye[2]],len=Math.hypot(...ray);
    if(terrain.topAt(eye[0],eye[2])>=water||terrain.sphereHit(...eye,12))continue;
    if(terrain.rayCast(eye,ray.map(v=>v/len),len-15))continue;
    const deg=v=>(v*180/Math.PI).toFixed(0),[X,Z,Y]=eye.map(v=>(2*v).toFixed(0));
    return `X=${X} Y=${Y} Z=${Z} Pitch=${deg(Math.asin(ray[1]/len))} Yaw=${deg(Math.atan2(ray[2],ray[0]))}`;
  }
  return 'none found';
}

test('tubes keep their width through every bend, and the coral branches are closed',t=>{
  // The narrowest place between two rings, as a share of the radius. A half turn between them pinches it to zero.
  const waist=(path,seg=5)=>{
    const v=new CT3D.MeshBuilder().tube(path,1,[1,1,1],{seg}).build().data;
    let least=1;
    for(let i=0;i<path.length-1;i++) {
      const p=path[i],q=path[i+1],mid=p.map((c,k)=>(c+q[k])/2),n=q.map((c,k)=>c-p[k]),l=Math.hypot(...n);
      for(let k=0;k<seg;k++) {
        // The first triangle of each side runs from corner k of one ring to corner k + 1 of the next.
        const at=(i*seg+k)*54,a=[v[at],v[at+1],v[at+2]],d=[v[at+45],v[at+46],v[at+47]];
        const m=a.map((c,j)=>(c+d[j])/2-mid[j]),along=m.reduce((s,c,j)=>s+c*n[j]/l,0);
        least=Math.min(least,Math.hypot(...m.map((c,j)=>c-along*n[j]/l)));
      }
    }
    return least;
  };
  for(const s of [-1,1])assert.ok(waist([[s*17,2,0],[s*29,28,5],[s*43,38,7],[s*44,61,9]])>.8,'coral branch pinched');
  const rng=CT.rng(5);
  for(let k=0;k<400;k++) {
    // Bends of up to a quarter turn in any direction, the vertical included.
    const path=[[0,0,0]];
    let d=[rng()-.5,rng()-.5,rng()-.5];
    for(let i=0;i<7;i++) {
      const l=Math.hypot(...d)||1;
      d=d.map(c=>c/l+(rng()-.5)*.7);
      path.push(path[i].map((c,j)=>c+d[j]*9));
    }
    assert.ok(waist(path)>.7,`tube ${k} is pinched to ${waist(path).toFixed(2)}`);
  }
  const game=open(t,'aquarium','ultra'),found=[];
  game.view.root.traverse(n=>{if(n.name.startsWith('sponge branch'))found.push(n);});
  assert.equal(found.length,8);
  for(const {mesh:{data:v}} of found) {
    let top=0;
    for(let i=0;i<v.length;i+=9)top=Math.max(top,v[i+1]);
    // The tip of a closed branch is a point, that of an open one a ring.
    const tip=[];
    for(let i=0;i<v.length;i+=9)if(v[i+1]>top-1&&v[i]>0)tip.push(v[i]);
    assert.ok(Math.max(...tip)-Math.min(...tip)<1,'coral branch open at the top');
  }
});

test('harbor: a flood lifts the water and resends no terrain',t=>{
  const game=open(t,'harbor','ultra'),{sim,frame}=game,{waterLevel:dry}=sim.level;
  settle(game);
  const before=sea(game),land=records(game,TERRAIN);
  assert.equal(before.level,dry);
  assert.ok(land.length>0);
  for(let turns=0;sim.turn.round<2;turns++) {
    assert.ok(turns<8,'the second round never starts');
    sim.turn.phase='settle';sim._nextTurn();
  }
  const {waterLevel:wet}=sim.turn;
  assert.ok(wet>dry,'no flood');
  // Grass is planted from 15 Unreal units above the sea. The flood has to take some of that ground,
  // otherwise this map would not show growth that stays behind.
  const strip=sim.terrain.surfacePoints(20).filter(p=>p.ny>.7&&p.y>dry+7.5&&p.y<wet);
  assert.ok(strip.length>0,'no planted ground below the new waterline');
  t.diagnostic(`Camera for the visual check, harbor, seed ${RULES.seed}: ${lookout(sim,strip,dry)}`);

  const packet=frame(1),after=sea(game),moved=touched(packet),keys=new Set([after.key]);
  assert.equal(after.level,wet);
  assert.deepEqual([after.id,after.key],[before.id,before.key],'the flood replaced the sea');
  assert.ok(moved.has(after.id));
  for(const [id,record] of land) {
    keys.add(keyOf(record));
    assert.ok(!moved.has(id),`the flood resent terrain part ${id}`);
  }
  assert.deepEqual(packet.assets.filter(key=>keys.has(key)),[],'the flood rebuilt geometry');
  // A resting sea costs nothing.
  assert.ok(!touched(frame(1)).has(after.id),'the resting sea is sent again');
});

for(const quality of ['low','ultra']) {
  test(`harbor (${quality}): no loose decoration outlives its ground or stands in the sea`,t=>{
    const game=open(t,'harbor',quality),{view,sim,frame}=game,{terrain}=sim;
    settle(game);
    rooted(game,'start');
    const shown=()=>view.props.filter(p=>sent(game,p.node)),first=shown();
    assert.ok(first.length>=8,`only ${first.length} props drawn`);

    // One prop is hit. The ground of another one is dug away without a blast, like in sim._physics.
    const hit=first[0],gap=p=>Math.hypot(p.x-hit.x,p.z-hit.z),dug=first.reduce((a,b)=>gap(b)>gap(a)?b:a);
    assert.ok(gap(dug)>150);
    sim.explode(hit.x,hit.y,hit.z,40,0);
    terrain.carve(dug.x,dug.y-2,dug.z,24);
    frame(1);
    for(const [p,how] of [[hit,'blown up'],[dug,'dug out']]) {
      assert.ok(!terrain.solid(p.x,p.y-2,p.z),`the ground is not ${how}`);
      assert.equal(sent(game,p.node),null,`${p.node.name} stays although it was ${how}`);
    }
    rooted(game,'after the craters');

    // The same field that a sudden death round raises. High enough to take half of the props.
    const left=shown(),heights=left.map(p=>p.y).sort((a,b)=>a-b);
    const level=heights[heights.length>>1]+4,sunk=left.filter(p=>p.y<level-2);
    assert.ok(sunk.length>0&&sunk.length<left.length);
    sim.turn.waterLevel=level;
    frame(0);
    assert.ok(Math.abs(sea(game).level-level)<1e-3);
    for(const p of sunk)assert.equal(sent(game,p.node),null,`${p.node.name} stays below the flood`);
    rooted(game,'after the flood');
  });

  test(`aquarium (${quality}): broken glass raises the sea at once and leaves no cover standing`,t=>{
    const game=open(t,'aquarium',quality),{view,sim,frame}=game,{props,waterLevel:dry}=sim.level;
    settle(game);
    const bodies=view.stageDetails.props.map(root=>root.children[0]);
    const i=props.findIndex((p,k)=>p.kind==='glass'&&sent(game,bodies[k])),p=props[i];
    assert.ok(p,'no glass drawn');
    assert.equal(sea(game).level,dry);
    sim.explode(p.x,p.y+p.h/2,p.z,4,0);
    // Fuse, chain reaction and the fall of .73 seconds.
    for(let k=0;k<45;k++)frame(2);
    assert.ok(sim.broken.includes(i));
    assert.equal(sim.pendingBreaks.length,0);
    assert.equal(sim.turn.round,1);
    assert.ok(sim.turn.waterLevel>dry,'the glass held no water');
    assert.equal(sea(game).level,sim.turn.waterLevel);
    props.forEach((q,k)=>{
      if(sim.broken.includes(k)||!CT.Levels.supported(sim,q))
        assert.equal(sent(game,bodies[k]),null,`${q.kind} ${k} stays without a collider`);
    });
  });
}

test('harbor: every quality ends at the same horizon and hides the map edge under water',t=>{
  let shore;
  for(const quality of ['low','medium','high','ultra']) {
    const game=open(t,'harbor',quality),{width,depth,waterLevel}=game.sim.level,{nx,nz,C}=game.sim.terrain;
    const box=(list,visit)=>{
      const low=[Infinity,Infinity,Infinity],high=low.map(v=>-v);
      for(const [,record] of list)vertices(game,record,(...v)=>{
        visit?.(...v);
        for(let j=0;j<3;j++){low[j]=Math.min(low[j],v[j]);high[j]=Math.max(high[j],v[j]);}
      });
      return {low,high};
    };
    assert.deepEqual(box([[0,sea(game).record]]),{low:[width/2-HORIZON,waterLevel,depth/2-HORIZON],
      high:[width/2+HORIZON,waterLevel,depth/2+HORIZON]},quality);
    const right=(nx-1)*C,back=(nz-1)*C;
    let rim=-Infinity;
    const land=box(records(game,TERRAIN),(x,y,z)=>{if(Math.min(x,z,right-x,back-z)<C)rim=Math.max(rim,y);});
    assert.ok(land.low[0]>=0&&land.low[2]>=0&&land.high[0]<=right&&land.high[2]<=back,`${quality}: terrain beyond the map`);
    assert.ok(Number.isFinite(rim)&&rim<waterLevel,`${quality}: cut ground above the sea, ${rim}`);
    shore??=land;
    assert.deepEqual(land,shore,`${quality}: different coast`);
  }
});

test('the bows on the presents are round and closed',t=>{
  const game=open(t,'winter','ultra'),bows=[];
  game.view.root.traverse(n=>{if(n.name==='satin bow')bows.push(n);});
  assert.equal(bows.length,4);
  // Fabric draws upright fibres. On a flat face they read as timber.
  const v=bows[0].mesh.data,edges=new Map(),spots=[];
  // Seams meet with a tiny rounding error, so corners count as one by distance.
  const at=i=>{
    const k=spots.findIndex(s=>Math.hypot(v[i]-s[0],v[i+1]-s[1],v[i+2]-s[2])<.02);
    return k<0?spots.push([v[i],v[i+1],v[i+2]])-1:k;
  };
  let flat=0;
  for(let i=0;i<v.length;i+=27) {
    const [a,b,c]=[i,i+9,i+18].map(k=>[v[k],v[k+1],v[k+2]]),u=b.map((q,k)=>q-a[k]),w=c.map((q,k)=>q-a[k]);
    if([a,b,c].every(([x,,z])=>Math.abs(x)<16&&Math.abs(z)<20))
      flat=Math.max(flat,Math.hypot(u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0])/2);
    for(const [p,q] of [[i,i+9],[i+9,i+18],[i+18,i]]) {
      const key=[at(p),at(q)].sort().join('|');
      edges.set(key,{n:(edges.get(key)?.n||0)+1,x:Math.abs(v[p]),length:Math.hypot(v[p]-v[q],v[p+1]-v[q+1],v[p+2]-v[q+2])});
    }
  }
  assert.ok(flat<120,`the knot has a flat face of ${flat.toFixed(0)}`);
  // A tube has no caps. Its ends may only be open inside the knot or in a tip.
  const hole=[...edges.values()].filter(e=>e.n===1&&e.x>16&&e.length>1);
  assert.equal(hole.length,0,`${hole.length} open edges at the end of the ribbon`);
});
test('bath: the tap above the rim never covers the cat below it',t=>{
  const {view,sim,frame}=open(t,'bath','low');
  for(let i=0;i<75;i++)frame(3);
  const cat=sim.activeCat(),tap=view.root.find('tap-1'),[x,y,z]=tap.pos;
  let covered=0,shown=0;
  for(const [dx,dz] of [[0,-70],[70,0],[0,70],[-70,0]])for(let turn=0;turn<8;turn++) {
    Object.assign(cat,{x:x+dx,z:z+dz,y:sim.terrain.topAt(x+dx,z+dz)+9.5,vx:0,vy:0,vz:0,grounded:true,state:'idle',yaw:turn*Math.PI/4});
    let eye;for(let i=0;i<16;i++)eye=frame(3).camera.pos;
    if(sim.turn.catId!==cat.id||sim.turn.phase!=='aim')break;
    // The round base and the cross of the tap, a little smaller than drawn.
    let hit=false;
    for(let k=1;k<200;k++) {
      const u=k/200,a=Math.abs(eye[0]+u*(cat.x-eye[0])-x),b=Math.abs(eye[2]+u*(cat.z-eye[2])-z),h=eye[1]+u*(cat.y+4-eye[1])-y;
      hit||=h>1&&h<13&&Math.hypot(a,b)<37||h>15&&h<27&&(a<42&&b<10||b<42&&a<10);
    }
    if(hit){covered++;assert.equal(tap.visible,false,`tap hides the cat at ${dx},${dz} heading ${turn}`);}
    else shown+=tap.visible;
  }
  assert.ok(covered>0,'no view had the tap in the way');
  assert.ok(shown>0,'the tap is never drawn');
  t.diagnostic(covered+' covered views, tap drawn in '+shown);
});
for(const [quality,level,pos,subject] of [['ultra','orbit',[7,519,2010],[-68,468,1896]],['low','winter',[1186,283,1591],[1291,232,1678]]])
test(`${level}/${quality}: scenery beyond the edge stays in the picture until it is in the way`,t=>{
  const {scene,view,frame}=open(t,level,quality);
  for(let i=0;i<20;i++)frame(4);
  const {sides}=view.ultraSet||view.lowSet,tick=view.ultra?CT.tickUltraSet:CT.tickLowSet,{director}=view;
  const wings=scene.wings,look=(at,on,mode='knockback')=>{
    view.camera.pos=at.slice();director.focus=on.slice();director.mode=mode;tick(view,1/60);
    wings.update(view,{pos:at});
    return sides.map(({side})=>side.visible);
  };
  const core=sides.map(({side,x,z})=>(pos[0]-side.pos[0])*x+(pos[2]-side.pos[2])*z>10),beyond=core.indexOf(false);
  assert.ok(beyond>=0,'the lens is not over the edge');
  const wing=sides[beyond],inward=pos.map((v,k)=>v+30*[wing.x,0,wing.z][k]);
  const all=[true,true,true,true],without=all.map((_,k)=>k!==beyond);
  // Out over the edge behind a thrown cat.
  assert.deepEqual(look(inward,subject),all);
  assert.deepEqual(look(pos,subject),all,'the scenery vanished at the edge');
  // Any corner of a prop is as near as it gets, and a side that is gone does not flicker.
  const node=wing.side.children.find(n=>n.mesh?.count),m=node.worldMatrix(),d=node.mesh.data;
  const corner=CT3D.M4.point(m,[d[0],d[1],d[2]]).slice(0,3),close=corner.map((v,k)=>v+[3,3,3][k]);
  assert.deepEqual(look(close,close),without,'the lens is inside a prop');
  const step=close.map((v,k)=>v+40*[0,1,0][k]);
  assert.deepEqual(look(step,step),without,'the side came back without a cut');
  assert.deepEqual(look(pos,subject),all,'a cut has to bring the side back');
  // A prop between the lens and the cat.
  const middle=[0,1,2].map(k=>(d[k]+d[9+k]+d[18+k])/3),hit=CT3D.M4.point(m,middle).slice(0,3);
  const from=pos,over=hit.map((v,k)=>v+(v-from[k])*.2);
  look(inward,subject);
  assert.equal(look(from,over)[beyond],false,'a prop covers the cat');
  // The opening flight keeps the view of the island free, as before.
  look(inward,subject);
  assert.deepEqual(look(pos,subject,'intro'),core);
  assert.deepEqual(look(pos,subject),core,'a side popped in after the flight');
});

'use strict';
// Run with: node --test Tools/Streifflug91.test.cjs
// The lens follows a shot at a distance and looks at a point that trails behind it. When that point brushed a
// wall or a roof, the lens dropped onto the shot for one picture and stared straight at the ground.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const SIZE={width:1280,height:720},FLOOR=200;
const size=a=>Math.hypot(...a),sub=(a,b)=>a.map((x,i)=>x-b[i]);
// Two flights that never touch the block: along its side, and level over its roof and down behind it.
const WAYS={
 wall:{block:gap=>(x,y,z)=>Math.min(x-600,1000-x,z-(800+gap),400-y),at:way=>[500+way,330,800]},
 edge:{block:gap=>(x,y)=>Math.min(x-500,800-gap-x,350-y),at:way=>[500+Math.min(way,300),370-Math.max(0,way-300),800]}
};
function world(t) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-streif-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 h.init({voice:'off',level:'backyard',seed:11,scheme:'mayhem',players:2,catsPerTeam:1,crateRate:0,suddenDeath:999},'low');
 const s=h.match.sim,cat=s.activeCat(),other=s.cats.find(c=>c!==cat);
 Object.assign(s.level,{props:[],fixtures:[]});
 Object.assign(s,{objs:[],broken:[],pendingBreaks:[]});
 Object.assign(s.arena,{effects:[],gates:[]});
 s.terrain.generate((x,y)=>FLOOR-y);
 Object.assign(cat,{x:300,y:FLOOR+9,z:800,vx:0,vy:0,vz:0,yaw:0,grounded:true,state:'idle'});
 Object.assign(other,{x:300,y:FLOOR+9,z:300,vx:0,vy:0,vz:0,grounded:true,state:'idle'});
 const frame=(steps,...inputs)=>h.frame({steps,...SIZE,inputs});
 for(let i=0;i<400&&s.turn.phase!=='aim';i++)frame(1);
 s.turn.weapon='yarnRocket';cat.pitch=.5;
 frame(1,{key:'LeftMouseButton',down:true});
 for(let i=0;i<20;i++)frame(1);
 frame(1,{key:'LeftMouseButton',down:false});
 for(let i=0;i<30&&!s.objs.length;i++)frame(1);
 const shot=s.objs.find(o=>o.kind==='proj');
 assert.ok(shot,'geschossen');
 return {h,s,shot,frame};
}
// Distance of the lens from the point it looks at, picture by picture.
function follow({h,s,shot,frame},{block,at},gap,speed,steps) {
 s.terrain.generate((x,y,z)=>Math.max(FLOOR-y,block(gap)(x,y,z)));
 const seen=[];
 for(let i=0;i<75;i+=steps) {
  const [x,y,z]=at(i/60*speed),next=at((i+1)/60*speed);
  if(y<FLOOR+12)break;
  Object.assign(shot,{x,y,z,vx:(next[0]-x)*60,vy:(next[1]-y)*60,vz:(next[2]-z)*60,age:.2});
  const {camera}=frame(steps);
  assert.ok(s.objs.includes(shot),'das Geschoss fliegt noch');
  assert.equal(h.scene.view.director.mode,'chase');
  if(i>15)seen.push(size(sub(camera.target,camera.pos)));
 }
 return seen;
}
for(const [name,way] of Object.entries(WAYS))for(const steps of [1,2])
test(`Die Kamera stürzt nicht auf das Geschoss / ${name==='wall'?'an der Wand entlang':'über die Dachkante'}, ${60/steps} Bilder`,t=>{
 const w=world(t);
 for(const speed of [300,500])for(const gap of [2,4,6,9,13]) {
  const seen=follow(w,way,gap,speed,steps),least=Math.min(...seen);
  assert.ok(seen.length>15,'verfolgt');
  assert.ok(least>30,`Abstand ${gap}, Tempo ${speed}: nur ${least.toFixed(0)} Einheiten bis zum Blickpunkt`);
 }
});

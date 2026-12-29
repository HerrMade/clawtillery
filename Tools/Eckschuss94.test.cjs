'use strict';
// Run with: node --test Tools/Eckschuss94.test.cjs
// A shot came to rest below a ledge. The usual place of the lens, high behind the shot, was hidden there. The lens
// went to a free place and was drawn back to the hidden one, over and over until the blast.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const SIZE={width:1280,height:720},FLOOR=200,AT=[700,FLOOR+9,800];
const size=a=>Math.hypot(...a),sub=(a,b)=>a.map((x,i)=>x-b[i]);
// Blocks beside and above the shot, from and to along each axis, and its heading in steps of 30 degrees.
const PLACES={
 roof:{heading:2,blocks:[[-136,8,24,96,-48,0],[-80,0,48,80,16,176],[-48,80,32,112,8,168]]},
 shelf:{heading:7,blocks:[[-40,104,56,128,56,136],[-32,64,56,96,0,128],[-16,96,24,104,-40,56]]}
};
const inside=(blocks,x,y,z)=>Math.max(...blocks.map(b=>Math.min(x-AT[0]-b[0],b[1]-x+AT[0],y-FLOOR-b[2],b[3]-y+FLOOR,z-AT[2]-b[4],b[5]-z+AT[2])));
function world(t) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-eck-'));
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
 s.turn.weapon='hairball';cat.pitch=.5;
 frame(1,{key:'LeftMouseButton',down:true});
 for(let i=0;i<20;i++)frame(1);
 frame(1,{key:'LeftMouseButton',down:false});
 for(let i=0;i<30&&!s.objs.length;i++)frame(1);
 const shot=s.objs.find(o=>o.kind==='proj');
 assert.ok(shot,'shot fired');
 return {h,s,shot,frame};
}
for(const [name,{heading,blocks}] of Object.entries(PLACES))for(const steps of [1,2])
test(`The lens comes to rest beside a shot at rest / ${name}, ${60/steps} pictures`,t=>{
 const {h,s,shot,frame}=world(t),yaw=heading*Math.PI/6,dir=[Math.cos(yaw),Math.sin(yaw)],seen=[];
 s.terrain.generate((x,y,z)=>Math.max(FLOOR-y,inside(blocks,x,y,z)));
 for(let i=0;i<180;i+=steps) {
  // It rolls in and stays.
  const way=Math.max(0,45-i)*4,speed=way?240:0;
  Object.assign(shot,{x:AT[0]-dir[0]*way,y:AT[1],z:AT[2]-dir[1]*way,vx:dir[0]*speed,vy:0,vz:dir[1]*speed,yaw,pitch:0,age:.2,fuse:9,timer:9});
  s.turn.timer=60;
  const {camera}=frame(steps);
  assert.ok(s.objs.includes(shot),'the shot is still there');
  assert.equal(h.scene.view.director.mode,'chase');
  seen.push(camera.pos);
 }
 const rest=seen.slice(Math.ceil(125/steps));
 let far=0;
 for(let i=1;i<rest.length;i++)far=Math.max(far,size(sub(rest[i],rest[i-1])));
 assert.ok(far<2*steps,`the resting picture still moves by ${far.toFixed(1)}`);
 const ray=sub(rest.at(-1),AT),reach=size(ray);
 assert.ok(reach>50,`the lens is only ${reach.toFixed(0)} away`);
 assert.ok(!s.terrain.rayCast(AT,ray.map(v=>v/reach),reach),'the shot is in sight');
});

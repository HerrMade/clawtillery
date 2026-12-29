'use strict';
// Run with: node --test Tools/Mausblick94.test.cjs
// The lens used to ease towards the heading of the mouse and trailed a steady hand by about 36 ms. It now turns with
// the hand in the same tick, while keys, walls and the walking cat still move it gently.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
function world(t) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-blick-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=(steps,...inputs)=>h.frame({steps,width:1280,height:720,inputs});
 h.init({voice:'off',level:'backyard',seed:11,players:2,catsPerTeam:1,bots:0,crateRate:0},'low');
 const s=h.match.sim,cat=s.activeCat(),other=s.cats.find(c=>c!==cat);
 Object.assign(s.level,{props:[],fixtures:[]});
 s.terrain.generate((x,y)=>200-y);
 Object.assign(cat,{x:600,y:209,z:800,vx:0,vy:0,vz:0,yaw:0,grounded:true,state:'idle'});
 Object.assign(other,{x:300,y:209,z:300,vx:0,vy:0,vz:0,grounded:true,state:'idle'});
 for(let i=0;i<500;i++)frame(1);
 assert.equal(s.turn.phase,'aim');
 const seen=f=>{
  const {pos,target}=f.camera,d=target.map((x,i)=>x-pos[i]);
  return {yaw:Math.atan2(d[2],d[0]),rise:Math.asin((pos[1]-cat.y)/Math.hypot(pos[0]-cat.x,pos[1]-cat.y,pos[2]-cat.z)),
   gap:Math.hypot(pos[0]-cat.x,pos[2]-cat.z)};
 };
 return {h,frame,seen};
}
test('the view turns with a steady hand in the same tick and stops with it',t=>{
 const {h,frame,seen}=world(t);
 // The first touch leaves the automatic framing with its shoulder. Let that settle.
 frame(1,{dx:1,dy:0});
 for(let i=0;i<60;i++)frame(1);
 let last=seen(frame(1)).yaw,drawn=0,hand=0;
 for(let i=0;i<70;i++) {
  const moves=i<50,before=h.match.ui.handYaw,{yaw}=seen(frame(1,...(moves?[{dx:12,dy:0}]:[])));
  hand+=h.match.ui.handYaw-before;drawn+=wrap(yaw-last);last=yaw;
  assert.ok(Math.abs(hand-drawn)<.012,`tick ${i}: the view is ${hand-drawn} away from the hand`);
 }
 assert.ok(hand>2,'the hand has moved');
});
test('a flick to the other side goes round the cat, not through it',t=>{
 const {frame,seen}=world(t),rest=seen(frame(1)).gap;
 // From rest, so this is also the very first touch of the mouse.
 for(let i=0;i<30;i++) {
  const {gap}=seen(frame(1,...(i<2?[{dx:390,dy:0}]:[])));
  assert.ok(gap>.8*rest,`tick ${i}: only ${gap} of ${rest} left to the cat`);
 }
});
test('raising the lens answers at once as well and keeps its limits',t=>{
 const {h,frame,seen}=world(t);
 frame(1,{dx:1,dy:0});
 const low=seen(frame(1)).rise,first=seen(frame(1,{dx:0,dy:60})).rise;
 let end=first;
 for(let i=0;i<40;i++)end=seen(frame(1)).rise;
 assert.ok(first-low>.7*(end-low)&&end-low>.1,`${first-low} of ${end-low} in the first tick`);
 for(let i=0;i<20;i++)frame(1,{dx:0,dy:400});
 assert.equal(h.match.ui.cameraTilt,1.04);
 const top=seen(frame(1)).rise;
 assert.ok(Math.abs(seen(frame(1,{dx:0,dy:400})).rise-top)<.01,'pushing against the limit moves nothing');
});
test('a turn by key still sets off gently',t=>{
 const {frame,seen}=world(t);
 frame(1,{dx:1,dy:0});
 for(let i=0;i<20;i++)frame(1);
 frame(1,{key:'W',down:true});
 for(let i=0;i<20;i++)frame(1);
 let last=seen(frame(1)).yaw;const moves=[];
 for(let i=0;i<20;i++){const {yaw}=seen(frame(1,...(i?[]:[{key:'RIGHT',down:true}])));moves.push(Math.abs(wrap(yaw-last)));last=yaw;}
 assert.ok(moves[0]<.6*moves.at(-1),`first tick ${moves[0]}, later ${moves.at(-1)}`);
});

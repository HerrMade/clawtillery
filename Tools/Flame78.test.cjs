'use strict';
// What ClawPyro.cpp gets to know about a jet of the flamethrower, checked with the real game.
// The drawing itself is native and has its own test there: Clawtillery.Pyro.Flame.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Scene}=require('../runtime/Scene.cjs');
const {CT,CT3D}=globalThis;
// Same layout as FJet in ClawPyro.cpp.
const JET=96,ROOM=16,SPOTS=64,REACH=26,WEAPON='flamethrower';
function jets(frame) {
 const data=Buffer.from(frame.jets,'base64');
 assert.equal(data.length%(4*JET),0);
 return Array.from({length:data.length/(4*JET)},(_,i)=>{
   const f=Array.from({length:JET},(_,j)=>data.readFloatLE(4*(JET*i+j)));
   assert.ok(f.every(Number.isFinite),'a jet with a broken number');
   return {from:f.slice(0,3),long:f[3],dir:f.slice(4,7),age:f[7],face:f.slice(8,11),life:f[11],wind:f.slice(12,14),seed:f[14],rest:f[15],
     room:f.slice(ROOM,SPOTS),spots:Array.from({length:8},(_,k)=>f.slice(SPOTS+4*k,SPOTS+4*k+4))};
 });
}
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0),gap=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const along=(p,d,s)=>p.map((x,i)=>x+s*d[i]),end=j=>along(j.from,j.dir,j.long);
// Tavern with seed 476. The active cat stands still with the weapon in its paws.
function stage(t,quality) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-flame-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),step=(steps=1,extra={})=>h.frame({inputs:[],steps,width:1280,height:720,...extra});
 step(0,{quality,init:{level:'tavern',seed:476,players:4,catsPerTeam:4}});
 for(let i=0;i<6;i++)step(8);
 const {sim}=h.match,cat=sim.catById(sim.turn.catId);
 assert.ok(cat?.alive,'no active cat');
 sim.turn.weapon=WEAPON;
 for(let i=0;i<3;i++)step(8);
 // First aim whose jet has the wanted length.
 const aim=fits=>{
   for(const pitch of [0,-.12,.12,-.25,.3,.6,.9])for(let i=0;i<32;i++) {
     const yaw=i*Math.PI/16,f=CT.Arsenal.flame.trace(sim,cat,yaw,pitch);
     if(fits(f.r))return {yaw,pitch,r:f.r};
   }
   assert.fail('no such aim in this level');
 };
 const fire=({yaw,pitch})=>{
   Object.assign(cat,{yaw,pitch});
   CT.Arsenal.fire(sim,WEAPON,cat,1);
   sim.emit({e:'fire',weapon:WEAPON,catId:cat.id,x:cat.x,y:cat.y,z:cat.z,yaw,pitch,power:1});
   return sim.arena.effects.find(f=>f.type===WEAPON);
 };
 return {h,sim,cat,step,aim,fire,scene:h.scene};
}
const WALL=r=>r>=30&&r<=120,FREE=r=>r>=CT.Arsenal.flame.range;

test('a jet starts at the drawn nozzle and ends on the line of the shot',t=>{
 const {step,aim,fire,scene,cat}=stage(t,'ultra');
 const f=fire(aim(FREE)),[j,...more]=jets(step());
 assert.ok(j,'the jet never reached Unreal');
 assert.equal(more.length,0);
 const at=[f.x,f.y,f.z],dir=[f.dx,f.dy,f.dz],tip=end(j);
 assert.ok(gap(tip,along(at,dir,CT.Arsenal.flame.range))<.05,'a free jet does not show the true range');
 assert.ok(dot(j.dir,dir)>.9,'the jet leaves the line of the shot');
 assert.deepEqual(j.face,[0,0,0],'a free jet has no surface');
 assert.ok(j.age>0&&j.age<.05&&Math.abs(j.life-.84)<1e-4,'age '+j.age+', life '+j.life);
 const rig=scene.view.cats.get(cat.id),drawn=rig.equipped===WEAPON&&rig.item&&rig.pivot.visible;
 const muzzle=drawn&&CT3D.M4.point(rig.item.worldMatrix(),[17,3,0]),near=along(at,dir,9);
 // While the paws still turn towards the aim, muzzlePoint falls back to a place before the cat.
 assert.ok(gap(j.from,near)<.05||muzzle&&gap(j.from,muzzle)<.05,'the jet starts neither at the nozzle nor before the cat');
 t.diagnostic(`weapon drawn: ${!!drawn}, start ${gap(j.from,near).toFixed(1)} units beside the plain origin`);
});
test('a wall shortens the jet and tells where the fire can spread',t=>{
 const {sim,step,aim,fire}=stage(t,'ultra'),shot=aim(WALL),f=fire(shot),[j]=jets(step());
 const at=[f.x,f.y,f.z],dir=[f.dx,f.dy,f.dz],tip=end(j),depth=dot(tip.map((x,i)=>x-at[i]),dir);
 assert.ok(gap(tip,along(at,dir,depth))<.05,'the end is beside the line of the shot');
 assert.ok(depth<=shot.r+.01&&depth>=shot.r-2.01,`${depth} units instead of ${shot.r}`);
 assert.ok(!CT.aimSurface(sim).solid(...along(at,dir,depth-.1)),'the fire ends inside the wall');
 assert.ok(Math.abs(Math.hypot(...j.face)-1)<1e-3&&dot(j.face,dir)<0,'the surface does not face the shot');
 assert.ok(j.room.every(x=>x>=1&&x<=REACH),'room out of its range');
 const lit=j.spots.filter(s=>s[3]>0);
 assert.ok(lit.length>=2,lit.length+' places glow on');
 assert.ok(lit.every(s=>gap(s.slice(0,3),tip)<28),'a glow far from the hit');
 t.diagnostic(`${shot.r} units, ${lit.length} places, least room ${Math.min(...j.room)}`);
});
for(const [quality,rest] of [['low',1],['ultra',1.7]])test(quality+': the glow stays where it is and ends in time',t=>{
 const {step,aim,fire}=stage(t,quality);
 fire(aim(WALL));
 let frame=step(),[j]=jets(frame),ticks=1,age=0;
 const tip=end(j),{spots,room,face}=j;
 while(frame.jets&&ticks<240) {
   [j]=jets(frame);
   assert.ok(j.age>age,'the age stands still');
   age=j.age;
   assert.ok(gap(end(j),tip)<.01,'the hit moves');
   assert.deepEqual([j.spots,j.room,j.face],[spots,room,face]);
   frame=step();ticks++;
 }
 assert.equal(frame.jets,'','the jet never ends');
 assert.ok(Math.abs(j.rest-rest)<1e-5);
 assert.ok(age>j.life+j.rest-.05&&age<j.life+j.rest,'last seen at '+age);
});
test('a frame without time changes nothing',t=>{
 const {step,aim,fire}=stage(t,'ultra');
 fire(aim(WALL));
 for(let i=0;i<20;i++)step();
 const [a]=jets(step()),[b]=jets(step(0));
 assert.deepEqual([b.age,b.seed,b.face,b.room,b.spots],[a.age,a.seed,a.face,a.room,a.spots]);
 assert.ok(gap(a.from,b.from)<.01,'the nozzle jumps');
});
test('the solid flames of the browser never reach Unreal',t=>{
 const {step,aim,fire,scene}=stage(t,'ultra');
 fire(aim(FREE));
 let mocks=0;
 for(let i=0;i<45;i++) {
   step();
   const list=(scene.view.toyNodes||[]).filter(n=>n.visible&&n.mesh&&Scene.mockFlame(n));
   mocks+=list.length;
   assert.ok(!list.some(n=>scene.last.has(scene.instances.get(n))),'a white flame in tick '+i);
 }
 assert.ok(mocks>0,'core/toyart.js no longer draws them this way, so the filter is out of date');
});
test('only the flamethrower hides the cardboard flames, and only for a moment',()=>{
 const s=Object.create(Scene.prototype),shot={e:'fire',weapon:WEAPON};
 assert.equal(s.hushed([],1/60),false);
 assert.equal(s.hushed([shot],1/60),true);
 assert.equal(s.hushed([{e:'dmg'}],1/60),true);
 assert.equal(s.hushed([{e:'boom'}],1/60),false,'a blast needs its confetti');
 s.hushed([shot],1/60);
 let ticks=0;
 while(s.hushed([],1/60)&&ticks<60)ticks++;
 assert.ok(ticks>20&&ticks<30,ticks+' ticks');
 assert.equal(s.hushed([{e:'fire',weapon:'yarnRocket'}],1/60),false);
});
test('a view without an arena sends no jet',()=>{
 const s=Object.create(Scene.prototype);
 s.view={quality:'low',state:{objs:[],turn:{phase:'aim'},terrain:null},objects:new Map()};
 assert.equal(s.combustion([],1/60,{},[]).jets,'');
});
test('every danger circle lies on the ground, on land and below a roof',t=>{
 // Unreal has no terrain shader that could paint the circle, so all of it has to be drawn as dashes.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-ring-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 let covered=0,open=0;
 for(const level of ['backyard','tavern']) {
   const h=new Host(dir),step=(steps,extra={})=>h.frame({inputs:[],steps,width:1280,height:720,...extra});
   step(0,{quality:'high',init:{level,seed:5,players:4,catsPerTeam:4}});
   for(let i=0;i<6;i++)step(8);
   const {sim}=h.match,{view}=h.scene,{terrain}=sim,r=40;
   const floor=(x,y,z)=>terrain.solid(x,y,z)&&!terrain.solid(x,y+6,z);
   const spots=sim.cats.map(c=>({x:c.x,y:c.y-10,z:c.z}));
   // Places on a floor that has a ceiling or a roof within the reach of the circle.
   for(let x=60;x<sim.level.width-60&&spots.length<40;x+=40)for(let z=60;z<sim.level.depth-60;z+=40)
     for(let y=sim.turn.waterLevel+8;y<240;y+=6)if(floor(x,y,z)&&terrain.topAt(x,z)>y+30&&terrain.topAt(x,z)<y+66)spots.push({x,y:y+3,z});
   for(const at of spots) {
     const now=sim.time;
     sim.arena.effects=[{type:'bigPaw',team:0,owner:0,...at,r,born:now,start:now+60,until:now+90,pending:true}];
     step(0);step(1);
     const mesh=view.toyMeshes.get('dash'),eye=view.camera.pos;
     const dashes=view.toyNodes.filter(n=>n.parent&&n.mesh===mesh&&n.pos[0]===at.x&&n.pos[2]===at.z&&n.scale[0]===r);
     const flat=view.toyNodes.some(n=>n.parent&&n.mesh!==mesh&&n.pos[0]===at.x&&n.pos[2]===at.z&&(n.scale[0]===r));
     if(flat&&!dashes.length)continue; // level ground gets one whole ring
     const near=Array.from({length:28},(_,j)=>{
       const a=j*Math.PI/14-sim.time*.18;return Math.hypot(at.x+r*Math.cos(a)-eye[0],at.y-eye[1],at.z+r*Math.sin(a)-eye[2]);
     }).filter(d=>d<90).length;
     assert.ok(dashes.length>=28-near,`${level}: only ${dashes.length} of 28 dashes around ${JSON.stringify(at)}`);
     for(const n of dashes) {
       const a=-n.rot[1],x=at.x+r*Math.cos(a),z=at.z+r*Math.sin(a),y=n.pos[1];
       assert.ok(!terrain.solid(x,y,z),`${level}: a dash is inside the ground`);
       const top=terrain.topAt(x,z);
       if(top<=sim.turn.waterLevel)continue;
       if(terrain.solid(x,y-5,z))open++;
       if(top>y+20){covered++;assert.ok(terrain.solid(x,y-5,z),`${level}: a dash floats below a roof`);}
     }
   }
 }
 assert.ok(open>300,`only ${open} dashes on the ground`);
 assert.ok(covered>20,`only ${covered} dashes below a roof`);
});
test('the goal of a mission is marked on the ground exactly where a cat counts',t=>{
 // The rings around the tree are flat. On a hill they float, in a hollow they are buried.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-goal-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 let marks=0;
 for(const story of [5,14,22,27,30]) {
   const h=new Host(dir),step=(steps,extra={})=>h.frame({inputs:[],steps,width:1280,height:720,...extra});
   step(0,{init:{story}});
   for(let i=0;i<5;i++)step(4);
   const {sim}=h.match,{view}=h.scene,{terrain}=sim,g=sim.arena.goal,r=85;
   const counts=(x,y,z)=>Math.hypot(x-g.x,z-g.z)<r&&Math.abs(y+9-g.y)<75;
   const mesh=view.toyMeshes.get('dash');
   const dashes=view.toyNodes.filter(n=>n.parent&&n.mesh===mesh&&n.pos[0]===g.x&&n.pos[2]===g.z&&n.scale[0]===r);
   let wanted=0;
   for(let j=0;j<28;j++) {
     const a=j*Math.PI/14-sim.time*.18,x=g.x+(r-.5)*Math.cos(a),z=g.z+(r-.5)*Math.sin(a),y=terrain.topAt(x,z);
     if(y>sim.turn.waterLevel&&Math.abs(y+9-g.y)<70)wanted++;
   }
   assert.ok(wanted>5&&dashes.length>=wanted,`mission ${story}: ${dashes.length} of ${wanted} dashes`);
   for(const n of dashes) {
     const a=-n.rot[1],x=g.x+r*Math.cos(a),z=g.z+r*Math.sin(a),y=n.pos[1];
     assert.ok(!terrain.solid(x,y,z),`mission ${story}: a dash is inside the ground`);
     if(y<sim.turn.waterLevel+4)continue;
     assert.ok(terrain.solid(x,y-6,z),`mission ${story}: a dash floats`);
     assert.ok(counts(g.x+(r-.5)*Math.cos(a),y-r*.026,g.z+(r-.5)*Math.sin(a)),`mission ${story}: a dash where no cat counts`);
     marks++;
   }
 }
 assert.ok(marks>60,`only ${marks} dashes on the ground`);
});

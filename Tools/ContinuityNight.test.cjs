'use strict';
// Run with: node --test Tools/ContinuityNight.test.cjs
// Counter-check of the attack camera with the real match, director and Stage at 30, 60 and 120 Hz.
// The first two tests reproduce defects of Stage in runtime/Scene.cjs and stay red until they are fixed.
// The other two guard the way back from a projectile and a change of shoulder in a narrow lane.
// The world is a flat floor with plain boxes, so the results depend on neither a map nor an asset.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs'),{Scene}=require('../runtime/Scene.cjs');
const TICK=1/60,RATES=[30,60,120],FLOOR=200,SIZE={width:1280,height:720},FIRE='LeftMouseButton';
// Shortest cut that is not a flash, see CUT.least in Scene.cjs, and the age at which the director of the
// core gives up on a blast that nobody has seen, see checkImpacts in core/view.js. Both in seconds.
const LEAST=.25,LOST=.55;
const sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const size=a=>Math.hypot(...a),far=(a,b)=>size(sub(a,b)),unit=a=>a.map(x=>x/size(a));
const down=key=>({key,down:true}),up=key=>({key,down:false}),STILL={dx:0,dy:0};
// Lens, direction at a depth of 50 units and field of view in one list.
const pose=({pos,target,fov})=>[...pos,...unit(sub(target,pos)).map(x=>50*x),fov];
const apart=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])));

// Is a point inside the picture, with no terrain up to 12 units before it?
function shows({terrain},{pos,target,fov},p) {
 const look=unit(sub(target,pos)),ray=sub(p,pos),z=dot(ray,look),tall=z*Math.tan(fov/2);
 const side=unit(cross(look,[0,1,0])),rise=cross(side,look);
 return z>3&&Math.abs(dot(ray,rise))<tall&&Math.abs(dot(ray,side))<tall*SIZE.width/SIZE.height&&
   !terrain.rayCast(pos,unit(ray),size(ray)-12);
}
// The active cat stands at 800, 800 and looks along +x. The rival stands where the test wants it.
function world(t,{rival=[1200,1200],build=()=>{}}={}) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-continuity-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 h.init({voice:'off',level:'backyard',seed:11,scheme:'mayhem',players:2,catsPerTeam:1,crateRate:0,suddenDeath:999},'low');
 const s=h.match.sim,cat=s.activeCat(),other=s.cats.find(c=>c!==cat);
 s.terrain.generate((x,y)=>FLOOR-y);
 build(s.terrain);
 Object.assign(s.level,{props:[],fixtures:[]});
 Object.assign(s,{objs:[],broken:[],pendingBreaks:[]});
 Object.assign(s.arena,{effects:[],gates:[]});
 for(const [c,[x,z],yaw] of [[cat,[800,800],0],[other,rival,Math.PI]])
   Object.assign(c,{x,y:FLOOR+12,z,yaw,vx:0,vy:0,vz:0,hp:100,alive:true,state:'air',grounded:false,pitch:.2,
     wedgeT:0,digT:0,ice:0,dizzy:0,moved:false,box:false,charm:false,diving:false,rope:null,ropeHooks:0});
 h.scene=new Scene(s,dir,'low');
 const v=h.scene.view,frame=(steps,inputs=[])=>h.frame({...SIZE,steps,inputs});
 for(let i=0;i<150||s.turn.phase!=='aim';i++){assert.ok(i<400,'the turn never started');frame(2);}
 assert.equal(s.activeCat(),cat);assert.ok(cat.grounded&&other.grounded,'both cats stand on the floor');
 assert.equal(v.director.mode,'follow');
 return {h,s,v,cat,other,frame,director:v.director};
}
// All rates get the same messages before the same tick. At 120 Hz every second picture has no tick.
function play(frame,hz,script,total,look) {
 for(let done=0;done<total;)for(const steps of hz===30?[2]:hz===60?[1]:[1,0]) {
   const f=frame(steps,[...(steps&&script[done]||[]),STILL]);
   done+=steps;
   look(f,{done,steps});
 }
}
// The shot is out, so blasts may take the lens although it is still the turn of the player.
const retreat=s=>Object.assign(s.turn,{phase:'retreat',retreat:5});

test('a cut to a hidden blast never flashes when another blast has thrown a cat',t=>{
 const flashes=[];
 for(const hz of RATES) {
   const {s,cat,other,frame,director}=world(t,{rival:[800,500]}),spots=[],runs=[];
   retreat(s);
   for(let i=0;i<15;i++)frame(2,[STILL]);
   // The first blast is outside of the picture and throws the rival straight up. The second one goes off
   // in the same tick, behind the lens that turns to the first.
   s.explode(other.x,other.y-10,other.z,40,45,cat.id);
   s.explode(700,FLOOR+9,900,40,45,cat.id);
   let run=0,thrown=false;
   play(frame,hz,{},60,(f,{steps})=>{
     if(director.cutIn&&director.mode==='impact')spots.push(director.cutIn.pos);
     if(director.mode==='knockback')thrown=true;
     if(spots.some(p=>far(p,f.camera.pos)<1e-6))run+=steps;
     else if(run){runs.push(run);run=0;}
   });
   if(run)runs.push(run);
   assert.ok(spots.length,'the director never planned a second direction at '+hz+' Hz');
   assert.ok(thrown,'no cat was thrown at '+hz+' Hz');
   t.diagnostic(`${hz} Hz: cuts of ${runs.map(n=>(n*TICK).toFixed(3)).join(', ')||'none'} s`);
   // Two ticks of slack for the pictures at 30 Hz. No cut at all is fine as well.
   for(const n of runs)if(n*TICK<LEAST-2*TICK-1e-9)flashes.push(`${(n*TICK).toFixed(3)} s at ${hz} Hz`);
 }
 assert.equal(flashes.length,0,`cut away and back within ${flashes.join(', ')}, at least ${LEAST} s were promised`);
});

test('a second blast outside of the picture ends the rest on a short shot',t=>{
 // A barrel goes off .13 s or more after the blast that hit it, see blast() in core/rules.js.
 const NEXT=10,second=[800,FLOOR+9,500],missed=[];
 for(const hz of RATES) {
   const {s,v,cat,frame}=world(t),rest=pose(frame(1,[STILL]).camera);
   retreat(s);
   s.explode(920,FLOOR+9,800,26,10,cat.id);
   let core=null,drawn=null;
   play(frame,hz,{},NEXT+80,(f,{done,steps})=>{
     if(done<=NEXT) {
       assert.ok(apart(pose(f.camera),rest)<1e-6,`the lens never rested on the first blast at ${hz} Hz`);
       if(done===NEXT&&steps)s.explode(...second,40,20,cat.id);
       return;
     }
     const late=(done-NEXT)*TICK;
     if(shows(s,v.camera,second))core??=late;
     if(shows(s,f.camera,second))drawn??=late;
   });
   assert.ok(core!==null&&core<=LOST,`the director itself never turned to the second blast at ${hz} Hz`);
   t.diagnostic(`${hz} Hz: seen by the director after ${core.toFixed(3)} s, drawn after ${drawn?.toFixed(3)??'never'}`);
   if(!(drawn!==null&&drawn<=LOST))missed.push(`${drawn===null?'never':drawn.toFixed(3)+' s'} at ${hz} Hz`);
 }
 assert.equal(missed.length,0,`the second blast reached the picture ${missed.join(', ')}, the director had it in view`);
});

test('the way back from a projectile is one cut, then steady, and a head over an edge stays marked',t=>{
 const BACK=110,script={10:[down('Q')],40:[down(FIRE)],60:[up(FIRE)],90:[up('Q')],[BACK]:[down('W')],140:[up('W')]};
 const [slow,base,fast]=RATES.map(hz=>{
   const {s,v,cat,other,frame,director}=world(t,{rival:[1100,900]}),rig=v.cats.get(cat.id),views=new Map();
   const body=eye=>CT.View.prototype.covered.call(v,other,eye);
   // An edge that ends 2 units above the line from the body of the rival to the lens, below the one to its head.
   const lens=v.camera.pos,share=25/(other.x-lens[0]),edge=other.y+share*(lens[1]-other.y)+2;
   s.terrain.addBox(other.x-25,edge-20,other.z,8,20,40);
   assert.ok(body(lens),'the edge has to hide the body');
   s.turn.weapon='hairball';
   let last=null,cut=null;
   play(frame,hz,script,170,(f,{done,steps})=>{
     const now=pose(f.camera),before=last,at=` at ${hz} Hz after tick ${done}`;
     last=now;
     if(done<=BACK) {
       if(done<BACK)return;
       assert.equal(director.mode,'chase','no projectile to come back from'+at);
       assert.ok(far(f.camera.pos,v.camera.pos)<1e-6,'the beat of the launch still runs'+at);
       return;
     }
     const [x,y,z]=rig.root.pos;
     assert.equal(director.mode,'follow','the player had to wait'+at);
     assert.ok(rig.pivot.visible&&shows(s,f.camera,[x,y+6,z]),'the cat is missing'+at);
     if(cut===null)cut=apart(now,before);
     else assert.ok(apart(now,before)<=8*steps+.01,`the lens jumped again by ${apart(now,before)}`+at);
     assert.ok(body(f.camera.pos),'the body came into view, this scene proves nothing'+at);
     assert.equal(f.cats.find(c=>c.id===other.id).covered,false,'the mark of a visible head went out'+at);
     if(steps)views.set(done,now);
   });
   t.diagnostic(`${hz} Hz: cut of ${cut.toFixed(1)} units on the way back`);
   return views;
 });
 for(const [done,now] of base) {
   const gap=apart(now,fast.get(done));
   assert.ok(gap<.5,`60 and 120 Hz are ${gap} apart after tick ${done}`);
 }
 for(const [done,now] of slow) {
   const gap=apart(now,base.get(done));
   assert.ok(gap<2,`30 and 60 Hz are ${gap} apart after tick ${done}`);
 }
});

test('a half turn in Q beside a wall changes the shoulder and keeps shooter and target in sight',t=>{
 // Half a turn of the mouse in one message. The wall beside the cat changes from its right to its left.
 const HALF=Math.PI/.0047775,script={0:[down('Q')],60:[{dx:HALF,dy:0}],120:[{dx:HALF,dy:0}]};
 const DEPTH={60:150,120:450,180:150};
 const [slow,base,fast]=RATES.map(hz=>{
   const {h,s,v,cat,frame,director}=world(t,{build:terrain=>{
     terrain.addBox(800,250,826,300,60,12);
     terrain.addBox(962,250,800,12,60,60);
     terrain.addBox(338,250,800,12,60,60);
   }}),rig=v.cats.get(cat.id),settled=new Map(),sides=[];
   cat.pitch=.05;
   play(frame,hz,script,180,(f,{done})=>{
     const {stage}=h.scene,{pos,target}=f.camera,at=` at ${hz} Hz after tick ${done}`;
     assert.equal(director.mode,'aim','Q ended'+at);
     assert.ok(!s.terrain.solid(...pos),'lens in terrain'+at);
     if(stage.from||stage.last.kind!=='aim'){assert.ok(done<30,'the shoulder view was lost'+at);return;}
     const [x,y,z]=rig.root.pos,middle=[x,y+6,z],arm=sub(pos,middle),muzzle=[cat.x,cat.y+4,cat.z];
     const flat=Math.cos(cat.pitch),dir=[flat*Math.cos(cat.yaw),Math.sin(cat.pitch),flat*Math.sin(cat.yaw)];
     assert.ok(rig.pivot.visible&&shows(s,f.camera,middle),'the shooter is missing'+at);
     assert.ok(!s.terrain.rayCast(middle,unit(arm),size(arm)),'terrain between lens and shooter'+at);
     assert.ok(size(cross(sub(target,muzzle),dir))<1e-4,'crosshair off the firing ray'+at);
     if(sides.at(-1)!==stage.arm.side)sides.push(stage.arm.side);
     if(!DEPTH[done])return;
     const {dist}=CT.shotTrace(s,cat,dir,1600),mark=muzzle.map((p,i)=>p+dist*dir[i]);
     assert.ok(Math.abs(dist-DEPTH[done])<5,`the target stands at ${dist}`+at);
     assert.ok(shows(s,f.camera,mark),'the target is hidden'+at);
     assert.ok(Math.abs(far(target,muzzle)/dist-1)<.02,'crosshair beside the target'+at);
     assert.ok(size(arm)>50&&pos[2]<cat.z,`the lens stays squeezed at the wall, ${size(arm)} units away`+at);
     settled.set(done,pose(f.camera));
   });
   assert.equal(settled.size,3);
   assert.equal(sides.length,3,`shoulders in turn at ${hz} Hz: ${sides}`);
   return settled;
 });
 for(const [done,now] of base)for(const [name,other] of [['30',slow],['120',fast]]) {
   const gap=apart(now,other.get(done));
   assert.ok(gap<.05,`60 and ${name} Hz settle ${gap} apart after tick ${done}`);
 }
});
// Mission 21, on the ledge between two presents. Every height behind the cat ends up in its fur there.
test('a corner between two presents shows the cat from the side, not the wrapping paper',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-continuity-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 h.frame({...SIZE,steps:0,inputs:[],init:{story:21,voice:'off'}});
 const s=h.match.sim,go=n=>h.frame({...SIZE,steps:n,inputs:[]});
 for(let i=0;i<300&&s.turn.phase!=='aim';i++)go(4);
 const c=s.activeCat();
 for(const [x,y,z,yaw] of [[482,195,1067,3.93],[487,193,535,1.18]]) {
   Object.assign(c,{x,y,z,yaw,pitch:0,vx:0,vy:0,vz:0,state:'ground',grounded:true});
   for(let i=0;i<40;i++)go(3);
   const at=[c.x,c.y+8,c.z],seen=()=>{
     const {pos,target}=go(1).camera;
     return {pos,room:far(pos,at),fall:unit(sub(target,pos))[1],toCat:dot(unit(sub(at,pos)),unit(sub(target,pos)))};
   };
   const first=seen();
   assert.ok(first.room>25,`${x}/${z}: ${first.room.toFixed(1)} units from the cat`);
   assert.ok(first.fall>-.8,`${x}/${z}: looks straight down (${first.fall.toFixed(2)})`);
   assert.ok(first.toCat>.6,`${x}/${z}: looks past the cat (${first.toCat.toFixed(2)})`);
   // The chosen side holds. Nothing flips while the cat stands still.
   for(let i=0;i<60;i++)assert.ok(far(seen().pos,first.pos)<4,`${x}/${z}: the picture jumps`);
 }
});
test('looking across a tunnel moves the lens along it, not into the fur',t=>{
 // A tube along x in solid ground, just high enough for the cat.
 const {h,cat,s}=world(t,{build:ground=>ground.generate((x,y,z)=>
   Math.max(Math.min(FLOOR+160-y,400-Math.abs(x-800)),0)&&Math.hypot(y-FLOOR-12,z-800)<19&&Math.abs(x-800)<300?-1:FLOOR+160-y)});
 for(const yaw of [Math.PI/2,-Math.PI/2]) {
   Object.assign(cat,{x:800,y:FLOOR+6,z:800,yaw,pitch:0,vx:0,vy:0,vz:0,state:'ground',grounded:true});
   let shown;
   for(let i=0;i<60;i++)shown=h.frame({...SIZE,steps:2,inputs:[]}).camera;
   assert.ok(s.terrain.solid(cat.x,FLOOR+60,cat.z)&&Math.abs(cat.y-FLOOR)<25,'the cat is still in the tunnel');
   const at=[cat.x,cat.y+8,cat.z],room=far(shown.pos,at);
   assert.ok(room>25,`heading ${yaw.toFixed(2)}: ${room.toFixed(1)} units from the cat`);
   assert.ok(unit(sub(shown.target,shown.pos))[1]>-.8,`heading ${yaw.toFixed(2)}: looks straight down`);
   // Beside the line of fire the cat may stay in sight, and only she shows which way the shot will go.
   assert.ok(h.scene.last.has(h.scene.instances.get(h.scene.view.cats.get(cat.id).cat.find('head'))),`heading ${yaw.toFixed(2)}: the cat is hidden`);
 }
});

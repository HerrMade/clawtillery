'use strict';
// Run with: node --test Tools/Posen90.test.cjs
// A cat changes its pose when it throws, lands or takes the next weapon. The limbs used to stand in the new
// pose in the very next picture, up to 140 degrees away. They have to swing there, see easeLimbs in core/view.js.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const SIZE={width:1280,height:720},FIRE='LeftMouseButton',LIMBS=['legFL','legFR','legBL','legBR','hand','tail'];
const key=(name,down)=>({key:name,down}),turn=a=>Math.atan2(Math.sin(a),Math.cos(a));
// Flat floor, no wind, nobody nearby.
function world(t,build=()=>{}) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-posen-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 h.init({voice:'off',level:'backyard',seed:11,scheme:'mayhem',players:2,catsPerTeam:1,crateRate:0,suddenDeath:999},'low');
 const s=h.match.sim,cat=s.activeCat(),other=s.cats.find(c=>c!==cat);
 s.terrain.generate((x,y)=>200-y);
 build(s.terrain);
 Object.assign(s.level,{props:[],fixtures:[]});
 Object.assign(s,{objs:[],broken:[],pendingBreaks:[]});
 Object.assign(s.arena,{effects:[],gates:[]});
 Object.assign(cat,{x:800,y:209,z:800,vx:0,vy:0,vz:0,yaw:0,grounded:true,state:'idle'});
 Object.assign(other,{x:1300,y:209,z:1300,vx:0,vy:0,vz:0,grounded:true,state:'idle'});
 return {h,s,cat,rig:()=>h.scene.view.cats.get(cat.id)};
}
// Draws until the cat may act, then measures how far a limb jumps against its own motion of the picture before.
function watch({h,s,cat,rig}) {
 let worst={turn:0},old=null;
 const frame=(...inputs)=>{
  h.frame({steps:1,...SIZE,inputs});
  const now=Object.fromEntries(LIMBS.map(id=>[id,[...rig().nodes[id].rot]]));
  if(old)for(const id of LIMBS){
   const step=now[id].map((a,i)=>turn(a-old.pose[id][i]));
   if(old.step)step.forEach((a,i)=>{const kink=Math.abs(a-old.step[id][i]);if(kink>worst.turn)worst={turn:kink,id,axis:i,phase:s.turn.phase,state:cat.state};});
   (now.step??={})[id]=step;
  }
  old={pose:now,step:now.step};
 };
 for(let i=0;i<400&&s.turn.phase!=='aim';i++)frame();
 for(let i=0;i<60;i++)frame();
 assert.equal(s.turn.phase,'aim');
 worst={turn:0};
 return {frame,worst:()=>worst};
}
const calm=w=>assert.ok(w.turn<.7,`${w.id} springt um ${(w.turn*57.3).toFixed(0)} Grad (${w.state}, ${w.phase})`);

test('Nach einem Wurf schwingen Pfote und Waffe zurück, statt umzuspringen',t=>{
 const w=world(t),p=watch(w);
 w.s.turn.weapon='hairball';
 for(let i=0;i<30;i++)p.frame();
 p.frame(key(FIRE,true));
 for(let i=0;i<50;i++)p.frame();
 assert.ok(w.s.turn.charging,'lädt');
 p.frame(key(FIRE,false));
 for(let i=0;i<40;i++)p.frame();
 assert.ok(w.s.turn.phase!=='aim'||w.s.objs.length,'geworfen');
 calm(p.worst());
});

test('Beim Sprung von einer Kante und bei der Landung springen die Beine nicht um',t=>{
 const w=world(t,terrain=>terrain.generate((x,y)=>(x<860?260:200)-y)),p=watch(w);
 Object.assign(w.cat,{x:835,y:269,z:800,vx:0,vy:0,vz:0,yaw:0});
 for(let i=0;i<20;i++)p.frame();
 p.frame(key('W',true));
 let flown=0,landed=0;
 for(let i=0;i<150;i++){p.frame();if(w.cat.state==='air')flown++;else if(flown)landed++;}
 assert.ok(flown>5&&landed>20,`Flug ${flown}, am Boden ${landed}`);
 calm(p.worst());
});

test('Beim Waffenwechsel im Anschlag schlägt der Schwanz nicht um',t=>{
 const w=world(t),p=watch(w);
 w.s.turn.weapon='yarnRocket';
 for(let i=0;i<40;i++)p.frame();
 w.s.turn.weapon='hairball';
 for(let i=0;i<30;i++)p.frame();
 calm(p.worst());
});

test('Das Zielen selbst bleibt ohne Verzögerung',t=>{
 const w=world(t),p=watch(w);
 w.s.turn.weapon='yarnRocket';
 for(let i=0;i<60;i++)p.frame();
 const rest=w.rig().nodes.hand.rot[2]-w.cat.pitch;
 w.cat.pitch+=.9;
 p.frame();
 assert.ok(Math.abs(w.rig().nodes.hand.rot[2]-w.cat.pitch-rest)<.12,'Waffe folgt sofort');
});

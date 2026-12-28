'use strict';
// The view must already rest where the player aims from when her clock starts.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const SIZE={width:1280,height:720},far=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const look=c=>{const l=c.target.map((v,i)=>v-c.pos[i]),z=Math.hypot(...l);return l.map(v=>v/z);};
const angle=(a,b)=>Math.acos(Math.min(1,look(a).reduce((s,v,i)=>s+v*look(b)[i],0)))*180/Math.PI;

for(const [level,seed] of [['abbey',25110],['rooftops',25310],['kitchen',25215]])test(`the view rests when the player takes over, ${level}`,t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-hand-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=(steps,extra={})=>h.frame({...SIZE,steps,inputs:[],...extra}).camera;
 frame(0,{quality:'low',init:{level,seed,scheme:'mayhem',players:4,catsPerTeam:1,bots:0,voice:'off'}});
 const {sim}=h.match;let turns=0,last=null;
 for(let i=0;i<1500&&turns<4;i++) {
  const camera=frame(1);
  if(last?.phase==='start'&&sim.turn.phase==='aim') {
   const before=last.camera,cat=sim.activeCat();let after=camera;
   for(let k=0;k<20;k++)after=frame(1);
   assert.equal(sim.activeCat().id,cat.id);
   assert.ok(angle(before,after)<1.5,`turn ${turns}: the view turns by ${angle(before,after).toFixed(1)} degrees`);
   assert.ok(far(before.pos,after.pos)<6,`turn ${turns}: the lens moves by ${far(before.pos,after.pos).toFixed(1)}`);
   turns++;sim.turn.timer=.02;
  }
  last={phase:sim.turn.phase,camera};
 }
 assert.equal(turns,4,'too few turns to show anything');
});

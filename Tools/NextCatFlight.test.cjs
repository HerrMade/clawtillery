'use strict';
// The way to the next cat: the lens passes hills and houses without leaping from one picture to the next.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),test=require('node:test'),assert=require('node:assert/strict');
// Bots plan by the clock. With this one the match is always the same.
let clock=0;performance.now=()=>clock+=.002;
const {Host}=require('../runtime/Host.cjs');
const gap=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
// Has to come first, a match played before it in this process would change the bots.
test('rises in front of a wall on the way back to the shooter',t=>{
 clock=0;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Next-')),h=new Host(dir);
 t.after(()=>{h.scene.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
 h.init({voice:'off',level:'bath',seed:61000,scheme:'quick',players:4,catsPerTeam:4,bots:4},'low');
 const {director}=h.scene.view,climbs=[];
 let last=null,seen=0;
 for(let i=0;i<680;i++) {
   const now=h.frame({width:1280,height:720,steps:1,inputs:[]}).camera.pos.slice();
   if(last&&director.mode==='follow'&&h.match.sim.turn.phase==='aim'){seen++;climbs.push(now[1]-last[1]);}
   last=now;
 }
 assert.ok(seen>30);
 assert.ok(Math.max(...climbs)<45,`rose ${Math.max(...climbs).toFixed(0)} in one picture`);
});
// After a hit the lens often stands low between the walls when the next turn begins.
for(const [level,from] of [['abbey',[1183,68,1075]],['abbey',[915,63,624]],['rooftops',[1463,45,697]]])
test(`climbs step by step out of a low place on the way to the next cat: ${level} ${from}`,t=>{
 clock=0;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Next-')),h=new Host(dir);
 t.after(()=>{h.scene.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
 const f=(steps=1)=>h.frame({width:1280,height:720,steps,inputs:[]}).camera.pos.slice();
 h.init({voice:'off',level,seed:41000,scheme:'mayhem',players:4,catsPerTeam:4,bots:4},'low');
 const s=h.match.sim,{director}=h.scene.view;
 for(let i=0;i<400&&s.turn.phase!=='aim';i++)f();
 for(let i=0;i<90;i++)f();
 s._nextTurn();
 director.eye=from.slice();director.camera.pos=from.slice();director.eyeWas=from.slice();
 director.focus=[from[0]+90,from[1]-20,from[2]];director.camera.target=director.focus.slice();
 f();
 let last=director.camera.pos.slice(),eye=director.eye.slice(),worst=0;
 for(let i=0;i<75;i++) {
   const now=f();
   worst=Math.max(worst,gap(now,last)-gap(director.eye,eye));
   last=now;eye=director.eye.slice();
 }
 assert.ok(worst<60,`leaps ${worst.toFixed(0)} units`);
 assert.ok(gap(eye,last)<200,'the lens does not get there');
});
for(const [level,seed] of [['hirnsdorf',41001],['market',41002],['abbey',42005],['winter',41000],['backyard',44000]])
test(`no leaps on the way to the next cat: ${level}`,t=>{
 clock=0;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Next-')),h=new Host(dir);
 t.after(()=>{h.scene.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
 const f=(steps=1)=>h.frame({width:1280,height:720,steps,inputs:[]}).camera.pos.slice();
 h.init({voice:'off',level,seed,scheme:'mayhem',players:4,catsPerTeam:4,bots:4},'low');
 const s=h.match.sim,{director}=h.scene.view,leaps=[];
 for(let i=0;i<400&&s.turn.phase!=='aim';i++)f();
 let flights=0;
 for(let turn=0;turn<16;turn++) {
   s._nextTurn();f();
   let last=f(),eye=director.eye.slice();
   for(let i=0;i<75;i++) {
     const now=f();
     // The point of view moves fast on a long way. Only what the lens does beyond that is a leap.
     const extra=gap(now,last)-gap(director.eye,eye);
     if(director.mode==='follow'&&extra>60)leaps.push(`turn ${turn} picture ${i}: ${extra.toFixed(0)}`);
     if(h.match.sim.terrain.solid(...now))assert.fail(`lens inside the ground, turn ${turn} picture ${i}`);
     last=now;eye=director.eye.slice();
   }
   if(gap(eye,last)<400)flights++;
 }
 assert.ok(flights>=12,'the lens gets there');
 assert.deepEqual(leaps,[]);
});

'use strict';
// The way to the next cat: the lens passes hills and houses without leaping from one picture to the next.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),test=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const gap=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
for(const [level,seed] of [['hirnsdorf',41001],['market',41002],['abbey',42005],['winter',41000],['backyard',44000]])
test(`no leaps on the way to the next cat: ${level}`,t=>{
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

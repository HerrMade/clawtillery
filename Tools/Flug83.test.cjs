'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const bearing=(eye,p)=>Math.atan2(eye[2]-p[2],eye[0]-p[0]);
// The lens has to stay on its side of a flung cat, whatever way she faces.
for(const facing of [0,Math.PI/2,Math.PI,-Math.PI/2])test('a flung cat facing '+facing.toFixed(2)+' does not drag the lens over her head',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-flug-')),h=new Host(dir);
 t.after(()=>{h.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true});});
 h.init({voice:'off',level:'backyard',seed:300,players:2,catsPerTeam:1,bots:0},'low');
 const s=h.match.sim,frame=()=>h.frame({width:1280,height:720,inputs:[],steps:1});
 for(let i=0;i<260;i++)frame();
 const v=h.scene.view,d=v.director,cat=s.activeCat();
 cat.yaw=facing;for(let i=0;i<3;i++)frame();
 const start=bearing(d.camera.pos,[cat.x,cat.y,cat.z]);
 let shots=0,most=0;
 for(let i=0;i<30;i++){
  Object.assign(cat,{y:cat.y+(i?0:30),vx:0,vy:60,vz:0,grounded:false,hurtT:0,yaw:facing});d.knocked=cat.id;s.turn.phase='settle';
  frame();
  if(d.mode!=='knockback')continue;
  shots++;const off=bearing(d.eye,[cat.x,cat.y,cat.z])-start;most=Math.max(most,Math.abs(Math.atan2(Math.sin(off),Math.cos(off))));
 }
 assert.ok(shots>10,'no flight seen: '+shots);
 assert.ok(most<.9,'the lens went round her by '+most.toFixed(2));
});

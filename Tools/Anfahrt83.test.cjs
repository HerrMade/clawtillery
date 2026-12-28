'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const look=({pos,target})=>{const d=target.map((v,i)=>v-pos[i]),n=Math.hypot(...d);return d.map(v=>v/n);};
const turned=(a,b)=>Math.acos(Math.min(1,look(a).reduce((n,v,i)=>n+v*look(b)[i],0)))*180/Math.PI;
// The opening flight of a match until the lens rests behind the first cat.
function opening(t,level,seed,walk=false){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-anfahrt-')),h=new Host(dir);
 t.after(()=>{h.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true});});
 h.init({voice:'off',level,seed,scheme:'mayhem',players:4,catsPerTeam:3,bots:3},'low');
 const s=h.match.sim,way={move:0,turn:0,near:0,mode:'',flown:0,far:0};let last=null;
 for(let i=0;i<240;i++){
  const cat=s.activeCat();
  if(walk&&i>140){cat.vx=60*Math.cos(cat.yaw);cat.vz=60*Math.sin(cat.yaw);}
  const c=h.frame({width:1280,height:720,inputs:[],steps:1}).camera,mode=h.scene.view.director.mode;
  if(way.mode==='intro'&&mode==='follow')way.far=Math.hypot(last.pos[0]-cat.x,last.pos[1]-cat.y,last.pos[2]-cat.z);
  if(mode==='follow'){
   const move=Math.hypot(...c.pos.map((v,k)=>v-last.pos[k]));
   way.move=Math.max(way.move,move);way.turn=Math.max(way.turn,turned(last,c));way.flown++;
   if(!way.near&&Math.hypot(c.pos[0]-cat.x,c.pos[1]-cat.y,c.pos[2]-cat.z)<170)way.near=way.flown;
  }
  way.mode=mode;last={pos:c.pos.slice(),target:c.target.slice()};
 }
 return way;
}
for(const [level,seed] of [['lounge',300],['bath',485],['harbor',300],['orbit',337],['backyard',411]])
 test('the opening flight comes down to the first cat without a dash on '+level,t=>{
  const way=opening(t,level,seed);
  assert.equal(way.mode,'follow');
  assert.ok(way.far>700,'the flight still ends high above the map: '+way.far.toFixed(0));
  assert.ok(way.move<100,'fastest picture '+way.move.toFixed(0)+' units');
  assert.ok(way.turn<6,'fastest picture '+way.turn.toFixed(1)+' degrees');
  assert.ok(way.near>0&&way.near<=54,'beside her after '+way.near+' pictures');
 });
test('a cat that already walks gets the lens sooner',t=>{
 const idle=opening(t,'kitchen',411),walk=opening(t,'kitchen',411,true);
 assert.ok(walk.turn<9,'fastest picture '+walk.turn.toFixed(1)+' degrees');
 assert.ok(walk.near<idle.near,walk.near+' pictures instead of '+idle.near);
});
test('where the lens rests close to the first cat it stands beside her shoulder at once',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-anfahrt-')),h=new Host(dir);
 t.after(()=>{h.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true});});
 h.init({voice:'off',level:'aquarium',seed:52,bots:0},'low');
 let c;for(let i=0;i<220;i++)c=h.frame({width:1280,height:720,inputs:[],steps:1}).camera;
 const core=h.scene.view.camera;
 assert.ok(Math.hypot(...c.pos.map((v,i)=>v-core.pos[i]))>10,'the crosshair lies on the cat');
});
for(const [level,start] of [['rooftops',16],['abbey',28]])test('turning with the mouse during descent keeps one arc on '+level,t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-turn-')),h=new Host(dir);
 t.after(()=>{h.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true});});
 h.init({voice:'off',level,seed:476,scheme:'mayhem',players:4,catsPerTeam:4,bots:3},'low');
 let prev,frames=0,peak=0;
 for(let i=0;i<240&&frames<60;i++){
  const inputs=frames>start&&frames<54?[{dx:-14,dy:0}]:[];
  const c=h.frame({width:1920,height:1080,steps:1,inputs}).camera;
  if(h.scene.view.director.mode==='follow'){
   if(frames>start)peak=Math.max(peak,turned(prev,c));
   frames++;
  }
  prev={pos:c.pos.slice(),target:c.target.slice()};
 }
 assert.equal(frames,60);
 assert.ok(peak<14,'one frame turned '+peak.toFixed(1)+' degrees');
});

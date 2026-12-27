'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
require('../runtime/Host.cjs');
const {Scene}=require('../runtime/Scene.cjs');
const SIZE=64800,CROWD=12,RECORD=80,TISSUE=1<<16;
const UNIT=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
function transport(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-reveal-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const slots=new Map();
 let shown=[],tags=0,tone=0;
 const scene=Object.assign(Object.create(Scene.prototype),{
   cache:dir,quality:'ultra',geometry:new WeakMap(),instances:new WeakMap(),nextMesh:0,nextNode:0,last:new Map(),
   hats:new WeakMap(),dressed:new WeakSet(),acting:{draw:()=>shown.map(n=>{
     const batch=n.userData.joint?.batch;
     return batch?{n:batch,m:UNIT,parts:[null,{n,m:UNIT}]}:{n,m:UNIT};
   })},
   view:{update(){},render(){},quality:'ultra',roots:[],water:null,cats:new Map(),objects:new Map(),
     state:{cats:[],objs:[],turn:{phase:'move',waterLevel:0},terrain:null},
     camera:{pos:[0,0,100],target:[0,0,0],fov:.8},director:{mode:'overview'},
     renderer:{canvas:{clientWidth:3840,clientHeight:2160}},fx:{active:[],parts:[]},
     env:{sunDir:[0,1,0],sunColor:[1,1,1],fogColor:[1,1,1]}}
 });
 const mesh=masked=>({data:new Float32Array(SIZE/4).fill(++tone),count:SIZE/36,dirty:false,
   ...(masked?{masks:new Uint8Array(SIZE/9).fill(tone)}:{})});
 const node=(shape,name,rig)=>({name,alpha:1,tint:[++tags,1,1],mesh:shape,
   userData:rig?{joint:{batch:{name:rig,alpha:1,userData:{}},i:1}}:{}});
 const paint=nodes=>{
   for(const n of nodes){n.mesh.data.fill(++tone);n.mesh.masks?.fill(tone);n.mesh.dirty=true;}
 };
 const show=(nodes,label)=>{
   shown=nodes;
   const f=scene.frame([],1,{}),fresh=new Set(f.assets),records=Buffer.from(f.instances,'base64');
   for(let i=0;i<records.length;i+=RECORD){
     const id=records.readUInt32LE(i),key=records.readUInt32LE(i+4);
     if(!key){slots.delete(id);continue;}
     const old=slots.get(id),slot=old?.key===key?old:{key};
     slot.tag=records.readFloatLE(i+56);slot.flags=records.readUInt32LE(i+76);
     slots.set(id,slot);
   }
   for(const slot of slots.values()){
     if(slot.bytes&&!fresh.has(slot.key))continue;
     const sent=f.inline[slot.key],file=path.join(dir,slot.key+'.ctm');
     slot.bytes=sent?Buffer.from(sent,'base64'):fs.readFileSync(file);
     slot.masks=slot.flags&TISSUE?fs.readFileSync(file+'.kin'):null;
   }
   assert.equal(slots.size,nodes.length,'visible parts: '+label);
   const seen=new Map([...slots.values()].map(slot=>[slot.tag,slot]));
   for(const n of nodes){
     const slot=seen.get(n.tint[0]),{data,masks}=n.mesh;
     assert.ok(slot,n.name+' missing: '+label);
     assert.ok(slot.bytes.equals(Buffer.from(data.buffer)),n.name+' out of date: '+label);
     if(masks)assert.ok(slot.masks?.equals(masks),n.name+' masks out of date: '+label);
   }
   return f;
 };
 return {mesh,node,paint,show};
}
for(const early of [false,true])for(const late of [false,true])
 test('shared meshes return up to date / '+(early?'full':'free')+' budget before, '+(late?'full':'free')+' budget on return',t=>{
   const {mesh,node,paint,show}=transport(t);
   const crowd=Array.from({length:CROWD},()=>node(mesh(),'filler'));
   const pairs=[['crate'],['channel tug','worldlife rig'],['head','cat rig',true]].map(([name,rig,masked])=>{
     const shared=mesh(masked);
     return [node(shared,name,rig),node(shared,name,rig)];
   });
   const all=pairs.flat(),owners=pairs.map(([first])=>first);
   const draw=(full,nodes,label)=>{
     if(full)paint(crowd);
     const f=show([...crowd,...nodes],label);
     if(full)assert.ok(f.assets.some(key=>!f.inline[key]),'CROWD no longer fills the inline budget');
   };
   draw(false,[],'opening frame');
   for(const change of ['unchanged','changed in view','changed out of view'])for(const back of [[0],[1],[0,1]]){
     const label=change+', slots '+back.join('+');
     if(change==='changed in view')paint(owners);
     draw(early,all,label+', all in view');
     draw(false,[],label+', all out of view');
     if(change==='changed out of view')paint(owners);
     draw(late,pairs.flatMap(pair=>back.map(i=>pair[i])),label+', return');
     draw(false,all,label+', twin joins');
   }
 });

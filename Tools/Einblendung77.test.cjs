'use strict';
// A new mouth and the back of the abbey came into the camera on ticks 80-100.
// On the render thread, an otherwise tiny new file occasionally took >65 ms to open.
// Check the actual messages reaching Unreal, independent of IO or GPU speed.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host,encodeLine}=require('../runtime/Host.cjs');
for(const [level,bytes] of [['abbey',1037772],['orbit',692928]])test(level+' 476: late reveals have no synchronous mouth or backdrop reads',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-reveal-')),host=new Host(dir);
 t.after(()=>{host.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})});
 const seen=new Set(),big=[],mouths=[];
 let peak=0;
 for(let i=0;i<99;i++){
   const f=host.frame({width:1920,height:1080,quality:'low',steps:i?2:0,inputs:[],
     ...(!i?{init:{players:4,catsPerTeam:4,bots:4,botLevel:2,seed:476,level,voice:'off'}}:{})});
   const line=encodeLine(f,true);
   assert.ok(line.length<8*1024*1024);
   peak=Math.max(peak,line.length);
   for(const key of f.assets){
     if(seen.has(key))continue;seen.add(key);
     if(!i)continue;
     const file=path.join(dir,key+'.ctm');
     if(!fs.existsSync(file))continue;
     const size=fs.statSync(file).size;
     if(size!==bytes&&size!==72576)continue;
     if(size===bytes)big.push(key);else mouths.push(key);
     assert.ok(f.inline[key],size+' bytes first seen on frame '+i+' blocked rendering');
     assert.ok(f.reusable.includes(key));
     assert.deepEqual(Buffer.from(f.inline[key],'base64'),fs.readFileSync(file));
   }
 }
 assert.ok(big.length&&mouths.length,'seed must exercise both types');
 t.diagnostic(big.length+' backdrop, '+mouths.length+' mouths, '+peak+' bytes peak frame');
});

'use strict';
// Run with: node --test Tools/Dekoplatz94.test.cjs
// The nodes for tufts and litter were dealt out anew by distance whenever the lens moved on. Up to seventeen of them
// per picture got another mesh, and Unreal rebuilt each one with its ray tracing geometry.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
for(const level of ['backyard','pirates','harbor'])test(level+': what stays in reach keeps its node and its mesh',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-deko-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 h.init({voice:'off',level,seed:731,players:4,catsPerTeam:4,bots:4},'ultra');
 const v=h.scene.view;
 let moved=0,swaps=0,rebuilt=0,key=v.detailKey,held=new Map(),meshes=new Map();
 for(let i=0;i<600;i++) {
  h.frame({steps:1,width:1280,height:720,inputs:[]});
  if(v.detailKey===key)continue;
  key=v.detailKey;rebuilt++;
  const mounts=new Set(v.nearby.map(p=>p.mount));
  assert.equal(mounts.size,v.nearby.length,'every part has a node of its own');
  assert.equal(v.details.filter(m=>m.visible).length,v.nearby.filter(p=>!p.gone).length,'no node is left behind');
  for(const p of v.nearby) {
   assert.equal(p.node,p.mount.children[0]);
   assert.equal(p.node.mesh,p.mesh);
   assert.deepEqual([p.mount.pos[0],p.mount.pos[2],p.node.rot[1]],[p.x,p.z,p.yaw]);
   if(held.has(p)&&held.get(p)!==p.mount)moved++;
   if(meshes.has(p.mount)&&meshes.get(p.mount)!==p.mesh)swaps++;
  }
  held=new Map(v.nearby.map(p=>[p,p.mount]));
  for(const m of v.details)meshes.set(m,m.children[0].mesh);
 }
 t.diagnostic(JSON.stringify({rebuilt,swaps,parts:held.size}));
 assert.ok(rebuilt>10&&held.size>40,'the lens moved over a dressed map');
 assert.equal(moved,0,'a part changed its node');
 assert.ok(swaps<rebuilt*12,`${swaps} meshes swapped in ${rebuilt} rebuilds`);
});

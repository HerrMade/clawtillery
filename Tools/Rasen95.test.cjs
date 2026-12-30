'use strict';
// Run with: node --test Tools/Rasen95.test.cjs
// Blades seen from behind showed their unlit back, and between the tufts the lawn was bare.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
for(const [level,triangles] of [['backyard',62*10],['hirnsdorf',62*10],['harbor',17*10]])test(level+': every blade is lit from both sides and rooted',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-rasen-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 h.init({voice:'off',level,seed:731,players:2,catsPerTeam:2},'ultra');
 const v=h.scene.view,soil=v.state.terrain;
 assert.equal(v.details.length,440,'the lawn costs no extra nodes');
 const tufts=[...v.cells.values()].flat().filter(p=>p.grass&&p.mesh.count===triangles*3);
 const kinds=[...new Set(tufts.map(p=>p.mesh))];
 assert.equal(kinds.length,3);
 for(const {data:d,count} of kinds) {
  const face=k=>{
   const at=i=>[...d.slice(k*27+i,k*27+i+3)],[a,b,c]=[at(0),at(9),at(18)];
   assert.ok(at(3)[1]>.4,'the light always comes from the sky');
   return cross(sub(b,a),sub(c,a));
  };
  // Ten triangles per blade. Each one has a twin that winds the other way, so no side shows the back of a skin.
  for(let blade=0;blade<count/3;blade+=10)for(const [near,far] of [[0,2],[1,3],[4,6],[5,7],[8,9]])
   assert.ok(dot(face(blade+near),face(blade+far))<0,'blade '+blade/10);
 }
 // The farm has planks, straw and brick next to its meadows.
 const {material}=v.state.level;
 if(level==='hirnsdorf'){
  assert.ok(tufts.length>300,tufts.length+' tufts');
  for(const p of [...v.cells.values()].flat())assert.equal(material(p.x,p.y-2,p.z),4,'only the meadow is overgrown');
 }
 let floating=0,roots=0;
 for(const p of tufts) {
  const d=p.mesh.data,[cy,sy,cx,sx,cz,sz]=[p.yaw,p.rot[0],p.rot[1]].flatMap(a=>[Math.cos(a),Math.sin(a)]);
  for(let i=0;i<d.length;i+=270) {
   let x=d[i]*p.size,y=-.7*p.size,z=d[i+2]*p.size;
   [x,z]=[x*cy+z*sy,z*cy-x*sy];[y,z]=[y*cx-z*sx,y*sx+z*cx];[x,z]=[x*cz+z*sz,z*cz-x*sz];
   roots++;if(!soil.solid(p.x+x,p.y+y-1.24,p.z+z))floating++;
  }
 }
 assert.ok(floating<roots*.01,`${floating} of ${roots} blades float`);
});

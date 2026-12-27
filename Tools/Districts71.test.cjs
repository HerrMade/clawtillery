'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {test}=require('node:test');
require('../runtime/Visuals.cjs');
const source=fs.readFileSync(path.join(__dirname,'Districts71.js'),'utf8');
const set=fs.readFileSync(path.join(__dirname,'../runtime/core/dioramas.js'),'utf8').replace(/\r\n/g,'\n');
const code=set.slice(0,set.indexOf('  CT.diorama=function'))+'\n return dressDistrict;\n})({CT:{},CT3D})';
const district=vm.runInThisContext(code);
test('The shipping dioramas contain the reviewed venue meshes',()=>{
  assert.ok(set.includes(source.replace(/\r\n/g,'\n')));
  assert.ok(set.includes('    dressDistrict(id,u);'));
});
for(const id of 'tavern winter pirates backyard market orbit harbor lounge kitchen bath rooftops aquarium abbey'.split(' '))test('Horizon budget and playable boundary / '+id,()=>{
  let maxZ=-Infinity,count=0;
  for(let i=0;i<4;i++){
    const u={b:new CT3D.MeshBuilder(),l:new CT3D.MeshBuilder(),i,H:45};
    district(id,u);
    assert.ok(u.b.triCount>0);
    for(const batch of [u.b,u.l]){
      if(!batch.triCount)continue;
      const a=batch.build().data;
      count+=a.length/27;
      for(let j=0;j<a.length;j+=9)maxZ=Math.max(maxZ,a[j+2]);
      assert.ok(a.every(Number.isFinite));
    }
  }
  assert.ok(maxZ<=0,'set extends into play at '+maxZ);
  assert.ok(count<40000,'excess triangles across the four sides: '+count);
});

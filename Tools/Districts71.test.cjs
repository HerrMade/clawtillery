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

test('no round shape has a normal against its own surface, poles included',()=>{
  const {MeshBuilder,V3}=CT3D,c=[1,1,1],shapes={
    sphere:b=>b.sphere(1,c,{seg:10,ring:7,scale:[2,3,2.3],pos:[4,5,6],rot:[.3,.2,.1]}),
    capsule:b=>b.capsule(1,5,c),torus:b=>b.torus(5,1,c),
    lathe:b=>b.lathe([[0,0],[1,.1],[2,1],[1.5,2],[0,3]],c),
  };
  for(const [name,draw] of Object.entries(shapes)) {
    const v=draw(new MeshBuilder()).build().data;
    for(let i=0;i<v.length;i+=27) {
      const [a,b,d]=[i,i+9,i+18].map(k=>[v[k],v[k+1],v[k+2]]),face=V3.cross(V3.sub(b,a),V3.sub(d,a));
      if(V3.len(face)<1e-9)continue;
      // One corner that points the other way leaves a dark dent, because light is mixed between the corners.
      for(const k of [i,i+9,i+18])
        assert.ok(V3.dot(V3.norm(face),[v[k+3],v[k+4],v[k+5]])>0,`${name}: normal against the surface at ${[v[k],v[k+1],v[k+2]].map(q=>q.toFixed(2))}`);
    }
  }
});

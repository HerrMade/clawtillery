'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {encodeLine}=require('../runtime/Host.cjs');
const mesh=Buffer.alloc(27000,193).toString('base64');
const frame={name:'Schrödinger 🐾\t\n4',inline:{9:mesh,2:'QVpl',18:'RGVmRw=='},assets:[9,2,18]};
test('local pipe: geometry suffix has precise lengths and leaves the shared scene unchanged',()=>{
  const plain=encodeLine(frame),packed=encodeLine(frame,true);
  assert.deepEqual(JSON.parse(plain),frame);
  assert.equal(plain.includes('\t'),false);
  assert.equal(/[^\x00-\x7f]/.test(packed),false);
  assert.equal(packed.split('\n').length,2);
  const [header,data]=packed.slice(0,-1).split('\t');
  const obj=JSON.parse(header), meshes={};
  let pos=0;
  for(const [key,n] of obj.inline){meshes[key]=data.slice(pos,pos+n);pos+=n}
  assert.equal(pos,data.length);
  assert.deepEqual({...obj,inline:meshes},frame);
  assert.equal(encodeLine(frame),plain);
  assert.ok(header.length<200);
});
test('local pipe: lobby, short deltas and tool calls remain plain single-line JSON',()=>{
  for(const item of [{net:{state:'lobby'}},{inline:{1:'QUJD'}},{inline:{abc:mesh}},
      {inline:{1:'',2:mesh}},{inline:Object.fromEntries(Array.from({length:513},(_,i)=>[i+1,mesh.slice(0,68)]))}]){
    assert.deepEqual(JSON.parse(encodeLine(item,true)),item);
  }
});

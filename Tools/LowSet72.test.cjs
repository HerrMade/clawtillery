'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {test}=require('node:test');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n/g,'\n');
const source=read('LowSet72.js').trim(),shipped=read('../runtime/core/dioramas.js'),core=read('../runtime/core/view.js');
require('../runtime/Visuals.cjs');
const installed=shipped.includes(source);
// Before the integration, run the same injection in memory. The geometry is
// then still checked inside the real closure, while the wiring test stays red.
if(!installed){
  const end=shipped.lastIndexOf("})(typeof window!=='undefined'?window:globalThis);");
  assert.ok(end>0,'the end of the dioramas closure moved');
  vm.runInThisContext(shipped.slice(0,end)+source+'\n'+shipped.slice(end),{filename:'dioramas+LowSet72.js'});
}
const maps='tavern winter pirates backyard market orbit harbor lounge kitchen bath rooftops aquarium abbey hirnsdorf graz schloss weedshop casa hdorf b54 tankstelle'.split(' ');
const makeView=(id,extra)=>({ultra:false,quality:'low',clock:0,env:{sunDir:[.29,.49,-.93]},cells:new Map(),meshes:new Set(),
  root:new CT3D.Node('stage'),camera:{pos:[800,260,800]},state:{level:{id,width:1600,depth:1600,waterLevel:45}},...extra});
const batches=view=>view.lowSet.sides.flatMap(({side})=>side.children);

test('The shipping modules contain and call the Low set',()=>{
  assert.ok(installed,'Tools/LowSet72.js is not in runtime/core/dioramas.js');
  assert.equal(shipped.split('CT.addLowSet=').length,2,'injected more than once');
  assert.match(core,/if\(this\.ultra\)CT\.addUltraSet\?\.\(this\);\s*else CT\.addLowSet\?\.\(this\);/);
  assert.match(core,/if\(this\.ultra\)CT\.tickUltraSet\?\.\(this,dt\);\s*else CT\.tickLowSet\?\.\(this,dt\);/);
});
for(const id of maps)test('Low silhouettes / '+id,t=>{
  const view=makeView(id),{gardens}=CT,{random}=Math;
  // Neither ground clutter nor randomness may reach the match.
  CT.gardens=()=>assert.fail('Low must not plant details in play');
  Math.random=()=>assert.fail('Low must stay deterministic');
  try{CT.addLowSet(view);}finally{CT.gardens=gardens;Math.random=random;}
  assert.equal(view.lowSet.sides.length,4);
  assert.equal(view.cells.size,0);
  const interior=['lounge','market','bath'].includes(id);
  let count=0,lit=0;
  for(const {side} of view.lowSet.sides){
    assert.ok(side.children.length>=1&&side.children.length<=2,'batches on '+side.name);
    for(const n of side.children){
      const a=n.mesh.data,w=n.worldMatrix(),{box,backdrop}=n.userData;
      assert.ok(a.length>0&&a.length%27===0&&a.every(Number.isFinite));
      assert.ok(backdrop&&!n.castShadow&&view.meshes.has(n.mesh));
      count+=a.length/27;
      if(n.name==='lamplight')lit+=a.length/27;
      let near=-Infinity,far=Infinity;
      for(let k=0;k<a.length;k+=9){
        near=Math.max(near,a[k+2]);far=Math.min(far,a[k+2]);
        const p=CT3D.M4.point(w,[a[k],a[k+1],a[k+2]]);
        for(let d=0;d<3;d++)assert.ok(p[d]>=box[d]-.01&&p[d]<=box[d+3]+.01,'cull box misses a vertex');
        assert.ok(p[0]<0||p[0]>1600||p[2]<0||p[2]>1600,'vertex above the board');
      }
      assert.ok(near<0,side.name+' reaches into play at '+near);
      // The room walls start at -480. Anything behind them is paid for and never seen.
      if(interior)assert.ok(far>=-480,side.name+' is buried in the wall at '+far);
    }
  }
  assert.ok(lit>0,'no lit window on the whole map');
  assert.ok(count<=4000,'excess triangles: '+count);
  t.diagnostic(count+' triangles, '+batches(view).length+' batches');
  // A rebuilt view must match, and a second call must not stack another set.
  const twin=makeView(id);
  CT.addLowSet(twin);CT.addLowSet(twin);
  assert.equal(twin.root.children.length,1);
  assert.deepEqual(batches(twin).map(n=>n.mesh.data),batches(view).map(n=>n.mesh.data));
});
test('Ticking only toggles whole sides and never rebuilds',()=>{
  const view=makeView('harbor');
  CT.addLowSet(view);
  const before=batches(view).map(n=>[n,n.mesh,n.mesh.data]),size=view.meshes.size;
  const seen=pos=>{view.camera.pos=pos;CT.tickLowSet(view,1/60);return view.lowSet.sides.map(s=>s.side.visible);};
  assert.deepEqual(seen([800,260,800]),[true,true,true,true]);
  assert.deepEqual(seen([800,260,-50]),[false,true,true,true]);
  assert.deepEqual(seen([-50,260,800]),[true,false,true,true]);
  assert.deepEqual(seen([800,260,1650]),[true,true,false,true]);
  assert.deepEqual(seen([1650,260,800]),[true,true,true,false]);
  for(let k=0;k<240;k++)seen([800+900*Math.sin(k*.1),300,800+900*Math.cos(k*.1)]);
  assert.equal(view.meshes.size,size);
  batches(view).forEach((n,k)=>assert.ok(n===before[k][0]&&n.mesh===before[k][1]&&n.mesh.data===before[k][2]));
});
test('The moon rises on the side of the key light',()=>{
  const low=sunDir=>{
    const view=makeView('rooftops',{env:{sunDir}});
    CT.addLowSet(view);
    return view.lowSet.sides.findIndex(({side})=>side.children.some(n=>{
      for(let k=2;k<n.mesh.data.length;k+=9)if(n.mesh.data[k]<-1400)return true;
      return false;
    }));
  };
  assert.deepEqual([[0,.5,-1],[-1,.5,0],[0,.5,1],[1,.5,0]].map(low),[0,1,2,3]);
});
test('Ultra, unknown stages and views without a set stay untouched',()=>{
  for(const view of [makeView('harbor',{ultra:true}),makeView('proving ground')]){
    CT.addLowSet(view);CT.tickLowSet(view,1/60);
    assert.equal(view.lowSet,undefined);
    assert.equal(view.root.children.length+view.meshes.size,0);
  }
});

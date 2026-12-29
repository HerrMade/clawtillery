'use strict';
// The raised fur of a startled or hit cat: slim tufts on Ultra, the few large tips on the lower levels.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
function puffs(quality) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-fur-'));
  try {
    const host=new Host(dir);
    host.frame({width:1280,height:720,steps:0,inputs:[],quality,init:{level:'harbor',seed:31,scheme:'mayhem',players:4,catsPerTeam:2,bots:4,voice:'off'}});
    const found=[],walk=n=>{if(n.name==='furPuff')found.push(n);for(const c of n.children||[])walk(c);};
    for(const rig of host.scene.view.cats.values())walk(rig.cat);
    return found.map(n=>{
      const a=n.mesh.data,tris=[];
      for(let p=0;p<a.length;p+=27)tris.push([0,9,18].map(o=>[a[p+o],a[p+o+1],a[p+o+2]]));
      return {tris,visible:n.visible};
    });
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}
const gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const narrow=t=>Math.min(gap(t[0],t[1]),gap(t[1],t[2]),gap(t[2],t[0]));
const span=(tris,k)=>{const v=tris.flat().map(p=>p[k]);return [Math.min(...v),Math.max(...v)];};
const ultra=puffs('ultra'),low=puffs('low');

test('Ultra raises many slim tufts instead of large plates',()=>{
  assert.ok(ultra.length>0);
  for(const {tris} of ultra) {
    assert.ok(tris.length>900&&tris.length<1500,'triangles '+tris.length);
    assert.ok(Math.max(...tris.map(narrow))<.9,'widest '+Math.max(...tris.map(narrow)));
    assert.ok(tris.flat(2).every(Number.isFinite));
  }
});
test('the lower levels keep the 30 cheap tips',()=>{
  assert.ok(low.length>0);
  for(const {tris} of low)assert.equal(tris.length,90);
});
test('the tufts cover the same part of the back and stay hidden at rest',()=>{
  for(const {tris,visible} of ultra) {
    assert.equal(visible,false);
    for(const k of [0,1,2]) {
      const a=span(tris,k),b=span(low[0].tris,k);
      assert.ok(Math.abs(a[0]-b[0])<2.5&&Math.abs(a[1]-b[1])<2.5,`axis ${k}: ${a} instead of ${b}`);
    }
  }
});

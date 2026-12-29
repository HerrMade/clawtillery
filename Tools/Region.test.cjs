'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const source=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n/g,'\n');
const ids=['hirnsdorf','graz','schloss','weedshop'];
test('Region sources ship in both the arena picker and the simulation',()=>{
  assert.deepEqual(Object.keys(CT.region),ids);
  for(const [core,file] of [['levels','Region'],['dioramas','RegionArt']])
    assert.ok(source('../runtime/core/'+core+'.js').includes(source(file+'.js').trimEnd()));
  const menu=source('../Source/ClawtilleryUE/ClawHUD.cpp').split('MapTable[]')[1].split('};')[0];
  for(const id of ids)assert.ok(menu.includes('TEXT("'+id+'")'));
});
for(const level of ids)test('The backdrop stays outside '+level+' and Low preserves the same match',t=>{
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-region-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true,maxRetries:3}));
  const h=new Host(cache);
  let spawns;
  for(const quality of ['ultra','low']){
    const f=h.frame({init:{level,seed:476,players:4,catsPerTeam:4,bots:4,voice:'off'},quality,width:1920,height:1080,steps:0});
    assert.equal(f.level,level);
    assert.equal(f.cats.length,16);
    const xyz=f.cats.map(c=>[c.x,c.y,c.z]);
    assert.ok(xyz.flat().every(Number.isFinite));
    assert.equal(new Set(xyz.map(p=>p.join(','))).size,16);
    if(spawns)assert.deepEqual(xyz,spawns);
    spawns=xyz;
    const view=h.scene.view, set=quality==='ultra'?view.ultraSet:view.lowSet;
    assert.equal(set.sides.length,4);
    let tris=0;
    for(const {side} of set.sides)for(const child of side.children){
      const a=child.mesh.data;
      tris+=a.length/27;
      assert.ok(a.length&&!(a.length%27)&&a.every(Number.isFinite));
      let front=-Infinity;
      for(let j=2;j<a.length;j+=9)front=Math.max(front,a[j]+child.pos[2]);
      assert.ok(front<0,level+' / '+side.name+' intersects arena');
    }
    assert.ok(tris<=(quality==='low'?4000:420000),level+' budget '+tris);
    t.diagnostic(quality+' '+tris+' triangles');
  }
});

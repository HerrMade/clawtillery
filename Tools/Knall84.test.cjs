'use strict';
// ClawPyro.cpp draws the smoke, fire and sparks of a blast. core/signatures.js used to add its own:
// icosahedra as large as a cat, which Unreal shades like boulders right in front of the victim.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');

const screen={width:1280,height:720};
function start(t,quality) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-knall-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const host=new Host(dir);
  host.frame({...screen,steps:0,inputs:[],quality,init:{level:'harbor',seed:83,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off'}});
  for(let i=0;i<30;i++)host.frame({...screen,steps:4,inputs:[]});
  const root=host.scene.view.root,cat=host.match.sim.cats[0];
  return {host,sheet:()=>root.find('weapon signatures'),at:{x:cat.x+60,y:cat.y+20,z:cat.z+60}};
}
// The most triangles of the shared mesh within one second after an event.
function peak({host,sheet},event) {
  let most=0;
  host.match.sim.emit(event);
  for(let i=0;i<30;i++){
    host.frame({...screen,steps:2,inputs:[]});
    const n=sheet();
    if(n?.visible)most=Math.max(most,n.mesh.data.length/27);
  }
  return most;
}

for(const quality of ['high','ultra']) {
  test(`${quality}: a blast without cutouts of its own leaves the mesh of the core empty`,t=>{
    const game=start(t,quality);
    // An unknown weapon has no cutouts, so only smoke, cores and sparks could show up here.
    assert.equal(peak(game,{e:'boom',...game.at,r:42,carve:false,weapon:'none'}),0);
  });
  test(`${quality}: the cutouts of a weapon still fly`,t=>{
    const game=start(t,quality);
    assert.ok(peak(game,{e:'boom',...game.at,r:42,carve:false,weapon:'hairball'})>0);
  });
}

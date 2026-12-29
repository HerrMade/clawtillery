'use strict';
// The glow of a thunder strike is a ball around the victim. Unreal dithers it like any other body, so a
// dense one hid the cat for as long as the strike lasted.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');

for(const quality of ['high','ultra'])test(`${quality}: the cat that is struck stays visible in the glow`,t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-blitz-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const host=new Host(dir),frame=()=>host.frame({width:1280,height:720,steps:1,inputs:[]});
  host.frame({width:1280,height:720,steps:0,inputs:[],quality,init:{level:'backyard',seed:83,scheme:'mayhem',players:2,catsPerTeam:2,bots:0,voice:'off'}});
  const match=host.match,sim=match.sim,view=host.scene.view;
  for(let i=0;i<900&&sim.turn.phase!=='aim';i++)frame();
  const cat=sim.activeCat(),rival=sim.cats.find(c=>c.team!==cat.team);
  sim.teams[cat.team].ammo.thunder=9;sim.turn.round=20;
  match.input({weapon:'thunder'});frame();
  match.input({target:[rival.x,rival.y,rival.z]});
  let dense=0,seen=0,bolt=0;
  const walk=n=>{
    if(n.visible===false)return;
    if(n.mesh&&n.name==='arena'){
      const m=n.worldMatrix(),size=Math.hypot(m[0],m[1],m[2]),off=Math.hypot(m[12]-rival.x,m[13]-rival.y,m[14]-rival.z);
      // The ball is scaled by its radius. The bolt itself consists of thin bars.
      if(n.userData.aura&&size>12&&off<16){seen++;dense=Math.max(dense,n.alpha);}
      else if(n.alpha>.5)bolt++;
    }
    for(const child of n.children||[])walk(child);
  };
  for(let i=0;i<80;i++){frame();walk(view.root);}
  assert.ok(bolt>20,'the bolt is drawn');
  assert.ok(seen>10,`${seen} pictures with a glow`);
  assert.ok(dense<=.3,`the glow covers ${(dense*100).toFixed(0)} % of the cat`);
});

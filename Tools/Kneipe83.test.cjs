'use strict';
// Unreal has no soft veils for scenery: a translucent ball is dithered and shaded like any other body.
// The haze above the bar was made of balls wider than a cat's head and hid the landlord's face.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');

for(const quality of ['high','ultra'])test(`${quality}: smoke at the bar stays in small curls and leaves every face free`,t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-bar-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const host=new Host(dir),screen={width:1280,height:720};
  host.frame({...screen,steps:0,inputs:[],quality,init:{level:'tavern',seed:83,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,voice:'off'}});
  const view=host.scene.view,all=[];
  const collect=n=>{all.push(n);for(const child of n.children||[])collect(child);};
  const place=n=>Array.from(n.worldMatrix()).slice(12,15);
  let seen=0,widest=0,covered=0;
  for(let i=0;i<300;i++){
    host.frame({...screen,steps:8,inputs:[]});
    if(!all.length){collect(view.root);if(!all.some(n=>n.name==='pub smoke')){all.length=0;continue;}}
    const heads=all.filter(n=>n.name==='patron head').map(place);
    for(const n of all){
      if(n.name!=='pub smoke'||!n.visible)continue;
      const at=place(n),r=n.scale[0];
      seen++;widest=Math.max(widest,r);
      // 40 above the neck is the middle of a face, about 34 wide.
      if(heads.some(h=>Math.hypot(at[0]-h[0],at[1]-h[1]-40,at[2]-h[2])<34+r))covered++;
    }
  }
  assert.ok(seen>500,`${seen} puffs seen`);
  assert.ok(widest<24,`a puff of radius ${widest.toFixed(0)} is a ball, not smoke`);
  assert.ok(covered/seen<.02,`${covered} of ${seen} puffs touch a head`);
});

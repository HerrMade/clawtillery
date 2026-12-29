'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {Host}=require('../runtime/Host.cjs');

function start(t,weather) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-regen-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const host=new Host(dir);
 t.after(()=>host.scene?.closeTiles?.());
 const init={level:'backyard',scheme:'standard',seed:93,players:2,catsPerTeam:2,bots:0,weather};
 let first=host.frame({init,steps:0,width:640,height:360,quality:'high'});
 return {host,first,step:()=>host.frame({steps:1,width:640,height:360,quality:'high'})};
}
test('Bei Regen meldet die Szene nassen Boden, sonst nicht',t=>{
 assert.equal(start(t,'rain').first.rain,1);
 assert.equal(start(t,'clear').first.rain,undefined);
 assert.equal(start(t,'snow').first.rain,undefined);
});
test('Der Boden bleibt nass, wenn die Kamera keine Tropfen zeigt',t=>{
 const {host,step}=start(t,'rain');
 step();
 const {view}=host.scene,{terrain}=view.state,up=terrain.rayCast;
 t.after(()=>{terrain.rayCast=up;});
 // A roof over the lens hides the drops.
 terrain.rayCast=function(from,to,far){return to[1]===1&&far===240?{dist:20}:up.call(this,from,to,far);};
 let frame;
 for(let i=0;i<90;i++)frame=step();
 assert.equal(frame.weather,undefined);
 assert.equal(frame.rain,1);
});

'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {Host}=require('../runtime/Host.cjs');

function start(t,weather,level='backyard',sky='day') {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-regen-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const host=new Host(dir);
 t.after(()=>host.scene?.closeTiles?.());
 const init={level,scheme:'standard',seed:93,players:2,catsPerTeam:2,bots:0,weather,sky};
 let first=host.frame({init,steps:0,width:640,height:360,quality:'high'});
 return {host,first,step:()=>host.frame({steps:1,width:640,height:360,quality:'high'})};
}
test('Bei Regen meldet die Szene nassen Boden, sonst nicht',t=>{
 assert.equal(start(t,'rain').first.rain,1);
 assert.equal(start(t,'clear').first.rain,undefined);
 assert.equal(start(t,'snow').first.rain,undefined);
});
test('Schneefall bleibt am Boden liegen, nur die Winterkarte ist schon weiß',t=>{
 for(const sky of ['day','sunset','night']){
  const {snow}=start(t,'snow','backyard',sky).first;
  assert.equal(snow.length,3);
  // Never yellow: snow stays at least as blue as red under any sun.
  assert.ok(snow.every(x=>x>.3&&x<3)&&snow[2]>snow[0],sky);
 }
 assert.equal(start(t,'rain').first.snow,undefined);
 assert.equal(start(t,'clear').first.snow,undefined);
 assert.equal(start(t,'snow','winter').first.snow,undefined);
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

'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');

function setup(t,story=0){
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'claw-mouse-test-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(folder),send=extra=>host.frame({steps:0,width:1280,height:720,quality:'low',...extra});
  send({init:{level:'market',...(story?{story}:{}),seed:476,players:4,catsPerTeam:4,bots:0,voice:'off',sensitivity:1.6}});
  return {host,send,m:host.match};
}

for(const story of [0,1])test('live sensitivity without a match restart / '+(story?'campaign':'local'),t=>{
  const {host,send,m}=setup(t,story);
  assert.equal(m.sensitivity,1.6);
  const before=m.sim;
  for(const s of [.2,1,1.25,3,6]){
    send({mouseSensitivity:s});
    assert.equal(m.sensitivity,s);
    m.ui.aimMode=false;m.ui.cameraYaw=0;m.ui.cameraTilt=0;
    m._mouse(10,10);
    assert.ok(Math.abs(m.ui.cameraYaw-.04*s)<1e-6);
    m.ui.aimMode=true;m.look[0]=0;m.look[1]=0;
    m._mouse(10,10);
    if(s===.2)assert.ok(m.look[0]!==0);
    const gain=m.look[0]/s;
    assert.ok(Number.isFinite(gain)&&gain>0);
    m.sensitivity=1;m.look[0]=0;m._mouse(10,10);
    assert.ok(Math.abs(gain-m.look[0])<1e-7);
    m.ui.aimMode=false;
  }
  for(const s of [0,6.01,NaN,null,'1.2',Infinity])send({mouseSensitivity:s});
  assert.equal(m.sensitivity,1);
  assert.equal(host.match.sim,before);
});

test('pause applies speed before resuming, a spectating host cannot change remote gain',t=>{
  const {host,send,m}=setup(t);
  send({mouseSensitivity:2,inputs:[{pause:true}]});
  assert.ok(m.paused);
  send({mouseSensitivity:.4});
  send({inputs:[{pause:false}]});
  assert.equal(m.sensitivity,.4);
  host.remote={width:1920,height:1080};
  send({mouseSensitivity:3});
  assert.equal(m.sensitivity,.4);
});

/* The game window and the simulation each check the range on their own. A value that only one of them
 * accepts would show in the menu and never reach the match. */
test('menus, file, simulation and online play agree on 0.2 to 6',()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8'),ue=name=>read('Source/ClawtilleryUE/'+name);
  assert.match(ue('ClawProfile.cpp'),/SlowestMouse=\.2, FastestMouse=6\.;/);
  assert.match(ue('ClawGameMode.cpp'),/Clamp\(Value,\.2,6\.\)/);
  assert.match(ue('ClawHUD.cpp'),/Lowest = 2, Highest = 60,/);
  const notches=ue('ClawProfile.h').match(/Speeds\[\]=\{([^}]*)\}/)[1].split(',').map(Number);
  assert.deepEqual(notches,Array.from({length:59},(_,i)=>(i+2)/10));
  for(const [name,count] of [['Host',2],['Online',2],['Room',1]]){
    const tops=[...read(`runtime/${name}.cjs`).matchAll(/(?:speed|mouseSensitivity) ?>= ?\.2 ?&& ?[\w.]+ ?<= ?([\d.]+)/g)].map(m=>+m[1]);
    assert.deepEqual(tops,Array(count).fill(6),name);
  }
});

'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),test=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
function desk(t,more={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Seat77-')),h=new Host(dir);
 t.after(()=>{h.scene.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
 const f=(inputs=[],steps=8)=>h.frame({width:1280,height:720,steps,inputs});
 h.init({voice:'off',level:'tavern',players:4,catsPerTeam:4,seed:476,hotseat:true,bots:0,...more},'low');
 const m=h.match,s=m.sim;
 for(let i=0;i<15;i++)assert.equal(f().passTo,undefined,'never ask at launch');
 return {h,m,s,f};
}
const noise=['LeftMouseButton','Q','W','Tab','LeftShift','Enter'].map(key=>({key,down:true}));
for(const scheme of ['standard','quick'])test('15 pass-and-play changes, full turn after 20s, never auto-fire '+scheme,t=>{
 const {h,m,s,f}=desk(t,{scheme,suddenDeath:999});
 let stale='';
 assert.equal(s.cfg.turnTime,scheme==='standard'?45:30);
 for(let i=0;i<15;i++){
   const prev=s.turn.team;
   m.sensitivity=[.2,1,3][i%3];
   s._nextTurn();assert.notEqual(s.turn.team,prev);
   let out;
   for(let j=0;j<20&&!out?.passTo;j++)out=f();
   const token=out.passTo;
   assert.ok(token&&token!==stale);
   const started=s.time;
   if(i===0)for(let k=0;k<150;k++)f([...noise,{wheel:1},{dx:17,dy:7}]);
   assert.equal(f([{acceptTurn:stale}]).passTo,token);
   assert.equal(f([{clear:true},{pause:true},{acceptTurn:token}]).passTo,token);
   assert.equal(f([{pause:false}]).passTo,token);
   assert.equal(f([...noise,{acceptTurn:token},...noise]).passTo,undefined);
   assert.equal(s.time,started);
   assert.equal(s.turn.timer,s.cfg.turnTime);
   assert.equal(m.down.size,0);
   for(let k=0;k<6;k++){
     f(noise.map(({key})=>({key,down:false})));
     assert.ok(!m.ui.menu&&!m.ui.aimMode&&!s.turn.charging&&!h.events.some(e=>['shot','fire','jump'].includes(e.e)));
   }
   stale=token;
 }
});
test('solo, scripted runs and online matches do not wait',t=>{
 for(const more of [{story:1},{bots:3},{hotseat:false}]){
   const {h}=desk(t,more);assert.equal(h.hotseat,false);
 }
 const {m,s,f}=desk(t);m.record=x=>x;
 s._nextTurn();
 for(let i=0;i<14;i++)assert.equal(f().passTo,undefined);
});

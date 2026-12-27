'use strict';
// Run with: node --test Tools/Nah75.test.cjs
// A close hit on a ledge gets one cut to blast and victim, see stepCut in Scene.cjs. Q or a flying victim ends
// that cut, while the impact of the core lasts up to 0.69 s. Coming back to it must not cut a second time.
const {test}=require('node:test'),assert=require('node:assert/strict');
require('../runtime/Host.cjs');
const {Scene}=require('../runtime/Scene.cjs');
const TICK=1/60,BLAST=[130,50,0],HEAD=[0,4,0],AHEAD=[60,4,0];
// The impact view of the core, and its view of the victim in the air.
const IMPACT=[[12,112,0],[130,58,0]],FLIGHT=[[59,67,106],[145,16,0]];
const far=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i])),mix=(a,b,k)=>a.map((x,i)=>x+k*(b[i]-x));
// The shooter stands in the origin and looks along +x. The victim stands below the lip that was hit, so
// only a high lens sees both.
function stand(t) {
 const {shotTrace,aimSurface}=CT;
 t.after(()=>Object.assign(CT,{shotTrace,aimSurface}));
 CT.shotTrace=()=>null;CT.aimSurface=state=>state.terrain;
 const rig={root:{pos:[0,0,0]},pivot:{visible:true},nodes:{tail:{visible:true}}};
 const victim={id:1,hp:60,alive:true,grounded:true,hurtT:0,x:145,y:10,z:0};
 const director={mode:'chase',knocked:1};
 const view={clock:0,director,cats:new Map([[0,rig]]),roots:[],
   renderer:{canvas:{clientWidth:16,clientHeight:9},render(){}},
   state:{terrain:{rayCast:(from,dir)=>from[1]<140&&dir[1]<-.52?{dist:48}:null,sphereHit:()=>null},objs:[],
     cats:[{id:0,hp:100,alive:true,grounded:true,x:0,y:0,z:0,yaw:0,pitch:0},victim],
     turn:{catId:0,phase:'retreat',weapon:'hairball',waterLevel:-500}}};
 const core={pos:[...IMPACT[0]],target:[...IMPACT[1]],fov:.87},stage=new Scene.Stage();
 // One picture. Like in the core, Q sets the lens at once and every other view eases.
 const step=(mode,events=[])=>{
   const k=mode==='aim'?1:1-Math.exp(-9*TICK),[eye,look]=mode==='aim'?[HEAD,AHEAD]:mode==='knockback'?FLIGHT:IMPACT;
   director.mode=mode;core.pos=mix(core.pos,eye,k);core.target=mix(core.target,look,k);
   view.clock+=TICK;victim.hurtT+=TICK;
   rig.pivot.visible=rig.nodes.tail.visible=true;
   const {pos}=stage.update(view,core,events,TICK);
   return {pos:[...pos],kind:stage.last.kind};
 };
 const hit=mode=>{
   victim.hurtT=-TICK;director.impact={until:view.clock+TICK+.69};
   return step(mode,[{e:'boom',x:BLAST[0],y:BLAST[1],z:BLAST[2],r:48,weapon:'hairball'}]);
 };
 // The rest of the impact has to stay with the core and must not jump.
 const settle=(last,frames,name)=>{
   for(let i=0;i<frames;i++) {
     const now=step('impact'),at=`${name}, picture ${i}`;
     assert.equal(now.kind,'core',at);
     assert.ok(far(now.pos,last.pos)<30,`the lens jumped by ${far(now.pos,last.pos)}: ${at}`);
     last=now;
   }
 };
 step('chase');
 return {victim,step,hit,settle};
}
test('a tap on Q ends the cut to a close hit for good',t=>{
 for(const held of [2,8,16]) {
   const {step,hit,settle}=stand(t);
   assert.equal(hit('impact').kind,'cut','this hit is meant to get a cut');
   for(let i=0;i<7;i++)assert.equal(step('impact').kind,'cut','the cut ended on its own');
   let last;
   for(let i=0;i<held;i++) {
     last=step('aim');
     assert.equal(last.kind,'aim','Q has to win at once');
   }
   settle(last,40-8-held,`Q held for ${held} pictures`);
 }
});
test('a short flight of the victim does not bring the cut back',t=>{
 const {victim,step,hit,settle}=stand(t);
 assert.equal(hit('impact').kind,'cut');
 // The core pins the blast for 0.27 s, follows the victim and has some of the impact left after the landing.
 for(let i=0;i<15;i++)assert.equal(step('impact').kind,'cut');
 victim.grounded=false;
 let last=step('knockback');
 assert.equal(last.kind,'core','the victim has to take over at once');
 for(let i=0;i<7;i++) {
   const now=step('knockback');
   assert.equal(now.kind,'core');assert.ok(far(now.pos,last.pos)<30,'jump during the flight');
   last=now;
 }
 victim.grounded=true;
 settle(last,16,'after the landing');
});
test('Q held through the hit keeps the manual view and gets no late cut',t=>{
 const {step,hit,settle}=stand(t);
 // The way to the shoulder is over before the shot lands.
 for(let i=0;i<20;i++)step('aim');
 let last=hit('aim');
 assert.equal(last.kind,'aim');
 for(let i=0;i<19;i++) {
   const now=step('aim');
   assert.equal(now.kind,'aim','picture '+i);assert.ok(far(now.pos,last.pos)<1,'the manual view moved');
   last=now;
 }
 settle(last,20,'after Q');
});
test('the next close hit still gets its own cut',t=>{
 const {step,hit,settle}=stand(t);
 hit('impact');
 for(let i=0;i<7;i++)step('impact');
 let last;
 for(let i=0;i<4;i++)last=step('aim');
 settle(last,28,'between two hits');
 assert.equal(hit('impact').kind,'cut','the old hit blocked the new one');
 assert.equal(step('impact').kind,'cut');
});

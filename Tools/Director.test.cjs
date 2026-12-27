'use strict';
// Short shots, hidden blasts, loose decoration and narrow places. Apart from the last test everything
// runs on a bare view in a world of plain boxes, so the results depend on neither a map nor an asset.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Scene}=require('../runtime/Scene.cjs');
// The originals, taken once. Some tests build several stands, and the last test needs the real ones.
const {shotTrace,aimSurface}=CT;
const TICK=1/60;
const sub=(a,b)=>a.map((x,i)=>x-b[i]),far=(a,b)=>Math.hypot(...sub(a,b));
const unit=a=>{const n=Math.hypot(...a);return a.map(x=>x/n);};
const box=(min,max)=>({min,max});
const touching=({min,max},p,r)=>Math.hypot(...p.map((x,i)=>Math.max(min[i]-x,0,x-max[i])))<r;
// Distance to a box along a ray, Infinity for a miss.
function entry({min,max},from,dir,reach) {
 let near=0,end=reach;
 for(let i=0;i<3;i++) {
   if(Math.abs(dir[i])<1e-12) {
     if(from[i]<min[i]||from[i]>max[i])return Infinity;
     continue;
   }
   const a=(min[i]-from[i])/dir[i],b=(max[i]-from[i])/dir[i];
   near=Math.max(near,Math.min(a,b));end=Math.min(end,Math.max(a,b));
 }
 return near<=end?near:Infinity;
}
// The follow view from which every shot below starts. The cat stands at the origin and looks along +x.
const REST=[-120,40,0];
const boom=(x,y,z,r=40)=>({e:'boom',x,y,z,r});
function stand(t) {
 t.after(()=>Object.assign(CT,{shotTrace,aimSurface}));
 const walls=[],props=[],objs=[];
 const rayCast=(from,dir,max)=>{
   const dist=Math.min(...walls.map(b=>entry(b,from,dir,max)));
   return dist<max?{dist}:null;
 };
 const solid=list=>(x,y,z,r)=>list().some(b=>touching(b,[x,y,z],r));
 CT.shotTrace=(state,c,dir,max)=>rayCast([c.x,c.y+4,c.z],dir,max);
 CT.aimSurface=()=>({sphereHit:solid(()=>[...walls,...props])});
 const rig={root:{pos:[0,0,0]},pivot:{visible:true},nodes:{tail:{visible:true}}};
 const turn={catId:0,phase:'aim',weapon:'yarnRocket',waterLevel:-50},director={mode:'follow'};
 const view={clock:0,director,cats:new Map([[0,rig]]),roots:[],props:[],
   renderer:{canvas:{clientWidth:16,clientHeight:9},render(){}},
   state:{terrain:{rayCast,sphereHit:solid(()=>walls)},objs,turn,
     cats:[{id:0,hp:100,alive:true,x:0,y:0,z:0,yaw:0,pitch:0}]}};
 const core={pos:[...REST],target:[0,10,0],fov:.87},stage=new Scene.Stage();
 const step=(events=[],dt=TICK)=>{
   rig.pivot.visible=rig.nodes.tail.visible=true;view.clock+=dt;
   return stage.update(view,core,events,dt);
 };
 // The core leaves the cat for a new subject.
 const leave=mode=>{director.mode=mode;core.pos=[200,60,90];core.target=[260,10,90];};
 // A projectile leaves the cat. The lens rests for these frames, whatever comes next.
 const shoot=(frames=11)=>{
   objs.push({kind:'proj',id:1,type:'hairball',x:40,y:0,z:0});
   turn.phase='retreat';leave('chase');
   for(let i=0;i<frames;i++)assert.deepEqual(step().pos,REST,'the launch moved the lens');
 };
 const land=(blast,mode='impact')=>{objs.length=0;leave(mode);return step([blast]);};
 assert.equal(step(),core);
 return {rig,turn,director,view,core,stage,walls,props,step,leave,shoot,land};
}
test('a short shot rests on cause and effect and then eases straight back to the cat',t=>{
 const s=stand(t);
 s.shoot();
 assert.deepEqual(s.land(boom(120,0,0)).pos,REST,'the impact pulled the lens away');
 for(let i=0;i<40;i++) {
   const shown=s.step();
   assert.deepEqual(shown.pos,REST,'the lens left in frame '+i);
   assert.ok(s.rig.pivot.visible,'the shooter vanished in frame '+i);
 }
 assert.deepEqual(s.step([],0).pos,REST,'a pause moved the lens');
 s.director.mode='follow';s.core.pos=[-118,41,3];s.core.target=[0,10,0];
 let last=REST,shown;
 for(let i=0;i<30;i++) {
   shown=s.step();
   assert.ok(far(shown.pos,last)<3,'jump in frame '+i);
   last=[...shown.pos];
 }
 assert.equal(shown,s.core,'the beat must end');
});
test('an instant hit counts as a short shot from its first frame',t=>{
 const s=stand(t);
 s.turn.phase='retreat';
 assert.deepEqual(s.land(boom(90,0,0,15)).pos,REST);
 for(let i=0;i<40;i++)assert.deepEqual(s.step().pos,REST,'the lens left in frame '+i);
});
test('the resting lens never lasts longer than the beat',t=>{
 for(const [mode,least,most] of [['impact',40,48],['knockback',22,30],['chase',9,15]]) {
   const s=stand(t);
   s.shoot();s.land(boom(120,0,0),mode);
   let frames=0;
   while(frames<100&&far(s.step().pos,REST)<1e-9)frames++;
   assert.ok(frames>=least&&frames<=most,frames+' frames in '+mode);
 }
});
test('a distant, off-screen or blocked blast leaves the view to the core',t=>{
 const cover=box([60,-50,-50],[70,60,50]);
 for(const [name,blast,kind] of [
   ['behind terrain',boom(120,0,0),'walls'],['behind a prop',boom(120,0,0),'props'],
   ['beside the picture',boom(0,0,300)],['far away',boom(500,0,0)]
 ]) {
   const s=stand(t);
   if(kind)s[kind].push(cover);
   s.shoot();
   assert.ok(far(s.land(blast).pos,REST)>.1,'the lens waited for a blast '+name);
   for(let i=0;i<30;i++)s.step();
   assert.equal(s.step(),s.core,name);
 }
});
test('a blast around the resting lens gets a clear view, then releases it',t=>{
 const s=stand(t),at=[0,0,0],radius=150;
 s.shoot();
 let shown=s.land(boom(...at,radius));
 for(let i=0;i<=30;i++) {
   if(i)shown=s.step();
   assert.ok(far(shown.pos,at)>1.25*radius,'inside the blast at frame '+i);
   if(i>=3) {
     const look=unit(sub(shown.target,shown.pos)),toHit=unit(sub(at,shown.pos));
     assert.ok(far(look,toHit)<.2,'lost the impact at frame '+i);
   }
 }
 for(let i=0;i<27;i++)shown=s.step();
 assert.equal(shown,s.core,'the close view never released the camera');
});
test('the player, a portrait and a shooter who flies off end the rest at once',t=>{
 for(const [name,change] of [
   ['walking on',s=>{s.director.mode='follow';}],['a turned view',s=>{s.director.mode='free';}],
   ['a portrait',s=>{s.director.impact={portrait:true};}],['a flying shooter',s=>{s.rig.root.pos=[-120,0,300];}]
 ]) {
   const s=stand(t);
   s.shoot();s.land(boom(120,0,0));
   for(let i=0;i<5;i++)assert.deepEqual(s.step().pos,REST);
   change(s);
   assert.ok(far(s.step().pos,REST)>.1,name+' had to wait');
 }
 const s=stand(t);
 s.shoot();s.land(boom(120,0,0));s.director.mode='target';
 assert.equal(s.step(),s.core,'the map had to wait');
});
// An impact view of the core that does not see its blast, and the second direction of the director.
function hidden(t) {
 const s=stand(t);
 s.leave('impact');
 s.director.impact={until:s.view.clock+.5};
 assert.equal(s.step(),s.core);
 s.director.cutIn={pos:[300,90,160],target:[300,10,0],fov:1.1,since:0,until:9};
 return s;
}
test('a hidden blast is shown from the tested second direction, with a cut there and back',t=>{
 const s=hidden(t),plan=s.director.cutIn,before=JSON.stringify([plan,s.core]);
 for(let i=0;i<20;i++) {
   const shown=s.step();
   assert.deepEqual([shown.pos,shown.target,shown.fov],[plan.pos,plan.target,plan.fov],'frame '+i);
 }
 assert.equal(JSON.stringify([plan,s.core]),before,'the director was changed');
 s.director.cutIn=null;
 assert.equal(s.step(),s.core,'the way back must be a cut');
});
test('the second direction only replaces an impact view and only with a free line',t=>{
 const wall=box([280,30,40],[320,60,60]),around=box([295,85,155],[305,95,165]);
 for(const [name,change] of [
   ['a projectile in flight',s=>{s.director.mode='chase';}],['a falling cat',s=>{s.director.mode='knockback';}],
   ['a player who walks',s=>{s.director.mode='follow';}],['a portrait',s=>{s.director.impact.portrait=true;}],
   ['a dialogue',s=>{s.director.impact.dialogue=true;}],['too little time',s=>{s.director.impact.until=s.view.clock+.1;}],
   ['terrain in between',s=>{s.walls.push(wall);}],['a prop in between',s=>{s.props.push(wall);}],
   ['a lens in a prop',s=>{s.props.push(around);}]
 ]) {
   const s=hidden(t);
   change(s);
   for(let i=0;i<3;i++)assert.equal(s.step(),s.core,name);
 }
});
test('a cut hides only the cat around its lens',t=>{
 const s=hidden(t),cat=pos=>({root:{pos},pivot:{visible:true}});
 const near=cat([300,84,158]),victim=cat([300,4,0]);
 s.view.cats.set(1,near);s.view.cats.set(2,victim);
 s.step();
 assert.equal(near.pivot.visible,false);
 assert.ok(victim.pivot.visible&&s.rig.pivot.visible);
});
test('loose decoration gives way to the shoulder lens and nothing else does',t=>{
 const s=stand(t),decor=(x,y,z)=>({x,y,z,node:{visible:true}});
 const lens=decor(-40,5,15),line=decor(-25,-2,8),aside=decor(0,-5,200),ahead=decor(60,-5,30);
 const gone={...decor(-40,5,15),node:null};
 s.view.props.push(lens,line,aside,ahead,gone);
 // The core decides anew in every frame.
 const step=()=>{for(const p of s.view.props)if(p.node)p.node.visible=true;return s.step();};
 step();
 assert.ok([lens,line,aside,ahead].every(p=>p.node.visible),'the follow view belongs to the core');
 s.director.mode='aim';s.core.pos=[0,4,0];s.core.target=[60,4,0];
 let shown;
 for(let i=0;i<40;i++)shown=step();
 assert.ok(far(shown.pos,[-60,19,22])<1e-6,'lens at '+shown.pos);
 assert.deepEqual([lens,line,aside,ahead].map(p=>p.node.visible),[false,false,true,true]);
});
const ROOT=[10,20,30],PIVOT=[10,26,30],LOOK=[80,-30,-10];
// Leash behind a core whose distance the test sets. solid tells whether a lens at that distance touches.
function narrow(solid=()=>false) {
 const rig={root:{pos:[...ROOT]},pivot:{visible:true},nodes:{tail:{visible:true}}};
 const director={mode:'follow',lastSubject:rig,boomLength:Infinity};
 const view={director,cats:new Map([[0,rig]]),roots:[],renderer:{render(){}},
   state:{terrain:{rayCast:()=>null,sphereHit:(x,y,z)=>solid(far([x,y,z],PIVOT))},
     cats:[{id:0,hp:100,alive:true}],turn:{catId:0,waterLevel:-50}}};
 const leash=new Scene.Leash(),dir=unit([-1,.4,.2]);
 let wide=0;
 const look=(dist,cramped,dt=TICK,ui={})=>{
   // The core widens the picture at close range and lags a little.
   wide+=(1-Math.exp(-22*dt))*(1-CT.smooth(30,80,dist)-wide);
   const pos=PIVOT.map((x,i)=>x+dist*dir[i]);
   director.boomLength=cramped?dist:Infinity;rig.nodes.tail.visible=true;
   const core=view.camera={pos,target:pos.map((x,i)=>x+LOOK[i]),fov:.87+.48*wide};
   const shown=leash.update(view,ui,dt);
   assert.ok(far(sub(shown.target,shown.pos),LOOK)<1e-9,'the view turned');
   return {shown,core,gap:far(shown.pos,PIVOT)};
 };
 return {rig,look};
}
test('open terrain, the wheel and a squeeze reach the picture without delay',()=>{
 const {look}=narrow();
 for(const dist of [127,60,127,90,200,480,127]) {
   const {shown,core}=look(dist,false);
   assert.equal(shown,core,'delayed at '+dist);
 }
 for(let i=0;i<10;i++){const {shown,core}=look(40,true);assert.equal(shown,core,'late squeeze');}
});
test('after a squeeze the lens rests, eases out without a jump and arrives',()=>{
 const {rig,look}=narrow();
 for(let i=0;i<5;i++)look(127,false);
 let last;
 for(let i=0;i<10;i++)last=look(40,true);
 for(let i=1;i<=70;i++) {
   const dist=Math.min(127,40+8*i),now=look(dist,dist<127),at=' in frame '+i,step=now.gap-last.gap;
   if(i<15)assert.ok(Math.abs(now.gap-40)<1e-6,'the lens left early'+at);
   if(i===5)assert.equal(rig.nodes.tail.visible,false,'the tail stands before the lens');
   assert.ok(step>-1e-6&&step<4.5,'step of '+step+at);
   assert.ok(now.gap<=dist+1e-6,'further out than the core'+at);
   assert.ok(Math.abs(now.shown.fov-last.shown.fov)<.07,'zoom jump'+at);
   last=now;
 }
 assert.equal(last.shown,last.core,'the lens never arrived: '+last.gap);
});
test('a row of posts does not pump the picture',()=>{
 const {look}=narrow();
 for(let i=0;i<5;i++)look(127,false);
 let own=0,theirs=0,last=null,frame=0;
 for(let post=0;post<10;post++)for(const dist of [40,40,40,48,56,64,72,80,88,96,104]) {
   const now={...look(dist,true),dist};
   if(last) {
     own+=Math.abs(now.gap-last.gap);theirs+=Math.abs(dist-last.dist);
     if(frame>24)assert.ok(Math.abs(now.shown.fov-last.shown.fov)<.01,'the zoom pumps in frame '+frame);
   }
   last=now;frame++;
 }
 assert.ok(theirs>1000&&own<1,'the lens travelled '+own+' of '+theirs+' units');
 for(let i=0;i<70;i++)last=look(127,false);
 assert.equal(last.shown,last.core);
});
test('the shorter line never puts the lens into something beside it',()=>{
 const solid=d=>d>35&&d<60,{look}=narrow(solid);
 for(let i=0;i<3;i++)look(127,false);
 for(let i=0;i<3;i++)look(40,true);
 for(let i=1;i<=80;i++) {
   const dist=Math.min(127,40+8*i),{shown,core,gap}=look(dist,dist<127);
   assert.ok(far(shown.pos,core.pos)<1e-9||!solid(gap),'lens at '+gap+' in frame '+i);
 }
});
test('a pause holds the shorter line and aiming ends it',()=>{
 const {look}=narrow();
 for(let i=0;i<5;i++)look(40,true);
 for(const frames of [3,20]) {
   let now;
   for(let i=0;i<frames;i++)now=look(127,false);
   assert.ok(now.gap<126,'nothing to hold after '+frames+' frames');
   for(let i=0;i<20;i++)assert.deepEqual(look(127,false,0).shown.pos,now.shown.pos);
 }
 for(const ui of [{aimMode:true},{}]) {
   const {shown,core}=look(127,false,TICK,ui);
   assert.equal(shown,core);
 }
});
// closeFollow behind a cat that looks along -z.
function squeezed(hideBody) {
 const rig={root:{pos:[0,0,0]},pivot:{visible:true},hideBody},room={free:true};
 const view={camera:{pos:[0,6,hideBody?32:127],target:[0,6,0],fov:hideBody?1.3:.87},
   director:{mode:'follow',lastSubject:rig},cats:new Map([[0,rig]]),roots:[],renderer:{render(){}},
   state:{terrain:{rayCast:()=>null,sphereHit:()=>!room.free},cats:[{id:0,hp:100,alive:true}],turn:{catId:0,waterLevel:-50}}};
 const scene={view};
 const look=camera=>{
   rig.pivot.visible=!rig.hideBody;
   return Scene.prototype.closeFollow.call(scene,{},TICK,camera);
 };
 return {rig,room,view,look};
}
test('the free shoulder stays while the shorter line still holds the lens close',()=>{
 const {rig,view,look}=squeezed(false),held={pos:[0,6,32],target:[0,6,0],fov:1.3};
 let shown;
 for(let i=0;i<120;i++){shown=look(held);assert.ok(rig.pivot.visible,'the cat vanished in frame '+i);}
 assert.ok(Math.abs(shown.pos[0])>13.9,'the cat covers the crosshair, lens at '+shown.pos);
 assert.deepEqual(held.pos,[0,6,32]);
 for(let i=0;i<120;i++)shown=look();
 assert.equal(shown,view.camera,'the shoulder must end with the squeeze');
});
test('a cat between two posts does not blink and returns once the room lasts',()=>{
 const {rig,room,view,look}=squeezed(true);
 for(let i=0;i<30;i++){look();assert.ok(rig.pivot.visible);}
 for(let i=0;i<60;i++) {
   room.free=i%2>0;
   assert.equal(look(),view.camera);
   assert.ok(!rig.pivot.visible,'the cat blinked in frame '+i);
 }
 room.free=true;
 let frames=0;
 while(frames<60&&!rig.pivot.visible){look();frames++;}
 assert.ok(frames>10&&frames<20,'back after '+frames+' frames');
});
test('a walk through tight quarters never turns the view or puts the lens into terrain',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-director-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=(steps,extra={})=>h.frame({steps,width:1920,height:1080,...extra});
 frame(0,{init:{level:'aquarium',seed:476,bots:0}});
 for(let i=0;i<38;i++)frame(8);
 const {scene}=h,v=scene.view;
 frame(1,{inputs:[{key:'W',down:true}]});
 let own=0;
 for(let i=0;i<240;i++) {
   const {camera}=frame(1,{inputs:[{dx:14,dy:0}]}),core=v.camera,at=' in frame '+i;
   assert.ok([...camera.pos,...camera.target,camera.fov].every(Number.isFinite),'broken camera'+at);
   if(v.director.mode!=='follow'||scene.stage.from||scene.stage.last?.kind!=='core')continue;
   assert.ok(far(sub(camera.target,camera.pos),sub(core.target,core.pos))<1e-6,'the view turned'+at);
   if(far(camera.pos,core.pos)<1e-6)continue;
   own++;
   assert.ok(!v.state.terrain.solid(...camera.pos),'lens in terrain'+at);
 }
 t.diagnostic(own+' of 240 frames with a lens of its own');
});

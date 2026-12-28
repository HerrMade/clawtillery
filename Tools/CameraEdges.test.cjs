'use strict';
// Edge cases of the attack camera. Stage runs on a bare view in a world of plain boxes, so the
// results depend on neither a map nor an asset.
const {test}=require('node:test'),assert=require('node:assert/strict');
require('../runtime/Host.cjs');
const {Scene}=require('../runtime/Scene.cjs');
const {shotTrace,aimSurface}=CT;
const sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const far=(a,b)=>Math.hypot(...sub(a,b));
const unit=a=>{const n=Math.hypot(...a);return a.map(x=>x/n);};
// The cat stands at the origin and looks along +x. SHOULDER is the open lens at level pitch.
const MIDDLE=[0,6,0],HEAD=[0,12,0],MUZZLE=[0,4,0],BEHIND=[-160,19,22],SHOULDER=[-60,19,22];
// Upper parts of a held weapon in the world at yaw 0.
const HELD=[[2,-3,7],[2,-3,4]];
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
// Distance of a point from the middle of a 16:9 picture, 1 is the border.
function border({pos,target,fov},p) {
 const look=unit(sub(target,pos)),flat=Math.hypot(look[0],look[2]);
 const side=[-look[2]/flat,0,look[0]/flat],rise=cross(side,look),ray=sub(p,pos),z=dot(ray,look);
 return z>0?Math.max(Math.abs(dot(ray,side))*9/16,Math.abs(dot(ray,rise)))/(z*Math.tan(fov/2)):Infinity;
}
function stand(t,behind=BEHIND) {
 t.after(()=>Object.assign(CT,{shotTrace,aimSurface}));
 const walls=[],props=[];
 const rig={root:{pos:[0,0,0]},pivot:{visible:true},nodes:{tail:{visible:true}}};
 const cat={id:0,hp:100,alive:true,x:0,y:0,z:0,yaw:0,pitch:0};
 const turn={catId:0,phase:'aim',weapon:'yarnRocket',waterLevel:-50};
 const rayCast=(from,dir,max)=>{
   const dist=Math.min(...walls.map(b=>entry(b,from,dir,max)));
   return dist<max?{dist}:null;
 };
 const solid=list=>(x,y,z,r)=>list().some(b=>touching(b,[x,y,z],r))?{dist:0}:null;
 const terrain={rayCast,sphereHit:solid(()=>walls)};
 CT.shotTrace=(state,c,dir,max)=>rayCast([c.x,c.y+4,c.z],dir,max);
 CT.aimSurface=()=>({sphereHit:solid(()=>[...walls,...props])});
 const view={director:{mode:'follow'},cats:new Map([[0,rig]]),roots:[],
   renderer:{canvas:{clientWidth:16,clientHeight:9},render(){}},state:{terrain,objs:[],cats:[cat],turn}};
 const core={pos:[...behind],target:[0,10,0],fov:.87},stage=new Scene.Stage();
 const barrel=()=>[Math.cos(cat.yaw)*Math.cos(cat.pitch),Math.sin(cat.pitch),Math.sin(cat.yaw)*Math.cos(cat.pitch)];
 // Like the core: first person without a body in the aim mode, otherwise the camera set by the test.
 const step=(dt=1/60)=>{
   const aiming=view.director.mode==='aim',dir=barrel();
   if(aiming){core.pos=[...MUZZLE];core.target=MUZZLE.map((x,i)=>x+60*dir[i]);}
   rig.pivot.visible=!aiming;rig.nodes.tail.visible=true;
   return stage.update(view,core,[],dt);
 };
 const follow=()=>{view.director.mode='follow';core.pos=[...behind];core.target=[0,10,0];};
 const hit=()=>rayCast(MUZZLE,barrel(),1600);
 // Distance of the point under the crosshair from the firing ray.
 const offRay=({target})=>Math.hypot(...cross(sub(target,MUZZLE),barrel()));
 assert.equal(step(),core);
 return {rig,cat,turn,walls,props,view,core,stage,step,follow,hit,offRay};
}
for(const [name,kind,block] of [
 ['a corner that the lens only grazes','walls',box([-125,20,15],[-95,26,29])],
 ['a prop on the way','props',box([-125,10,12],[-95,28,32])],
 ['a wall across the way','walls',box([-100,-30,-300],[-90,300,300])]
])test(name+' is skipped once and the lens never jumps back',t=>{
 const s=stand(t);
 s[kind].push(block);s.view.director.mode='aim';
 let last=[...BEHIND],skip=0;
 for(let i=0;i<30;i++) {
   const {pos}=s.step(),at=' in frame '+i;
   assert.ok(!touching(block,pos,2),'lens in the obstacle'+at);
   assert.ok(pos[0]>=last[0]-1e-9,'the lens went back by '+(last[0]-pos[0])+at);
   skip=Math.max(skip,pos[0]-last[0]);last=[...pos];
   assert.deepEqual(s.step(0).pos,last,'a pause moved the lens'+at);
 }
 assert.ok(skip>20,'the obstacle was never in the way');
 assert.ok(far(last,SHOULDER)<1e-6,'lens stuck at '+last);
 assert.ok(s.rig.pivot.visible);
});
test('a flick during the blend never tips the view straight up or down',t=>{
 for(const wait of [1,4,7])for(const yaw of [Math.PI,-2.8,2.4,1.7]) {
   const s=stand(t,[-120,60,0]),at=` after ${wait} frames and a turn of ${yaw}`;
   s.view.director.mode='aim';
   for(let i=0;i<wait;i++)s.step();
   assert.ok(s.stage.from,'the blend was meant to run'+at);
   s.cat.yaw=yaw;
   let shown;
   for(let i=0;i<30;i++) {
     shown=s.step();
     const rise=unit(sub(shown.target,shown.pos))[1];
     assert.ok(Math.abs(rise)<.5,'view tipped to '+rise+' in frame '+i+at);
   }
   assert.ok(!s.stage.from&&s.rig.pivot.visible,'the blend never ended'+at);
   assert.ok(s.offRay(shown)<1e-6,'crosshair off the firing ray'+at);
 }
});
test('a cat in front of the lens stays hidden while the shoulder view ends',t=>{
 const s=stand(t),other={root:{pos:[-30,6.5,11]},pivot:{visible:true}};
 s.view.cats.set(1,other);
 // The core draws the other cat in every frame.
 const step=()=>{other.pivot.visible=true;return s.step();};
 s.view.director.mode='aim';
 for(let i=0;i<40;i++)step();
 assert.equal(other.pivot.visible,false,'it covers the shoulder view');
 s.follow();
 for(let i=0;i<5;i++) {
   step();
   assert.equal(other.pivot.visible,false,'it popped up in frame '+i);
 }
 let shown;
 for(let i=0;i<40;i++)shown=step();
 assert.equal(shown,s.core,'the blend must end');
 assert.ok(other.pivot.visible,'the follow view belongs to the core');
});
test('the scope cuts in at once, even out of a blend, and a scoped shot never holds the lens',t=>{
 const s=stand(t);
 s.view.director.mode='aim';
 for(let i=0;i<4;i++)assert.notEqual(s.step(),s.core);
 assert.ok(s.stage.from,'the blend was meant to run');
 s.turn.weapon='sniper';
 for(let i=0;i<5;i++) {
   assert.equal(s.step(),s.core,'the scope is not the view of the core');
   assert.equal(s.rig.pivot.visible,false,'body in the scope');
 }
 s.turn.weapon='yarnRocket';
 const shown=s.step();
 assert.ok(far(shown.pos,SHOULDER)<1e-6,'the lens left the scope through the head: '+shown.pos);
 assert.ok(s.rig.pivot.visible&&s.offRay(shown)<1e-6);
 s.turn.weapon='sniper';
 assert.equal(s.step(),s.core);
 s.view.director.mode='chase';s.turn.phase='retreat';
 s.view.state.objs.push({kind:'proj',id:1,type:'hairball',x:40,y:0,z:0});
 s.core.pos=[200,60,90];s.core.target=[260,10,90];
 for(let i=0;i<5;i++)assert.equal(s.step(),s.core,'the scoped shot was staged in frame '+i);
});
test('a level or downward aim shows cat and weapon with the crosshair on the hit',t=>{
 const s=stand(t);
 s.walls.push(box([-900,-80,-900],[900,-45,900]));
 s.view.director.mode='aim';
 for(const pitch of [.2,0,-.3,-.6,-.9,-1.2,-1.5]) {
   const at=' at pitch '+pitch;
   let shown;
   s.cat.pitch=pitch;
   for(let i=0;i<90;i++)shown=s.step();
   assert.equal(s.stage.last.kind,'aim','first person'+at);
   assert.ok(s.rig.pivot.visible&&border(shown,HEAD)<.9,'the head left the picture'+at);
   assert.ok(HELD.every(p=>border(shown,p)<1),'the weapon left the picture'+at);
   assert.ok(s.offRay(shown)<1e-6,'crosshair off the firing ray'+at);
   const hit=s.hit();
   assert.equal(!!hit,pitch<0);
   if(hit)assert.ok(Math.abs(far(shown.target,MUZZLE)/hit.dist-1)<.02,'crosshair off the hit'+at);
 }
});
// Distance of the point p from the line through a and b.
const aside=(a,b,p)=>Math.hypot(...cross(unit(sub(b,a)),sub(p,a)));
// Middle of the held weapon and the lowest pitch of the input.
const GRIP=[2,-3,5.5],DOWN=-80*Math.PI/180;
// Lens of the level arm, turned down with the pitch.
const turned=p=>[-60*Math.cos(p)-13*Math.sin(p),6+13*Math.cos(p)-60*Math.sin(p),22];
// The cat stands on the ground, so a steep aim hits right below it.
function ground(t,pitch,top=-9) {
 const s=stand(t);
 s.walls.push(box([-900,top-90,-900],[900,top,900]));
 s.turn.waterLevel=-1000;s.view.director.mode='aim';s.cat.pitch=pitch;
 return s;
}
const rest=s=>{let shown;for(let i=0;i<90;i++)shown=s.step();return shown;};
test('a steep aim at the ground close by shows the weapon beside the crosshair',t=>{
 const s=ground(t,DOWN),shown=rest(s),{pos,target}=shown;
 assert.equal(s.stage.last.kind,'aim','first person');
 assert.ok(s.offRay(shown)<1e-6,'crosshair off the firing ray');
 assert.ok(Math.abs(far(target,MUZZLE)-36)<1e-3,'the depth on the firing ray changed');
 assert.ok(s.rig.pivot.visible&&border(shown,HEAD)<.7,'the head is too close to the border');
 assert.ok(HELD.every(p=>border(shown,p)<1),'the weapon left the picture');
 // The former arm came to 9.0 and 7.7 here, and its crosshair to 3.2 from the weapon.
 const head=aside(pos,GRIP,HEAD),body=aside(pos,GRIP,MIDDLE),aim=aside(pos,target,GRIP);
 assert.ok(head>11,'the head covers the weapon: '+head);
 assert.ok(body>8.5,'the body covers the weapon: '+body);
 assert.ok(aim>6,'the crosshair covers the weapon: '+aim);
 assert.ok(aside(pos,target,MIDDLE)>12,'the crosshair is too close to the body');
});
test('a downward aim at the ground close by keeps the crosshair clear of cat and weapon',t=>{
 for(let degrees=20;degrees<=80;degrees+=5)for(let k=0;k<4;k++) {
   const s=ground(t,-degrees*Math.PI/180),at=` at ${-degrees} degrees, heading ${k}`;
   s.cat.yaw=k*Math.PI/2;
   const c=Math.cos(s.cat.yaw),n=Math.sin(s.cat.yaw),world=([x,y,z])=>[c*x-n*z,y,n*x+c*z];
   const shown=rest(s),{pos,target}=shown,grip=world(GRIP);
   assert.equal(s.stage.last.kind,'aim','first person'+at);
   assert.ok(s.offRay(shown)<1e-6,'crosshair off the firing ray'+at);
   assert.ok(s.rig.pivot.visible&&border(shown,HEAD)<.7,'the head is too close to the border'+at);
   assert.ok(HELD.every(p=>border(shown,world(p))<1),'the weapon left the picture'+at);
   // At -45 degrees the former arm came to 9.2 from the head and 9.1 from the body.
   for(const [name,gap,least] of [
     ['head on the crosshair',aside(pos,target,HEAD),14],['body on the crosshair',aside(pos,target,MIDDLE),13],
     ['weapon on the crosshair',aside(pos,target,grip),5],['head on the weapon',aside(pos,grip,HEAD),11],
     ['body on the weapon',aside(pos,grip,MIDDLE),8.5]
   ])assert.ok(gap>least,`${name}: ${gap}`+at);
 }
});
test('the crosshair clears the head at every depth of a downward hit',t=>{
 for(const pitch of [-.4,-.6,-.9])for(const depth of [36,45,55,65,80,100]) {
   const s=ground(t,pitch,MUZZLE[1]+depth*Math.sin(pitch)),{pos,target}=rest(s);
   assert.equal(s.stage.last.kind,'aim');
   const head=aside(pos,target,HEAD);
   assert.ok(head>12.5,`head at ${head} from the crosshair for pitch ${pitch} and depth ${depth}`);
 }
});
test('a level aim and a downward aim at a far hit keep the turned level arm',t=>{
 for(const [pitch,top] of [[0,-9],[-.1,-9],[-.3,-200],[-.6,-60],[-.9,-200],[DOWN,-200]]) {
   const s=ground(t,pitch,top),{pos}=rest(s);
   assert.equal(s.stage.last.kind,'aim');
   assert.ok(far(pos,turned(pitch))<1e-3,`lens at ${pos} for pitch ${pitch} and ground ${top}`);
 }
});
test('the lens swings into a steep aim at the ground and back without a jump',t=>{
 const s=ground(t,-.1);
 let last=rest(s);
 for(const way of [-1,1])for(let i=0;i<280;i++) {
   s.cat.pitch=Math.min(-.1,Math.max(DOWN,s.cat.pitch+.005*way));
   const shown=s.step(),at=' at pitch '+s.cat.pitch.toFixed(3);
   assert.equal(s.stage.last.kind,'aim','first person'+at);
   assert.ok(s.offRay(shown)<1e-6,'crosshair off the firing ray'+at);
   assert.ok(border(shown,HEAD)<.8,'the head is too close to the border'+at);
   assert.ok(aside(shown.pos,shown.target,GRIP)>4,'the crosshair covers the weapon'+at);
   const move=far(shown.pos,last.pos);
   const cos=dot(unit(sub(shown.target,shown.pos)),unit(sub(last.target,last.pos)));
   assert.ok(move<3,'jump of '+move+at);
   assert.ok(Math.acos(Math.min(1,cos))<.06,'the view jumped'+at);
   last=shown;
 }
});
test('a steep aim at the ground leaves the left shoulder, where the body covers the weapon',t=>{
 for(const [pitch,side] of [[-.3,-1],[DOWN,1]]) {
   const s=ground(t,pitch);
   s.stage.side=-1;
   const {pos}=rest(s);
   assert.equal(s.stage.last.kind,'aim');
   assert.ok(side*pos[2]>20,`lens at ${pos} for pitch ${pitch}`);
 }
});
test('a slow sweep over the whole pitch range neither jumps nor loses the cat',t=>{
 const s=stand(t);
 s.view.director.mode='aim';s.cat.pitch=-1.5;
 let last;
 for(let i=0;i<60;i++)last=s.step();
 for(let i=1;i<=600;i++) {
   s.cat.pitch=Math.min(1.5,-1.5+.005*i);
   const shown=s.step(),at=' at pitch '+s.cat.pitch.toFixed(3);
   assert.equal(s.stage.last.kind,'aim','first person'+at);
   assert.ok(s.rig.pivot.visible&&border(shown,HEAD)<1,'the head left the picture'+at);
   assert.ok(s.offRay(shown)<1e-6,'crosshair off the firing ray'+at);
   const move=far(shown.pos,last.pos);
   const cos=dot(unit(sub(shown.target,shown.pos)),unit(sub(last.target,last.pos)));
   assert.ok(move<3,'jump of '+move+at);
   assert.ok(Math.acos(Math.min(1,cos))<.06,'the view jumped'+at);
   last=shown;
 }
});
test('a cramped room never puts the lens into a wall or behind one',t=>{
 const s=stand(t,[-20,20,0]);
 // Floor, a wall behind, a wall on the right and a ceiling.
 s.walls.push(box([-300,-30,-300],[300,-1,300]),box([-60,-30,-300],[-30,300,300]),
   box([-300,-30,25],[300,300,50]),box([-300,45,-300],[300,60,300]));
 s.view.director.mode='aim';
 let total=0,staged=0;
 for(const pitch of [-1.2,-.4,0,.5,1,1.5])for(let k=0;k<12;k++) {
   let shown;
   s.cat.pitch=pitch;s.cat.yaw=k*Math.PI/6;
   for(let i=0;i<60;i++) {
     const at=` at pitch ${pitch}, heading ${k}, frame ${i}`;
     shown=s.step();
     if(shown===s.core)continue;
     assert.ok(!s.walls.some(b=>touching(b,shown.pos,2)),'lens in a wall'+at);
     if(s.stage.from||s.stage.last.kind!=='aim')continue;
     const body=sub(MIDDLE,shown.pos),gap=Math.hypot(...body);
     assert.ok(gap>23.9&&s.rig.pivot.visible,'lens inside the fur'+at);
     assert.ok(s.walls.every(b=>entry(b,shown.pos,unit(body),gap)===Infinity),'cat behind a wall'+at);
     assert.ok(s.offRay(shown)<1e-6,'crosshair off the firing ray'+at);
   }
   total++;
   if(s.stage.from||s.stage.last.kind!=='aim')continue;
   staged++;
   const hit=s.hit();
   if(hit?.dist>36)assert.ok(Math.abs(far(shown.target,MUZZLE)/hit.dist-1)<.02,
     `crosshair off the hit at pitch ${pitch}, heading ${k}`);
 }
 t.diagnostic(`shoulder view in ${staged} of ${total} poses`);
 assert.ok(staged>=total/2,`shoulder view in only ${staged} of ${total} poses`);
});
// The one test here with the real game: the plane waits ahead of its pilot, and the lens used to reach it
// straight through the head of the cat.
test('the way to the tomcat ace leads over the pilot, not through it',t=>{
 const fs=require('node:fs'),path=require('node:path'),{Host}=require('../runtime/Host.cjs');
 const cache=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'claw-ace-'));
 const host=new Host(cache),size={width:1280,height:720};
 t.after(()=>{host.scene?.closeTiles?.();fs.rmSync(cache,{recursive:true,force:true,maxRetries:3});});
 for(const [level,seed] of [['lounge',300],['kitchen',300],['backyard',300]]) {
   host.frame({...size,steps:0,inputs:[],init:{level,seed,scheme:'mayhem',players:2,catsPerTeam:1,bots:0}});
   const go=(steps,...inputs)=>host.frame({...size,steps,inputs}),s=host.match.sim;
   for(let i=0;i<200&&s.turn.phase!=='aim';i++)go(4);
   const c=s.activeCat();
   s.turn.weapon='tomcatAce';s.turn.round=30;s.teams[s.turn.team].ammo.tomcatAce=1;
   for(let i=0;i<20;i++)go(2);
   go(1,{key:'LeftMouseButton',down:true},{key:'LeftMouseButton',down:false});
   const plane=s.objs.find(o=>o.type==='tomcatAce');
   assert.ok(plane,`${level}: the plane is out`);
   let least=Infinity,shown;
   for(let i=0;i<60;i++){
     shown=go(1).camera.pos;
     least=Math.min(least,far(shown,[c.x,c.y+6,c.z]));
   }
   assert.ok(least>30,`${level}: the lens comes within ${least.toFixed(1)} units of the cat`);
   assert.ok(far(shown,[plane.x,plane.y,plane.z])<90,`${level}: and ends up behind the plane`);
 }
});

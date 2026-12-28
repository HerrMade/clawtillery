'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs'),{Scene}=require('../runtime/Scene.cjs');
const sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
// Five seconds into the first turn, as in the reported screenshot.
function settle(t,seed) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-close-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=(steps,extra={})=>h.frame({steps,width:1920,height:1080,...extra});
 frame(0,{init:{level:'aquarium',seed,bots:0}});
 let f;
 for(let i=0;i<60;i++)f=frame(5);
 const {scene}=h,v=scene.view,rig=v.cats.get(v.state.turn.catId);
 assert.equal(v.director.mode,'follow');assert.ok(v.director.lastSubject===rig);
 // True when the head is part of the instance stream sent to Unreal.
 const drawn=()=>scene.last.has(scene.instances.get(rig.cat.find('head')));
 return {f,frame,scene,v,rig,drawn};
}
test('a cat squeezed under the arch stays visible beside the crosshair',t=>{
 const {f,frame,v,rig,drawn}=settle(t,52),{camera}=f;
 assert.ok(rig.hideBody&&rig.pivot.visible&&drawn());
 assert.notEqual(rig.nodes?.tail?.visible,true);
 // The eye steps aside and up into free space, the look direction stays that of the core.
 const {terrain,turn}=v.state,core=sub(v.camera.target,v.camera.pos),step=sub(camera.pos,v.camera.pos);
 assert.ok(Math.hypot(...sub(sub(camera.target,camera.pos),core))<1e-9,'the view turned');
 const lateral=Math.abs(step[0]*core[2]-step[2]*core[0])/Math.hypot(core[0],core[2]);
 assert.ok(lateral>13.9&&step[1]>9.9&&step[1]<13,'shoulder at '+step);
 assert.ok(!terrain.sphereHit(...camera.pos,2)&&camera.pos[1]-2>turn.waterLevel,'lens in terrain or water');
 const look=sub(camera.target,camera.pos),cat=sub(rig.root.pos,camera.pos);cat[1]+=6;
 const along=dot(look,cat)/Math.hypot(...look),off=Math.sqrt(dot(cat,cat)-along*along);
 assert.ok(off>10,'crosshair only '+off+' units from the cat');
 const far=Math.hypot(...cat);
 assert.ok(!terrain.rayCast(camera.pos,cat.map(x=>x/far),far),'cat behind terrain');
 // Largest distance from the middle of the picture, 1 is the border. Uses the moved lens.
 const spot=p=>{
   const [x,y,,w]=[0,1,2,3].map(i=>dot([...p,1],[0,4,8,12].map(j=>v.renderer.vp[i+j])));
   return Math.max(Math.abs(x/w),Math.abs(y/w));
 };
 assert.ok(spot(camera.target)<1e-3);
 assert.ok(spot(cat.map((x,i)=>x+camera.pos[i]))<.85,'cat left the picture');
 let last=camera.target;
 for(let i=0;i<30;i++) {
   const {target}=frame(i%3?1:0).camera;
   assert.ok(rig.pivot.visible&&drawn(),'flicker in frame '+i);
   assert.ok(Math.hypot(...sub(target,last))<2,'jump in frame '+i);
   last=target;
 }
});
const Q=down=>({inputs:[{key:'Q',down}]});
const muzzle=cat=>[cat.x,cat.y+4,cat.z];
const barrel=cat=>[Math.cos(cat.yaw)*Math.cos(cat.pitch),Math.sin(cat.pitch),Math.sin(cat.yaw)*Math.cos(cat.pitch)];
// Distance from the middle of the drawn picture, 1 is the border.
function border(v,p) {
 const [x,y,,w]=[0,1,2,3].map(i=>dot([...p,1],[0,4,8,12].map(j=>v.renderer.vp[i+j])));
 return w>0?Math.max(Math.abs(x/w),Math.abs(y/w)):Infinity;
}
// World positions of the weapon parts below the rig that were sent to Unreal.
function weapons(scene,rig) {
 const list=[];
 const walk=n=>{
   const sent=scene.last.get(scene.instances.get(n));
   if(sent&&(n.userData?.weaponFinish||/^(weapon:|armory\b)/.test(n.name||'')))
     list.push([44,48,52].map(i=>sent.readFloatLE(i)));
   for(const child of n.children||[])walk(child);
 };
 walk(rig.root);
 return list;
}
// The middle of the picture has to cross the firing ray, and at the first hit if there is one.
function onShot(camera,v,cat) {
 const dir=barrel(cat),look=sub(camera.target,camera.pos),far=Math.hypot(...look),axis=look.map(x=>x/far);
 const w=sub(muzzle(cat),camera.pos),b=dot(dir,axis),d=dot(dir,w),e=dot(axis,w);
 const depth=(b*e-d)/(1-b*b),along=e+b*depth;
 const gap=Math.hypot(...w.map((x,i)=>x+depth*dir[i]-along*axis[i]));
 assert.ok(gap<.05,'crosshair misses the ray by '+gap);
 assert.ok(depth>30,'crossing at depth '+depth);
 const lane=CT.shotTrace(v.state,cat,dir,1600)?.dist;
 const sea=dir[1]<0?(v.state.turn.waterLevel-cat.y-4)/dir[1]:Infinity;
 const stop=Math.min(Number.isFinite(lane)?lane:Infinity,sea);
 if(stop>36&&stop<1599)assert.ok(Math.abs(depth/stop-1)<.02,'crosshair at '+depth+', hit at '+stop);
}
test('Q shows cat and weapon over the shoulder with the crosshair on the shot',t=>{
 const {frame,scene,v,rig,drawn}=settle(t,131);
 v.state.turn.weapon='yarnRocket';
 for(let i=0;i<12;i++)frame(5);
 assert.ok(weapons(scene,rig).length,'no held weapon in the follow view');
 let f=frame(1,Q(true));
 for(let i=0;i<90;i++)f=frame(1);
 const {camera}=f,cat=v.state.cats.find(c=>c.id===v.state.turn.catId),[x,y,z]=rig.root.pos;
 assert.equal(v.director.mode,'aim');
 assert.ok(rig.pivot.visible&&drawn(),'the cat is missing');
 assert.ok(border(v,[x,y+12,z])<1,'the head left the picture');
 assert.ok(weapons(scene,rig).some(p=>border(v,p)<1),'the weapon is missing');
 assert.ok(!v.state.terrain.sphereHit(...camera.pos,2),'lens in terrain');
 onShot(camera,v,cat);
 // The body stays beside the crosshair.
 const look=sub(camera.target,camera.pos),body=sub([x,y+6,z],camera.pos),depth=dot(look,body)/Math.hypot(...look);
 assert.ok(Math.sqrt(dot(body,body)-depth*depth)>6,'the cat covers the crosshair');
 // The camera of the core still sits on the firing axis.
 assert.ok(Math.hypot(...sub(v.camera.pos,muzzle(cat)))<13);
});
test('the crosshair stays on the shot from low to steep pitch',t=>{
 const {frame,v,rig}=settle(t,131),cat=v.state.cats.find(c=>c.id===v.state.turn.catId);
 frame(1,Q(true));
 let staged=0;
 for(const pitch of [-.25,.25,.6,.95]) {
   let f;
   cat.pitch=pitch;
   for(let i=0;i<60;i++)f=frame(1);
   assert.equal(v.director.mode,'aim');
   if(!rig.pivot.visible){assert.deepEqual(f.camera.pos,v.camera.pos);continue;}
   staged++;onShot(f.camera,v,cat);
 }
 assert.ok(staged>=3,'shoulder view at only '+staged+' of 4 angles');
});
test('the shoulder view eases in and out without a jump and never sticks',t=>{
 const {frame,v,drawn}=settle(t,131);
 let last=frame(1).camera;
 const step=(extra={})=>{
   const {camera}=frame(1,extra),a=sub(last.target,last.pos),b=sub(camera.target,camera.pos);
   const move=Math.hypot(...sub(camera.pos,last.pos));
   const turn=Math.acos(Math.min(1,dot(a,b)/(Math.hypot(...a)*Math.hypot(...b))));
   assert.ok(move<20&&turn<.2,'jump of '+move+' units and '+turn+' rad');
   assert.ok(drawn(),'the cat flickers');
   last=camera;
 };
 step(Q(true));
 for(let i=0;i<45;i++)step();
 assert.equal(v.director.mode,'aim');
 assert.ok(Math.hypot(...sub(last.pos,v.camera.pos))>15,'still in first person');
 // Works for a toggle as well as for a held key.
 step(Q(false));
 if(v.director.mode==='aim')step(Q(true));
 for(let i=0;i<60;i++)step();
 assert.equal(v.director.mode,'follow');
 assert.deepEqual(last.pos,v.camera.pos);
 assert.deepEqual(last.target,v.camera.target);
});
test('Q under the arch finds a clear shoulder or keeps the first person view',t=>{
 const {frame,v,rig,drawn}=settle(t,476);
 let f=frame(5,Q(true));
 for(let i=0;i<12;i++)f=frame(5);
 assert.equal(v.director.mode,'aim');assert.equal(drawn(),rig.pivot.visible);
 if(!rig.pivot.visible) {
   assert.deepEqual(f.camera.pos,v.camera.pos);
   assert.deepEqual(f.camera.target,v.camera.target);
   return;
 }
 const [x,y,z]=rig.root.pos,cat=sub([x,y+6,z],f.camera.pos),far=Math.hypot(...cat);
 assert.ok(far>=23,'lens inside the fur');
 assert.ok(!v.state.terrain.sphereHit(...f.camera.pos,2),'lens in terrain');
 assert.ok(!v.state.terrain.rayCast(f.camera.pos,cat.map(a=>a/far),far),'cat behind terrain');
 onShot(f.camera,v,v.state.cats.find(c=>c.id===v.state.turn.catId));
});
test('a full turn with Q in tight quarters keeps the lens out of terrain and the cat in sight',t=>{
 const {frame,scene,v,rig}=settle(t,476),cat=v.state.cats.find(c=>c.id===v.state.turn.catId);
 frame(1,Q(true));
 for(let i=0;i<180;i++) {
   cat.yaw+=Math.PI/90;
   const {camera}=frame(1),{terrain}=v.state;
   assert.equal(v.director.mode,'aim');
   if(Math.hypot(...sub(camera.pos,v.camera.pos))<1e-6)continue;
   assert.ok(!terrain.sphereHit(...camera.pos,2),'lens in terrain in frame '+i);
   if(scene.stage.from||scene.stage.last.kind!=='aim')continue;
   const [x,y,z]=rig.root.pos,body=sub([x,y+6,z],camera.pos),far=Math.hypot(...body);
   assert.ok(rig.pivot.visible,'the cat is missing in frame '+i);
   assert.ok(!terrain.rayCast(camera.pos,body.map(a=>a/far),far),'cat behind terrain in frame '+i);
 }
});
// The measured sweep: Q held, headings of 45 degrees, up to the given one.
function heading(t,level,seed,last) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-close-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),frame=(steps,extra={})=>h.frame({steps,width:1920,height:1080,...extra});
 frame(0,{init:{level,seed,bots:0}});
 for(let i=0;i<38;i++)frame(8);
 const {scene}=h,v=scene.view,cat=v.state.cats.find(c=>c.id===v.state.turn.catId),rig=v.cats.get(cat.id);
 frame(1,Q(true));
 cat.pitch=.35;
 let f;
 for(let k=0;k<=last;k++) {
   if(k)frame(1,{inputs:[{dx:Math.PI/4/.0047775,dy:0}]});
   for(let i=0;i<9;i++)f=frame(5);
 }
 return {f,frame,scene,v,rig,cat};
}
// Each of these once lost the cat or the weapon. Both were measured in the picture since.
for(const [level,seed,k] of [['rooftops',859,4],['aquarium',476,7],['pirates',476,5],
 ['rooftops',476,7],['harbor',859,2]])test(`Q in a tight spot: ${level} ${seed}, heading ${k}`,t=>{
 const {f,scene,v,rig,cat}=heading(t,level,seed,k),{camera}=f,{terrain,turn}=v.state,[x,y,z]=rig.root.pos;
 assert.equal(v.director.mode,'aim');
 const seen=rig.pivot.visible&&border(v,[x,y+12,z])<1,armed=weapons(scene,rig).some(p=>border(v,p)<1);
 assert.equal(scene.stage.last.kind,'aim','still in first person');
 assert.ok(seen,'the head left the picture');
 assert.ok(armed,'the weapon left the picture');
 assert.ok(camera.fov<1.4701,'field of view of '+camera.fov);
 assert.ok(!terrain.sphereHit(...camera.pos,2)&&camera.pos[1]-2>turn.waterLevel,'lens in terrain or water');
 const body=sub([x,y+6,z],camera.pos),far=Math.hypot(...body);
 assert.ok(far>=23,'lens inside the fur');
 assert.ok(!terrain.rayCast(camera.pos,body.map(a=>a/far),far),'cat behind terrain');
 if(!scene.stage.from)onShot(camera,v,cat);
});
// Steep aims on real maps. The last pitch is the limit of the input.
for(const [level,seed] of [['aquarium',131],['aquarium',476],['rooftops',859],['harbor',859]])test(`Q at a steep aim: ${level} ${seed}`,t=>{
 const {frame,scene,v,rig,cat}=heading(t,level,seed,0),start=cat.yaw;
 let sky=0,seen=0,armed=0;
 for(let k=0;k<4;k++)for(const pitch of [1.214,1.5]) {
   let f;
   cat.yaw=start+k*Math.PI/2;cat.pitch=pitch;
   for(let i=0;i<15;i++)f=frame(5);
   assert.equal(v.director.mode,'aim');
   const at=` at heading ${k}, pitch ${pitch}`,{camera}=f,{terrain,turn}=v.state,[x,y,z]=rig.root.pos;
   const open=!(CT.shotTrace(v.state,cat,barrel(cat),1600)?.dist<1599);
   const head=rig.pivot.visible&&border(v,[x,y+12,z])<1,gun=weapons(scene,rig).some(p=>border(v,p)<1);
   if(open) {
     sky++;
     if(head)seen++;
     if(head&&gun)armed++;
   }
   if(scene.stage.last.kind!=='aim')continue;
   assert.ok(head,'the head left the picture'+at);
   assert.ok(camera.fov<1.4701,'field of view of '+camera.fov+at);
   assert.ok(!terrain.sphereHit(...camera.pos,2)&&camera.pos[1]-2>turn.waterLevel,'lens in terrain or water'+at);
   const body=sub([x,y+6,z],camera.pos),far=Math.hypot(...body);
   assert.ok(!terrain.rayCast(camera.pos,body.map(a=>a/far),far),'cat behind terrain'+at);
   if(scene.stage.from)continue;
   onShot(camera,v,cat);
   // A regular arm of nearly full length has to show the weapon too.
   if(open&&far>=55&&!scene.stage.arm.lift)assert.ok(gun,'the weapon left the picture'+at);
 }
 t.diagnostic(`sky ${sky}, head ${seen}, weapon ${armed}`);
 assert.ok(seen>=.75*sky,`only sky in ${sky-seen} of ${sky} steep aims`);
});
test('the sniper scope stays the first person view of the core',t=>{
 const {frame,v,rig,drawn}=settle(t,131);
 v.state.turn.weapon='sniper';frame(5);
 let f=frame(1,Q(true));
 for(let i=0;i<20;i++) {
   assert.equal(v.state.turn.weapon,'sniper');assert.equal(v.director.mode,'aim');
   assert.ok(!rig.pivot.visible&&!drawn(),'body in the scope');
   assert.deepEqual(f.camera.pos,v.camera.pos);
   assert.deepEqual(f.camera.target,v.camera.target);
   assert.equal(f.camera.fov,v.camera.fov);
   f=frame(1);
 }
 assert.ok(f.camera.fov<.7,'no zoom');
});
test('open terrain keeps the original follow view',t=>{
 const {f,v,rig,drawn}=settle(t,131);
 assert.ok(!rig.hideBody&&rig.pivot.visible&&drawn());
 assert.deepEqual(f.camera.pos,v.camera.pos);
 assert.deepEqual(f.camera.target,v.camera.target);
});
test('the lens takes the free shoulder and falls back to the core view when cramped',()=>{
 const rig={root:{pos:[0,0,0]},pivot:{visible:false},hideBody:true};
 const camera={pos:[0,6,32],target:[0,6,0],fov:1.3};
 let solid;
 const terrain={rayCast:()=>null,sphereHit:x=>solid(x)?{dist:0}:null};
 const scene={view:{camera,director:{mode:'follow',lastSubject:rig},cats:new Map([[0,rig]]),
   state:{terrain,cats:[{id:0,hp:100,alive:true}],turn:{catId:0,waterLevel:-50}},roots:[],renderer:{render(){}}}};
 const look=dt=>{rig.pivot.visible=false;return Scene.prototype.closeFollow.call(scene,{},dt);};
 for(const open of [1,-1]) {
   scene.close=null;solid=x=>x*open<-1;
   let f;
   for(let i=0;i<120;i++)f=look(1/60);
   assert.ok(rig.pivot.visible&&f.pos[0]*open>13.9);
   assert.deepEqual(sub(f.target,f.pos),[0,0,-32]);
   // A pause holds the framing.
   assert.deepEqual(look(0).pos,f.pos);
 }
 solid=()=>true;
 assert.equal(look(1/60),camera);assert.equal(rig.pivot.visible,false);
 assert.deepEqual(camera.pos,[0,6,32]);
});
// Only a ray along the way was tested. A ledge beside it then filled a third of the picture for a few frames.
test('on the way to a shoulder the lens keeps clear of ground beside it',()=>{
 const rig={root:{pos:[0,0,0]},pivot:{visible:false},hideBody:true},core=[0,6,32];
 const camera={pos:core,target:[0,6,0],fov:1.3};
 for(const [water,back] of [[-50,[0,0,-1]],[-50,[0,0,1]],[9,[0,-1,0]]]) {
   // A post right behind the way, from one unit behind the lens on. The last two cases leave no room to move off it.
   const gap=(x,y,z)=>Math.hypot(Math.max(0,2.5-x,x-5.5),Math.max(0,33-z));
   const terrain={rayCast:()=>null,sphereHit:(x,y,z,r)=>gap(x,y,z)<r?{dist:0}:null,sphereNormal:()=>back};
   const scene={close:null,view:{camera,director:{mode:'follow',lastSubject:rig},cats:new Map([[0,rig]]),
     state:{terrain,cats:[{id:0,hp:100,alive:true}],level:{},objs:[],turn:{catId:0,waterLevel:water}},roots:[],renderer:{render(){}}}};
   let f,last=core,moved=0;
   for(let i=0;i<120;i++) {
     f=Scene.prototype.closeFollow.call(scene,{},1/60);
     assert.ok(gap(...f.pos)>=2||f.pos.every((x,j)=>x===core[j]),'lens '+gap(...f.pos)+' from the post in frame '+i);
     if(back[2]<0)assert.ok(Math.hypot(...sub(f.pos,last))<3.5,'jump in frame '+i);
     moved=Math.max(moved,core[2]-f.pos[2]);last=f.pos;
     assert.ok(Math.hypot(...sub(sub(f.target,f.pos),[0,0,-32]))<1e-9,'the view turned');
   }
   assert.ok(f.pos[0]>13.9,'shoulder never reached');
   if(back[2]<0)assert.ok(moved>0&&moved<=2,'moved '+moved);
 }
});
test('the distance limit has hysteresis and other views stay untouched',()=>{
 const rig={root:{pos:[0,0,0]},pivot:{visible:false},hideBody:true};
 const director={mode:'follow',lastSubject:rig};
 const view={camera:{pos:[0,6,32],target:[0,6,0],fov:1.3},director,cats:new Map([[0,rig]]),
   state:{cats:[{id:0,hp:100,alive:true}],turn:{catId:0}},roots:[],renderer:{render(){}}};
 const scene={view};
 // Returns whether the body is visible and whether the original camera is used.
 const look=(r,ui={})=>{
   rig.pivot.visible=false;view.camera.pos[2]=r;
   const camera=Scene.prototype.closeFollow.call(scene,ui,1/60);
   return [rig.pivot.visible,camera===view.camera];
 };
 assert.deepEqual([32,24,22,24,27].map(r=>look(r)[0]),[true,true,false,false,true]);
 assert.deepEqual(look(32,{aimMode:true}),[false,true]);
 director.mode='dig';assert.deepEqual(look(32),[false,true]);
 director.mode='follow';director.lastSubject={};assert.deepEqual(look(32),[false,true]);
 director.lastSubject=rig;rig.hideBody=false;assert.deepEqual(look(60),[false,true]);
});
// The smoke that marks a crate from afar used to stand as a wall across the picture of a cat beside it.
test('the smoke of a crate fades right before the lens and stays a signal from afar',t=>{
 const fs=require('node:fs'),path=require('node:path'),{Host}=require('../runtime/Host.cjs');
 const cache=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'claw-smoke-'));
 const h=new Host(cache),size={width:1280,height:720},go=n=>h.frame({...size,steps:n,inputs:[]});
 t.after(()=>{h.scene?.closeTiles?.();fs.rmSync(cache,{recursive:true,force:true,maxRetries:3});});
 h.frame({...size,steps:0,inputs:[],init:{level:'backyard',seed:11,scheme:'mayhem',players:2,catsPerTeam:1,bots:0,crateRate:0}});
 const s=h.match.sim;
 for(let i=0;i<300&&s.turn.phase!=='aim';i++)go(4);
 const {parts}=h.scene.view.fx,c=s.activeCat(),tint=[.25,.67,1]; // the blue of a utility crate
 const thickest=back=>{
   const x=c.x-back*Math.cos(c.yaw),z=c.z-back*Math.sin(c.yaw);
   s.objs=[{id:s.nextId++,kind:'crate',type:'utility',x,y:c.y,z,vx:0,vy:0,vz:0,yaw:0,spin:0,landed:true,rest:true,team:-1,round:1}];
   parts.length=0;
   let most=0;
   for(let i=0;i<60;i++) {
     go(2);
     for(const p of h.scene.view.fx.parts)
       if(p.r===tint[0]&&p.g===tint[1]&&p.b===tint[2]&&p.start===6)most=Math.max(most,p.alpha);
   }
   return most;
 };
 const near=thickest(60),away=thickest(-320);
 assert.ok(near<.2,`beside the lens: ${near.toFixed(2)}`);
 assert.ok(away>.4,`from afar: ${away.toFixed(2)}`);
});

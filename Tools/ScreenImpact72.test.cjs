'use strict';
// Run with: node --test Tools/ScreenImpact72.test.cjs
// Large blasts have to be readable in the drawn picture: big enough, not cut off at the border, together
// with shooter and victim, and without a jump. See READ and NEAR in Scene.cjs. The first tests drive Stage
// alone in open air or between plain boxes, the last one plays a real shot.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs'),{Scene}=require('../runtime/Scene.cjs');
const TICK=1/60,REST=[-120,40,0],FOV=.87,SURFACE=CT.aimSurface;
const sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const size=a=>Math.hypot(...a),far=(a,b)=>size(sub(a,b)),unit=a=>a.map(x=>x/size(a));
const heading=({pos,target})=>unit(sub(target,pos));
const angle=(a,b)=>Math.acos(Math.min(1,dot(a,b)));
const boom=([x,y,z],r)=>({e:'boom',x,y,z,r,weapon:'hairball'});
// A ball in a 16:9 picture. centre and rim are distances from the middle, 1 is the border. share is the
// diameter as a part of the height.
function picture(camera,at,r=0) {
 const look=heading(camera),q=sub(at,camera.pos),z=dot(q,look),half=Math.tan(camera.fov/2);
 if(!(z>0)) return {centre:Infinity,rim:Infinity,share:0,x:Infinity,y:Infinity};
 const flat=Math.hypot(look[0],look[2]),side=[-look[2]/flat,0,look[0]/flat];
 const x=Math.abs(dot(q,side))/z/half,y=Math.sqrt(Math.max(0,dot(q,q)-z*z-dot(q,side)**2))/z/half,share=r/z/half;
 return {centre:Math.max(x*9/16,y),rim:Math.max((x+share)*9/16,y+share),share,x,y};
}
// The disc of a blast, counted on a fixed grid. visible is the part of it inside the picture, area the part
// of the picture that it fills.
function occupied(camera,at,r) {
 const {x,y,share}=picture(camera,at,r),N=60;
 if(!(share>0)) return {visible:0,area:0};
 let all=0,inside=0;
 for(let i=0;i<N;i++)for(let j=0;j<N;j++) {
   const u=(2*i+1)/N-1,v=(2*j+1)/N-1;
   if(u*u+v*v>1)continue;
   all++;
   if(Math.abs(x+share*u)<16/9&&Math.abs(y+share*v)<1)inside++;
 }
 const visible=inside/all;
 return {visible,area:visible*Math.PI*share*share/(4*16/9)};
}
// A terrain of plain boxes for bench().
function boxes(...list) {
 return {
   rayCast(from,dir,len) {
     let dist=len;
     for(const {min,max} of list) {
       let near=0,away=Infinity;
       for(let i=0;i<3;i++) {
         const d=dir[i]||1e-12,p=(min[i]-from[i])/d,q=(max[i]-from[i])/d;
         near=Math.max(near,Math.min(p,q));away=Math.min(away,Math.max(p,q));
       }
       if(near<=away)dist=Math.min(dist,near);
     }
     return dist<len?{dist}:null;
   },
   sphereHit:(...ball)=>{
     const r=ball.pop();
     return list.some(({min,max})=>size(ball.map((x,i)=>Math.max(min[i]-x,0,x-max[i])))<r)?{dist:0}:null;
   }
 };
}
// The active cat stands in the origin and looks along +x. The test moves the camera of the core by hand.
function bench(t) {
 t.after(()=>{CT.aimSurface=SURFACE;});
 CT.aimSurface=state=>state.terrain;
 const world={hit:null},rig={root:{pos:[0,0,0]},pivot:{visible:true},nodes:{tail:{visible:true}}};
 const view={director:{mode:'follow'},cats:new Map([[0,rig]]),roots:[],
   renderer:{canvas:{clientWidth:16,clientHeight:9},render(){}},
   state:{terrain:{rayCast:()=>world.hit,sphereHit:()=>null},objs:[],cats:[{id:0,hp:100,alive:true,grounded:true}],
     turn:{catId:0,phase:'aim',weapon:'hairball',waterLevel:-500}}};
 const core={pos:[...REST],target:[0,10,0],fov:FOV},stage=new Scene.Stage();
 const step=(events=[],dt=TICK)=>stage.update(view,core,events,dt);
 // The shot is long over, and the core follows a cat that flies at the given height above x=300.
 const throwCat=height=>{
   view.state.turn.phase='retreat';
   assert.equal(step(),core);
   view.state.cats.push({id:1,hp:60,alive:true,grounded:false,hurtT:0,x:300,y:height-6,z:0});
   Object.assign(view.director,{mode:'knockback',knocked:1});
   core.pos=[163,height+51,0];core.target=[300,height,0];
 };
 // A short shot whose blast falls into the resting picture.
 const fire=()=>{
   assert.equal(step(),core);
   view.state.turn.phase='retreat';view.director.mode='impact';
   core.pos=[200,60,90];core.target=[260,10,90];
 };
 return {world,view,core,stage,step,throwCat,fire};
}

test('steep nearby hits stay inside the frame from the first guest picture',t=>{
 for(const hz of [30,60,120])for(const w of [12,16,21])for(const at of [[-90,-70,0],[-80,-55,37]]) {
   const {stage,core,view,step}=bench(t);
   view.renderer.canvas.clientWidth=w;
   view.state.turn.phase='retreat';
   step();
   view.director.mode='impact';
   core.target=at;
   const blast=boom(at,78);
   for(let i=0;i<Math.ceil(.14*hz);i++){
     const cam=step(i?[]:[blast],1/hz);
     assert.equal(stage.last.kind,'near');
     const {x,y}=picture(cam,at);
     assert.ok(Math.max(x*9/w,y)<.96,'miss at '+hz+' fps, '+w+':9, frame '+i+', x='+x*9/w+', y='+y);
     // Only the bearing can change. Keep the existing cubic path out of danger.
     const k=Math.max(0,1-(i+1)/hz/.18)**3;
     const wanted=stage.near.pos.map((v,j)=>v+(REST[j]-v)*k);
     assert.ok(Math.hypot(...sub(cam.pos,wanted))<.001,'cubic path changed at '+hz+' fps, '+at+' frame '+i);
     if(!i)assert.deepEqual(step([],0).pos,cam.pos,'pause must keep its position');
   }
 }
});

test('a blast below a thrown victim comes back into the picture together with the victim',t=>{
 const BLAST=[300,15,0],VICTIM=[300,80,0];
 for(const hz of [30,60,120]) {
   const {core,step,throwCat}=bench(t),dt=1/hz;
   throwCat(80);
   assert.ok(picture(core,BLAST,40).rim>1.2,'the view of the core is meant to cut the blast off');
   let last=heading(core),shown;
   for(let i=0;i<Math.ceil(.22*hz);i++) {
     shown=step(i?[]:[boom(BLAST,40)],dt);
     assert.deepEqual([...shown.pos],core.pos,'only the view may turn');
     assert.equal(shown.fov,FOV);
     const now=heading(shown);
     assert.ok(angle(now,last)<2.6*dt,`the view jumped by ${angle(now,last)} in picture ${i} at ${hz} Hz`);
     last=now;
   }
   const {rim}=picture(shown,BLAST,40);
   assert.ok(rim<.95,`the blast ends at ${rim} after 220 ms at ${hz} Hz`);
   assert.ok(picture(shown,VICTIM,9).rim<.92,'the victim left the picture');
 }
});
test('a high throw keeps the victim, then the core has its own view of the landing back',t=>{
 const BLAST=[300,15,0],VICTIM=[300,200,0],{core,step,throwCat}=bench(t);
 throwCat(200);
 assert.ok(picture(core,BLAST).centre>1.5);
 let shown,last=heading(core);
 const play=(ticks,events=[])=>{
   for(let i=0;i<ticks;i++) {
     shown=step(i?[]:events);
     assert.ok(picture(shown,VICTIM,9).rim<.97,'the victim left the picture');
     const now=heading(shown);
     assert.ok(angle(now,last)<2.6*TICK,'the view jumped');
     last=now;
   }
 };
 play(24,[boom(BLAST,40)]);
 assert.ok(picture(shown,BLAST).centre<1,'the middle of the blast stays outside');
 play(45);
 assert.equal(shown,core,'the turn outlived the blast');
});
test('a pause holds the turned view',t=>{
 const {step,throwCat}=bench(t);
 throwCat(80);
 let shown=step([boom([300,15,0],40)]);
 for(let i=0;i<5;i++)shown=step();
 for(let i=0;i<20;i++) {
   const still=step([],0);
   assert.deepEqual([...still.pos],[...shown.pos]);assert.deepEqual([...still.target],[...shown.target]);
 }
});
test('a large blast far off grows to a sixth of the resting picture and the lens stays',t=>{
 const BLAST=[300,0,0],{core,stage,step,fire}=bench(t);
 fire();
 assert.ok(picture({pos:REST,target:[0,10,0],fov:FOV},BLAST,26).share<1/6,'this blast is meant to be small');
 let fov=FOV,rests=0;
 for(let i=0;i<110;i++) {
   const shown=step(i?[]:[boom(BLAST,26)]);
   assert.ok(Math.abs(shown.fov-fov)<.0201,`zoom jump of ${shown.fov-fov} in picture ${i}`);
   fov=shown.fov;
   if(stage.last.kind!=='hold')continue;
   rests++;
   assert.deepEqual([...shown.pos],REST);
   assert.ok(angle(heading(shown),unit(sub([0,10,0],REST)))<1e-6,'the resting view turned');
   assert.ok(picture(shown,[0,6,0]).rim<.95,'the shooter left the picture');
   if(i>=24) {
     const {share,rim}=picture(shown,BLAST,26);
     assert.ok(share>=1/6&&rim<.95,`share of ${share}, rim at ${rim} in picture ${i}`);
   }
 }
 assert.ok(rests>40,'only '+rests+' resting pictures');
 assert.equal(step(),core,'the zoom never ended');
});
test('a blast at the lower border of a resting picture opens the view until it is whole',t=>{
 const BLAST=[60,-85,0],{stage,step,fire}=bench(t);
 fire();
 assert.ok(picture({pos:REST,target:[0,10,0],fov:FOV},BLAST,40).rim>1.2,'this blast is meant to be cut off');
 let shown,fov=FOV;
 for(let i=0;i<24;i++) {
   shown=step(i?[]:[boom(BLAST,40)]);
   assert.equal(stage.last.kind,'hold');
   assert.ok(shown.fov>=fov&&shown.fov-fov<.0201,'zoom jump in picture '+i);
   fov=shown.fov;
 }
 assert.deepEqual([...shown.pos],REST);
 assert.ok(picture(shown,BLAST,40).rim<.95,'the blast is still cut off');
});
test('small pellets and the calm camera keep the picture they had',t=>{
 const pellets=[-20,-10,0,10,20].map(z=>boom([300,0,z],15));
 for(const [name,calm,events] of [['pellets',false,pellets],['calm',true,[boom([300,0,0],26)]]]) {
   const a=bench(t);
   a.stage.calm=calm;a.fire();
   for(let i=0;i<40;i++) {
     const shown=a.step(i?[]:events);
     assert.equal(a.stage.last.kind,'hold',name);
     assert.deepEqual([...shown.pos],REST,name);assert.equal(shown.fov,FOV,name);
   }
   const b=bench(t);
   b.stage.calm=calm;b.throwCat(80);
   const low=calm?[boom([300,15,0],40)]:[boom([300,15,0],15)];
   for(let i=0;i<30;i++)assert.equal(b.step(i?[]:low),b.core,name+' in picture '+i);
 }
});
test('a covered blast, a volley and a portrait keep the view of the core',t=>{
 const covered=bench(t);
 covered.throwCat(80);covered.world.hit={dist:10};
 for(let i=0;i<30;i++)assert.equal(covered.step(i?[]:[boom([300,15,0],40)]),covered.core);
 for(const impact of [{spread:135},{portrait:true},{dialogue:true}]) {
   const {view,core,step,throwCat}=bench(t);
   throwCat(80);
   Object.assign(view.director,{mode:'impact',impact});
   for(let i=0;i<30;i++)assert.equal(step(i?[]:[boom([300,15,0],40)]),core,Object.keys(impact)[0]);
 }
});
test('aiming and the map drop the turn at once',t=>{
 for(const mode of ['aim','target']) {
   const {view,core,step,throwCat}=bench(t);
   throwCat(80);
   step([boom([300,15,0],40)]);
   for(let i=0;i<8;i++)step();
   assert.notEqual(step(),core,'nothing to drop');
   // The scope has no shoulder view, so the core stays in charge.
   view.state.turn.weapon='sniper';view.director.mode=mode;
   assert.equal(step(),core,mode);
 }
});
test('a ledge between blast and cat gets one checked angle, never a look through a solid wall',t=>{
 const {stage,core,view}=bench(t);
 Object.assign(core,{pos:[944,215,1100],target:[1075,164,1080]});
 Object.assign(view.director,{impact:{until:3.69},knocked:1});
 view.clock=3;
 view.state.cats.push({id:1,alive:true,x:1085,y:115,z:1081,hurtT:.02});
 view.state.terrain.rayCast=(from,d,len)=>from[1]<225&&d[1]<-.48?{dist:48}:null;
 const blast=()=>({at:[1070,155,1079],r:48,age:.02});
 stage.burst=blast();
 const shown=stage.stepCut(view,'impact',core);
 assert.ok(shown&&shown.pos[1]>225);
 assert.equal(stage.stepCut(view,'impact',core),shown,'one framing per impact');
 assert.ok(picture(shown,stage.burst.at,32).rim<1);
 assert.ok(picture(shown,[1085,121,1081],9).rim<1);
 assert.equal(stage.stepCut(view,'aim',core),null);
 stage.burst=blast();view.state.terrain.rayCast=()=>({dist:1});
 assert.equal(stage.stepCut(view,'impact',core),null);
});

// A yarn rocket at point blank: the blast is 1.4 radii in front of the resting lens.
const CLOSE=[-60,20,0],WIDE=46,FLOOR={min:[-900,-60,-900],max:[900,-12,900]};
test('a point blank blast is whole after 60 ms, together with the shooter and without a jump',t=>{
 const before=occupied({pos:REST,target:[0,10,0],fov:FOV},CLOSE,WIDE);
 assert.ok(before.visible<.85,'the resting picture is meant to cut this blast off: '+before.visible);
 for(const hz of [30,60,120]) {
   const {stage,step,fire}=bench(t),dt=1/hz;
   fire();
   let last=REST,shown;
   for(let i=0;i<Math.floor(.5*hz);i++) {
     shown=step(i?[]:[boom(CLOSE,WIDE)],dt);
     const at=` in picture ${i} at ${hz} Hz`,{visible,area}=occupied(shown,CLOSE,WIDE);
     assert.equal(stage.last.kind,'near',at);
     assert.ok(far(shown.pos,last)<1400*dt,`the lens jumped by ${far(shown.pos,last)}`+at);
     assert.ok(far(shown.pos,CLOSE)>=1.29*WIDE,'the lens is inside the blast'+at);
     if((i+1)*dt>.06) {
       assert.ok(visible>.98,`only ${visible} of the blast shows`+at);
       assert.ok(area>.05&&area<.5,`the blast fills ${area} of the picture`+at);
       assert.ok(picture(shown,CLOSE,WIDE).rim<.97,'the blast touches the border'+at);
     }
     last=[...shown.pos];
   }
   assert.ok(picture(shown,[0,6,0],9).rim<.95,'the shooter left the picture');
 }
});
test('blasts around and inside the lens are shown from outside for 40 seeds',t=>{
 for(let seed=1;seed<=40;seed++) {
   let s=seed*7919;
   const random=()=>(s=(s*48271)%2147483647)/2147483647;
   random();
   const r=28+32*random(),a=2*Math.PI*random(),up=2*random()-1,flat=Math.sqrt(1-up*up),d=(.25+1.6*random())*r;
   const at=[REST[0]+d*flat*Math.cos(a),REST[1]+d*up,REST[2]+d*flat*Math.sin(a)],{stage,step,fire}=bench(t);
   fire();
   for(let i=0;i<30;i++) {
     const shown=step(i?[]:[boom(at,r)]),where=` with seed ${seed} in picture ${i}`;
     assert.equal(stage.last.kind,'near',where);
     assert.ok(far(shown.pos,at)>=1.29*r,'the lens is inside the blast'+where);
     if(i<8)continue;
     const {visible,area}=occupied(shown,at,r);
     assert.ok(visible>.97,`only ${visible} of the blast shows`+where);
     assert.ok(area>.03&&area<.6,`the blast fills ${area} of the picture`+where);
   }
 }
});
test('a wall behind the lens or a low roof sends it to a free place on a free way',t=>{
 const wall={min:[-400,-60,-900],max:[-135,500,900]},roof={min:[-900,62,-900],max:[900,80,900]};
 for(const [name,block] of [['wall',wall],['roof',roof]]) {
   const {view,stage,step,fire}=bench(t),terrain=boxes(FLOOR,block);
   Object.assign(view.state.terrain,terrain);
   fire();
   let last=REST,shown;
   for(let i=0;i<30;i++) {
     shown=step(i?[]:[boom(CLOSE,WIDE)]);
     const way=sub(shown.pos,last),at=` at the ${name} in picture ${i}`;
     assert.equal(stage.last.kind,'near',at);
     assert.ok(!terrain.sphereHit(...shown.pos,1.6),'the lens is in terrain'+at);
     assert.ok(shown.pos[1]>FLOOR.max[1]+1.6,'the lens is below the floor'+at);
     if(size(way)>.01)assert.ok(!terrain.rayCast(last,unit(way),size(way)),'the lens went through terrain'+at);
     if(i>=8)assert.ok(occupied(shown,CLOSE,WIDE).visible>.97,'the blast is cut off'+at);
     last=[...shown.pos];
   }
   const ray=sub(CLOSE,shown.pos);
   assert.ok(!terrain.rayCast(shown.pos,unit(ray),size(ray)),'the blast is hidden at the '+name);
   assert.ok(picture(shown,[0,6,0],9).rim<.97,'the shooter left the picture at the '+name);
 }
 const {world,stage,step,fire}=bench(t);
 fire();world.hit={dist:1};
 for(let i=0;i<5;i++) {
   assert.deepEqual([...step(i?[]:[boom(CLOSE,WIDE)]).pos],REST,'no room, no way');
   assert.equal(stage.last.kind,'hold');
 }
});
test('the calm camera cuts once to a close blast and then stands still',t=>{
 const {stage,step,fire}=bench(t);
 stage.calm=true;fire();
 const first=step([boom(CLOSE,WIDE)]),pos=[...first.pos],target=[...first.target];
 assert.equal(stage.last.kind,'near');
 assert.ok(occupied(first,CLOSE,WIDE).visible>.98);
 for(let i=0;i<25;i++) {
   const shown=step();
   assert.deepEqual([...shown.pos],pos);assert.deepEqual([...shown.target],target);assert.equal(shown.fov,first.fov);
 }
});
test('a pause holds the way out of a close blast',t=>{
 const {step,fire}=bench(t);
 fire();step([boom(CLOSE,WIDE)]);
 const {pos}=step();
 for(let i=0;i<10;i++)assert.ok(far(step([],0).pos,pos)<1e-9);
 assert.ok(far(step().pos,pos)>1,'the way does not go on');
});
test('a long shot with room in front of the lens keeps the place of the core',t=>{
 const {view,core,stage,step}=bench(t),AT=[600,12,0];
 view.director.mode='chase';core.pos=[500,60,0];core.target=[600,20,0];
 step();
 Object.assign(view.director,{mode:'impact',impact:{until:9}});
 for(let i=0;i<40;i++) {
   assert.deepEqual([...step(i?[]:[boom(AT,WIDE)]).pos],core.pos);
   assert.equal(stage.last.kind,'core');
 }
});
test('a victim that flies out of the close picture goes back to the core and its landing',t=>{
 const {view,core,stage,step}=bench(t);
 step();
 const cat={id:1,hp:60,alive:true,grounded:false,hurtT:0,x:-40,y:20,z:0};
 view.state.turn.phase='retreat';view.state.cats.push(cat);
 Object.assign(view.director,{mode:'knockback',knocked:1});
 core.pos=[-180,60,60];
 let last=REST,near=0,shown;
 for(let i=0;i<90;i++) {
   core.target=[cat.x,cat.y+6,cat.z];
   shown=step(i?[]:[boom(CLOSE,WIDE)]);
   assert.ok(far(shown.pos,last)<30,'the lens jumped in picture '+i);
   if(stage.last.kind==='near')near++;
   last=[...shown.pos];cat.y+=5;
 }
 assert.ok(near>4&&near<30,near+' pictures from the close place');
 assert.equal(shown,core,'the core never got its view of the landing back');
});

test('a real blast never moves the lens of the core',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-screen-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),down=key=>({key,down:true}),up=key=>({key,down:false});
 const frame=(inputs=[],steps=1,extra={})=>h.frame({inputs,steps,width:1920,height:1080,...extra});
 frame([],0,{init:{level:'tavern',seed:476,players:4,catsPerTeam:4}});
 let f=frame([down('Tab'),up('Tab'),down('Right'),up('Right')]);
 f=frame([down('Left'),up('Left'),down('Enter'),up('Enter')]);
 for(let i=0;i<15&&f.turn.phase!=='aim';i++)f=frame([],8);
 assert.equal(f.turn.phase,'aim');
 frame([down('Q'),{dx:0,dy:520}],7);
 frame([down('LeftMouseButton')],8);
 for(let i=0;i<4;i++)frame([],7);
 f=frame([up('LeftMouseButton')]);
 for(let i=0;i<650&&!f.bursts;i++)f=frame();
 assert.ok(f.bursts,'no impact');
 const v=h.scene.view,{stage}=h.scene,seen={};
 for(let i=0;i<75;i++) {
   const {pos,target,fov}=f.camera,{kind,mode}=stage.last;
   assert.ok([...pos,...target,fov].every(Number.isFinite),'broken camera in picture '+i);
   if(kind==='core'&&!stage.from&&/^(impact|knockback)$/.test(mode)) {
     assert.ok(far(pos,v.camera.pos)<1e-6,'the lens left the core in picture '+i);
     assert.ok(Math.abs(fov-v.camera.fov)<1e-6);
   }
   assert.ok(size(stage.tilt)<=.64,'the view turned too far');
   seen[kind+' '+mode]=(seen[kind+' '+mode]||0)+1;
   f=frame();
 }
 t.diagnostic(JSON.stringify(seen));
});

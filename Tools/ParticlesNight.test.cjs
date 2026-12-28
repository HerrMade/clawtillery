'use strict';
// Follows blasts, a chain reaction and falls into the water on Low until every part of them is
// released again. Real match and real view. This covers the streams that Unreal receives. The
// light that ClawPyro.cpp draws from them has its own native test: Clawtillery.Pyro.LowGlow.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {RECORD}=require('../runtime/Scene.cjs');
const {CT}=globalThis;
// Same layout as FBurst (19 floats) and FMote (8 floats) in ClawPyro.cpp.
const BURST=19,AGE=7,LIFE=11,GROUND=18,MOTE=8;
const INIT={quality:'low',init:{level:'tavern',seed:476,players:4,catsPerTeam:4}};
// Ash of a blast and foam of a splash. Nothing else in the core uses these two colours.
const TONES=[[.32,.26,.33],[.46,.86,1]].map(c=>c.map(Math.fround));
function rows(text,width) {
 const data=Buffer.from(text,'base64');
 assert.equal(data.length%(4*width),0);
 return Array.from({length:data.length/(4*width)},(_,i)=>Array.from({length:width},(_,j)=>data.readFloatLE(4*(width*i+j))));
}
const same=(a,b)=>a.every((x,i)=>x===Math.fround(b[i]));
const find=(f,at)=>rows(f.bursts,BURST).find(b=>same(b.slice(0,3),at));
const lingers=f=>TONES.map(tone=>rows(f.particles,MOTE).some(m=>same(m.slice(4,7),tone)));
// Checked after every single frame: nothing in the pools is lost, shared or still on the stage.
const sizes=new WeakMap();
function audit({view:{fx},last,instances},shown) {
 const dots=[...fx.parts,...fx.free],nodes=[...fx.active.map(i=>i.n),...fx.spare];
 if(!sizes.has(fx))sizes.set(fx,dots.length);
 assert.equal(dots.length,sizes.get(fx),'the pool of dots changed its size');
 assert.equal(new Set(dots).size,dots.length,'a dot is in the pool twice');
 assert.equal(new Set(nodes).size,nodes.length,'a mesh part has two owners');
 assert.ok(fx.spare.every(n=>!n.parent&&!shown.has(instances.get(n))),'a free mesh part is still on the stage');
 assert.equal(shown.size,last.size,'the stage holds other parts than the scene');
 assert.ok([...last].every(([id,bytes])=>shown.get(id)===bytes.readUInt32LE(4)),'the stage shows an outdated mesh');
}
function stage(t) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-night-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),shown=new Map();
 // Id to mesh key, kept the way ClawStage.cpp does it: key 0 takes a part off the stage.
 const step=(steps=1,extra={})=>{
   const f=h.frame({inputs:[],steps,width:1280,height:720,...extra}),data=Buffer.from(f.instances,'base64');
   assert.equal(data.length%RECORD,0);
   for(let i=0;i<data.length;i+=RECORD) {
     const id=data.readUInt32LE(i),key=data.readUInt32LE(i+4);
     if(key)shown.set(id,key);else shown.delete(id);
   }
   audit(h.scene,shown);
   return f;
 };
 step(0,INIT);
 for(let i=0;i<10;i++)step(8);
 const {sim}=h.match,{props}=sim.level,water=sim.turn.waterLevel;
 sim.objs=[]; // no crate or mine joins the chain by chance
 // The bell goes off between the two closest props, the rocket right on the open sea.
 const gap=([a,b])=>Math.hypot(a.x-b.x,a.z-b.z);
 const pair=props.flatMap((a,i)=>props.slice(i+1).map(b=>[a,b])).sort((p,q)=>gap(p)-gap(q))[0],[a,b]=pair;
 const bell=[(a.x+b.x)/2,a.y+10,(a.z+b.z)/2],rocket=[80,water+2,800];
 for(const z of [700,800,900])assert.ok(sim.terrain.topAt(80,z)<water,'no open water at '+z);
 // Real blasts without damage of their own, so no late knockout adds another one.
 const blast=(at,weapon)=>sim.explode(...at,CT.WEAPONS[weapon].boom[0],0,undefined,undefined,weapon);
 // Everything lands in the same tick: two blasts and as many cats as wanted, falling through the surface.
 const volley=cats=>{
   blast(bell,'saintBell');blast(rocket,'yarnRocket');
   sim.cats.filter(c=>c.alive&&c.id!==sim.turn.catId).slice(0,cats).forEach((c,i)=>
     Object.assign(c,{x:80,y:water-3.9,z:700+200*i,vx:0,vy:-100,vz:0,state:'air',grounded:false}));
 };
 return {h,sim,shown,step,pair,bell,rocket,volley};
}
test('blasts, a chain and two falls into the water show on Low and are then released completely',t=>{
 const {h,sim,shown,step,pair,bell,rocket,volley}=stage(t),{scene}=h,{fx}=scene.view;
 const sent=i=>fx.active.includes(i)&&shown.has(scene.instances.get(i.n));
 volley(2);
 let f=step(),now=find(f,bell);
 const wash=find(f,rocket),life=now?.[LIFE];
 assert.ok(now&&wash,'a blast of the volley never reached Unreal');
 assert.ok(now[GROUND]>0&&now[GROUND]<16,'surface code '+now[GROUND]);
 assert.equal(wash[GROUND],16,'the rocket did not hit open water');
 assert.equal(h.events.filter(e=>e.e==='drown').length,2);
 const items=new Set(fx.active),crowns=fx.active.filter(i=>i.kind==='crown');
 assert.equal(crowns.length,2,'every fall needs its sheet of water');
 for(const kind of ['crown','drop','chip']) {
   const list=fx.active.filter(i=>i.kind===kind);
   assert.ok(list.length&&list.every(sent),kind+' is missing on Low');
 }
 assert.deepEqual(lingers(f),[true,true],'ash or foam is missing on Low');
 const chain=[],busy=()=>f.bursts||sim.pendingBreaks.length||lingers(f).some(Boolean)||[...items].some(i=>fx.active.includes(i));
 let age=0,ticks=1,wet=1;
 for(;busy()&&ticks<400;ticks++) {
   if(now){assert.ok(now[AGE]>age,'the blast stands still');age=now[AGE];}
   f=step();now=find(f,bell);
   if(crowns.every(sent))wet++;
   assert.ok(rows(f.bursts,BURST).length<=3,'more than three bursts on Low');
   const booms=h.events.filter(e=>e.e==='boom').map(e=>[e.x,e.y,e.z]);
   if(!booms.length)continue;
   assert.ok(find(f,booms.at(-1)),'a chain hit is not drawn');
   chain.push(...booms);
   for(const i of fx.active)items.add(i);
 }
 assert.ok(!busy(),'effects are still alive after '+ticks+' ticks');
 for(const p of pair)assert.ok(chain.some(at=>same(at.map(Math.fround),[p.x,p.y+10,p.z])),'the '+p.kind+' did not go off');
 assert.ok(wet>=30,'the sheets of water were visible for '+wet+' ticks only');
 // Glow() in ClawPyro.cpp is dark from .95 of the life on. A burst that left earlier would cut its light off.
 assert.ok(age>=.95*life,'the largest blast was dropped at '+age);
 for(const {n} of items)assert.notEqual(fx.spare.includes(n),fx.active.some(i=>i.n===n),'a mesh part got lost');
 t.diagnostic(`${items.size} mesh parts, ${chain.length} chain hits, water for ${wet} ticks, last age ${age.toFixed(4)}, all clear after ${ticks} ticks`);
});
test('the next volley takes its parts from the pool and shows the right meshes',t=>{
 const {h,shown,step,volley}=stage(t),{scene}=h,{fx}=scene.view;
 volley(2);step();
 const first=[...fx.active];
 for(let i=0;i<120;i++)step();
 assert.ok(!first.some(i=>fx.active.includes(i)),'the first volley is still alive');
 const known=new Set([...fx.active.map(i=>i.n),...fx.spare]);
 volley(0);step();
 assert.ok(fx.active.every(i=>known.has(i.n)),'a new mesh part was made although some were free');
 // The old puffs stay out of the stream, see legacy in Scene.cjs.
 const fresh=fx.active.filter(i=>i.left===i.life&&i.kind!=='puff'&&!i.jet);
 assert.ok(fresh.length>=20,fresh.length+' new parts');
 const rods=fx.active.filter(i=>i.blastRay||i.jet==='spark'),emitted=fresh.filter(i=>!i.blastRay);
 assert.ok(rods.length>0&&emitted.length>0,'need both retained fragments and redundant blast streaks');
 assert.ok(rods.every(({n})=>!shown.has(scene.instances.get(n))),'a white streak survived in the render stream');
 assert.ok(emitted.every(({n})=>shown.get(scene.instances.get(n))===scene.geometry.get(n.mesh).key),'a reused part shows its old mesh');
});
test('a new match in the middle of a volley starts without any leftover',t=>{
 const {h,shown,step,volley}=stage(t),before=h.scene;
 volley(2);
 assert.ok(step().bursts);
 shown.clear(); // what ResetStage() does on the way to the lobby and before a new match
 for(const f of [step(0,INIT),step()]) {
   assert.equal(f.bursts,'');assert.equal(f.ribbons,'');
   assert.deepEqual(lingers(f),[false,false]);
   assert.ok(!h.scene.view.fx.active.some(i=>['crown','drop','chip','puff'].includes(i.kind)));
 }
 assert.notEqual(h.scene,before);
});
test('rain and snow of a map reach Unreal with the numbers of the original shader',t=>{
 const sky=(init,quality='ultra')=>{
   const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-night-'));
   t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
   const h=new Host(dir);
   h.frame({inputs:[],steps:0,width:1280,height:720,quality,init:{seed:476,players:2,catsPerTeam:2,...init}});
   return {h,next:steps=>JSON.parse(JSON.stringify(h.frame({inputs:[],steps,width:1280,height:720}))).weather};
 };
 // Mission 8 is told in the rain, mission 20 in the snow. The winter map always has snow.
 for(const [name,init,kind] of [['mission 8',{story:8},1],['mission 20',{story:20},-1],['winter',{level:'winter'},-1]]) {
   const {h,next}=sky(init),seen=[];
   for(let i=0;i<30;i++)seen.push(next(2));
   const first=seen.find(Boolean),last=seen.at(-1);
   assert.ok(first,`${name}: no weather in the frame`);
   assert.equal(last.length,7);
   assert.ok(last.every(Number.isFinite),name);
   assert.equal(last[2],kind,name);
   assert.ok(last[5]>.4&&last[5]<=1,`${name}: strength ${last[5]}`);
   assert.ok(last[6]>first[6],`${name}: the drops stand still`);
   // Below a roof it stays dry, as in the original.
   const {terrain}=h.match.sim,ray=terrain.rayCast;
   terrain.rayCast=function(from,dir,...rest){return dir[1]===1?{x:from[0],y:from[1]+50,z:from[2],t:50}:ray.call(this,from,dir,...rest);};
   for(let i=0;i<40;i++)next(2);
   assert.equal(next(2),undefined,`${name}: weather below a roof`);
 }
 const dry=sky({level:'tavern'});
 for(let i=0;i<10;i++)assert.equal(dry.next(2),undefined,'the tavern has no weather');
 // Unreal draws the drops itself, so its constants have to follow VS_WEATHER in core/gl.js.
 const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
 const shader=read('runtime/core/gl.js').split('const VS_WEATHER')[1].split('const FS_WEATHER')[0];
 const native=read('Source/ClawtilleryUE/ClawPyro.cpp').split('static void Weather(')[1].split('static void Upload(')[0];
 for(const n of ['480','2.45','.83','385','90','26','17','21','66','185','238','.49','.52','.37','.94','4.5','.66','.48','130','.0012','.92']) {
   const has=text=>new RegExp(`(?<![\\d.])${n.replace('.','\\.')}(\\.0?)?(?![\\d])`).test(text);
   assert.ok(has(shader),`${n} left the original shader`);
   assert.ok(has(native),`${n} is missing in ClawPyro.cpp`);
 }
});

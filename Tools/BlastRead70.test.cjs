'use strict';
// What ClawPyro.cpp relies on when it clears the view of an impact, checked with the real game.
// The thinning itself is native and has its own test there: Clawtillery.Pyro.BlastRead.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {CT,Art}=globalThis;
// Same layout as FBurst (19 floats) and FMote (8 floats) in ClawPyro.cpp.
const BURST=19,DUST=8,LIFE=11,FLOOR=17,GROUND=18,MOTE=8,SIZE=3,ALPHA=7;
// Limits of the native side: DustShare, SceneVeil and MaxLines.
const PALE=.53,OLD=.7,FRESH=.755,VEIL=.45,LINES=64;
const ASH=[.32,.26,.33].map(Math.fround);
function rows(text,width) {
 const data=Buffer.from(text,'base64');
 assert.equal(data.length%(4*width),0);
 return Array.from({length:data.length/(4*width)},(_,i)=>Array.from({length:width},(_,j)=>data.readFloatLE(4*(width*i+j))));
}
const same=(a,b)=>a.every((x,i)=>x===b[i]);
// Smoke that a blast adds to the dot stream. It starts at a quarter of the radius and grows.
const dust=(f,tone)=>rows(f.particles,MOTE).filter(m=>m[SIZE]>=13&&[ASH,tone].some(c=>same(m.slice(4,7),c)));
// Every surface below the four rim samples of a blast, found without the ray of the game.
function rim({terrain,turn},{x,y,z,r}) {
 return [0,1,2,3].map(i=>{
   const a=i*Math.PI/2,at=d=>[x+1.1*r*Math.cos(a),y+.5*r-d,z+1.1*r*Math.sin(a)],found=[];
   let air=!terrain.solid(...at(0));
   if(!air)return found;
   for(let d=.5;d<=1.5*r+.5;d+=.5) {
     const full=terrain.solid(...at(d)),h=at(d)[1];
     if(full&&air&&h>turn.waterLevel)found.push(h);
     air=!full;
   }
   return found;
 });
}
// Tavern with seed 476. A hairball goes off 30 units beside a cat that stands at an edge or on
// a floor, as far from barrels and steins as possible.
function stage(t,quality) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-blast-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),step=(steps=1,extra={})=>h.frame({inputs:[],steps,width:1280,height:720,...extra});
 step(0,{quality,init:{level:'tavern',seed:476,players:4,catsPerTeam:4}});
 for(let i=0;i<10;i++)step(8);
 const {sim}=h.match,{boom}=CT.WEAPONS.hairball;
 const clear=({x,y,z})=>Math.min(...sim.level.props.map(p=>CT.Levels.breakDistance(p,x,y,z)-p.r));
 const spot=sim.cats.filter(c=>c.alive&&c.grounded).map(c=>({id:c.id,x:c.x+30,y:c.y,z:c.z,r:boom[0]}))
   .sort((a,b)=>clear(b)-clear(a)||a.id-b.id).find(s=>rim(sim,s).filter(list=>list.length).length>1);
 assert.ok(spot,'no cat with ground around it');
 const at=[spot.x,spot.y,spot.z].map(Math.fround);
 const hit=(dx=0)=>sim.explode(spot.x+dx,spot.y,spot.z,...boom,undefined,undefined,'hairball');
 const burst=f=>{
   const b=rows(f.bursts,BURST).find(b=>same(b.slice(0,3),at));
   assert.ok(b,'the blast never reached Unreal');
   return b;
 };
 return {sim,step,spot,at,hit,burst};
}
test('Low sends its lingering smoke as dust dots, and these outlive the burst',t=>{
 const {step,at,hit,burst}=stage(t,'low');
 hit();
 let f=step();
 const tone=burst(f).slice(DUST,DUST+3),fresh=dust(f,tone);
 assert.ok(fresh.length>=6,fresh.length+' dust dots');
 assert.ok(fresh.every(m=>m[ALPHA]>FRESH),'fresh dust already counts as old');
 // The native filter spares the flash by its place, right in the middle of the blast.
 assert.ok(rows(f.particles,MOTE).some(m=>same(m.slice(0,3),at)&&m[SIZE]>30),'no flash on the blast');
 for(let i=0;i<5;i++)f=step(7);
 const late=dust(f,tone),weakest=Math.min(...late.map(m=>m[ALPHA]));
 assert.ok(late.length>=fresh.length,'dust ended early');
 assert.ok(weakest>VEIL,'after 0.6 s a single dot covers '+weakest);
 let ticks=36;
 while(f.bursts&&ticks<150){f=step();ticks++;}
 assert.equal(f.bursts,'','the burst never ends');
 // From here on only the opacity tells the native side that this dust is old.
 const left=dust(f,tone),peak=Math.max(...left.map(m=>m[ALPHA]));
 assert.ok(left.length>=4&&peak>.3,'nothing is left to clear');
 assert.ok(peak<=OLD+.002,'dust without a burst still counts as fresh: '+peak);
 const again=step(0);
 assert.equal(again.bursts,'');
 assert.deepEqual(dust(again,tone),left,'a frame without time must not change');
 t.diagnostic(`${fresh.length} dots, weakest ${weakest.toFixed(3)} at 0.6 s, burst gone after ${ticks} ticks, then ${left.length} dots up to ${peak.toFixed(3)}`);
});
for(const [quality,life] of [['low',.75],['ultra',2.35]]) {
 test(quality+' reports the real edge of the crater and the cat that was hit',t=>{
   const {sim,step,spot,hit,burst}=stage(t,quality);
   hit();
   const f=step(),b=burst(f),sides=rim(sim,spot),held=[0,1,2,3].filter(i=>b[GROUND]>>i&1);
   assert.ok(Math.abs(b[LIFE]-life)<1e-5,'life of '+b[LIFE]);
   assert.ok(held.length&&b[GROUND]<16,'surface code '+b[GROUND]);
   assert.ok(held.every(i=>sides[i].length),'a side without ground counts as edge');
   const mean=pick=>held.reduce((sum,i)=>sum+pick(...sides[i]),0)/held.length;
   assert.ok(b[FLOOR]>mean(Math.min)-1&&b[FLOOR]<mean(Math.max)+1,'edge at height '+b[FLOOR]);
   const cat=f.cats.find(c=>c.id===spot.id);
   assert.ok(cat.alive&&cat.hurtT<.1,'the cat was not hit');
   assert.equal(typeof cat.covered,'boolean','without this the native side treats the cat as hidden');
   // Above Low the same smoke comes from ClawPyro.cpp alone.
   assert.equal(dust(f,b.slice(DUST,DUST+3)).length>0,quality==='low');
 });
}
test('twelve blasts in one tick stay within the native limits on Low',t=>{
 const {step,hit}=stage(t,'low');
 for(let i=0;i<12;i++)hit(9*i);
 const f=step(),list=rows(f.bursts,BURST),count=dust(f,list[0].slice(DUST,DUST+3)).length;
 assert.equal(list.length,3);
 assert.ok(count>0&&count<=LINES,count+' dust dots');
});
test('the dust of every base theme is pale enough for the native filter',()=>{
 const share=c=>Math.min(...c)/Math.max(...c);
 assert.ok(share(ASH)>=PALE);
 for(const [name,{particles}] of Object.entries(Art.themes))assert.ok(share(particles.dust)>=PALE,name);
});

'use strict';
/* What the scene messages make the native game thread do at a turn change and at the start of an attack.
 * A key in assets without an inline entry is a file that Unreal reads synchronously. A part that leaves
 * and comes back under a new id is a component that Unreal destroys and creates again.
 * A mesh sent through the pipe may be kept if the same bytes were stored for reuse.
 * Model the native cache decision. The meter does not measure Unreal's actual disk I/O.
 * Repeated file messages are asserted. Rebuilds and rereads are only reported, they have no agreed limit yet. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const RECORD=80,WATER=1,TERRAIN=4,CAT=8;
const COUNTS=['built','rebuilt','cats','gone','piped','opened','late','same','reread','bytes'];
const down=key=>({key,down:true}),up=key=>({key,down:false});

function stage(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-night-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 // The mesher stops after 6 ms of real time. With a resting clock a crater is always meshed at once,
 // so the result does not depend on the speed of the machine.
 t.mock.method(performance,'now',()=>0);
 const h=new Host(dir),live=new Map(),known=new Set(),land=new Set(),files=new Map(),kept=new Set(),log=[];
 function play(inputs=[],steps=8,extra={}){
   const f=h.frame({width:3840,height:2160,steps,inputs,...extra});
   const work={again:[],...Object.fromEntries(COUNTS.map(n=>[n,0]))},sent=new Set(f.assets);
   const records=Buffer.from(f.instances,'base64');
   assert.equal(records.length%RECORD,0);
   for(let i=0;i<records.length;i+=RECORD){
     const id=records.readUInt32LE(i),key=records.readUInt32LE(i+4),flags=records.readUInt32LE(i+76);
     if(!key){live.delete(id);work.gone++;continue;}
     if(flags&TERRAIN)land.add(key);
     const before=live.get(id);
     live.set(id,key);
     // Nothing in this message carries the mesh. Land and water are never kept, anything else once it was a file.
     if(before!==key&&!sent.has(key)&&(flags&(WATER|TERRAIN)||!kept.has(key))){
       work.reread++;work.bytes+=fs.statSync(path.join(dir,key+'.ctm')).size;kept.add(key);
     }
     if(before!==undefined)continue;
     work.built++;
     // known still ends with the previous message here.
     if(known.has(key))work.rebuilt++;
     if(flags&CAT)work.cats++;
   }
   for(const key of f.assets){
     if(f.inline[key]){
       work.piped++;
       if(f.reusable?.includes(key)){
         assert.ok(!land.has(key));
         assert.deepEqual(fs.readFileSync(path.join(dir,key+'.ctm')),Buffer.from(f.inline[key],'base64'));
         kept.add(key);
       }else kept.delete(key);
     }
     else {
       const data=fs.readFileSync(path.join(dir,key+'.ctm')),print=createHash('sha1').update(data).digest('hex');
       work.bytes+=data.length;
       if(files.has(key)){work.again.push(key);if(files.get(key)===print)work.same++;}
       else if(known.has(key))work.late++;
       else work.opened++;
       files.set(key,print);kept.add(key);
     }
     known.add(key);
   }
   log.push(work);
   return f;
 }
 // Everything since the last call, added up.
 function since(){
   const works=log.splice(0),sum={frames:works.length,peak:Math.max(0,...works.map(w=>w.built)),again:works.flatMap(w=>w.again)};
   for(const n of COUNTS)sum[n]=works.reduce((s,w)=>s+w[n],0);
   return sum;
 }
 function tell(name,s){
   t.diagnostic(`${name}: ${s.frames} messages, parts built ${s.built} (${s.rebuilt} from known geometry, ${s.cats} of cats, `+
     `at most ${s.peak} in one message), removed ${s.gone}; geometry piped ${s.piped}, files new ${s.opened}, `+
     `after the pipe ${s.late}, again ${s.again.length} (${s.same} with identical bytes), reread ${s.reread}, ${Math.round(s.bytes/1024)} KiB from disk`);
 }
 const f=play([],0,{init:{level:'tavern',seed:476,players:4,catsPerTeam:4}});
 assert.equal(f.cats.length,16);assert.ok(land.size);
 for(let i=0;i<15&&h.match.sim.turn.phase!=='aim';i++)play();
 assert.equal(h.match.sim.turn.phase,'aim');
 const opening=since();
 assert.ok(opening.opened>0,'the meter sees no file at all');
 tell('opening',opening);
 for(let i=0;i<12;i++)play();
 const rest=since();
 assert.deepEqual(rest.again,[]);
 tell('resting aim',rest);
 return {sim:h.match.sim,play,since,tell,land,log};
}

test('two quiet laps with sixteen cats in 4K never order the same geometry file twice',t=>{
 const {sim,play,since,tell}=stage(t),{version}=sim.terrain;
 for(const name of ['first lap','second lap']){
   const teams=new Set();
   for(let turn=0;turn<4;turn++){
     const cat=sim.turn.catId;
     let f;
     for(let i=0;i<400;i++){
       // Only the wait while aiming is cut short. Settling and the camera move to the next cat run in full.
       sim.turn.timer=Math.min(sim.turn.timer,.05);
       f=play();
       if(f.turn.catId!==cat)break;
     }
     assert.notEqual(f.turn.catId,cat,'the turn never changed');
     teams.add(f.turn.team);
     assert.equal(f.cats.filter(c=>c.alive).length,16);
   }
   assert.equal(teams.size,4);
   const lap=since();
   tell(name,lap);
   assert.equal(sim.terrain.version,version,'the lap was not quiet');
   assert.deepEqual(lap.again,[],name);
   assert.equal(lap.reread,0,name+' should keep the second use off disk');
 }
});

test('an attack orders no geometry file twice until its crater changes the terrain',t=>{
 const {play,since,tell,land,log}=stage(t);
 let f=play([down('Q'),{dx:0,dy:520},down('LeftMouseButton')],7);
 assert.ok(f.turn.charging);
 for(let i=0;i<4;i++)play([],7);
 f=play([up('LeftMouseButton')],1);
 for(let i=0;i<650&&!f.blast.length;i++)f=play([],1);
 assert.ok(f.blast.length,'no impact');
 const hit=log.pop(),attack=since();
 log.push(hit);
 for(let i=0;i<24;i++)play([],5);
 const crater=since();
 tell('attack before the blast',attack);tell('blast and after',crater);
 assert.deepEqual(attack.again,[]);
 // The contrast: the same meter has to notice the tiles that really changed.
 assert.ok(crater.again.some(key=>land.has(key)),'no terrain tile was loaded again');
 assert.ok(crater.again.length>crater.same,'no load brought new content');
});

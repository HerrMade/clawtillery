'use strict';
// Four unattended seats. Test presentation events as well as deterministic ticks.
// Steps are grouped to saturate the fixed-step simulation. No frame rate claim.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Host}=require('../runtime/Host.cjs');
const assert=require('node:assert/strict');
const args=process.argv.slice(2),finish=args[0]==='--finish',levels=finish?args.slice(1):args;
const cap=finish?432000:108000;
let completed=0,failed=0;
let passed=0;
for(const level of levels.length?levels:['tavern','pirates','abbey']){
 const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-bots-'));
 let tick=0;
 try{
  const host=new Host(cache),guns=new Set(),actors=new Set(),known=new Set();
  let shots=0,blasts=0,reloads=0,peakBytes=0;
  let f=host.frame({init:{level,seed:476,players:4,catsPerTeam:4,bots:4,botLevel:2},steps:0,width:3840,height:2160});
  assert.equal(f.cats.length,16);
  while(tick<cap) {
   for(const id of f.assets){
     if(known.has(id))reloads++;
     known.add(id);
   }
   for(const c of f.cats)assert.ok(Number.isFinite(c.x+c.y+c.z+c.hp));
   assert.ok(f.camera.pos.concat(f.camera.target,f.camera.fov).every(Number.isFinite));
   assert.ok(f.camera.fov>0&&f.camera.fov<Math.PI);
   assert.ok(f.teams.length===4 && f.cats.length===16);
   peakBytes=Math.max(peakBytes,JSON.stringify(f).length);
   const p=Buffer.from(f.instances,'base64');
   assert.equal(p.length%80,0);
   for(let j=0;j<p.length;j+=80){
     const key=p.readUInt32LE(j+4);assert.ok(!key||known.has(key));
     for(let q=8;q<76;q+=4) if(!Number.isFinite(p.readFloatLE(j+q)))assert.fail('nonfinite transform');
   }
   if(f.blast.length)blasts++;
   if(f.turn.phase==='over')break;
   actors.add(f.turn.team);
   for(const e of host.events)if(e.e==='fire'){shots++;guns.add(e.weapon);}
   tick+=8;
   f=host.frame({steps:8,width:3840,height:2160});
  }
  console.log(JSON.stringify({level,tick,teams:actors.size,phase:f.turn.phase,winner:f.turn.winner,shots,guns:[...guns],blasts,reloads,peakBytes}));
  assert.equal(actors.size,4);assert.ok(shots>=4&&blasts>0&&reloads>0);assert.ok(peakBytes<8*1024*1024);
  const over=f.turn.phase==='over';
  if(finish)assert.ok(over,'phase='+f.turn.phase+' at '+cap+' tick cap');
  passed++;if(over)completed++;
 }catch(e){failed++;console.error(level,tick,e.stack);process.exitCode=1;}
 finally{fs.rmSync(cache,{recursive:true,maxRetries:3});}
}
console.log(passed+' maps passed ('+completed+' completed, '+(passed-completed)+' bounded at '+cap+' ticks), '+failed+' failed');
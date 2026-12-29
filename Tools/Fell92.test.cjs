'use strict';
// Run with: node --test Tools/Fell92.test.cjs
// The core keeps soot and water for every coat. Unreal has to hear about both, and only about stained cats.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
function start(t,quality,extra={}) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-fell-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir);
 h.init({voice:'off',level:'backyard',seed:5,scheme:'standard',players:2,catsPerTeam:2,crateRate:0,suddenDeath:999,...extra},quality);
 const {scene}=h,frame=scene.frame;let payload;
 scene.frame=function(...args){return payload=frame.apply(this,args);};
 const step=()=>{
  h.frame({steps:1,width:1280,height:720});
  const b=Buffer.from(payload.worn||'','base64');
  assert.equal(b.length%8,0);
  return new Map(Array.from({length:b.length/8},(_,i)=>[b.readUInt32LE(8*i),b.readFloatLE(8*i+4)]));
 };
 const cats=h.match.sim.cats,rig=cat=>scene.view.cats.get(cat.id);
 const part=(cat,name)=>scene.instances.get(rig(cat).nodes[name]);
 return {step,cats,rig,part};
}
for(const quality of ['ultra','high'])test('Ruß und Wasser erreichen das Fell der richtigen Katze / '+quality,t=>{
 const {step,cats,rig,part}=start(t,quality),[burnt,soaked,clean]=cats;
 for(let i=0;i<4;i++)assert.equal(step().size,0,'saubere Katzen stehen nicht in der Liste');
 rig(burnt).soot=.8;rig(soaked).wet=1;
 let worn=step();
 for(const name of ['head','body']) {
  assert.ok(worn.get(part(burnt,name))>.7,name+' verrußt');
  assert.ok(worn.get(part(soaked,name))<-.9,name+' nass');
  assert.equal(worn.has(part(clean,name)),false);
 }
 assert.equal(worn.has(part(burnt,'eyeL')),false,'Augen bleiben klar');
 const before=worn.get(part(soaked,'body'));
 for(let i=0;i<120;i++)worn=step();
 assert.ok(worn.get(part(soaked,'body'))>before+.1,'das Fell trocknet');
 rig(burnt).soot=0;rig(soaked).wet=0;
 assert.equal(step().size,0,'wieder sauber');
});
test('Regen macht das Fell feucht, unter einem Dach bleibt es trocken',t=>{
 const {step,cats,rig,part}=start(t,'ultra',{weather:'rain'}),[open,under]=cats;
 const {terrain}=rig(under).view.state,up=terrain.rayCast;
 t.after(()=>{terrain.rayCast=up;});
 // A roof over the second cat only.
 terrain.rayCast=function(from,to,far){
  return from===rig(under).p&&to[1]===1?{dist:40}:up.call(this,from,to,far);
 };
 let worn;
 for(let i=0;i<420;i++)worn=step();
 const wet=worn.get(part(open,'body'));
 assert.ok(wet<-.45&&wet>-.7,'feucht, nicht triefend: '+wet);
 assert.equal(worn.has(part(under,'body')),false);
});
test('Auf Niedrig bleibt das Fell unverändert',t=>{
 const {step,cats,rig}=start(t,'low');
 rig(cats[0]).soot=1;
 assert.equal(step().size,0);
});

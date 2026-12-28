'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const Fitting=require('../runtime/Fitting.cjs');
const example=require('./Clawtillery.example.json');
// These record sizes are shared with the Unreal renderer. The ceilings are
// loose on purpose so that the look can still be tuned.
const RECORD=80,BURST=19,KNOT=9;
const CEILING={ultra:{bursts:8,knots:512},low:{bursts:4,knots:160}};
function sandbox(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-looks-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 return dir;
}
function rows(text,width){
 const data=Buffer.from(text,'base64'),size=4*width;
 assert.equal(data.length%size,0);
 return Array.from({length:data.length/size},(_,i)=>Array.from({length:width},(_,j)=>{
   const value=data.readFloatLE(i*size+4*j);
   assert.ok(Number.isFinite(value),'nonfinite effect value');
   return value;
 }));
}
// Pair every drawn node with the flags of its current instance record.
function drawn(h){
 const {view,instances,last}=h.scene;
 return CT3D.Renderer.prototype._collect(view.roots)
   .flatMap(d=>d.parts?d.parts.filter(Boolean).map(p=>({n:p.n,cat:true})):[{n:d.n,cat:false}])
   .map(p=>({...p,name:String(p.n.name||''),bytes:last.get(instances.get(p.n))}))
   .filter(p=>p.bytes).map(p=>({...p,flags:p.bytes.readUInt32LE(76)}));
}
function checkFlags(h,low){
 let eyes=0,pupils=0,coats=0;
 const regions=new Set();
 for(const {n,name,cat,flags} of drawn(h)){
   const craft=flags>>>8&15;
   if(cat){
     assert.ok(flags&8,name);assert.equal(craft,0,name);
     if(/^eye[LR]$/.test(name)){assert.equal(flags&240,32,name);eyes++;}
     else if(/^pupil[LR]$/.test(name)){assert.equal(flags&240,64,name);pupils++;}
     else if(flags&16){coats++;regions.add(flags>>5&7);}
     else assert.equal(flags&224,0,name);
     continue;
   }
   assert.equal(flags&248,0,name);
   if(low||n.unlit||n.userData.terrain)assert.equal(craft,0,name);
   else if(n.userData.weaponFinish)assert.equal(craft,n.userData.weaponFinish,name);
   else if(craft>8)assert.ok(n.alpha>=.995,name+' is not opaque');
   else if(craft>5)assert.match(name,/barrel|stein|bottle/i);
 }
 assert.ok(eyes>=2&&pupils>=2,'no hero eyes');
 assert.ok(coats>=16&&regions.size>=3,'no coat regions');
}
function checkBursts(list,most){
 assert.ok(list.length<=most,'too many bursts');
 for(const b of list){
   const age=b[7],life=b[11];
   assert.ok(b[3]>0&&age>0&&age<=life&&life<10,'burst size or age');
   assert.ok(Math.hypot(b[14],b[15])<=1.001,'burst direction');
   // 0 is air, 1 to 15 a ground mask and 16 water.
   assert.ok(Number.isInteger(b[18])&&b[18]>=0&&b[18]<=16,'burst ground');
 }
}
function checkRibbons(list,most){
 assert.ok(list.length<=most,'too many ribbon knots');
 if(list.length)assert.ok(list[0][3]<0,'ribbon start');
 list.forEach((k,i)=>{
   // A negative width starts a ribbon, which needs at least one more knot.
   assert.ok(k[3]>0||k[3]<0&&list[i+1]?.[3]>0,'ribbon width');
   assert.ok(k[7]>=0&&k[7]<=1&&k[8]>=0,'ribbon fade or smoke');
 });
}
// Named foreground props stream their own finish on ultra. Low streams none at all.
const PROPS={kitchen:{macaron:11,fork:10},bath:{tap1:10,soap:11},
 lounge:{'brass pendulum':10,'quilt buttons':12},orbit:{'photovoltaic cells':13}};
for(const [level,want] of Object.entries(PROPS))for(const quality of ['ultra','low'])test('prop finishes / '+level+' / '+quality,t=>{
 const h=new Host(sandbox(t)),low=quality==='low',seen=new Set();
 h.frame({steps:0,width:1280,height:720,init:{level,seed:476,players:4,catsPerTeam:4,bots:4},...(low?{quality}:{})});
 for(const {n,name,cat,flags} of drawn(h)){
   if(cat)continue;
   const craft=flags>>>8&15,key=name.toLowerCase();
   if(low)assert.equal(craft,0,name);
   else if(want[key]&&!n.userData.weaponFinish){assert.equal(craft,want[key],name);seen.add(key);}
 }
 if(!low)assert.deepEqual([...seen].sort(),Object.keys(want).sort());
});

test('orbit grids sit on the playable deck and never span a blasted corner',t=>{
 const h=new Host(sandbox(t));
 t.after(()=>h.scene?.closeTiles?.());
 h.init({voice:'off',level:'orbit',players:4,catsPerTeam:4,seed:1738,bots:4},'ultra');
 const step=()=>h.frame({width:3840,height:2160,inputs:[],steps:1});
 step();
 const terrain=h.match.sim.terrain,grids=h.scene.view.stageDetails.decals.filter(n=>n.name==='photovoltaic cells');
 assert.equal(grids.length,24);
 for(const n of grids){
   const [x,y,z]=n.pos;
   assert.ok(n.visible);
   const hit=terrain.rayCast([x,y+5,z],[0,-1,0],12);
   assert.ok(hit && Math.abs(y-hit.y)<.1,'grid origin follows the surface, not the rounded height');
   const {data,count}=n.mesh,stride=data.length/count;
   for(let i=1;i<data.length;i+=stride)assert.ok(Math.abs(data[i])<.4,'raised rail crosses paws');
 }
 const [x,y,z]=grids[0].pos;
 terrain.carve(x-41,y-4,z-32,23);
 step();
 assert.ok(terrain.solid(x,y-5,z),'the centre still has support');
 assert.equal(grids[0].visible,false);
 assert.equal(grids.filter(n=>n.visible).length,23);
});
// The example crew covers all breeds and hats. Compare every accessory finish with
// the real hat id, on the first frame and again once the hats are cached.
for(const quality of ['ultra','low'])test('hat finishes / '+quality,t=>{
 const h=new Host(sandbox(t)),low=quality==='low',seen=new Set();
 const teams=example.teams.map(team=>({name:team.name,cats:team.cats.map(c=>c.name),looks:team.cats}));
 const check=()=>{
   const {view}=h.scene,hats=new Map();
   for(const c of view.state.cats){
     const node=view.cats.get(c.id)?.cat.find('facewear');
     if(node)hats.set(node,c.look.hat);
   }
   for(const {n,name,cat,flags} of drawn(h)){
     const hat=hats.get(n),finish=n.userData.finish;
     // Fur, bare skin, eyes and mouth never carry an accessory finish.
     const bare=finish===1||finish===5||/^(eye[LR]|pupil[LR]|mouth|fans)$/.test(name);
     const want=low||!cat?0:hat===2?4:[1,3,4,5].includes(hat)?1:bare?0:{3:1,7:1,4:2,6:3}[finish]||0;
     assert.equal(flags>>>12&7,want,name+' / hat '+hat);
     if(hat!==undefined)seen.add(hat);
   }
 };
 h.frame({steps:0,width:1280,height:720,init:{level:'tavern',teams,seed:476},...(low?{quality}:{})});
 check();
 h.frame({steps:4,width:1280,height:720});
 check();
 for(const hat of [1,2,3,4,5])assert.ok(seen.has(hat),'hat '+hat+' not drawn');
});
const WISH={ticket:9,seed:2,color:[.9,.25,.2],look:[0,1,1,0,0,0,0,0]};
function picture(look,color=WISH.color){
 const wish={...WISH,look,color},reply=Fitting.answer(wish);
 assert.equal(reply.ticket,WISH.ticket);
 if(!reply.pixels)Fitting.render(wish);
 const data=Buffer.from(reply.pixels,'base64');
 assert.equal(data.length,256*256*4);
 return data;
}
function changed(a,b){
 let count=0;
 for(let i=0;i<a.length;i+=4)if([0,1,2].some(k=>Math.abs(a[i+k]-b[i+k])>8))count++;
 return count;
}
function channel(data,k){
 let sum=0;
 for(let i=0;i<data.length;i+=4)if(data[i+3]===255)sum+=data[i+k];
 return sum;
}
test('fitting portrait / choices and colors',()=>{
 const base=WISH.look,first=picture(base),swap=(i,v)=>base.map((old,j)=>j===i?v:old);
 for(const pixel of [0,255,255*256,256*256-1])assert.equal(first[4*pixel+3],0,'corner is not transparent');
 assert.equal(first[4*(128*256+128)+3],255);
 for(const [i,v] of [[0,3],[1,5],[2,5],[3,4],[4,2],[5,3],[6,3]])
  assert.ok(changed(first,picture(swap(i,v)))>40,'choice '+i+' is not visible');
 assert.ok(picture(swap(7,3)).equals(first),'voice must not change the portrait');
 const hats=new Set(Array.from({length:12},(_,hat)=>picture(swap(3,hat)).toString('base64')));
 assert.equal(hats.size,12);
 const black=picture(swap(1,5)),snow=picture(swap(1,7));
 assert.ok(channel(snow,1)>channel(black,1));
 const red=picture(base,[.95,.1,.1]),blue=picture(base,[.1,.2,.95]);
 assert.ok(channel(red,2)>channel(blue,2));
 assert.ok(channel(blue,0)>channel(red,0));
 assert.ok(picture(base).equals(first),'portrait is not deterministic');
});
test('fitting portrait / invalid requests and failures',()=>{
 const wrong=[null,undefined,7,{},{...WISH,ticket:0},{...WISH,ticket:2147483648},{...WISH,ticket:1.5},{...WISH,ticket:'9'},
  {...WISH,seed:1},{...WISH,seed:18},{...WISH,color:[1,0]},{...WISH,color:[1,0,1.1]},{...WISH,color:[NaN,0,0]},
  {...WISH,look:[0,0,0]},{...WISH,look:[0,0,0,0,0,0,0,0,0]},{...WISH,look:[0,0,0,-1,0,0,0,0]}];
 [7,7,5,11,3,4,3,3].forEach((last,i)=>wrong.push({...WISH,look:WISH.look.map((v,j)=>i===j?last+1:v)}));
 for(const wish of wrong)assert.equal(Fitting.answer(wish),null);
 const proto=CT3D.Renderer.prototype,keep=proto._collect;
 proto._collect=()=>{throw new Error('test');};
 try{assert.deepEqual(Fitting.answer(WISH),{ticket:9,pixels:''});}
 finally{proto._collect=keep;}
});
test('fitting portrait / paused packet only',t=>{
 const h=new Host(sandbox(t)),size={steps:0,width:1280,height:720};
 const pause=value=>h.match.input({pause:value});
 h.frame({...size,init:{level:'tavern',seed:476}});
 pause(false);
 assert.ok(!('fitting' in h.frame({...size,fitting:WISH})));
 pause(true);
 const before=JSON.stringify(h.match.snapshot());
 const f=h.frame({...size,steps:3,fitting:WISH});
 assert.deepEqual(f.fitting,Fitting.answer(WISH));
 assert.equal(Buffer.from(f.fitting.pixels,'base64').length,256*256*4);
 assert.equal(JSON.stringify(h.match.snapshot()),before,'portrait changed the simulation');
 assert.ok(!('fitting' in h.frame(size)),'portrait was delivered twice');
 assert.ok(!('fitting' in h.frame({...size,fitting:{...WISH,seed:99}})));
 assert.ok(!('fitting' in h.frame({...size,fitting:WISH},{count:0,events:[]})));
 const keep=Fitting.answer;
 Fitting.answer=()=>{throw new Error('test');};
 try{
  const broken=h.frame({...size,fitting:WISH});
  assert.deepEqual(broken.fitting,{ticket:9,pixels:''});
  assert.equal(broken.cats.length,16);
 }finally{Fitting.answer=keep;}
 pause(false);
 assert.equal(h.frame({...size,steps:2}).cats.length,16);
});
for(const quality of ['ultra','low'])test('final looks / '+quality,t=>{
 const h=new Host(sandbox(t)),low=quality==='low',cap=CEILING[quality],crafts=new Set();
 let flying=0,burning=0,count=0;
 const frame=(steps,extra={})=>{
   const f=h.frame({steps,width:1280,height:720,...extra}),data=Buffer.from(f.instances,'base64');
   assert.equal(data.length%RECORD,0);
   for(let i=76;i<data.length;i+=RECORD){
     const craft=data.readUInt32LE(i)>>>8&15;
     assert.ok(craft<=(low?0:15),'unexpected finish '+craft);
     if(craft)crafts.add(craft);
   }
   const bursts=rows(f.bursts,BURST),ribbons=rows(f.ribbons,KNOT);
   checkBursts(bursts,cap.bursts);checkRibbons(ribbons,cap.knots);
   if(bursts.length)burning++;
   if(ribbons.length)flying++;
   return f;
 };
 // Ultra is requested by leaving the quality out, which also covers the default.
 const first=frame(0,{init:{level:'tavern',seed:476,players:4,catsPerTeam:4,bots:4},...(low?{quality}:{})});
 assert.equal(first.quality,quality);assert.equal(first.cats.length,16);
 checkFlags(h,low);
 // Up to sixty simulated seconds, normally left soon after the first impact.
 while(count<900&&(flying<1||burning<8)){frame(4);count++;}
 assert.ok(flying>0,'no ribbon');assert.ok(burning>=8,'no lasting burst');
 checkFlags(h,low);
 if(!low)assert.ok(crafts.size>0,'no weapon or prop finish');
 t.diagnostic((count/15).toFixed(1)+' simulated seconds, finishes '+([...crafts].sort().join(' ')||'none'));
});

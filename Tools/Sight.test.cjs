'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Scene}=require('../runtime/Scene.cjs');
const {Sight}=Scene;
const TICK=1/60,WIDE=16/9,LENS={pos:[0,0,100],target:[0,0,0],fov:.9};
const boom=(x=0,y=0,z=0,r=30)=>({e:'boom',x,y,z,r});
function sandbox(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-sight-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 return dir;
}
// A closed unit cube in the vertex layout of the game, scaled and moved by its matrix.
function cube(name,[x,y,z],half=12,more={}){
 const data=[];
 for(let axis=0;axis<3;axis++)for(const side of [-1,1])
   for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){
     const p=[0,0,0],normal=[0,0,0];
     p[axis]=normal[axis]=side;p[(axis+1)%3]=u;p[(axis+2)%3]=v;
     data.push(...p,...normal,1,1,1);
   }
 return {n:{name,alpha:1,userData:{},children:[],mesh:{data:new Float32Array(data),count:36},...more},
   m:[half,0,0,0,0,half,0,0,0,0,half,0,x,y,z,1]};
}
// Opacity of the first node after each tick. The events arrive with the first tick.
function play(sight,nodes,ticks,events=[]){
 return Array.from({length:ticks},(_,i)=>sight.update(nodes,LENS,WIDE,i?[]:events,TICK).get(nodes[0].n)??1);
}
test('a barrel in front of a blast turns thin at once and eases back',()=>{
 const barrel=cube('giant barrel',[0,0,50]),before=JSON.stringify(barrel),sight=new Sight();
 const thin=play(sight,[barrel],8,[boom()]);
 assert.ok(thin[0]<1);
 assert.ok(thin[7]<.2&&thin[7]>=.06,'not thin after 0.13 s');
 const back=play(sight,[barrel],180);
 back.reduce((a,b)=>{assert.ok(b>=a&&b-a<.06,'jump on the way back');return b;},thin[7]);
 assert.equal(back.at(-1),1);
 assert.equal(JSON.stringify(barrel),before,'the scene node was changed');
});
test('a half covered fireball counts, a grazed edge does not',()=>{
 assert.ok(play(new Sight(),[cube('barrel',[13,0,50])],8,[boom()])[7]<.2);
 assert.equal(play(new Sight(),[cube('barrel',[20,0,50])],8,[boom()])[7],1);
});
test('props off the line and all other nodes stay solid',()=>{
 const front=[0,0,50],others=[
   cube('barrel',[0,0,-12]),cube('barrel',[60,0,50]),cube('barrel',[0,0,150]),
   cube('palm',front),cube('weapon: bottle',front),
   cube('bottle',front,12,{userData:{weaponFinish:2}}),
   cube('barrel',front,12,{userData:{terrain:true}}),
   cube('stein',front,12,{unlit:true}),{...cube('barrel',front),cat:true}];
 const sight=new Sight();
 for(let i=0;i<30;i++)assert.equal(sight.update(others,LENS,WIDE,i?[]:[boom()],TICK).size,0);
});
test('a volley keeps the barrel thin without flicker',()=>{
 const barrel=cube('barrel',[0,0,50]),sight=new Sight(),seen=[];
 for(let i=0;i<120;i++)
   seen.push(sight.update([barrel],LENS,WIDE,i%6?[]:[boom(i%12?4:-4)],TICK).get(barrel.n));
 assert.ok(seen[8]<.2);
 assert.ok(seen.slice(8).every(a=>a===seen[8]));
});
test('an off-screen blast is ignored and a pause holds the fade',()=>{
 const barrel=cube('barrel',[0,0,50]);
 assert.equal(new Sight().update([barrel],{...LENS,target:[100,0,100]},WIDE,[boom()],TICK).size,0);
 const sight=new Sight(),[now]=play(sight,[barrel],1,[boom()]);
 assert.ok(now<1);
 for(let i=0;i<60;i++)assert.equal(sight.update([barrel],LENS,WIDE,[],0).get(barrel.n),now);
});
test('fittings fade with their barrel, a neighbour stays solid',()=>{
 const badge=cube('badge',[0,0,62],2),bottle=cube('bottle',[60,0,50]);
 const barrel=cube('barrel',[0,0,50],12,{children:[badge.n]});
 const veils=new Sight().update([barrel,badge,bottle],LENS,WIDE,[boom()],TICK);
 assert.ok(veils.get(barrel.n)<1);
 assert.equal(veils.get(badge.n),veils.get(barrel.n));
 assert.ok(!veils.has(bottle.n));
});
test('a real tavern barrel is recognised and its opacity reaches the pipe',t=>{
 const h=new Host(sandbox(t)),size={width:1920,height:1080,steps:0};
 const record=(f,id)=>{
   const all=Buffer.from(f.instances,'base64');
   for(let i=0;i<all.length;i+=80)if(all.readUInt32LE(i)===id)
     return {alpha:all.readFloatLE(i+68),craft:all.readUInt32LE(i+76)>>>8&15};
   assert.fail('no record for node '+id);
 };
 const first=h.frame({init:{level:'tavern',seed:476},...size}),scene=h.scene;
 const nodes=CT3D.Renderer.prototype._collect(scene.view.roots).filter(d=>!d.parts&&d.n.mesh?.count);
 const barrels=nodes.filter(d=>/\bbarrels?\b/i.test(d.n.name||''));
 assert.ok(barrels.length,'no named barrel in the tavern');
 // Look at each barrel from outside and set off a small blast right behind it.
 const blocked=barrels.find(({n,m})=>{
   const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity],data=n.mesh.data;
   for(let i=0;i<data.length;i+=9)for(let j=0;j<3;j++){
     const w=m[j]*data[i]+m[4+j]*data[i+1]+m[8+j]*data[i+2]+m[12+j];
     low[j]=Math.min(low[j],w);high[j]=Math.max(high[j],w);
   }
   const mid=low.map((a,j)=>(a+high[j])/2),half=Math.max(...low.map((a,j)=>high[j]-a))/2;
   const arm=[3*half,half,0],camera={pos:mid.map((a,j)=>a+arm[j]),target:mid,fov:.9};
   const at=mid.map((a,j)=>a-.6*arm[j]);
   return new Sight().update(nodes,camera,WIDE,[boom(...at,.3*half)],TICK).get(n)<1;
 });
 assert.ok(blocked,'no real barrel blocks a blast behind it');
 const node=blocked.n,id=scene.instances.get(node),plain=record(first,id),alpha=node.alpha;
 scene.sight={update:()=>new Map([[node,.5]])};
 const thin=record(h.frame(size),id);
 assert.ok(Math.abs(thin.alpha-.5*alpha)<1e-6);assert.equal(thin.craft,0);
 assert.equal(node.alpha,alpha,'n.alpha was changed');
 scene.sight={update:()=>new Map()};
 assert.deepEqual(record(h.frame(size),id),plain);
 t.diagnostic(barrels.length+' barrel nodes, tested '+node.name);
});

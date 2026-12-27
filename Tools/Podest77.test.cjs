'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),test=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Podest77-')),host=new Host(dir);
 t.after(()=>{host.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
 return host;
}
const picture=(h,steps=6)=>h.frame({width:1920,height:1080,steps,inputs:[]});
test('16 defaults and 16 customised portraits agree with their rig, including Low',t=>{
 const h=fixture(t);
 for(const quality of ['low','ultra'])for(const custom of [false,true]){
   const teams=Array.from({length:4},(_,j)=>({looks:Array.from({length:4},(_,i)=>({breed:(i+4*j)%8,fur:1+(i+4*j)%7,eyes:1+(i+4*j)%5,hat:(i+4*j)%12}))}));
   h.init({voice:'off',level:'tavern',players:4,catsPerTeam:4,seed:476,...custom?{teams}:{}},quality);
   const frame=picture(h),sim=h.match.sim;
   assert.equal(frame.cats.length,16);
   for(const c of frame.cats){
     const n=h.scene.view.cats.get(c.id).cat,p=c.portrait;
     assert.ok(p&&p.fur>0&&p.eyes>0);assert.deepEqual(p,n.userData.portrait);
     if(custom)assert.deepEqual(p,c.look);
     else {
       assert.deepEqual(c.look,{});
       assert.equal(p.fur,1+((c.id+1)%6));
     }
     assert.equal(sim.catById(c.id).portrait,undefined);
   }
 }
});
test('20 winning positions have head and chest in the lens, in front of props, above water and in focus',t=>{
 const h=fixture(t);let pictures=0;
 for(const level of ['market','kitchen','aquarium','tavern','rooftops']){
   h.init({voice:'off',level,seed:476,players:4,catsPerTeam:4},'ultra');
   for(let i=0;i<34;i++)picture(h);
   const s=h.match.sim;
   for(let team=0;team<4;team++){
     const cat=s.cats.find(c=>c.team===team&&c.alive);
     Object.assign(s.turn,{phase:'aim',winner:-1,team,catId:cat.id});
     for(let settle=0;settle<18;settle++)picture(h);
     Object.assign(s.turn,{phase:'over',winner:team,team,catId:cat.id});
     for(let i=0;i<27;i++){
       const f=picture(h);
       if(![0,7,23].includes(i))continue;
       const lens=f.camera,{pos,target,focus}=lens,rig=h.scene.view.cats.get(cat.id),k=level+' '+team+' '+i;
       assert.ok(focus>12&&focus<130,'portrait focus '+k+' '+JSON.stringify([h.scene.view.director.mode,focus,h.scene.view.director.portrait]));
       assert.ok(pos[1]>s.turn.waterLevel,k);
       const flat=(x,y)=>x.map((a,j)=>a-y[j]),len=a=>Math.hypot(...a),line=flat(target,pos);
       for(const y of [2,13]){
         const to=rig.root.pos.map((v,j)=>v+(j===1?y:0)),delta=flat(to,pos),ray=delta.map(a=>a/len(delta));
         const dot=ray.reduce((a,x,j)=>a+x*line[j],0)/len(line);
         assert.ok(dot>Math.cos(lens.fov/2),'frame '+k+' y'+y);
         assert.ok(!CT.aimSurface(s).rayCast(pos,ray,len(delta)-3),'occlusion '+k+' y'+y);
       }
       pictures++;
     }
   }
 }
 assert.equal(pictures,60);
});

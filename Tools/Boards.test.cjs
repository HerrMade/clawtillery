'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Boards}=require('../runtime/Scene.cjs').Scene;
const TICK=1/60,LENS={pos:[0,0,0],target:[0,0,200],fov:.9};
// A wall of two triangles across the view, in the vertex layout of the game.
function board(z,half=30){
 const data=[];
 for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]])data.push(half*x,half*y,z,0,0,-1,1,1,1);
 return {mesh:{data:new Float32Array(data)}};
}
const yard=(children,solid=()=>false)=>({courtyard:{root:{children}},state:{terrain:{sphereHit:solid}}});
test('the lens steps past a board right in front of it and rests there',()=>{
 const boards=new Boards(),view=yard([board(6)]),before=JSON.stringify(LENS);
 const steps=Array.from({length:120},()=>boards.update(view,LENS,TICK));
 for(const c of steps){
   assert.ok(c.pos[2]>6&&c.pos[2]<12,'lens at '+c.pos[2]);
   assert.equal(c.pos[2],steps[0].pos[2],'the resting picture trembles');
   assert.equal(c.target[2]-c.pos[2],200);
 }
 assert.equal(JSON.stringify(LENS),before,'the camera of the core was changed');
});
test('two boards in a row are both passed, a narrow or distant one stays',()=>{
 assert.ok(new Boards().update(yard([board(5),board(11)]),LENS,TICK).pos[2]>11);
 assert.equal(new Boards().update(yard([board(6,1)]),LENS,TICK),LENS);
 assert.equal(new Boards().update(yard([board(40)]),LENS,TICK),LENS);
});
test('no step into the ground, into the cat or without a village',()=>{
 assert.equal(new Boards().update(yard([board(6)],()=>true),LENS,TICK),LENS);
 const close={...LENS,target:[0,0,30]};
 assert.equal(new Boards().update(yard([board(6)]),close,TICK),close);
 assert.equal(new Boards().update({state:{}},LENS,TICK),LENS);
});
test('the lens slides back once the board is shot away',()=>{
 const boards=new Boards(),wood=board(6),view=yard([wood]);
 let z=boards.update(view,LENS,TICK).pos[2];
 wood.mesh.data=new Float32Array(0);
 for(let i=0;i<30&&z;i++){
   const next=boards.update(view,LENS,TICK).pos[2];
   assert.ok(next<z&&z-next<1.01);z=next;
 }
 assert.equal(z,0);
});
test('a returning lens cannot slide into a wall after losing a board',()=>{
 const boards=new Boards(),wood=board(6),view=yard([wood]);
 assert.ok(boards.update(view,LENS,TICK).pos[2]>6);
 wood.mesh.data=new Float32Array(0);
 view.state.terrain.sphereHit=(x,y,z)=>z>=4;
 assert.equal(boards.update(view,LENS,TICK),LENS);
 assert.equal(boards.push,0);
});
test('a board never moves the lens through a thin wall',()=>{
 const view=yard([board(8)],(x,y,z,r)=>Math.abs(z-4)<r);
 assert.equal(new Boards().update(view,LENS,TICK),LENS);
});
test('a real match on B54 keeps the boards of the houses out of the picture',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-ue-boards-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const h=new Host(dir),size={width:1280,height:720,inputs:[]};
 h.frame({...size,steps:0,quality:'low',init:{level:'b54',seed:3,scheme:'mayhem',players:2,catsPerTeam:1,bots:2,voice:'off'}});
 h.frame({...size,steps:2});
 const {view,boards}=h.scene,{root}=view.courtyard;
 // Put the lens right in front of some large panels and look through them.
 let tried=0,passed=0;
 for(const {mesh:{data}} of root.children)for(let i=0;i+27<=data.length&&tried<40;i+=27*7){
   const at=k=>[data[i+9*k],data[i+9*k+1],data[i+9*k+2]],[a,b,c]=[at(0),at(1),at(2)],n=[data[i+3],data[i+4],data[i+5]];
   const e=b.map((x,j)=>x-a[j]),f=c.map((x,j)=>x-a[j]);
   if(Math.hypot(e[1]*f[2]-e[2]*f[1],e[2]*f[0]-e[0]*f[2],e[0]*f[1]-e[1]*f[0])<500||Math.abs(n[1])>.5) continue;
   const pos=a.map((x,j)=>(x+b[j]+c[j])/3+6*n[j]),camera={pos,target:pos.map((x,j)=>x-200*n[j]),fov:.9};
   if(view.state.terrain.sphereHit(...pos,2)) continue;
   tried++;boards.push=0;
   if(boards.update(view,camera,TICK)!==camera) passed++;
 }
 assert.ok(tried>5,'no large panel found');
 assert.ok(passed>2,'the lens stays behind every panel');
 t.diagnostic(tried+' panels, stepped past '+passed);
});

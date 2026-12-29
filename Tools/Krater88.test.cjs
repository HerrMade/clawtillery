'use strict';
// The terrain is rebuilt a few chunks per picture. A crater that spans more of them showed new pieces beside
// old ones for some pictures, with sharp holes between them. Now all pieces appear together.
const {test}=require('node:test'),assert=require('node:assert/strict');
require('../runtime/Host.cjs');
const CT=globalThis.CT,plain={terrainColor:()=>[.5,.5,.5]},eye=[600,200,600];

function board(t) {
  const terrain=new CT.Terrain(1200,240,1200);
  terrain.generate((x,y,z)=>120+12*Math.sin(x/60)*Math.cos(z/70)-y);
  const mesher=new CT.TerrainMesher(terrain,plain);
  while(mesher.update(eye,1e9)<1);
  // Every look at the clock takes one unit, so a budget of six is about six chunks on any computer.
  const clock=performance.now;let now=0;
  performance.now=()=>++now;
  t.after(()=>{performance.now=clock;});
  return {terrain,mesher};
}
// Not deepEqual: it takes minutes to print the difference of two boards.
const alike=(a,b)=>a.length===b.length&&a.every(([,d],n)=>d.length===b[n][1].length&&d.every((v,k)=>v===b[n][1][k]));
const picture=mesher=>[...mesher.tiles].map(([key,{mesh}])=>[key,Float32Array.from(mesh.data)]).sort((a,b)=>a[0]-b[0]);

test('all pieces of a crater appear in the same picture',t=>{
  const {terrain,mesher}=board(t),before=picture(mesher);
  terrain.carve(600,125,600,60);
  let pictures=0;
  while(mesher.update(eye,6)<1) {
    assert.ok(++pictures<10,'the crater takes too long');
    assert.ok(alike(picture(mesher),before),'a part of the crater shows early');
  }
  assert.ok(pictures>0,'the crater needs more than one picture');
  const after=picture(mesher),fresh=new CT.TerrainMesher(terrain,plain);
  while(fresh.update(eye,1e9)<1);
  assert.ok(!alike(after,before));
  // The order of chunks inside a tile depends on the first build, so compare chunk by chunk.
  for(const [id,{mesh}] of fresh.nodes)assert.ok(alike([[id,mesher.nodes.get(id).mesh.data]],[[id,mesh.data]]),`chunk ${id}`);
});

test('steady digging still shows',t=>{
  const {terrain,mesher}=board(t);
  let last=picture(mesher),still=0,most=0;
  for(let i=0;i<60;i++) {
    terrain.carve(300+i*10,125,600,34);
    mesher.update(eye,4);
    const now=picture(mesher);
    still=alike(now,last)?still+1:0;most=Math.max(most,still);last=now;
  }
  assert.ok(most<8,`${most} pictures without news`);
});

// Carving again before the first publication must not change the remaining
// chunks in that publication. Compare the intermediate mesh, not just the end.
test('two overlapping cuts never publish a mixture of terrain versions',t=>{
  const {terrain,mesher}=board(t);
  const reference=new CT.TerrainMesher(terrain,plain);
  const finish=m=>{let n=0;while(m.update(eye,1e9)<1)assert.ok(++n<20);};
  const equalChunks=()=>{
    for(const id of terrain.allChunks()){
      const data=m=>m.nodes.get(id)?.mesh.data||new Float32Array();
      assert.ok(alike([[id,data(mesher)]],[[id,data(reference)]]),'mixed chunk '+id);
    }
  };
  finish(reference);
  terrain.carve(600,125,600,60);
  finish(reference);
  assert.ok(mesher.update(eye,1)<1);
  terrain.carve(643,125,600,65);
  let frames=0;
  while(mesher.wave.size){
    const progress=mesher.update(eye,1);
    assert.ok(++frames<60);
    assert.ok(progress<1,'a second edit is still pending');
  }
  equalChunks();
  finish(reference);finish(mesher);
  equalChunks();
});

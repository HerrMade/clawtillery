'use strict';
// A wall about one cell thick has its front and its back in the same cell. With one vertex for both the
// surface was pinched to the middle of the wall: bowls and glasses showed sharp dents.
const {test}=require('node:test'),assert=require('node:assert/strict');
require('../runtime/Host.cjs');
const CT=globalThis.CT,plain={terrainColor:()=>[.5,.5,.5]};

// Terrain faces that point against the normal of one of their corners.
function survey(terrain) {
  const mesher=new CT.TerrainMesher(terrain,plain);
  while(mesher.update([0,0,0],1e9)<1);
  let faces=0,bad=0;
  const sides=new Map(),key=(d,p)=>`${d[p]},${d[p+1]},${d[p+2]}`;
  for(const {mesh:{data:d}} of mesher.nodes.values())for(let p=0;p<d.length;p+=27){
    faces++;
    const u=[0,1,2].map(i=>d[p+9+i]-d[p+i]),v=[0,1,2].map(i=>d[p+18+i]-d[p+i]);
    const g=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],size=Math.hypot(...g);
    if(size>1&&[0,9,18].some(c=>g[0]*d[p+c+3]+g[1]*d[p+c+4]+g[2]*d[p+c+5]<-.2*size))bad++;
    const c=[0,9,18].map(o=>key(d,p+o));
    for(let i=0;i<3;i++){
      const a=c[i],b=c[(i+1)%3];
      if(a===b)continue;
      sides.set(a+'|'+b,(sides.get(a+'|'+b)||0)+1);
    }
  }
  let open=0,interior=0;
  for(const [side,n] of sides){
    const [a,b]=side.split('|');
    if((sides.get(b+'|'+a)||0)===n)continue;
    open++;
    // Terrain.generate leaves the underside open at j=0. Only the bottom
    // cell row can legitimately have unmatched edges on the actual maps.
    if(+a.split(',')[1]>terrain.C||+b.split(',')[1]>terrain.C)interior++;
  }
  return {faces,bad,open,interior};
}
function generate({width,height,depth,field}) {
  const terrain=new CT.Terrain(width,height,depth);
  terrain.generate(field);
  return terrain;
}

for(const wall of [9,10,11])test(`a bowl with a wall of ${wall} units has a clean and closed surface`,()=>{
  const field=(x,y,z)=>{
    const r=Math.hypot(x-120,y-120,z-120);
    return Math.min(55-r,r-55+wall,130-y);
  };
  const {faces,bad,open}=survey(generate({width:240,height:240,depth:240,field}));
  assert.ok(faces>1500,`${faces} faces`);
  assert.equal(open,0,'no gap between two faces');
  assert.equal(bad,0,`${bad} of ${faces} faces are folded`);
});

for(const [id,seed,most,rim] of [
  ['kitchen',86,16,5978],['lounge',83,2,1214],['orbit',83,0,0],
  ['aquarium',86,231,1392],['harbor',86,540,802]
])test(`${id}: no new folds or gaps in thin walls`,()=>{
  const {bad,faces,open,interior}=survey(generate(CT.Levels.make(id,seed)));
  assert.equal(interior,0,'no open seams above the bottom row');
  assert.equal(open,rim,'unchanged boundary along the underside');
  assert.ok(bad<=most,`${bad} of ${faces} faces are folded`);
});

test('an edited chunk equals one that is built from scratch',()=>{
  const level=CT.Levels.make('kitchen',86),terrain=generate(level),mesher=new CT.TerrainMesher(terrain,plain);
  const finish=m=>{while(m.update([0,0,0],1e9)<1);return m;};
  finish(mesher);
  for(const [x,y,z] of [[1392,236,1164],[1410,228,1190],[640,285,250]])terrain.carve(x,y,z,22);
  finish(mesher);
  const fresh=finish(new CT.TerrainMesher(terrain,plain));
  for(const [id,{mesh}] of fresh.nodes)assert.deepEqual(mesher.nodes.get(id).mesh.data,mesh.data,`chunk ${id}`);
});

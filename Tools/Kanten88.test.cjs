'use strict';
// Winter, abbey and tavern show every material with a hard edge. The border runs through the faces of the
// terrain. It used to follow their outline and left teeth as long as a cell around every carpet and table.
const {test}=require('node:test'),assert=require('node:assert/strict');
require('../runtime/Host.cjs');
const CT=globalThis.CT;

function mesh(terrain,theme) {
  const mesher=new CT.TerrainMesher(terrain,theme);
  while(mesher.update([0,0,0],1e9)<1);
  return [...mesher.nodes.values()].map(n=>n.mesh.data);
}
// Edges without a partner above the open underside of the board.
function seams(list) {
  const sides=new Map(),key=(d,p)=>`${d[p]},${d[p+1]},${d[p+2]}`;
  for(const d of list)for(let p=0;p<d.length;p+=27)for(let i=0;i<3;i++){
    const a=key(d,p+i*9),b=key(d,p+(i+1)%3*9);
    if(a!==b)sides.set(a+'|'+b,(sides.get(a+'|'+b)||0)+1);
  }
  let open=0;
  for(const [side,n] of sides){
    const [a,b]=side.split('|');
    if((sides.get(b+'|'+a)||0)!==n&&(+a.split(',')[1]>8||+b.split(',')[1]>8))open++;
  }
  return open;
}
const area=list=>{
  let sum=0;
  for(const d of list)for(let p=0;p<d.length;p+=27){
    const u=[0,1,2].map(i=>d[p+9+i]-d[p+i]),v=[0,1,2].map(i=>d[p+18+i]-d[p+i]);
    sum+=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2;
  }
  return sum;
};
// One colour channel per material.
const palette=[[1,.01,.01],[.01,1,.01],[.01,.01,1]];
const tone=(d,p)=>{const c=[d[p+6],d[p+7],d[p+8]];return c.indexOf(Math.max(...c));};

test('the border of a round carpet is round',()=>{
  const terrain=new CT.Terrain(320,160,320);
  terrain.generate((x,y,z)=>60+4*Math.sin(x/40)-y);
  // A ring, so that three materials meet at the line z=160.
  const far=(x,z)=>Math.hypot(x-160,z-160)-90,at=(x,y,z)=>far(x,z)>0?0:z>160?1:2;
  const list=mesh(terrain,{crisp:{palette,at},terrainColor:(x,y,z,depth,v,wall,t)=>palette[t].slice()});
  let most=0,meet=0,seen=0;
  for(const d of list)for(let p=0;p<d.length;p+=27){
    const own=tone(d,p);
    if(d[p+1]<20)continue;
    assert.ok(own===tone(d,p+9)&&own===tone(d,p+18),'one material per face');
    // Points inside the face, close to its corners.
    for(const w of [[.9,.05,.05],[.05,.9,.05],[.05,.05,.9],[1/3,1/3,1/3]]){
      const [x,y,z]=[0,1,2].map(i=>d[p+i]*w[0]+d[p+9+i]*w[1]+d[p+18+i]*w[2]);
      seen++;
      if(at(x,y,z)===own)continue;
      const off=Math.min(Math.abs(far(x,z)),Math.abs(z-160));
      // Three borders inside one face are only known to meet somewhere in it.
      if(Math.hypot(Math.abs(x-160)-90,z-160)<12)meet=Math.max(meet,off);
      else most=Math.max(most,off);
    }
  }
  assert.ok(seen>4000,`${seen} points`);
  assert.ok(most<.5,`wrong material ${most.toFixed(2)} units away from the border`);
  assert.ok(meet<2.5,`wrong material ${meet.toFixed(2)} units away from the border where three meet`);
});

for(const id of ['winter','abbey','tavern'])test(`${id}: the same surface without gaps`,()=>{
  const level=CT.Levels.make(id,86),terrain=new CT.Terrain(level.width,level.height,level.depth);
  terrain.generate(level.field);
  const theme=CT.stageTheme(level),cut=mesh(terrain,theme),plain=mesh(terrain,{...theme,crisp:null});
  assert.ok(theme.crisp,'hard materials');
  assert.equal(seams(cut),seams(plain),'no gap between two faces');
  assert.ok(Math.abs(area(cut)/area(plain)-1)<1e-4,'the shape stays');
  const faces=l=>l.reduce((n,d)=>n+d.length/27,0);
  assert.ok(faces(cut)<faces(plain)*1.25,`${faces(cut)} faces, ${faces(plain)} before`);
  for(const d of cut)for(const v of d)if(!Number.isFinite(v))assert.fail('broken vertex');
});

test('a dense three-material cut cannot truncate the end of a chunk',()=>{
  const terrain=new CT.Terrain(144,144,144);
  terrain.generate((x,y,z)=>((x/8+y/8+z/8)%2?1:-1)*10);
  const mesher=new CT.TerrainMesher(terrain,{
    crisp:{palette,at:(x,y,z)=>Math.floor((x+y+z)/8)%3},
    terrainColor:(x,y,z,depth,v,wall,t)=>palette[t].slice()
  });
  const expectedMax=terrain.K**3*3*54*6;
  const first=mesher.buildChunk(0);
  mesher.output=new Float32Array(expectedMax);
  const reference=mesher.buildChunk(0);
  assert.ok(reference.length>expectedMax/6,'fixture must exceed unsplit capacity');
  assert.equal(first.length,reference.length);
  assert.ok(first.every((v,i)=>Number.isFinite(v)&&v===reference[i]));
});

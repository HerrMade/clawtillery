'use strict';
// The Blender plants and stones: sound geometry, correct placement, and no influence on the match.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {test}=require('node:test');
const root=path.join(__dirname,'..');
const {createView}=require('../runtime/Visuals.cjs');
const {flora,model,names}=require('../runtime/Flora.cjs');
const {V3,MeshBuilder}=CT3D;
const match=(level,seed=476)=>new CT.Sim({level,seed,teams:[{name:'a',color:[1,0,0],cats:['x','y']},{name:'b',color:[0,0,1],cats:['x','y']}]});
const extent=(v,a)=>{
  let low=Infinity,high=-Infinity;
  for(let i=a;i<v.length;i+=9){low=Math.min(low,v[i]);high=Math.max(high,v[i]);}
  return [low,high];
};
const scattered=view=>[...view.cells.values()].flat();

test('Every model decodes into sound triangles',t=>{
  for(const name of names) {
    const {points,ids}=model(name);
    assert.ok(ids.length>0&&ids.length%3===0,name);
    assert.ok(Math.max(...ids)<points.length,name+' points past its vertices');
    for(const [p,n,c] of points) {
      assert.ok(p.every(Number.isFinite)&&c.every(v=>v>=0&&v<=1),name);
      assert.ok(Math.abs(V3.len(n)-1)<.03,name+' has a normal of length '+V3.len(n));
    }
    let flat=0;
    for(let i=0;i<ids.length;i+=3) {
      const [a,b,c]=[0,1,2].map(k=>points[ids[i+k]][0]);
      if(V3.len(V3.cross(V3.sub(b,a),V3.sub(c,a)))<1e-9)flat++;
    }
    assert.ok(flat<=ids.length/3*.01,name+': '+flat+' empty triangles');
    t.diagnostic(name+' '+ids.length/3);
  }
});

test('The small models stay cheap, since hundreds of them are drawn',()=>{
  const small='grass daisylet poppy marigold pebbles agave potted coralred coralgold sprig'.split(' ');
  for(const name of small)assert.ok(model(name).ids.length/3<=800,name+' '+model(name).ids.length/3);
  for(const name of names)assert.ok(model(name).ids.length/3<=5000,name);
});

test('A leaf runs from its root to its tip at any heading',()=>{
  for(const heading of [0,1,2.5,-2]) {
    const b=new MeshBuilder();
    flora.leaf(b,[10,20,30],heading,100,50,20,[0,.2,0],[.4,.8,.2]);
    const along=[],across=[],up=[];
    for(let i=0;i<b.v.length;i+=9) {
      const x=b.v[i]-10,z=b.v[i+2]-30;
      along.push(x*Math.cos(heading)+z*Math.sin(heading));
      across.push(Math.abs(z*Math.cos(heading)-x*Math.sin(heading)));
      up.push(b.v[i+1]-20);
      assert.ok(Math.abs(Math.hypot(b.v[i+3],b.v[i+4],b.v[i+5])-1)<1e-6);
    }
    assert.ok(Math.abs(Math.min(...along))<.1&&Math.abs(Math.max(...along)-100)<.1);
    assert.ok(Math.max(...across)>15&&Math.max(...across)<=21);
    assert.ok(Math.abs(up[along.indexOf(Math.max(...along))]-50)<.5,'the tip misses the old one');
  }
});

test('Trees stand on their root and reach the old height',()=>{
  for(const grow of [b=>flora.palm(b,[5,7,9],200,1),b=>flora.fir(b,[5,7,9],200,1,true),b=>flora.fir(b,[5,7,9],200,1,false)]) {
    const b=new MeshBuilder();grow(b);
    const [low,high]=extent(b.v,1);
    assert.ok(low<=8&&low>=7-.1*200,'root at '+low);
    assert.ok(high>=7+.95*200&&high<=7+1.35*200,'top at '+high);
  }
});

for(const level of ['backyard','harbor','pirates','aquarium','winter','rooftops','market'])
test('Ultra swaps the models without moving anything / '+level,()=>{
  const swapped=createView(match(level),'ultra'),own=new Set(names.map(flora.mesh));
  const used=[...scattered(swapped),...swapped.props.map(p=>p.node)].filter(p=>own.has(p.mesh));
  assert.ok(used.length>10,'only '+used.length+' new models on the map');
  for(const p of used)assert.ok(swapped.meshes.has(p.mesh),'a mesh would never be released');
  // The same map with the shapes of the core.
  const {leaf,palm,fir,crown,sprout,mesh}=flora,flat=new CT3D.MeshBuilder().box(1,1,1,[1,1,1]).build();
  let plain;
  Object.assign(flora,{leaf(){},palm(){},fir(){},crown(){},sprout(){},mesh:()=>flat});
  try{plain=createView(match(level),'ultra');}finally{Object.assign(flora,{leaf,palm,fir,crown,sprout,mesh});}
  const place=view=>scattered(view).map(({x,y,z,yaw,size,grass})=>[x,y,z,yaw,size,grass]);
  assert.deepEqual(place(swapped),place(plain));
  assert.deepEqual(swapped.props.map(({x,y,z,rotY,size})=>[x,y,z,rotY,size]),plain.props.map(({x,y,z,rotY,size})=>[x,y,z,rotY,size]));
});

test('Lower grades keep the light shapes',()=>{
  const own=new Set(names.map(flora.mesh));
  createView(match('pirates'),'ultra');
  for(const quality of ['low','high']) {
    const view=createView(match('pirates'),quality);
    assert.equal(CT.flora,null);
    assert.ok(![...scattered(view),...view.props.map(p=>p.node)].some(p=>own.has(p.mesh)),quality);
  }
});

test('The core carries every patch and the package both files',()=>{
  const read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
  for(const name of ['dioramas','scenery','worldlife']) {
    const patch=JSON.parse(read('Tools/'+name+'.balance.json')).filter(p=>p.replace.includes('CT.flora'));
    assert.ok(patch.length>0,name);
    for(const {replace} of patch)assert.equal(read('runtime/core/'+name+'.js').split(replace).length,2,name+': '+replace.slice(0,60));
  }
  assert.match(read('Tools/Sync-Core.cjs'),/'game\/dioramas','game\/worldlife'\]/);
  const list=read('Tools/Package-Windows.ps1');
  for(const file of ['Flora.cjs','Flora.json'])assert.ok(list.includes("'"+file+"'"),file+' is missing from the package');
});

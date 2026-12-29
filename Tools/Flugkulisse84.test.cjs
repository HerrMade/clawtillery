'use strict';
// A cat thrown behind a counter, a barrel or a palm stays in sight while the lens follows her flight.
const assert=require('node:assert/strict'),{test}=require('node:test');
const {createView,clearFlight,keepAway}=require('../runtime/Visuals.cjs');
const team=(name,color)=>({name,color,cats:['x','y']});
const stage=level=>{
  const sim=new CT.Sim({level,seed:476,teams:[team('a',[1,0,0]),team('b',[0,0,1])]}),view=createView(sim,'low');
  view.update(1/60,sim,[],{});
  return {sim,view,scene:view.stageDetails,cat:sim.cats.find(c=>c.id!==sim.turn.catId)};
};
// Lens in front of a prop, cat behind it, both at half its height.
const look=({sim,view,scene,cat},p,{mode='knockback',near=60,past=40,knocked=cat.id}={})=>{
  for(const n of scene.props)n.children[0].visible=true;
  const y=p.y+Math.min(p.h*.5,30);
  view.camera.pos=[p.x-p.r-near,y,p.z];Object.assign(cat,{x:p.x+p.r+past,y:y-4,z:p.z,alive:true});
  Object.assign(view.director,{mode,knocked});
  clearFlight(view,scene);
  return scene.props.map(n=>n.children[0].visible);
};
for(const level of ['tavern','winter','market','bath'])
test('Scenery in front of a flung cat makes way / '+level,()=>{
  const s=stage(level),{props}=s.sim.level;
  const standing=props.map((p,i)=>i).filter(i=>s.sim.terrain.solid(props[i].x,props[i].y-4,props[i].z));
  assert.ok(standing.length>1);
  for(const i of standing) {
    assert.equal(look(s,props[i])[i],false,props[i].kind+' hides the cat');
    // Not in another shot, not without a flying cat and not across the whole map.
    assert.ok(look(s,props[i],{mode:'impact'}).every(Boolean));
    assert.ok(look(s,props[i],{knocked:null}).every(Boolean));
    assert.ok(look(s,props[i],{near:400}).every(Boolean));
    // A prop behind the cat stays.
    assert.equal(look(s,props[i],{past:-2*props[i].r-30})[i],true,props[i].kind+' stands behind the cat');
  }
});

// Palms, sponges and trunks belong to the stage and are hidden through the decal that carries them.
test('Fixed scenery in front of a flung cat makes way',t=>{
  let seen=0;
  for(const level of ['harbor','pirates','aquarium','rooftops','orbit','abbey','lounge','tavern']) {
    const s=stage(level),{sim,scene}=s,{fixtures,props}=sim.level;
    if(!scene)continue;
    for(const n of scene.decals)for(const p of n.userData.branches||[n.userData.cover]) {
      const index=props.length+(fixtures?.indexOf(p)??-1);
      // A sponge can be flat, and a fixture whose ground is gone hides nothing.
      if(index<props.length||p.h<12||!CT.Levels.contact(sim,p.x,p.y+Math.min(p.h*.5,30),p.z,6,null,index))continue;
      n.visible=true;look(s,p);assert.equal(n.visible,false,level+' '+p.kind+' hides the cat');
      n.visible=true;look(s,p,{mode:'impact'});assert.equal(n.visible,true);
      seen++;
    }
  }
  t.diagnostic(seen+' fixtures');assert.ok(seen>3);
});

// The way to a flying cat crosses a bottle for a few pictures only. Without a pause the bottle blinks.
test('Scenery that made way does not blink',()=>{
  const s=stage('tavern'),{sim,view,scene,cat}=s,{props}=sim.level;
  const i=props.findIndex(p=>sim.terrain.solid(p.x,p.y-4,p.z)),p=props[i],node=scene.props[i].children[0];
  const y=p.y+Math.min(p.h*.5,30),lens=[p.x-p.r-60,y,p.z];
  // Only the part of the update that clears the way, from a lens that stands still.
  const show=(dt,hidden,{mode='knockback',pos=lens,overview=false,core=true}={})=>{
    view.clock+=dt;view.overview=overview;view.camera.pos=[...pos];
    Object.assign(cat,{x:p.x+p.r+40,y:y-4,z:p.z+(hidden?0:120),alive:true});
    Object.assign(view.director,{mode,knocked:cat.id});
    node.visible=core;keepAway(view,scene);
    return node.visible;
  };
  assert.equal(show(0,false),true);
  assert.equal(show(1/60,true),false,'in front of the cat');
  for(let k=0;k<12;k++)assert.equal(show(1/60,false),false,'gone again after '+k+' pictures');
  assert.equal(show(1/60,false,{mode:'follow'}),false,'the lens has just left the cat');
  assert.equal(show(1,false),true,'comes back');
  assert.equal(show(1/60,true),false);
  assert.equal(show(1/60,false,{overview:true}),true,'the map shows everything');
  // The core clears the way to the cat whose turn it is. That must not blink either.
  assert.equal(show(1,false,{mode:'follow'}),true);
  assert.equal(show(1/60,false,{mode:'follow',core:false}),false);
  assert.equal(show(.3,false,{mode:'follow'}),false,'the way is free for a moment');
  assert.equal(show(.4,false,{mode:'follow'}),true);
  assert.equal(show(1/60,true),false);
  assert.equal(show(1/60,false,{pos:[lens[0]-200,...lens.slice(1)]}),true,'a cut shows another place');
});

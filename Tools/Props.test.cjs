'use strict';
// Objects and fittings on the Ultra board, see runtime/Props.cjs: sound geometry, the old size, and nothing changes on the other levels.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {model,thing,fitting,names,fittings}=require('../runtime/Props.cjs');
const maps=CT.Levels.list.map(l=>l.id);
const RULES={seed:476,players:4,catsPerTeam:4,bots:0,retreat:5,mode:'classic',scheme:'standard',weather:'auto',
  sky:'auto',safeStart:false,tideRule:'draw',funLoot:false};
function open(t,level,quality,host) {
  if(!host) {
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-props-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));host=new Host(dir);
  }
  const frame=(steps,more)=>host.frame({width:1280,height:720,quality,steps,...more});
  frame(0,{init:{...RULES,level}});
  return {host,frame,view:host.scene.view,scene:host.scene,sim:host.match.sim,stage:host.scene.view.stageDetails};
}
const box=(list,limit=[Infinity,-Infinity,Infinity,-Infinity,Infinity,-Infinity])=>{
  for(const {data} of list)for(let i=0;i<data.length;i+=9)for(let a=0;a<3;a++) {
    limit[2*a]=Math.min(limit[2*a],data[i+a]);limit[2*a+1]=Math.max(limit[2*a+1],data[i+a]);
  }
  return limit;
};
const within=(now,then,slack,label)=>now.forEach((v,i)=>assert.ok(i%2?v<=then[i]+slack:v>=then[i]-slack,`${label} axis ${i>>1}: ${v.toFixed(2)}, before ${then[i].toFixed(2)}`));
function sound({data},label,most) {
  assert.ok(data.length>0&&data.length%27===0,label);
  assert.ok(data.length/27<=most,`${label} has ${data.length/27} triangles`);
  for(let i=0;i<data.length;i+=9) {
    for(let a=0;a<9;a++)if(!Number.isFinite(data[i+a]))assert.fail(label+' has a broken vertex');
    const long=Math.hypot(data[i+3],data[i+4],data[i+5]);
    if(Math.abs(long-1)>.01)assert.fail(`${label} normal ${long}`);
    // M_Atelier reads plain colours. A packed wall material would shine through as white.
    for(let a=6;a<9;a++)if(!(data[i+a]>=0&&data[i+a]<=1.005))assert.fail(`${label} colour ${data[i+a]}`);
  }
}
const bodies=stage=>stage.props.map(root=>root.children[0]);
const extras=body=>body.children.filter(n=>n.name!=='hazard band');

test('Every object and every fitting is sound',()=>{
  for(const name of names)for(const odd of [false,true])for(const [part,mesh] of model(name,odd))sound(mesh,`${name} ${part}`,30000);
  for(const name of fittings)sound(fitting(name),name,12000);
  assert.equal(fitting('soap'),null);
  assert.equal(fitting('constructor'),null);
  assert.equal(thing('barrel','harbor'),null);
});

test('Baubles hang on the branches of the Christmas tree',()=>{
  const [[,{data:tree}],...more]=model('tree',false),{data:v}=more.find(([part])=>part==='bauble')[1];
  // The prop is about three times as high as wide.
  for(let i=0;i<v.length;i+=9*97) {
    let near=Infinity;
    for(let k=0;k<tree.length;k+=18)near=Math.min(near,Math.hypot(v[i]-tree[k],3*(v[i+1]-tree[k+1]),v[i+2]-tree[k+2]));
    assert.ok(near<.3,`a bauble hangs ${near.toFixed(3)} away from the branches`);
  }
});

for(const level of maps)test('The new objects take the place of the old ones / '+level,t=>{
  const now=open(t,level,'ultra'),then=open(t,level,'high');
  assert.deepEqual(now.sim.level.props,then.sim.level.props);
  if(!now.stage){assert.ok(!then.stage);return;}
  const mine=bodies(now.stage),old=bodies(then.stage);
  assert.equal(mine.length,old.length);
  mine.forEach((n,i)=>{
    const p=now.sim.level.props[i],label=`${p.kind} ${i}`,name=thing(p.kind,level);
    assert.deepEqual(now.stage.props[i].pos,then.stage.props[i].pos,label);
    assert.deepEqual(n.scale,old[i].scale,label);
    assert.equal(extras(old[i]).length,0,label+' has new parts below Ultra');
    if(!name){assert.equal(extras(n).length,0,label);return;}
    // The match only knows a cylinder of radius r and height h. In the picture nothing may stand far out of it.
    within(box([n.mesh,...extras(n).map(e=>e.mesh)]),box([old[i].mesh],[-1,1,0,1,-1,1]),.14,label);
  });
  for(const list of ['decals','rafts']) {
    assert.deepEqual(now.stage[list].map(n=>[n.name,n.pos]),then.stage[list].map(n=>[n.name,n.pos]));
    now.stage[list].forEach((n,i)=>{if(fitting(n.name))within(box([n.mesh]),box([then.stage[list][i].mesh]),6,n.name);});
  }
});

test('Books, baubles and frames fade and vanish with their object',t=>{
  let parts=0;
  for(const level of maps) {
    const {view,scene,stage,frame,sim}=open(t,level,'ultra');
    if(!stage)continue;
    frame(1);
    const sent=n=>{const b=scene.last.get(scene.instances.get(n));return b?b.readFloatLE(68):null;};
    bodies(stage).forEach((body,i)=>{
      for(const part of extras(body)) {
        const whole=sent(body);
        assert.equal(sent(part)!==null,whole!==null,`${body.name} ${i} is drawn without its ${part.name}`);
        if(whole!==null)parts++;
      }
      const clear=body.alpha;body.alpha*=.5;view.update(0,view.state,[],{});
      // The core may set the opacity of the object again. Its parts then follow that value.
      for(const part of extras(body))assert.ok(Math.abs(part.alpha-body.alpha/clear)<1e-6,`${part.name} fades on its own`);
      body.alpha=clear;
    });
    sim.level.props.forEach((p,i)=>{if(!sim.broken.includes(i))sim.broken.push(i);});
    frame(90);
    for(const body of bodies(stage))for(const part of extras(body))assert.equal(sent(part)!==null,sent(body)!==null,`${part.name} stays behind`);
  }
  assert.ok(parts>10,'only '+parts+' parts seen');
});

test('A second match in the same game shows the same objects',t=>{
  const first=open(t,'lounge','ultra'),shapes=bodies(first.stage).map(n=>n.mesh.data.length);
  open(t,'winter','ultra',first.host);
  const again=open(t,'lounge','ultra',first.host);
  assert.deepEqual(bodies(again.stage).map(n=>n.mesh.data.length),shapes);
  const drawn=bodies(again.stage).filter(n=>again.scene.instances.has(n));
  assert.ok(drawn.length,'nothing is drawn in the second match');
});

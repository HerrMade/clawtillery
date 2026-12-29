'use strict';
// The camera shows a lasting effect, such as a mint cloud, for up to three seconds. The cat in it has to be in sight.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const CT=globalThis.CT;

const SIZE={width:900,height:1200,quality:'low'};
function setup(t){
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'claw-effect-test-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(folder);
  host.frame({...SIZE,steps:0,inputs:[],init:{level:'aquarium',seed:34591,scheme:'builders',players:4,catsPerTeam:4,bots:4,voice:'off'}});
  const s=host.match.sim,run=n=>{for(let i=0;i<n;i++)host.frame({...SIZE,steps:1,inputs:[]});};
  for(let i=0;i<600&&s.turn.phase!=='aim';i++)run(1);
  assert.equal(s.turn.phase,'aim');
  return {host,s,run};
}
// Puts the thrower and one rival at fixed places and throws the cloud onto the rival.
function cloud(s,from,to){
  const cat=s.activeCat(),rival=s.cats.find(c=>c.team!==cat.team);
  for(const c of s.cats)if(c!==cat&&c!==rival)for(const p of [from,to])if(Math.hypot(c.x-p[0],c.z-p[2])<60)c.z+=130;
  [cat.x,cat.y,cat.z]=from;[rival.x,rival.y,rival.z]=to;
  cat.yaw=Math.atan2(to[2]-from[2],to[0]-from[0]);
  s.turn.charging=false;s.turn.timer=40;s.activeTeam().ammo.mintMist=3;s.turn.weapon='mintMist';s.turn.target=to.slice();
  s._fire(cat,1);
  return rival;
}
// Middle, head and both flanks across the line of sight.
function seen(host,s,cat){
  const {pos}=host.scene.stage.last,way=Math.atan2(cat.z-pos[2],cat.x-pos[0]);
  return [[0,5],[0,10],[8,5],[-8,5]].filter(([side,up])=>{
    const q=[cat.x-Math.sin(way)*side-pos[0],cat.y+up-pos[1],cat.z+Math.cos(way)*side-pos[2]],d=Math.hypot(...q);
    return !s.terrain.rayCast(pos,q.map(v=>v/d),d-5);
  }).length;
}

test('mint cloud: a pillar beside the line of sight hides no half of the cat',t=>{
  const {host,s,run}=setup(t),rival=cloud(s,[552,206,384],[312,184,336]);
  run(60);
  const places=[];
  for(let i=0;i<20;i++){
    run(5);
    assert.equal(host.scene.view.director.mode,'impact');
    assert.equal(seen(host,s,rival),4,'a part of the cat is behind the pillar');
    places.push(host.scene.stage.last.pos.slice());
  }
  for(const p of places)assert.ok(Math.hypot(...p.map((v,i)=>v-places[0][i]))<2,'the resting lens wanders');
});

test('resting lens: without a place that shows every point it still shows the marker',t=>{
  const {host,s,run}=setup(t);
  run(1);
  const d=host.scene.view.director,at=[312,200,336],eye=[552,310,250];
  const plain=d.restEye(at,eye).slice();
  d.restTurn=null;
  const deep={p:[312,s.terrain.topAt(312,336)-60,336],r:0};
  for(let i=0;i<3;i++)assert.deepEqual([...d.restEye(at,eye,[deep])],plain,'an impossible wish moves the lens');
  assert.ok(d.restTurn.blind,'the search would start over in every picture');
});

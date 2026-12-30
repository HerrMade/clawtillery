'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
const {Lab,CT,use}=require('./WeaponAudit.cjs');

test('close mint cast spares the caster and a friend, affects rivals entering later',()=>{
  const lab=new Lab();
  lab.reset({from:500,d:72});
  const {cat,sim:s,victim,spare}=lab, friend=s.cats.find(v=>v!==cat&&v.team===cat.team);
  const park=(c,dx)=>Object.assign(c,{x:cat.x+dx,y:cat.y,z:cat.z});
  park(friend,30);park(spare,260);
  s.teams[cat.team].ammo.mintMist=2;
  lab.step({actions:[{a:'select',w:'mintMist'}]});
  lab.step({actions:[{a:'target',x:cat.x,y:cat.y,z:cat.z}]});
  lab.run(6);
  assert.ok(victim.dizzy>0);
  assert.equal(spare.dizzy||0,0);
  assert.deepEqual([cat.dizzy||0,friend.dizzy||0],[0,0]);
  park(spare,110);lab.run(2);
  assert.ok(spare.dizzy>0);
  assert.equal(s.teams[cat.team].ammo.mintMist,1);
});

function arena(count=4,mode='classic',level='bath'){
  const m=new Match({level,seed:173,players:4,catsPerTeam:4,bots:0,mode,scheme:'mayhem',
    suddenDeath:3,startSeat:0,crateRate:0});
  const s=m.sim,c=s.activeCat();
  Object.assign(s.turn,{phase:'aim',round:5,waterLevel:10,timer:36});
  for(const team of s.teams)team.played=true;
  let alive=1;
  for(const other of s.cats){
    Object.assign(other,{y:350,grounded:true,state:'idle',vx:0,vy:0,vz:0});
    if(other.team===c.team&&other!==c&&++alive>count)Object.assign(other,{hp:0,alive:false});
  }
  s.teams[c.team].ammo.teleport=1;
  s.teams[c.team].ammo.jetpack=1;
  return {s,c,ai:new CT.AI(s,c.team)};
}

test('co-op mist respects sides without removing existing dizziness',()=>{
  const {s,c}=arena(4,'coop');
  const actors=s.teams.map((team,i)=>s.cats.find(cat=>cat.team===i));
  assert.equal(c.team,0);
  actors.forEach((v,i)=>Object.assign(v,{x:400+i*30,y:250,z:410,dizzy:i===1?1.5:0}));
  s.turn.target=[400,250,410];
  assert.ok(CT.Arcade.fire(s,'mintMist',c));
  CT.Arcade.tick(s,1/60);
  assert.deepEqual(actors.map(v=>v.dizzy),[0,1.5,0,4]);
});

for(const [count,map,amount] of [[4,'bath',72],[3,'bath',54],[2,'bath',36],[1,'bath',18],[4,'backyard',48]]){
  test('tide at this cat’s next actual turn / '+map+' / '+count+' alive',()=>{
    const {s,c,ai}=arena(count,'classic',map),start=s.turn.waterLevel;
    const target=start+amount;
    c.y=target-4;
    assert.equal(ai._floodRisk(c),false,'exactly on the drowning boundary');
    c.y-=.01;
    assert.equal(ai._floodRisk(c),true,'below the boundary');
    c.y=target+40;
    let turns=0;
    do{s._nextTurn();assert.ok(++turns<=16)}while(s.turn.catId!==c.id);
    assert.equal(turns,count*4);
    assert.equal(s.turn.waterLevel,target);
  });
}

test('an exposed cat at +60 in the bath drowns before it can move, a short queue is safe',()=>{
  for(const n of [4,2,1]){
    const {s,c,ai}=arena(n);
    c.y=s.turn.waterLevel+60;
    const alarm=ai._floodRisk(c);
    for(let i=0;i<4*n&&c.alive;i++)s._nextTurn();
    assert.equal(c.alive,n!==4);
    assert.equal(alarm,!c.alive);
  }
});

test('reevaluate on elimination, a tide pause, a future sudden death or a training session',()=>{
  const {s,c,ai}=arena();
  c.y=70;
  assert.equal(ai._floodRisk(c),true);
  s.turn.tideResume=8;
  assert.equal(ai._floodRisk(c),false);
  delete s.turn.tideResume;
  s.cfg.mode='training';
  assert.equal(ai._floodRisk(c),false);
  s.cfg.mode='classic';
  const mate=s.cats.find(v=>v!==c&&v.team===c.team);
  Object.assign(mate,{alive:false,hp:0});
  assert.equal(ai._floodRisk(c),false);
  const f=arena(4,'classic','backyard');
  f.s.turn.round=2;
  f.c.y=f.s.turn.waterLevel+30;
  assert.equal(f.ai._floodRisk(f.c),true,'calm next round but three rises before this cat plays');
});

test('the jet rejects a landing that will flood before the next turn',()=>{
  const {s,c,ai}=arena();
  Object.assign(c,{x:350,y:60,z:500});
  const target={x:960,y:140,z:500,alive:true};
  ai._enemies=()=>[target];
  ai._riskAt=()=>0;s.terrain.rayCast=()=>null;
  for(const other of s.cats)if(other!==c)other.x=1200;
  function route(y){
    s.previewJet=()=>({x:605,y,z:500});
    const gen=ai._jetRoute(c,true);
    let r;do{r=gen.next()}while(!r.done);return r.value;
  }
  assert.equal(route(75),null);
  assert.equal(route(120)?.weapon,'jetpack');
});

test('teleport planning uses the same rotation, for escape and routine movement',()=>{
  const {s,c,ai}=arena();
  Object.assign(c,{x:380,y:50,z:400});
  const enemy=s.cats.find(v=>v.team!==c.team);
  for(const v of s.cats)if(v!==c)v.x=1300;
  Object.assign(enemy,{x:920,z:400,y:104});
  ai._enemies=()=>[enemy];ai._forts=()=>[];
  Object.assign(s.terrain,{solid:()=>true,sphereHit:()=>false,rayCast:()=>null});
  s.terrain.topAt=()=>65;
  assert.equal(ai._reposition(c),null);
  assert.equal(ai._reposition(c,true),null);
  s.terrain.topAt=()=>112;
  assert.equal(ai._reposition(c,true)?.weapon,'teleport');
  for(const v of s.cats)if(v.team===c.team&&v!==c)Object.assign(v,{alive:false,hp:0});
  s.terrain.topAt=()=>65;
  assert.equal(ai._reposition(c,true)?.weapon,'teleport');
});

test('four cats at risk still reach for a jet without a teleport, two keep it',()=>{
  for(const count of [2,4]){
    const {s,c,ai}=arena(count);
    c.y=s.turn.waterLevel+60;
    s.teams[c.team].ammo.teleport=0;
    ai._commit({weapon:'sniper',score:40},c);
    assert.equal(ai.stage,count===4?'rescue':'prep');
  }
});

for(const draw of [false,true])test('co-op tide uses the same result as a normal end / draw='+draw,()=>{
  const {s}=arena(4,'coop'),boss=s.teams.length-1;
  Object.assign(s.turn,{firstTeam:0,team:boss});
  // The boss has already used both water saves before this final rise.
  for(const c of s.cats)if(draw||c.team===boss)Object.assign(c,{y:15,charm:false,extraSave:false});
  s.events.length=0;s._nextTurn();
  assert.equal(s.turn.phase,'over');
  assert.equal(s.turn.winner,draw?-1:0);
  assert.equal(s.events.filter(v=>v.e==='over').length,1);
  assert.equal(s.arena.reason,draw?'Alle sind baden gegangen!':'Die Truppe hat die Duchess besiegt!');
});

test('the hoover still affects nearby team mates, unlike the mist',()=>{
  const r=use(new Lab(),'hoover',{friendly:true,d:120,ticks:120});
  assert.equal(r.cat.team,r.victim.team);
  assert.notEqual(r.cat.id,r.victim.id);
  assert.deepEqual(r.loss,[14]);
  assert.ok(r.track.at(-1).x>r.origin.x+150);
  assert.equal(r.cat.hp,1000);
});

test('one life left for the Duchess prevents a premature co-op win',()=>{
  const {s}=arena(4,'coop'),boss=s.cats.find(v=>v.boss);
  Object.assign(s.turn,{firstTeam:0,team:boss.team});
  Object.assign(boss,{y:15,charm:true,extraSave:false});
  s.events.length=0;s._nextTurn();
  assert.ok(boss.alive&&!boss.charm);
  assert.notEqual(s.turn.phase,'over');
  assert.equal(s.events.filter(v=>v.e==='over').length,0);
});

test('a normal co-op win still credits the first surviving ally',()=>{
  const {s}=arena(4,'coop');
  for(const c of s.cats)if(c.boss||c.team===0)Object.assign(c,{alive:false,hp:0});
  s.events.length=0;s._nextTurn();
  assert.equal(s.turn.winner,1);
  assert.equal(s.arena.reason,'Die Truppe hat die Duchess besiegt!');
  assert.equal(s.events.filter(v=>v.e==='over').length,1);
});

test('the cloud is soft mist: inside its reach, still in a pause, open for the lens, gone in time',()=>{
  const {Scene}=require('../runtime/Scene.cjs');
  const f={type:'mintMist',x:400,y:150,z:500,r:145,start:10,until:13};
  const at=(time,{quality='high',eye=[400,900,500],effects=[f]}={})=>
    Scene.prototype.minty.call({view:{quality,state:{time,arena:{effects}}}},eye);
  const full=at(11.5);
  assert.ok(full.length>40 && full.length<=54,full.length+' dots');
  for(const p of full) {
    assert.ok(Object.values(p).every(Number.isFinite));
    assert.ok(Math.hypot(p.x-f.x,p.z-f.z)+p.size*.5<f.r*1.05,'reaches past the ring');
    assert.ok(Math.min(p.r,p.g,p.b)>=.53*Math.max(p.r,p.g,p.b),'too bright a green for dust');
  }
  assert.deepEqual(at(11.5),full);
  assert.ok(at(11.5,{quality:'low'}).length<=22);
  const near=full[0],lens=at(11.5,{eye:[near.x,near.y,near.z]});
  assert.ok(!lens.some(p=>p.x===near.x&&p.z===near.z),'a dot right in the lens');
  const veil=time=>at(time).reduce((sum,p)=>sum+p.a,0);
  assert.ok(veil(12.9)<.2*veil(11.5),'fades out');
  for(const time of [9.9,13,20])assert.equal(at(time).length,0);
  assert.equal(at(11.5,{effects:[{...f,type:'dot'},{...f,r:NaN}]}).length,0);
});

test('mint leaves shrink near the lens and keep their size across the field',t=>{
  const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
  const {Host}=require('../runtime/Host.cjs');
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-mint-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true}));
  const h=new Host(cache);
  const draw=extra=>h.frame({steps:0,width:1280,height:720,inputs:[],...extra});
  draw({init:{level:'b54',seed:476,players:4,catsPerTeam:4,bots:0,voice:'off'},quality:'ultra'});
  const s=h.match.sim,view=h.scene.view;
  const [x,y,z]=view.camera.pos;
  const cloud={type:'mintMist',owner:0,team:0,x,y:y-35,z,r:145,start:s.time-1.2,until:s.time+1.8};
  s.arena.effects.push(cloud);
  const leaves=()=>view.toyNodes.filter(n=>n.visible&&n.mesh===view.toyMeshes.get('leaf'));
  draw();
  const close=leaves();
  assert.ok(close.length>=6,'the cloud still has leaves');
  for(const n of close){
    const dist=Math.hypot(...n.pos.map((v,i)=>v-view.camera.pos[i]));
    assert.ok(n.scale[0]<=.04*dist,'oversized leaf at distance '+dist);
  }
  cloud.x+=350;
  draw();
  assert.ok(leaves().some(n=>n.scale[0]===5.3),'distant leaves keep their original size');
});

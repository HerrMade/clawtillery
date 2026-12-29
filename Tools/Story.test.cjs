'use strict';
// Starts all 32 original missions through the real Host and Match.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test}=require('node:test');
const {Host}=require('../runtime/Host.cjs');

const rivals=['Mistkübel-Banditen','Hafenkater','Frostpfoten-Syndikat','Samthalsband'];
const chapters=['Zaunkrieg','Ebbe','Kaltfront','Die feine Gesellschaft'];
const view={width:640,height:360,inputs:[]};
// Settings of a free match, none of which may leak into a mission.
const noise={voice:'off',level:'tavern',scheme:'brawl',players:4,catsPerTeam:4,bots:0,botLevel:1,cratesPerRound:4,seed:7};
const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-story-'));
test('Campaign',async t=>{try {
  assert.equal(CT.MISSIONS.length,32);
  const original=JSON.stringify(CT.MISSIONS),host=new Host(cache);
  const start=init=>host.frame({...view,steps:0,quality:'low',init});

  CT.MISSIONS.forEach((m,i)=>{
    const label=`Mission ${i+1} ${m.title}`;
    const first=start({...noise,story:i+1}),cfg=host.match.sim.cfg;
    const want={mission:i,mode:m.goal,level:m.level,seed:m.seed,sky:m.sky,weather:m.weather,hp:m.hp,
      scheme:m.goal==='precision'?'artillery':m.scheme,limit:m.limit,turnTime:m.goal==='race'?m.limit:60,suddenDeath:20};
    for(const [key,value] of Object.entries(want))assert.equal(cfg[key],value,`${label}: ${key}`);

    assert.equal(first.hour,m.sky,label+' hour');
    assert.deepEqual(first.teams.map(t=>t.name),['Verandapfoten',rivals[Math.floor(i/8)]],label);
    const ready=[12,8,35,4,35,16,35,35,35,8,4,16,35,35,8,48,35,35,16,4,8,35,48,35,35,8,4,35,48,35,8,48];
    assert.equal(CT.WEAPON_ORDER.filter(k=>host.match.sim._canUse(0,k)).length,ready[i],label+' supply');
    assert.equal(first.cats.length,2*m.cats,`${label}: cats`);
    for(const team of [0,1])assert.equal(first.cats.filter(c=>c.team===team).length,m.cats,`${label}: team ${team}`);
    if(m.boss)assert.ok(first.cats.some(c=>c.team===1&&c.name===m.boss),`${label}: boss`);
    assert.equal(Boolean(host.match._isBot()),first.turn.team===1,`${label}: bot seat`);

    assert.equal(first.book.length,32,`${label}: book`);
    const page=first.book[i];
    assert.equal(page.title,m.title);assert.equal(page.story,m.story);
    assert.equal(page.chapter,chapters[Math.floor(i/8)]);
    assert.ok(page.aim&&!/undefined|NaN/.test(page.aim+page.facts),`${label}: aim`);

    let next;
    for(let n=0;n<4;n++)next=host.frame({...view,steps:8});
    assert.ok(next.time>first.time,`${label}: clock`);
    assert.equal(next.book,undefined,`${label}: book only once`);
    const {story,cats,goal,limit,points,status,mark}=next.chapter;
    assert.deepEqual({story,cats,goal,limit},{story:i+1,cats:m.cats,goal:m.goal,limit:m.limit},label);
    assert.ok(Array.isArray(points)&&status&&!/undefined|NaN/.test(status),`${label}: status`);
    if(m.goal==='race')assert.equal(mark.length,3,`${label}: goal marker`);

    if(i%8===0) {
      start({...noise,story:i+1});
      const noisy=host.match.sim.cfg;
      start({story:i+1});
      assert.deepEqual(host.match.sim.cfg,noisy,`${label}: free match settings leaked`);
    }
  });

  const free=start({voice:'off',level:'backyard',seed:1101});
  assert.equal(free.chapter,undefined);
  assert.equal(free.teams.length,4);assert.equal(free.cats.length,16);
  for(const story of [0,33,1.5,'1'])assert.throws(()=>start({story}),/Unbekannte Mission/);
  assert.equal(JSON.stringify(CT.MISSIONS),original,'campaign data changed');
  console.log('Story: all 32 missions checked');

  const fresh=init=>new Host(cache).frame({...view,steps:0,quality:'low',init});
  const run=frames=>{
    let last;
    for(let n=0;n<frames;n++)last=host.frame({...view,steps:8});
    return last;
  };
  const opening=({active,time,wind,arsenal,turn,chapter,cats})=>({active,time,wind,arsenal,chapter,
    turn:[turn.team,turn.round,turn.phase],
    cats:cats.map(({id,team,name,x,y,z,hp,alive})=>({id,team,name,x,y,z,hp,alive}))});

  await t.test('a rejected selection leaves the running mission alone',()=>{
    start({story:9});
    const {match}=host,before=run(4);
    for(const story of [0,33,-1,NaN,'9'])assert.throws(()=>start({story}),/Unbekannte Mission/);
    assert.ok(host.match===match,'running match was replaced');
    assert.equal(host.mission,8);
    const later=run(4);
    assert.equal(later.chapter.story,9);
    assert.deepEqual(later.teams.map(team=>team.name),['Verandapfoten','Hafenkater']);
    assert.ok(later.time>before.time,'running mission stopped');
  });

  await t.test('a rejected free match leaves the running mission alone',()=>{
    start({story:9});
    const {match,scene}=host,before=run(4),base={level:'backyard',seed:1101};
    for(const [init,error] of [
      [{...base,level:'nirgendwo'},/Unknown level/],
      [{...base,scheme:'nirgendwo'},/Unknown scheme/],
      [{...base,seed:1.5},/seed must be/],
      [{...base,players:1},/players must be/],
      [{...base,catsPerTeam:9},/catsPerTeam must be/]
    ]) {
      assert.throws(()=>start(init),error);
      assert.ok(host.match===match,`${error}: running match was replaced`);
      assert.ok(host.scene===scene,`${error}: running scene was replaced`);
      const kept=host.frame({...view,steps:0});
      assert.equal(kept.chapter?.story,9,`${error}: chapter lost`);
      assert.deepEqual(kept.teams.map(team=>team.name),['Verandapfoten','Hafenkater'],`${error}: team names`);
    }
    const later=run(4);
    assert.equal(later.chapter.story,9);
    assert.ok(later.time>before.time,'running mission stopped');
  });

  await t.test('advancing into the next chapter equals a direct start',()=>{
    for(const story of [8,16,24]) {
      const label=`Mission ${story} to ${story+1}`,first=start({story});
      const held=host.frame({...view,steps:8,inputs:[{pause:true}]});
      assert.equal(host.match.paused,true,`${label}: pause`);
      assert.equal(held.time,first.time,`${label}: paused clock`);
      host.match.ui.menu=true;
      const next=start({story:story+1});
      assert.equal(host.match.paused,false,`${label}: pause leaked`);
      assert.equal(next.menu,false,`${label}: menu leaked`);
      assert.equal(next.chapter.story,story+1,label);
      assert.deepEqual(next.teams.map(team=>team.name),['Verandapfoten',rivals[story/8]],label);
      assert.deepEqual(opening(next),opening(fresh({story:story+1})),`${label}: opening`);
      assert.ok(run(4).time>next.time,`${label}: clock`);
    }
  });

  await t.test('mission one preserves gold rolls and never uses an ammo override',()=>{
    start({story:1});
    const s=host.match.sim;
    assert.equal(s.cfg.ammo,undefined);s.turn.round=5;s.lootRng=()=>.03;
    assert.equal(s._crateKind([]),'gold');
  });
  await t.test('optional cast keeps positions, objectives, bosses and missing profile seats',()=>{
    for(const story of [1,8,32]){
      const raw=start({story});
      const teams=[{cats:['Ö','Ignorieren','Anderl'],looks:[{breed:3,dub:12,hat:2},{hat:3},{fur:4}],ammo:{},cpu:3},{cats:['Hacker']}];
      if(story>1)teams[0].cats[0]='Käpt’n Mausezahn';
      const personal=start({story,storyCrew:5,teams});
      assert.deepEqual(personal.chapter,raw.chapter);
      assert.deepEqual(personal.teams,raw.teams);
      assert.deepEqual(personal.cats.filter(c=>c.team===1),raw.cats.filter(c=>c.team===1));
      const crew=personal.cats.filter(c=>c.team===0);
      assert.equal(crew[0].name,teams[0].cats[0]);
      assert.equal(host.match.sim.cats.find(c=>c.team===0).look.dub,12);
      assert.equal(crew[1].name,raw.cats.filter(c=>c.team===0)[1].name);
      const physics=x=>x.cats.map(({x,y,z,hp,yaw})=>[x,y,z,hp,yaw]);
      assert.deepEqual(physics(raw),physics(personal));
    }
  });

  await t.test('mission progress follows the state of the simulation',()=>{
    const shown=(story,change)=>{
      start({story});
      change(host.match.sim);
      return host.frame({...view,steps:0}).chapter;
    };
    const arena=values=>sim=>{sim.arena={...sim.arena,...values};};
    const sidekick=sim=>sim.cats.find(c=>c.team===1&&c.id!==sim.turn.catId&&c.name!=='Captain Kipper');

    const win=shown(1,sim=>{sidekick(sim).hp=0;});
    assert.equal(win.status,'1 Gegner übrig');
    assert.equal(win.share,.5);

    assert.equal(shown(3,sim=>{sim.turn.round=4;}).status,'2 Gegner übrig · Runde 4 von 10');
    host.match.sim.turn.round=11;
    assert.equal(host.frame({...view,steps:0}).chapter.status,'2 Gegner übrig · Runde 10 von 10');

    const boss=shown(16,sim=>{
      sidekick(sim).hp=0;
      sim.cats.find(c=>c.name==='Captain Kipper').hp=12.3;
      sim.turn.round=2;
    });
    assert.equal(boss.status,'Captain Kipper: 13 LP · Runde 2 von 15');

    const shots=shown(26,arena({damage:40.6,turns:2}));
    assert.equal(shots.status,'40 von 65 Schaden · Züge 2 von 3');
    assert.equal(shots.share,40.6/65);

    const race=shown(27,arena({stage:2}));
    assert.equal(race.status,'Etappe 3 von 4');
    assert.equal(race.share,.5);

    const crown=shown(30,arena({points:[1,2]}));
    assert.equal(crown.status,'1 von 3 Zügen gehalten');
    assert.equal(crown.share,1/3);
    const single=CT.MISSIONS.findIndex(m=>m.goal==='crown'&&m.limit===1)+1;
    assert.equal(shown(single,()=>{}).status,'0 von 1 Zug gehalten');
  });

  await t.test('a defeated boss is reported by name until the match is over',()=>{
    const missions=CT.MISSIONS.map((m,i)=>({story:i+1,goal:m.goal,boss:m.boss})).filter(m=>m.goal==='boss');
    assert.equal(missions.length,5);
    for(const {story,boss} of missions) {
      start({story});
      const foes=host.match.sim.cats.filter(c=>c.team===1&&c.alive);
      assert.deepEqual(foes.map(c=>c.name),[boss],`Mission ${story}: rivals`);
      foes[0].hp=0;
      assert.equal(host.frame({...view,steps:0}).chapter.status,`${boss} besiegt`,`Mission ${story}: status`);
    }

    start({story:16});
    const {sim}=host.match;
    sim.cats.find(c=>c.name==='Captain Kipper').hp=0;
    for(let n=0;n<900&&sim.turn.phase!=='over';n++)
      assert.equal(run(1).chapter.status,'Captain Kipper besiegt');
    assert.equal(sim.turn.phase,'over',`boss mission still in phase ${sim.turn.phase} at ${sim.time} s`);
    assert.equal(sim.turn.winner,0);
    const won=host.frame({...view,steps:0}).chapter;
    assert.equal(won.story,16);
    assert.equal(won.status,'Captain Kipper besiegt');
  });

  await t.test('an idle race is lost and its rematch starts clean',()=>{
    const first=opening(start({story:27})),{match}=host,{limit}=CT.MISSIONS[26];
    for(let n=0;n<(2*limit+30)*60&&match.sim.turn.phase!=='over';n++)match.step();
    assert.equal(match.sim.turn.phase,'over',`race still in phase ${match.sim.turn.phase} at ${match.sim.time} s`);
    const lost=run(1);
    assert.equal(lost.turn.phase,'over','lost race went on');
    assert.equal(lost.chapter.story,27);
    assert.ok(lost.chapter.share<1,'idle race counted as finished');
    const again=start({story:27});
    assert.ok(host.match!==match,'rematch kept the lost match');
    assert.deepEqual(opening(again),first);
    assert.ok(run(4).time>again.time,'rematch clock');
  });

  await t.test('a boss rematch restores health and round',()=>{
    const first=opening(start({story:32})),{sim}=host.match;
    for(const cat of sim.cats)cat.hp=1;
    sim.turn.round=9;
    assert.equal(host.frame({...view,steps:0}).chapter.status,'Lady Velvet: 1 LP');
    assert.deepEqual(opening(start({story:32})),first);
  });

  await t.test('a free match after a mission keeps nothing of the campaign',()=>{
    const init={level:'backyard',seed:1101};
    start({story:32});
    const match=start(init),{cfg}=host.match.sim;
    assert.equal(host.mission,-1);
    assert.equal(match.chapter,undefined);
    assert.ok(!Number.isInteger(cfg.mission)||cfg.mission<0,'mission rules leaked');
    for(const [key,value] of Object.entries({hp:100,turnTime:45,suddenDeath:12,scheme:'standard'}))
      assert.equal(cfg[key],value,key);
    for(const team of match.teams)assert.ok(!['Verandapfoten',...rivals].includes(team.name),team.name);
    assert.deepEqual(opening(match),opening(fresh(init)));
    assert.equal(run(4).chapter,undefined);
  });

  assert.equal(JSON.stringify(CT.MISSIONS),original,'campaign data changed by a rematch');
} finally {fs.rmSync(cache,{recursive:true,force:true});}});

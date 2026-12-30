'use strict';
// Start sites are dealt at random. Teams then trade them, so that no team begins high above the others,
// far from every foe or out at the rim while another one sits in the crossfire.
const assert=require('node:assert/strict');
const test=require('node:test');
const {Match}=require('../runtime/Match.cjs');
const {CT}=globalThis;

const HOUSE={players:4,catsPerTeam:4,bots:4,botLevel:2,scheme:'standard'};
const proto=CT.Sim.prototype,fair=proto._fairStart;
function start(cfg,trade=true) {
  proto._fairStart=trade?fair:sites=>sites;
  try { return new Match({...HOUSE,...cfg}).sim; }
  finally { proto._fairStart=fair; }
}
const mean=list=>list.reduce((a,b)=>a+b,0)/list.length;
const spread=list=>Math.max(...list)-Math.min(...list);
function edges(sim) {
  const {width,depth}=sim.level;
  const perTeam=value=>sim.teams.map((_,t)=>mean(sim.cats.filter(c=>c.team===t).map(value)));
  return {
    height:spread(perTeam(c=>c.y)),
    foe:spread(perTeam(c=>Math.min(...sim.cats.filter(o=>o.team!==c.team).map(o=>Math.hypot(o.x-c.x,o.y-c.y,o.z-c.z))))),
    middle:spread(perTeam(c=>Math.hypot(c.x-width/2,c.z-depth/2)))
  };
}
const sites=sim=>sim.cats.map(c=>[c.x,c.y,c.z].join()).sort();

test('teams start about equally high, equally close to a foe and equally far out',()=>{
  const seen={before:[],after:[]};
  for(const level of ['backyard','winter','rooftops','pirates','schloss','casa','hdorf','b54','tankstelle'])for(let seed=1;seed<=5;seed++){
    const before=start({level,seed},false),after=start({level,seed});
    assert.deepEqual(sites(after),sites(before),`${level} ${seed}: the dealt sites stay the same`);
    assert.equal(after.turn.firstTeam,before.turn.firstTeam,`${level} ${seed}: so does the first team`);
    assert.deepEqual(after.turn.wind,before.turn.wind,`${level} ${seed}: and the wind`);
    seen.before.push(edges(before));seen.after.push(edges(after));
  }
  for(const key of ['height','foe','middle']){
    const was=mean(seen.before.map(e=>e[key])),now=mean(seen.after.map(e=>e[key]));
    assert.ok(now<was*.45,`${key}: ${was.toFixed(1)} -> ${now.toFixed(1)}`);
  }
});

test('the same seed always deals the same start',()=>{
  const cats=sim=>sim.cats.map(c=>[c.team,c.x,c.y,c.z]);
  assert.deepEqual(cats(start({level:'graz',seed:77})),cats(start({level:'graz',seed:77})));
});

test('two and three teams trade as well, duels and other modes keep their sites',()=>{
  for(const players of [2,3]){
    const was=[],now=[];
    for(let seed=1;seed<=8;seed++){
      was.push(edges(start({level:'winter',seed,players,bots:players},false)).height);
      now.push(edges(start({level:'winter',seed,players,bots:players})).height);
    }
    assert.ok(mean(now)<mean(was)*.6,`${players} teams: ${mean(was).toFixed(1)} -> ${mean(now).toFixed(1)}`);
  }
  const same=cfg=>assert.deepEqual(start(cfg).cats.map(c=>[c.x,c.z]),start(cfg,false).cats.map(c=>[c.x,c.z]));
  same({level:'winter',seed:3,players:2,bots:2,catsPerTeam:1});
  same({level:'winter',seed:3,mode:'crown'});
  same({level:'winter',seed:3,mission:0});
});

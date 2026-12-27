'use strict';
/* Run with: node --test Tools/CampaignCheckNight.test.cjs
 * Counter-check of the campaign: progress, a lost mission, its restart and the way to a free 4x4 match.
 * Real Host, Match, Scene and rules with fixed seeds. The missions are races, so no CPU turn with its
 * random aim is involved. Only the captions have a stand-in, the voices are off.
 * The clean free match is recorded before any mission has run in this process. Unlike a comparison with
 * a second Host afterwards, that also finds leftovers in the shared tables of runtime/core.
 * The second test reproduces a defect of missionState in runtime/Host.cjs and stays red until it is fixed. */
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const load=Module._load;
Module._load=function(request,...rest) {
  return request==='./VoiceText.json'?{}:load.call(this,request,...rest);
};
const {Host}=require('../runtime/Host.cjs');
Module._load=load;
const {CT}=globalThis;

// The defaults of ClawGameMode.h plus a fixed seed. A mission is sent with the same settings and its
// number. The optional house rule of the pub only ever goes out with a free match.
const SETTINGS={level:'tavern',scheme:'standard',voice:'off',players:4,catsPerTeam:4,bots:0,botLevel:2,seed:476};
const FREE={...SETTINGS,tavernBill:true},RACE=20,MISSION={...SETTINGS,story:RACE};
const TURNS=8; // two rounds, supplies come down from the second one on

const plain=value=>JSON.parse(JSON.stringify(value));
function table(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-campaign-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  return new Host(dir);
}
const play=(h,steps,inputs=[],more={})=>h.frame({width:640,height:360,steps,inputs,...more});
const open=(h,init)=>play(h,0,[],{quality:'low',init});
const click=h=>play(h,1,[true,false].map(down=>({key:'LeftMouseButton',down})));
function aim(h) {
  const {turn}=h.match.sim;
  for(let n=0;turn.phase!=='aim';n++){assert.ok(n<100,`never aiming, phase ${turn.phase}`);play(h,8);}
}
// The whole match as plain data, together with what the screen makes of it.
function state({match,mission},{chapter,level,turnLimit,teams}) {
  const {cfg,terrain,crateRate,cratesPerRound,teams:crews}=match.sim;
  return {...match.snapshot(),...plain({cfg,crateRate,cratesPerRound:cratesPerRound??null,mission,level,turnLimit,
    chapter:chapter??null,names:teams.map(team=>team.name),stock:crews.map(crew=>[crew.ammo,crew.setAmmo])}),
    terrain:createHash('sha256').update(terrain.d).digest('hex')};
}
function same(now,want,label) {
  for(const key of Object.keys({...want,...now}))assert.deepEqual(now[key],want[key],`${label}: ${key}`);
}
// Puts the runner on the marked place. The next tick of the real rules decides what that means.
function reach(h) {
  const {arena,cats:[cat]}=h.match.sim,{x,y,z}=arena.goal;
  Object.assign(cat,{x,y,z,vx:0,vy:0,vz:0,state:'air',grounded:false});
  return play(h,1);
}
// The runner uses up the zoomies in its paws, takes one of two waypoints and then runs out of time.
// The result is left paused, as it is below the menu.
function lose(h) {
  const {match}=h,{sim}=match;
  aim(h);
  click(h);
  const {status,share}=reach(h).chapter;
  assert.deepEqual([status,share],['Etappe 2 von 3',1/3]);
  assert.deepEqual([sim.cats[0].zoom,sim.teams[0].ammo.zoomies],[true,0]);
  for(let n=0;sim.turn.phase!=='over';n++) {
    assert.ok(n<6000,`the race never ends, phase ${sim.turn.phase}`);
    match.step();
  }
  const {turn,paused,chapter}=play(h,0,[{pause:true}]);
  assert.deepEqual([turn.winner,paused,chapter.story,chapter.share],[1,true,RACE,1/3]);
}
// Four crews sit out two rounds. One state at the start and one after each turn.
function freeMatch(h) {
  const trace=[state(h,open(h,FREE))],{turn}=h.match.sim,seat=()=>`${turn.round}/${turn.team}`;
  while(trace.length<=TURNS) {
    const now=seat();
    let frame;
    for(let n=0;seat()===now;n++) {
      assert.ok(n<600,`turn ${now} never ends, phase ${turn.phase}`);
      if(turn.phase==='aim'){play(h,1,[{weapon:'skip'}]);click(h);}
      frame=play(h,8);
    }
    trace.push(state(h,frame));
  }
  return trace;
}

test('a lost mission leaves nothing behind, neither for its restart nor for a free 4x4 match',t=>{
  const clean=freeMatch(table(t)),h=table(t);
  const opening=state(h,open(h,MISSION));
  assert.deepEqual([opening.chapter.story,opening.chapter.status,opening.chapter.share],[RACE,'Etappe 1 von 3',0]);

  lose(h);
  same(state(h,open(h,MISSION)),opening,'restart');

  lose(h);
  const after=freeMatch(h),[first]=after;
  assert.deepEqual([first.mission,first.chapter,'mission' in first.cfg],[-1,null,false]);
  assert.deepEqual([first.level,first.turnLimit,first.paused,first.bill],['tavern',45,false,null]);
  assert.deepEqual(first.names,['Rot','Blau','Grün','Gelb']);
  assert.deepEqual(first.teams.map(team=>team.catIds.length),[4,4,4,4]);
  assert.ok(first.cats.every(cat=>cat.alive&&cat.hp===100),'a cat starts with the wounds of the mission');
  assert.ok(after.some(({objs})=>objs.some(o=>o.kind==='crate')),'no supplies, the rules of a mission still apply');
  for(const [i,now] of after.entries())same(now,clean[i],`free match after ${i} turns`);
});

// Every other goal with a progress bar reaches 1 with the victory. DrawMission in ClawStory.cpp shows
// this share next to "Mission geschafft!".
test('a won race fills its progress bar',t=>{
  const h=table(t),shares={};
  for(const story of [4,RACE]) {
    const legs=(CT.MISSIONS[story-1].route?.length||0)+1;
    open(h,{...SETTINGS,story});
    aim(h);
    let frame;
    for(let leg=0;leg<legs;leg++)frame=reach(h);
    assert.deepEqual([frame.turn.phase,frame.turn.winner],['over',0],`Mission ${story} is not won`);
    shares[story]=frame.chapter.share;
  }
  assert.deepEqual(shares,{4:1,[RACE]:1},'share of the way at the victory, by mission');
});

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
  assert.deepEqual([status.split(' · Ziel ')[0],share],['Etappe 2 von 3',1/3]);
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

// In a race nobody is up against the player but the clock. The rival slot has no cats, so DrawWinner in
// ClawHUD.cpp shows this reason instead of its name, its cats and its health.
test('a lost race names the reason, every other ending keeps the winner',t=>{
  const h=table(t);
  for(const [story,end,want] of [
    [4,s=>{s.turn.timer=0;},'Zeit abgelaufen!'],
    [RACE,s=>{s.turn.timer=0;},'Zeit abgelaufen!'],
    [4,s=>{s.activeCat().hp=0;},'Landung verpatzt!'],
    // Off the edge of the map, so she goes down in the sea on her own.
    [RACE,s=>{Object.assign(s.activeCat(),{x:s.terrain.W-12,z:12,y:s.turn.waterLevel+30,state:'air',grounded:false});},'Ins Wasser gefallen!']]) {
    open(h,{...SETTINGS,story});
    aim(h);
    assert.equal('lost' in play(h,1).chapter,false,`Mission ${story} is still running`);
    end(h.match.sim);
    let frame;
    for(let n=0;(frame=play(h,8)).turn.phase!=='over';n++)assert.ok(n<200,`Mission ${story} never ends`);
    assert.equal(frame.turn.winner,1);
    assert.deepEqual([frame.teams[1].alive,frame.cats.filter(cat=>cat.team===1&&cat.alive).length],[false,0],'only a clock');
    assert.equal(frame.chapter.lost,want);
  }
  open(h,{...SETTINGS,story:4});
  aim(h);
  assert.deepEqual([(h.last=reach(h)).turn.winner,'lost' in h.last.chapter],[0,false],'a won race');
  // A crown mission has a rival with cats of its own, which may well win.
  const crown=CT.MISSIONS.findIndex(m=>m.goal==='crown')+1;
  open(h,{...SETTINGS,story:crown});
  aim(h);
  Object.assign(h.match.sim.turn,{phase:'over',winner:1});
  assert.equal('lost' in play(h,1).chapter,false,'a lost crown mission');
  const hud=fs.readFileSync(path.join(__dirname,'../Source/ClawtilleryUE/ClawHUD.cpp'),'utf8');
  const winner=hud.slice(hud.indexOf('void AClawHUD::DrawWinner()'),hud.indexOf('void AClawHUD::DrawSetup()'));
  assert.match(winner,/if \(bClock\) \{ Label\(MissionLost,/);
  assert.match(winner,/if \(bClock\) \{ Stats\.Add\([^\n]*MissionStatus/,'the way takes the place of cats and health');
});

// The rivals win these with cats of their own. DrawWinner keeps their name and adds this reason to the note.
test('a lost mission says why the rivals win, unless the last cat of the player fell',t=>{
  const h=table(t),first=goal=>CT.MISSIONS.findIndex(m=>m.goal===goal&&(goal!=='win'||m.limit))+1;
  const end=(story,change,winner=1)=>{
    open(h,{...SETTINGS,story});
    aim(h);
    assert.equal('why' in play(h,1).chapter,false,'still running');
    change(h.match.sim);
    Object.assign(h.match.sim.turn,{phase:'over',winner});
    return play(h,1).chapter;
  };
  const crown=first('crown'),shots=first('precision'),rounds=first('win'),{limit}=CT.MISSIONS[crown-1];
  assert.equal(end(crown,s=>{s.arena.points=[0,limit];}).why,'Der Gegner hat sich die Mitte geholt.');
  assert.equal(end(shots,s=>{s.arena.damage=12.6;}).why,`Nur 12 von ${CT.MISSIONS[shots-1].limit} Schaden geschafft.`);
  assert.equal(end(rounds,()=>{}).why,'Die letzte Runde ist vorbei.');
  assert.equal('why' in end(rounds,s=>{for(const c of s.cats)if(c.team===0)Object.assign(c,{hp:0,alive:false});}),false,'nobody left');
  assert.equal('why' in end(4,()=>{}),false,'a race has its own headline');
  assert.equal('why' in end(crown,()=>{},0),false,'a won mission');
  const read=file=>fs.readFileSync(path.join(__dirname,'../Source/ClawtilleryUE',file),'utf8');
  assert.match(read('ClawStory.cpp'),/MissionWhy\.Reset\(\);[\s\S]*TEXT\("why"\), MissionWhy/);
  assert.match(read('ClawHUD.cpp'),/Winner != 0 && !MissionWhy\.IsEmpty\(\)\) \{ Message = MissionWhy/);
});
test('the sky of a mission follows its hour, a free match keeps the sky of the map',t=>{
 const h=table(t),stage=fs.readFileSync(path.join(__dirname,'../Source/ClawtilleryUE/ClawStage.cpp'),'utf8');
 const rows=[...stage.slice(stage.indexOf('FMood Hours[]')).split('};')[0].matchAll(/\{TEXT\("(\w+)"\),TEXT\("(\w+)"\)/g)];
 const pictures=new Map(rows.map(([,hour,picture])=>[hour,picture]));
 for(const [i,mission] of CT.MISSIONS.entries()) {
   assert.equal(open(h,{...SETTINGS,story:i+1}).hour,mission.sky,`mission ${i+1}`);
   assert.ok(pictures.has(mission.sky),`ClawStage.cpp has no picture for ${mission.sky}`);
 }
 const shipped=fs.readFileSync(path.join(__dirname,'Package-Windows.ps1'),'utf8');
 for(const picture of pictures.values())assert.ok(shipped.includes(`'T_${picture}'`),`${picture} is not part of the package`);
 assert.ok(!('hour' in open(h,FREE)),'a free match has no hour of its own');
});

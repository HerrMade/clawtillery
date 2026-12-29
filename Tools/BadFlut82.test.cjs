'use strict';
/* Run with: node --test Tools/BadFlut82.test.cjs
 * Without a choice the last tide is scored in the bath and a draw everywhere else. Whatever the player
 * chose counts on every map. The random map, the rematch of a room and the C++ menu have to agree. */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const {Room}=require('../runtime/Room.cjs');
const {CT}=globalThis;
const maps=CT.Levels.list.map(l=>l.id);
const expected=level=>level==='bath'?'points':'draw';

function table(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-badflut-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(dir);
  return init=>{host.init({voice:'off',players:2,catsPerTeam:1,seed:476,...init});return host.match.sim;};
}
async function until(done){
  const end=Date.now()+10000;
  while(!done()){if(Date.now()>end)assert.fail('Timeout waiting for the room');await new Promise(r=>setTimeout(r,10));}
}
async function pair(t,init){
  const make=(net,data)=>{const r=new Room(net,data,{loopback:true});t.after(()=>r.close());return r;};
  const host=make({role:'host',keep:true},{players:2,catsPerTeam:1,scheme:'standard',seed:476,...init});
  await until(()=>host.state==='lobby');
  const guest=make({role:'join',code:host.status().code},{teams:[{name:'Gast'}]});
  await until(()=>guest.state==='lobby'&&host.status().ready);
  return {host,guest};
}
const told=r=>{const {tidePoints,tideAuto}=r.status();return tidePoints?'points':tideAuto?'auto':'draw';};

test('a free match follows its map until the player chooses a rule',t=>{
  const play=table(t);
  for(const level of maps)assert.equal(CT.tideRule(null,level),expected(level),level);
  // The way through the host is the same for all maps but the bath.
  for(const level of ['bath','tavern'])assert.equal(play({level}).cfg.tideRule,expected(level),level);
  for(const level of ['bath','tavern'])for(const tideRule of ['points','draw'])
    assert.equal(play({level,tideRule}).cfg.tideRule,tideRule,`${level} ${tideRule}`);
});

test('the random map brings its own rule along',t=>{
  const play=table(t),bath=maps.indexOf('bath');
  for(const seed of [bath,bath+1]){
    const sim=play({level:'random',seed});
    assert.equal(sim.level.id,maps[seed]);
    assert.equal(sim.cfg.tideRule,expected(maps[seed]));
  }
});

test('missions in the bath keep their rule',t=>{
  const play=table(t),stories=CT.MISSIONS.flatMap((m,i)=>m.level==='bath'?[i+1]:[]);
  assert.ok(stories.length>0);
  for(const story of stories)assert.equal(play({story}).cfg.tideRule,'draw',`Mission ${story}`);
});

test('a room tells its guest that the map decides, also for a rematch on another map',async t=>{
  const {host,guest}=await pair(t,{level:'bath'});
  assert.deepEqual([told(host),told(guest)],['auto','auto']);
  assert(host.start());
  await until(()=>guest.config);
  for(const r of [host,guest])assert.deepEqual([r.config.tideRule,told(r)],['points','points']);
  for(const level of ['tavern','bath']){
    host.finishMatch(0);
    assert(host.rematch());
    await until(()=>guest.state==='lobby'&&guest.status().agree);
    assert.deepEqual([told(host),told(guest)],['auto','auto']);
    assert(host.choose(level));
    assert(guest.agree());
    await until(()=>host.status().ready);
    assert(host.start());
    await until(()=>guest.config);
    assert.deepEqual(guest.config,host.config);
    assert.equal(guest.config.tideRule,expected(level));
  }
});

test('a draw chosen by the host reaches the guest and its simulation in the bath',async t=>{
  const {host,guest}=await pair(t,{level:'bath',tideRule:'draw'});
  assert.deepEqual([told(host),told(guest)],['draw','draw']);
  assert(host.start());
  await until(()=>guest.config);
  const play=table(t);
  for(const r of [host,guest])assert.equal(play(r.config).cfg.tideRule,'draw');
});

test('the menu names the same maps as the simulation',()=>{
  const hud=fs.readFileSync(path.join(__dirname,'../Source/ClawtilleryUE/ClawHUD.cpp'),'utf8');
  const at=hud.indexOf('bool FClawSetup::ScoresTide() const'),body=hud.slice(at,hud.indexOf('\n}',at));
  assert.ok(at>0);
  assert.deepEqual([...body.matchAll(/TEXT\("(\w+)"\)/g)].map(m=>m[1]),maps.filter(l=>CT.tideRule(null,l)==='points'));
});

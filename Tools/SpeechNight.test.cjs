'use strict';
/* Who speaks across a change of turn, a death and a victory, and which roles four teams get.
 * Real Host, Cast, VoiceRoles and rules. Only the recordings are stand-ins: each one carries its
 * own bank and key, so a wrong or missing voice shows up by name. No recording is needed. */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const {banks}=require('../runtime/VoiceBanks.json');

const SAFE=new Set(banks.filter(b=>b.safe).map(b=>b.id));
const KEYS=[0,1,2,3].flatMap(n=>[...Array.from({length:33},(_,i)=>`v${n}_${i}`),
  ...[...'fphrscdgtjqwab'].map(part=>`bar${n}${part}`)]);
const HEAD=44,WORDS=12; // bytes in front of the name, seconds of the last words. All other lines take 1 s.

function clip(bank,key) {
  const head=Buffer.alloc(HEAD),seconds=/^bar\d[ab]$/.test(key)?WORDS:1;
  head.write('OggS',0,'latin1');
  head.writeBigUInt64LE(BigInt(24000*seconds),6);
  head[39]=1;
  head.writeUInt32LE(24000,40);
  return Buffer.concat([head,Buffer.from(`${bank} ${key}`)]).toString('base64');
}
const nameOf=data=>Buffer.from(data,'base64').subarray(HEAD).toString();

const read=fs.readFileSync;
fs.readFileSync=function(file,...rest) {
  const [,bank]=/^voices-([a-z]+)-combat\.js$/.exec(typeof file==='string'?path.basename(file):'')||[];
  if(!bank)return read.call(this,file,...rest);
  return 'x='+JSON.stringify(Object.fromEntries(KEYS.map(key=>[key,clip(bank,key)])));
};
const load=Module._load;
Module._load=function(request,...rest) {
  return request==='./VoiceText.json'?{}:load.call(this,request,...rest);
};
const {Host}=require('../runtime/Host.cjs'),{Cast}=require('../runtime/Cast.cjs'),{Match}=require('../runtime/Match.cjs');
Module._load=load;

const VIEW={width:640,height:360,inputs:[]};
function start(t,config) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-night-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(dir);
  host.frame({...VIEW,steps:0,quality:'low',
    init:{voice:'at',level:'backyard',seed:476,players:4,crateRate:0,...config}});
  return host;
}

test('four teams: a mixed cast gives every crew different roles, within language and family',()=>{
  const {sim}=new Match({level:'backyard',seed:476,players:4,catsPerTeam:4});
  // Listener, only this language, different roles in each crew, different roles at the table.
  for(const [voice,onlyMyLanguage,crew,table] of [['at',false,4,16],['at',true,4,8],['defamily',false,3,3],['defamily',true,1,1]])
    for(const seed of [0,476]) {
      const cast=new Cast(voice,{mixVoices:true,onlyMyLanguage},'backyard',seed,sim.cats,-1);
      const crews=sim.teams.map(({catIds})=>catIds.map(id=>cast.take(sim.catById(id),1,'turn').id));
      const all=crews.flat(),what=`${voice}, only this language ${onlyMyLanguage}, seed ${seed}: ${crews.join(' | ')}`;
      assert.deepEqual(crews.map(ids=>new Set(ids).size),Array(4).fill(crew),what);
      assert.equal(new Set(all).size,table,what);
      if(SAFE.has(voice))assert.ok(all.every(id=>SAFE.has(id)),what);
      if(onlyMyLanguage)assert.ok(all.every(id=>id.startsWith('de')),what);
    }
});

test('four teams: chosen roles and their family stand-ins for four different listeners',()=>{
  // British Roast, Märchenonkel, international and no role of its own, in seat order.
  const teams=[10,9,1,0].map(dub=>({looks:[{dub}]}));
  const {sim}=new Match({level:'backyard',seed:476,players:4,catsPerTeam:4,teams});
  for(const [voice,onlyMyLanguage,want] of [
    ['at',false,['enroast','defairy','deoffice','at']],
    ['at',true,['at','defairy','deoffice','at']],
    ['defamily',false,['entoon','defairy','estoon','defamily']],
    ['esfamily',true,['esfamily','esfamily','estoon','esfamily']]
  ]) {
    const cast=new Cast(voice,{onlyMyLanguage},'backyard',476,sim.cats,-1);
    assert.deepEqual(sim.teams.map(({catIds})=>cast.take(sim.catById(catIds[0]),1,'dmg').id),want,
      `${voice}, only this language ${onlyMyLanguage}`);
  }
});

// Needs the change to Host.dialogue. Without it the chatter of the next cat swallows the drowning.
test('a tide between two turns: the drowning cat is heard and the next cat does not chatter over it',t=>{
  const host=start(t,{catsPerTeam:4,suddenDeath:1}),{sim}=host.match,{turn}=sim;
  for(let i=0;i<3;i++)sim._nextTurn(); // the last seat of round 1 is up
  const victim=sim.activeCat();
  victim.y=turn.waterLevel+4; // dry now, under water once the tide has risen by 12
  Object.assign(turn,{phase:'settle',phaseT:21});
  sim.takeEvents();
  const lines=[];
  for(let i=0;i<90;i++) {
    const {voice,voiceCat}=host.frame({...VIEW,steps:1});
    if(i===0)assert.deepEqual(host.events.filter(e=>e.e==='drown'||e.e==='turn').map(e=>[e.e,e.catId]),
      [['drown',victim.id],['turn',turn.catId]],'both have to fall into the same tick');
    if(voice)lines.push(`${nameOf(voice)}, cat ${voiceCat}`);
  }
  assert.deepEqual(lines,[`at bar${victim.id&3}w, cat ${victim.id}`]);
});

test('last words run on into the victory and the winner waits for their end',t=>{
  const host=start(t,{catsPerTeam:1}),{sim}=host.match,winner=sim.activeCat();
  const [victim,...gone]=sim.cats.filter(c=>c!==winner);
  for(const c of gone)Object.assign(c,{alive:false,hp:0,state:'dead'});
  victim.hp=0;
  Object.assign(sim.turn,{phase:'settle',phaseT:0});
  sim.takeEvents();
  const lines=[];
  let over=Infinity;
  for(let i=0;i<200&&lines.length<2;i++) {
    const {voice,voiceCat}=host.frame({...VIEW,steps:8});
    if(host.events.some(e=>e.e==='over'))over=host.tick;
    if(voice)lines.push({line:nameOf(voice),cat:voiceCat,at:host.tick});
  }
  assert.equal(lines.length,2,JSON.stringify(lines));
  const [bye,win]=lines,end=bye.at+60*WORDS;
  assert.match(bye.line,new RegExp(`^at bar${victim.id&3}[ab]$`));
  assert.equal(bye.cat,victim.id);
  assert.ok(over+28<end,`decided at ${over}, but the last words end at ${end}`);
  assert.deepEqual([win.line,win.cat],[`at v${winner.id&3}_32`,winner.id]);
  assert.ok(win.at>=end+10&&win.at<end+18,`the winner starts at ${win.at}, the last words end at ${end}`);
});

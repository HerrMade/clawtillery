'use strict';
/* Who speaks, in which order and with which mouth: a burst of hits, last words, a death, the victory and
 * the way through the menu, for a family, a one-language, an adult and a muted listener.
 * Real Host, Cast, rules and rigs. Only the recordings are stand-ins of one second. Each one carries its own
 * bank and key, so a wrong voice shows up by name. No recording, caption file or profile is read.
 * The tests marked [finding] state the order promised in Plan.md, section 1. They fail until Host.cjs keeps it. */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const {banks}=require('../runtime/VoiceBanks.json');

const KEYS=['vflight',...[0,1,2,3].flatMap(n=>[...Array.from({length:33},(_,i)=>`v${n}_${i}`),
  ...[...'fphrscdgtjqwab'].map(part=>`bar${n}${part}`)])];
const HEAD=44,LENGTH=60; // bytes in front of the name, ticks of every line
const OPEN={open:.8,wide:.3,round:.2,press:0,loud:.6,accent:.4};
const SHUT={open:0,wide:0,round:0,press:1,loud:0,accent:0};

function clip(name) {
  const head=Buffer.alloc(HEAD);
  head.write('OggS',0,'latin1');
  head.writeBigUInt64LE(24000n,6);
  head[39]=1;
  head.writeUInt32LE(24000,40);
  return Buffer.concat([head,Buffer.from(name)]).toString('base64');
}
const nameOf=data=>Buffer.from(data,'base64').subarray(HEAD).toString();

const read=fs.readFileSync;
fs.readFileSync=function(file,...rest) {
  const [,bank]=/^voices-([a-z]+)-combat\.js$/.exec(typeof file==='string'?path.basename(file):'')||[];
  if(!bank)return read.call(this,file,...rest);
  return 'x='+JSON.stringify(Object.fromEntries(KEYS.map(key=>[key,clip(`${bank} ${key}`)])));
};
const captions=Object.fromEntries(banks.map(({id})=>[id,Object.fromEntries(KEYS.map(key=>[key,[`${id} ${key}`,'']]))]));
const load=Module._load;
Module._load=function(request,...rest) {
  return request==='./VoiceText.json'?captions:load.call(this,request,...rest);
};
const {Host}=require('../runtime/Host.cjs');
Module._load=load;

// British Roast and Wiener Bestattung against Barrio madrileño and Berliner Schnauze, waiting for the first shot.
// frame() also plays the part of Unreal: it reports the face of a line for as long as the line is heard.
function open(t,voice,onlyMyLanguage=false) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-check-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(dir),view={width:640,height:360},lines=[];
  host.frame({...view,steps:0,quality:'low',init:{voice,onlyMyLanguage,mixVoices:true,level:'backyard',seed:476,
    players:2,catsPerTeam:2,startSeat:0,crateRate:0,
    teams:[[10,2],[18,5]].map((dubs,i)=>({looks:dubs.map((dub,j)=>({dub,voice:2*i+j}))}))}});
  const {sim}=host.match,rigs=host.scene.view.cats;
  let now=null;
  function frame(steps=1,input) {
    // The game silences a line together with its pause.
    if(input?.pause||now&&host.tick-now.at>=LENGTH)now=null;
    const face=now&&(host.tick-now.at<LENGTH/2?OPEN:SHUT);
    const out=host.frame({...view,steps,inputs:input?[input]:[],...(now?{speech:{cat:now.cat,...face}}:{})});
    if(out.voice) {
      const name=nameOf(out.voice),[bank,key]=name.split(' ');
      assert.equal(now,null,`${name} talks over another line`);
      assert.equal(out.voiceText,name,'the subtitle belongs to another recording');
      now={cat:out.voiceCat,at:host.tick};
      lines.push([bank,key.replace(/^(?:bar|v)\d/,'').replace(/^[ab]$/,'bye').replace(/^_(?:2|3|9|1[01]|2[45])$/,'damage'),out.voiceCat]);
    } else if(now&&[25,55].includes(host.tick-now.at)) {
      const moving=[...rigs].filter(([,rig])=>rig.voice?.on>0).map(([id])=>id),{jawOpen}=rigs.get(now.cat);
      assert.deepEqual(moving,[now.cat],`${lines.at(-1)}: the wrong mouth moves`);
      assert.ok(Math.abs(jawOpen-face.open)<1e-6,`${lines.at(-1)}: jaw at ${jawOpen}, measured ${face.open}`);
    }
  }
  const play=ticks=>{for(let i=0;i<ticks;i++)frame();};
  // The greeting of the first cat is over by tick 100.
  const ready=()=>host.tick>=100&&sim.turn.phase==='aim'&&sim.cats.every(c=>c.grounded);
  for(let i=0;i<900&&!ready();i++)frame();
  assert.ok(ready(),'the match does not open');
  lines.length=0;
  const active=sim.activeCat();
  return {host,sim,lines,frame,play,active,mate:sim.cats.find(c=>c.team===active.team&&c!==active),
    foes:sim.cats.filter(c=>c.team!==active.team)};
}

test('burst, last words, menu and victory: one voice at a time, the allowed cast and the same match for everybody',t=>{
  const ends=new Set();
  for(const [voice,onlyMyLanguage,cast] of [
    ['defamily',false,{10:'entoon',2:'defairy',18:'estoon',5:'defairy'}],
    ['esfamily',true,{10:'esfamily',2:'esfamily',18:'estoon',5:'esfamily'}],
    ['at',true,{10:'at',2:'deundertaker',18:'at',5:'deberlin'}],
    ['off',false,null]
  ]) {
    const {sim,lines,frame,play,active,mate,foes:[weak,hard]}=open(t,voice,onlyMyLanguage);
    const hit=(cat,amount)=>sim.damage(cat,amount,active.id);
    // Three hits within five ticks. Only the hardest one gets an answer.
    hit(weak,16);play(2);hit(hard,34);play(2);hit(weak,16);play(120);
    for(const c of [mate,weak])Object.assign(c,{alive:false,hp:0,state:'dead'});
    // This is the end of a match. Both teams have already taken a turn.
    sim.teams.forEach(team=>{team.played=true});
    hit(hard,hard.hp);
    for(let i=0;i<2000&&sim.turn.phase!=='over';i++)frame();
    assert.equal(sim.turn.winner,active.team,'no victory');
    // Into the menu before the winner has spoken, and back again.
    const said=lines.length;
    frame(0,{pause:true});
    for(let i=0;i<5;i++)frame(8);
    assert.equal(lines.length,said,'a line behind the menu');
    frame(1,{pause:false});play(130);
    const want=[[hard,'damage'],[active,'q'],[hard,'bye'],[active,'_32']];
    assert.deepEqual(lines,cast?want.map(([cat,part])=>[cast[cat.look.dub],part,cat.id]):[],
      `${voice}, only this language ${onlyMyLanguage}`);
    ends.add(JSON.stringify([sim.time,sim.turn.winner,sim.cats.map(({hp,alive,x,y,z})=>[hp,alive,x,y,z])]));
  }
  assert.equal(ends.size,1,'the choice of voices changes the match');
});

// 13 points against a friend start the exchange f, p, g of the rules without a separate cry of pain.
for(const menu of [false,true])test(menu?'[finding] nobody answers a line that the menu has swallowed':
  'a friendly hit: complaint, excuse and last word are heard in turn',t=>{
  const {sim,lines,frame,play,active,mate}=open(t,'at');
  sim.damage(mate,13,active.id);
  for(let i=0;i<20&&!lines.length;i++)frame();
  // Escape came while this answer was on its way. AClawController::Receive drops the line, nobody hears it.
  if(menu){frame(0,{pause:true});frame(1,{pause:false});}
  play(230);
  assert.deepEqual(lines.map(([,part,cat])=>[part,cat]),
    [['f',mate.id],...(menu?[]:[['p',active.id],['g',mate.id]])]);
});

for(const steps of [1,2])test(`[finding] last words go before a remark about a hard landing: ${steps} per frame`,t=>{
  const {host,sim,lines,frame,active:beaten,foes:[flyer]}=open(t,'at'),seen=[];
  sim.damage(beaten,beaten.hp,beaten.id);
  // The last inches of a high flight on level ground. The end of the turn waits for nothing else.
  sim.terrain.sphereNormal=()=>[0,1,0];
  Object.assign(flyer,{y:flyer.y+4,vx:0,vy:-400,vz:0,grounded:false,state:'air'});
  sim.turn.phaseT=1;
  for(let i=0;i<2;i+=steps) {
    frame(steps);
    for(const e of host.events)if(e.cue||e.e==='farewell')seen.push([e.cue||e.e,e.cue?e.voiceId:e.catId]);
  }
  assert.deepEqual(seen,[['vflight',flyer.id],['farewell',beaten.id]],'the rules no longer put one right after the other');
  assert.deepEqual(lines.map(([,part,cat])=>[part,cat]),[['bye',beaten.id]]);
});

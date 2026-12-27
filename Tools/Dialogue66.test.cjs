'use strict';
/* Who is heard and what the subtitle says, from the chosen cast to the answer for the client.
 * Isolated: real Host, Online, Cast and rules, but no recording, no caption file and no socket.
 * Every stand-in clip carries its own bank and key, so a wrong voice shows up by name. */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const {banks}=require('../runtime/VoiceBanks.json');

const SAFE=new Set(banks.filter(b=>b.safe).map(b=>b.id));
const COMBAT=[0,1,2,3].flatMap(n=>[...Array.from({length:33},(_,i)=>`v${n}_${i}`),
  ...[...'fphrscdgtjqwab'].map(part=>`bar${n}${part}`)]);
const FILM=[...Array.from({length:33},(_,i)=>[`m${i}a`,`m${i}b`]).flat(),'m15c'];
const HEAD=44; // bytes in front of the name, the smallest header Cast.cjs accepts

// One second, mono, 24 kHz as far as the header says.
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
  const [,bank,part]=/^voices-([a-z]+)-(combat|film[0-3])\.js$/.exec(typeof file==='string'?path.basename(file):'')||[];
  if(!bank)return read.call(this,file,...rest);
  return 'x='+JSON.stringify(Object.fromEntries((part==='combat'?COMBAT:FILM).map(key=>[key,clip(`${bank} ${key}`)])));
};
const captions=Object.fromEntries(banks.map(({id})=>
  [id,Object.fromEntries([...COMBAT,...FILM].map(key=>[key,[`${id} ${key}`,'']]))]));
const load=Module._load;
Module._load=function(request,...rest) {
  if(request==='./VoiceText.json')return captions;
  if(request==='./vendor/ws')return class {constructor(){throw Error('no network in this test');}};
  return load.call(this,request,...rest);
};
const {Host}=require('../runtime/Host.cjs'),{Cast}=require('../runtime/Cast.cjs'),{Online}=require('../runtime/Online.cjs');
Module._load=load;
const {CT}=globalThis;

test('the pier gag speaks through actual clips and stays out of roles, campaigns and family speech',()=>{
 const cats=[0,1].map(id=>({id,team:id,hp:80,alive:true}));
 const talk=(part,i=0)=>({e:'banter',part,catId:i,partnerId:1-i,series:0});
 for(const id of ['at','dedry']){
   const cast=new Cast(id,{},'harbor',476,cats,-1);
   const h=Object.assign(new Host(''),{cast,match:{paused:false,sim:{cats,turn:{phase:'aim',round:1}}},
     clips:cast.base,mission:-1,tick:100,hushUntil:0,lineEnd:-Infinity,lines:new Map(),lone:new Set(),
     spoken:new Map(),stride:1,voiceCat:null,heard:false,reply:null});
   for(const [part,i,line] of [['h',0,'Hier ist Ruhezone!'],['r',1,'Das war doch nur ein Test!'],['t',0,'Test bestanden. Alle wach.']]){
     assert.ok(h.dialogue([talk(part,i)],1));
     assert.equal(h.voiceText,line);
     assert.equal(h.voiceCat,i);
     h.tick=h.lineEnd+35;
   }
   assert.ok(h.dialogue([talk('h')],1));assert.notEqual(h.voiceText,'Hier ist Ruhezone!');
 }
 for(const [bank,opts,scene,partner] of [['defamily',{},-1],['at',{familyOnly:true},-1],['at',{tipsy:true},-1],['at',{},1],['at',{},-1,{id:1,look:{dub:3}}]]){
   const cast=new Cast(bank,opts,'tavern',476,cats,scene);
   assert.equal(cast.pier(cats[0],partner||cats[1],'h'),null);
 }
});

const VIEW={width:640,height:360,inputs:[]};
function folder(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-dialogue-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  return dir;
}
// The line in one answer. Sound and subtitle always have to come from the same recording.
function heard(frame) {
  if(!frame.voice)return null;
  const name=nameOf(frame.voice),[bank,key]=name.split(' ');
  assert.equal(frame.voiceText,name,'the subtitle belongs to another recording');
  return {bank,key,cat:frame.voiceCat};
}

test('campaign start: both opening lines are heard, also from the bodiless rival of a race',t=>{
  const host=new Host(folder(t)),races=CT.MISSIONS.flatMap((m,i)=>m.goal==='race'?[i]:[]);
  assert.ok(races.length>0,'the campaign has no race any more');
  for(const mission of [0,...races]) {
    const what=`mission ${mission+1}`,film=[];
    host.frame({...VIEW,steps:0,quality:'low',init:{voice:'defamily',story:mission+1}});
    const {cats}=host.match.sim;
    assert.equal(cats.some(c=>c.team===1&&c.alive),mission===0,`${what}: body of the rival`);
    for(let n=0;n<90&&film.length<2;n++) {
      const line=heard(host.frame({...VIEW,steps:8}));
      if(line?.key.startsWith('m'))film.push(line);
    }
    assert.deepEqual(film.map(({bank,key})=>`${bank} ${key}`),[`defamily m${mission}a`,`defamily m${mission}b`],what);
    assert.deepEqual(film.map(({cat})=>cats.find(c=>c.id===cat)?.team),[0,1],`${what}: speakers`);
  }
});

// One computer of a room. Only the transport is replaced, a batch still passes through JSON.
class Seat {
  constructor(t,seat,config,voice) {
    this.inbox=[];this.lines=[];this.publish=()=>{};
    const online=this.online=new Online(folder(t));
    online.init={voice};online.quality='low';
    online.room={config:JSON.parse(JSON.stringify(config)),seat,rounds:0,state:'play',ended:false,interrupted:false,
      delivering:false,controls:()=>[],inputStale:()=>false,control:()=>true,finishMatch() {},
      batches:()=>this.inbox.splice(0),publish:batch=>this.publish(batch),
      status:()=>({state:'play',host:seat===0,seat,players:config.players,names:[],code:'',message:'',ready:false})};
  }
  get sim() {return this.online.bridge.match.sim;}
  frame(steps=8) {
    const frame=this.online.frame({...VIEW,steps}),line=heard(frame);
    assert.equal(frame.net.state,'play',frame.net.message);
    if(line)this.lines.push(line);
    return frame;
  }
}

test('online: the winner speaks on every computer, for a late guest, a family and a muted one too',t=>{
  // Fixed roles in seat order: British Roast, Wiener Bestattung, Barrio madrileño, Berliner Schnauze.
  const config={level:'tavern',scheme:'standard',seed:476,players:4,catsPerTeam:1,sensitivities:[1,1,1,1],
    teams:[10,2,18,5].map((dub,voice)=>({looks:[{voice,dub}]}))};
  const table=['at','defamily','defamily','off'].map((voice,seat)=>new Seat(t,seat,config,voice));
  const [host,prompt,late,muted]=table,END=41;
  for(const seat of table) {
    seat.frame(0);
    // The same end at the same tick on every computer, the first one of the sixth batch.
    const {sim}=seat,{step}=sim;
    let ticks=0;
    sim.step=function(...args) {step.apply(this,args);if(++ticks===END)this._finish(0);};
  }
  host.publish=batch=>{for(const guest of table.slice(1))guest.inbox.push(JSON.parse(JSON.stringify(batch)));};
  for(let beat=0;beat<6;beat++) {
    host.frame();prompt.frame();
    if(beat<4) {late.frame();muted.frame();}
  }
  assert.deepEqual(table.map(seat=>seat.sim.turn.phase==='over'),[true,true,false,false]);

  // The late guest replays the rest at once. That is more than one regular frame.
  const {bridge}=late.online,draw=bridge.frame;
  let passed=0;
  bridge.frame=function(request,played) {passed=played.passed;return draw.call(this,request,played);};
  assert.equal(late.frame().voice,undefined,'a line in the middle of catching up');
  delete bridge.frame;
  muted.frame();
  assert.ok(passed>8,`only ${passed} ticks at once, the guest was not late`);
  assert.ok(table.every(seat=>seat.sim.turn.phase==='over'));

  for(let n=0;n<30;n++)for(const seat of table)seat.frame();
  const {id}=host.sim.cats.find(c=>c.team===0);
  const wins=table.map(seat=>seat.lines.filter(({key})=>key.endsWith('_32')).map(({bank,cat})=>`${bank} ${cat}`));
  assert.deepEqual(wins,[[`enroast ${id}`],[`entoon ${id}`],[`entoon ${id}`],[]]);
  assert.deepEqual(muted.lines,[]);
  for(const {bank,key} of [...prompt.lines,...late.lines])assert.ok(SAFE.has(bank),`family filter let ${bank} ${key} through`);
});

test('a reaction from a frame that catches up is still dropped and expects no reply',()=>{
  const cats=[0,1].map(id=>({id,team:id,alive:true,hp:50}));
  const host=Object.assign(Object.create(Host.prototype),{cast:new Cast('defamily',{},'tavern',476,cats,-1),
    match:{paused:false,sim:{cats,turn:{phase:'aim',round:1}}},mission:-1,tick:100,hushUntil:0,lineEnd:-Infinity,
    lines:new Map(),reply:null,ending:null});
  host.clips=host.cast.base;
  const banter=[{e:'banter',part:'h',catId:0,partnerId:1,series:0}];
  assert.equal(host.dialogue(banter,9),null);
  assert.equal(host.reply,null);
  assert.equal(nameOf(host.dialogue(banter,8)),'defamily bar0h');
  assert.equal(host.reply.cat,1);
});

test('reply window follows audible end, stale partner answers and pending duck cues expire',()=>{
 const setup=()=>{
   const cats=[0,1].map(id=>({id,team:id,alive:true,hp:80}));
   const h=Object.assign(new Host(''),{cast:new Cast('defamily',{},'tavern',476,cats,-1),
     match:{paused:false,sim:{cats,turn:{phase:'aim',round:1}}},mission:-1,tick:100,hushUntil:0,lineEnd:-Infinity,
     lines:new Map(),lone:new Set(),spoken:new Map(),stride:1,voiceCat:null,heard:false,reply:null,ending:null});
   h.clips=h.cast.base;
   return h;
 };
 const call={e:'banter',part:'h',catId:0,partnerId:1,series:0};
 const answer={...call,part:'r',catId:1,partnerId:0};
 for(const interrupt of ['none','turn','die','drown','over','farewell']){
   const h=setup();
   assert.ok(h.dialogue([call],1));
   for(let i=0;i<190;i++){
     const events=i===96?[answer]:[];
     h.speak(events,1,{cat:0});
     assert.equal(h.dialogue(events,1),null);
   }
   h.speak([],1,null);
   const events=interrupt==='none'?[]:[{e:interrupt,catId:0}];
   h.dialogue(events,1);
   h.tick+=12;
   const reply=h.dialogue([],1);
   if(interrupt==='none')assert.match(nameOf(reply),/^defamily bar[01]r$/);
   else assert.equal(reply,null,interrupt);
   assert.equal(h.dialogue([],1),null);
 }
 const h=setup();
 h.speak([{e:'dmg',catId:0,amount:32}],1,null);
 assert.equal(h.voiceSoon,false);
 h.speak([],4,null);assert.equal(h.voiceSoon,true);
 h.match.sim.cats[0].alive=false;h.speak([],1,null);
 assert.equal(h.voiceSoon,false);
});

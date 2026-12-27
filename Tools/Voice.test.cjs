'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const {Online}=require('../runtime/Online.cjs');

const BANKS=['at','defamily','enfamily','esfamily'];
const {Cast,slotSets:{turn,dmg,pickup,rivalry}}=require('../runtime/Cast.cjs');
const TEXT=require('../runtime/VoiceText.json');
const SLOTS={turn,dmg,pickup,rivalry};
const GAP=120,BEAT=12,REST=30,HUSH=45,LONG=60*3600;
const FRESH={dmg:84,rivalry:60,pickup:30,turn:60};

function bank(id){
  const text=fs.readFileSync(path.join(__dirname,'..','runtime','core',`voices-${id}-combat.js`),'utf8');
  return JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));
}
function start(t,init){
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-voice-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true}));
  const host=new Host(cache);
  const step=(steps,extra={})=>host.frame({width:1280,height:720,steps,inputs:[],...extra});
  step(0,{init:{level:'tavern',seed:476,...init},quality:'low'});
  return {host,step};
}
function ticksOf(clip){
  const ogg=Buffer.from(clip,'base64');
  return Math.ceil(Number(ogg.readBigUInt64LE(ogg.lastIndexOf('OggS')+6))*60/24000);
}
function hear(host,events){
  return host.speak(events,1)??host.speak([],BEAT);
}
// The first cry of each cat, one cat per voice. A second cast with the same seed draws the same lines.
function cries(cats){
  const cast=new Cast('at',{},'tavern',476,[],-1),original=bank('at');
  return cats.map(cat=>{
    const {data}=cast.take(cat,1,'dmg'),n=(cat.look?.voice??cat.id)&3;
    assert.ok(dmg.some(slot=>original[`v${n}_${slot}`]===data),`not a cry of voice ${n}`);
    return data;
  });
}
function stage(t){
  const {host}=start(t,{voice:'at'});
  const cats=[0,1,2,3].map(id=>({id,alive:true,hp:50}));
  const turn={catId:0,phase:'aim',charging:false};
  host.match={sim:{cats,turn}};
  return {host,cats,turn,lines:cries(cats)};
}
function connect(bridge,leads=false){
  const online=new Online(''),net={host:leads,seat:1,state:'play',players:2,names:[]},batches=[];
  online.room={config:{},state:'play',ended:false,interrupted:false,seat:1,status:()=>({...net}),
    batches:()=>batches.splice(0),controls:()=>[],control(){}};
  online.bridge=bridge;
  return {online,net,batches};
}
function hit(cat,amount){
  return {...event('dmg',cat),amount};
}

function event(kind,cat,other=cat){
  if(kind==='dmg')return {e:'dmg',catId:cat.id,sourceId:other.id,amount:15,loss:15,fatal:false};
  if(kind==='pickup')return {e:'pickup',catId:cat.id};
  const rivalry=kind==='rivalry';
  return {e:'turn',team:cat.team,catId:cat.id,round:1,rivalry,...(rivalry?{rivalId:other.id}:{})};
}

for(const id of BANKS)test(`${id}: original clips, every text once before one returns`,t=>{
  const {host}=start(t,{voice:id}),original=bank(id);
  assert.equal(host.clips.size,Object.keys(original).length);
  for(const [key,{data,ticks}] of host.clips){
    assert.ok(data===original[key],`${key} differs from the bank`);
    const ogg=Buffer.from(data,'base64');
    assert.ok(ogg.toString('base64').replace(/=+$/,'')===data.replace(/=+$/,''),`${key} is not byte exact`);
    assert.equal(ogg[39],1,`${key} is not mono`);
    assert.equal(ogg.readUInt32LE(40),24000,`${key} is not 24 kHz`);
    assert.equal(ticks,ticksOf(data));
  }
  const speakers=new Map(host.match.sim.cats.map(c=>[(c.look?.voice??c.id)&3,c]));
  assert.ok(speakers.size>0);
  for(const [n,cat] of speakers)for(const [kind,slots] of Object.entries(SLOTS))for(const round of [1,2]){
    const own=slots.map(i=>`v${n}_${i}`).filter(key=>original[key]),left=new Set(own.map(key=>TEXT[id][key][0]));
    assert.ok(left.size>0);
    while(left.size){
      host.speak([],LONG);
      const rival=[...speakers.values()].find(c=>c!==cat);
      const line=hear(host,[event(kind,cat,rival)]),key=own.find(key=>original[key]===line);
      assert.ok(key,`${kind} did not send a line of v${n}`);
      assert.ok(left.delete(TEXT[id][key][0]),`${kind} repeated ${key} in round ${round}`);
    }
  }
});

test('only strong hits on surviving cats speak',t=>{
  const {host}=start(t,{voice:'at'}),cat=host.match.sim.cats[0];
  const hit=(amount,state={},catId=cat.id)=>{
    host.match={sim:{cats:[{id:cat.id,look:cat.look,alive:true,hp:50,...state}]}};
    host.speak([],LONG);
    return hear(host,[{...event('dmg',cat),catId,amount,fatal:state.hp===0}])!==null;
  };
  assert.equal(hit(14.999),false);
  assert.equal(hit(15),true);
  assert.equal(hit(40,{alive:false,hp:0}),false);
  assert.equal(hit(40,{hp:0}),false);
  assert.equal(hit(40,{},9999),false);
  assert.equal(hit(undefined),false);
});

test('lines never overlap and tick counting is exact',t=>{
  const {host}=start(t,{voice:'defamily'}),turn=event('turn',host.match.sim.cats[0]);
  for(const size of [1,3,7,8]){
    host.speak([],LONG);
    const quiet=ticksOf(host.speak([turn],0))+GAP;
    let elapsed=0;
    do elapsed+=size;while(host.speak([turn],size)===null);
    assert.equal(elapsed,Math.ceil(quiet/size)*size);
  }
});

test('silent without an explicit known choice',t=>{
  for(const voice of [undefined,'off','AT','../at']){
    const {host,step}=start(t,{voice});
    assert.equal(host.clips,null);
    assert.equal('voice' in host.match.sim.cfg,false);
    for(let i=0;i<30;i++)assert.equal('voice' in step(8),false);
    assert.equal(host.speak([event('turn',host.match.sim.cats[0])],LONG),null);
  }
});

test('speech ids and values are checked, cat 0 included',t=>{
  const {host}=start(t,{voice:'at'});
  host.match={sim:{cats:[{id:0,alive:true,hp:50},{id:1,alive:false,hp:0},{id:2,alive:true,hp:9}]}};
  assert.deepEqual(host.readSpeech({cat:0,open:2,wide:-1,round:.5,press:'x',loud:NaN}),
    {cat:0,face:{open:1,wide:0,round:.5,press:0,loud:0,accent:0}});
  for(const cat of [undefined,null,-1,99,'0'])assert.equal(host.readSpeech({cat,open:1}),null);
  assert.equal(host.readSpeech(undefined),null);
  // Portrait numbers skip the dead and wrap around, like the portrait camera.
  assert.deepEqual([0,1,2,-1].map(portrait=>host.readSpeech({portrait}).cat),[0,2,0,2]);
  assert.ok(hear(host,[event('dmg',{id:0})]));
  assert.equal(host.voiceCat,0);
  host.match.sim.cats=[];
  assert.equal(host.readSpeech({portrait:0}),null);
});

test('a frame with a line names the cat that speaks it',t=>{
  const {host,step}=start(t,{bots:4,botLevel:2,voice:'defamily'});
  const recent=[];
  let frame;
  for(let i=0;i<1800&&!frame?.voice;i++) {
    frame=step(8);
    recent.push(host.events);
    assert.equal('voiceCat' in frame,'voice' in frame);
  }
  assert.ok(frame.voice,'no line sent');
  assert.ok(host.match.sim.cats.some(c=>c.id===frame.voiceCat));
  assert.ok(recent.slice(-12).flat().some(e=>SLOTS[e.e]&&e.catId===frame.voiceCat));
  assert.equal('voiceCat' in step(1),false);
});

test('measured speech moves only the speaking face and then resets',t=>{
  const {host,step}=start(t,{voice:'off'}),[cat,other]=host.match.sim.cats;
  const had='Audio' in CT,before=CT.Audio;
  const clean=()=>{assert.equal('Audio' in CT,had);assert.equal(CT.Audio,before);};
  const rig=host.scene.view.cats.get(cat.id),silent=host.scene.view.cats.get(other.id);
  const open={open:.8,wide:.3,round:.2,press:0,loud:.6,accent:.4};
  const closed={open:0,wide:0,round:0,press:1,loud:0,accent:0};
  for(const face of [open,closed]) {
    for(let i=0;i<6;i++)step(2,{speech:{cat:cat.id,...face}});
    assert.equal(rig.voice.on,1);
    for(const key of Object.keys(face))assert.equal(rig.voice[key],face[key],key);
    assert.ok(Math.abs(rig.jawOpen-face.open)<1e-6,`jaw at ${rig.jawOpen}`);
    assert.equal(silent.voice.on,0);
    clean();
  }
  step(2,{speech:{cat:cat.id,...open}});
  for(let i=0;i<4;i++)step(8);
  for(const key of ['on',...Object.keys(open)])assert.equal(rig.voice[key],0,key);
  // Speech without an id belongs to nobody.
  step(2,{speech:open});
  for(const {voice} of host.scene.view.cats.values())assert.equal(voice.on,0);
  // A failed draw must not leave the entry behind.
  host.scene.frame=()=>{throw Error('draw');};
  assert.throws(()=>step(1,{speech:{cat:cat.id,...open}}),/draw/);
  clean();
});

test('silent while paused',t=>{
  const {host,step}=start(t,{voice:'defamily'});
  assert.equal(host.speak([event('dmg',host.match.sim.cats[0])],0),null);
  step(0,{inputs:[{pause:true}]});
  const tick=host.tick;
  for(let i=0;i<30;i++)assert.equal('voice' in step(8),false);
  assert.equal(host.tick,tick);
  assert.equal(host.lines.size,1,'the waiting reaction was lost during the pause');
});

test('voices leave the simulation unchanged',t=>{
  const run=voice=>{
    const {step}=start(t,{voice}),states=[];
    for(let i=0;i<150;i++){
      const {cats,turn,time}=step(8);
      states.push(JSON.stringify([cats.map(({covered,...cat})=>cat),turn,time]));
    }
    return states;
  };
  const quiet=run('off'),loud=run('defamily');
  assert.equal(loud.findIndex((state,i)=>state!==quiet[i]),-1);
});

test('real bot match: events name their speaker and frames carry original lines',t=>{
  const {host,step}=start(t,{bots:4,botLevel:2,voice:'defamily'});
  const original=new Set(Object.values(bank('defamily'))),usable={},fields={};
  let lines=0,free=0;
  for(let i=0;i<1800&&!(lines>1&&usable.turn&&usable.dmg);i++){
    const {voice}=step(8);
    for(const e of host.events)if(SLOTS[e.e]){
      fields[e.e]=Object.keys(e).join();
      if(host.speaker(e)&&(e.e!=='dmg'||Number.isFinite(e.amount))&&(e.e!=='turn'||typeof e.rivalry==='boolean'))usable[e.e]=(usable[e.e]||0)+1;
    }
    if(voice){
      assert.ok(original.has(voice),'line is not from the bank');
      assert.ok(host.tick>=free,'line overlaps the previous one');
      free=host.tick+ticksOf(voice);lines++;
    }
  }
  const report=`usable ${JSON.stringify(usable)}, fields ${JSON.stringify(fields)}, lines ${lines}`;
  t.diagnostic(report);
  assert.ok(usable.turn,`no usable turn event: ${report}`);
  assert.ok(usable.dmg,`no usable dmg event: ${report}`);
  assert.ok(lines>0,`no line sent: ${report}`);
});

test('a hit gets a short beat and the hardest hit speaks',t=>{
  const {host,cats,lines}=stage(t);
  assert.equal(host.speak([hit(cats[1],20),hit(cats[2],45)],1),null);
  assert.equal(host.speak([],BEAT-1),null);
  assert.ok(host.speak([],1)===lines[2]);
  assert.equal(host.voiceCat,2);
});

test('a hit follows chatter after the short rest instead of the long gap',t=>{
  const {host,cats,lines}=stage(t);
  const talk=ticksOf(host.speak([event('turn',cats[0])],1));
  assert.equal(host.speak([],talk-1),null);
  assert.equal(host.speak([hit(cats[1],30)],1),null);
  assert.equal(host.speak([],REST-1),null);
  assert.ok(host.speak([],1)===lines[1]);
});

test('reported playback holds the next line and an outdated hit is dropped',t=>{
  const {host,cats,lines}=stage(t);
  assert.ok(host.speak([event('turn',cats[0])],1));
  assert.equal(host.speak([hit(cats[1],30)],1),null);
  for(let i=0;i<FRESH.dmg;i++)assert.equal(host.speak([],1,{cat:0}),null);
  assert.equal(host.speak([],REST),null);
  assert.equal(host.speak([],LONG),null);
  const talk=ticksOf(host.speak([event('turn',cats[0])],1));
  assert.equal(host.speak([],talk+10,{cat:0}),null);
  assert.equal(host.speak([hit(cats[1],30)],1),null);
  assert.equal(host.speak([],REST-2),null);
  assert.ok(host.speak([],1)===lines[1]);
});

test('a line heard out while the match stood still does not delay the next hit',t=>{
  const {host,cats,lines}=stage(t);
  assert.ok(host.speak([event('turn',cats[0])],1));
  assert.equal(host.speak([],1,{cat:0}),null);
  for(let i=0;i<10;i++)assert.equal(host.speak([],0,{cat:0}),null);
  assert.equal(host.speak([],0),null);
  assert.equal(host.speak([hit(cats[1],30)],1),null);
  assert.equal(host.speak([],REST-2),null);
  assert.ok(host.speak([],1)===lines[1]);
});

test('a single missing report does not let the next line in',t=>{
  const {host,cats,lines}=stage(t);
  assert.ok(host.speak([event('turn',cats[0])],1));
  assert.equal(host.speak([],1,{cat:0}),null);
  assert.equal(host.speak([hit(cats[1],30)],1),null);
  assert.equal(host.speak([],20,{cat:0}),null);
  assert.equal(host.speak([],REST-1),null);
  assert.ok(host.speak([],1)===lines[1]);
});

for(const reported of [false,true])test(`a line cut by a pause does not hold up the next hit: ${reported?'after':'before'} its first report`,t=>{
  const {host,step}=start(t,{voice:'at'}),[cat,other]=host.match.sim.cats;
  assert.ok(host.speak([event('turn',cat)],1));
  if(reported)assert.equal(host.speak([],1,{cat:cat.id}),null);
  const tick=host.tick;
  assert.equal('voice' in step(0,{inputs:[{pause:true}]}),false);
  assert.equal(host.tick,tick);
  assert.equal(host.speak([hit(other,30)],1),null);
  assert.equal(host.speak([],REST-2),null);
  assert.ok(host.speak([],1)===cries([other])[0]);
});

for(const leads of [false,true])test(`a line heard out during an online hold does not delay the next hit: ${leads?'host':'guest'}`,t=>{
  const {host,cats,lines}=stage(t),{online,net}=connect(host,leads);
  assert.ok(host.speak([event('turn',cats[0])],1));
  const tick=host.tick;
  net.state='hold';
  for(const speech of [undefined,{cat:0},{cat:0},undefined]){
    const answer=online.frame({steps:1,inputs:[],speech});
    assert.equal(answer.net.state,'hold');
    assert.equal('voice' in answer,false);
  }
  assert.equal(host.tick,tick);
  assert.equal(host.speak([hit(cats[1],30)],1),null);
  assert.equal(host.speak([],REST-2),null);
  assert.ok(host.speak([],1)===lines[1]);
});

test('while catching up a hit speaks at once or not at all',t=>{
  const {host,cats,lines}=stage(t);
  assert.ok(host.speak([event('turn',cats[0])],1));
  assert.equal(host.speak([hit(cats[1],30)],8,{cat:0},24),null);
  for(let i=0;i<4;i++)assert.equal(host.speak([],8,{cat:0},24),null);
  assert.equal(host.lines.size,0,'an outdated hit is still waiting');
  assert.equal(host.speak([],LONG),null);
  assert.equal(host.speak([hit(cats[1],30)],8,undefined,24),null);
  assert.ok(host.speak([],8,undefined,24)===lines[1]);
});

test('a late online guest passes on how far the match moved',()=>{
  const played=[],turn={round:1,team:0,catId:0,phase:'aim'};
  const bridge={match:{sim:{turn},ui:{},replay:()=>[]},frame:(req,ticks)=>{played.push(ticks);return {};}};
  const {online,batches}=connect(bridge);
  for(let first=0;first<184;first+=8)batches.push({first,ticks:Array(8).fill({})});
  assert.equal(online.frame({steps:1,inputs:[]}).net.state,'play');
  assert.deepEqual(played,[{count:8,passed:24,events:[]}]);
});

test('replayed frames age waiting reactions by the match and not by the drawn ticks',t=>{
  const {host}=start(t,{voice:'at'}),cat=host.match.sim.cats[0];
  const replay=passed=>host.frame({width:1280,height:720,steps:1,inputs:[]},{count:8,events:[],passed});
  assert.equal(host.speak([event('dmg',cat)],1),null);
  assert.equal('voice' in replay(FRESH.dmg+8),false);
  assert.equal(host.lines.size,0);
  assert.equal(host.speak([event('dmg',cat)],1),null);
  const frame=replay(24);
  assert.ok(frame.voice,'the fresh hit stayed silent');
  assert.equal(frame.voiceCat,cat.id);
});

test('a hit goes before chatter of the same frame and the chatter is not made up for',t=>{
  const {host,cats,lines}=stage(t);
  assert.equal(host.speak([event('turn',cats[0]),hit(cats[1],30)],1),null);
  assert.ok(host.speak([],BEAT)===lines[1]);
  assert.equal(host.speak([],LONG),null);
});

test('a cat that dies during the beat leaves the line to a survivor',t=>{
  const {host,cats,lines}=stage(t);
  assert.equal(host.speak([hit(cats[1],40),hit(cats[2],20)],1),null);
  Object.assign(cats[1],{alive:false,hp:0});
  assert.ok(host.speak([{e:'die',catId:1}],BEAT)===lines[2]);
  assert.equal(host.voiceCat,2);
});

test('chatter leaves room after a kill and is dropped once the shot is under way',t=>{
  const {host,cats,turn}=stage(t);
  for(const [change,heard] of [[{},true],[{charging:true},false],[{phase:'retreat'},false],[{catId:1},false]]){
    Object.assign(turn,{catId:0,phase:'aim',charging:false});
    host.speak([],LONG);
    assert.equal(host.speak([{e:'die',catId:3},event('turn',cats[0])],1),null);
    assert.equal(host.speak([],HUSH-1),null);
    Object.assign(turn,change);
    assert.equal(host.speak([],1)!==null,heard,JSON.stringify(change));
  }
});

for(const [frame,onset] of [[1,3],[3,6],[8,14]])test(`a line held to the last moment still starts in time: ${frame} ticks per frame`,t=>{
  const {host,cats}=stage(t);
  for(const kind of Object.keys(SLOTS))for(let wait=0;wait<=FRESH[kind];wait++){
    host.speak([],LONG);
    const rest=kind==='dmg'?REST:kind==='rivalry'?60:GAP,first=host.tick+1,seen=host.tick+frame;
    host.lineEnd=seen+wait-rest;
    let line=host.speak([event(kind,cats[0],cats[1])],frame);
    while(line===null&&host.lines.size)line=host.speak([],frame);
    const ready=seen+Math.ceil(Math.max(wait,kind==='dmg'?BEAT:0)/frame)*frame;
    if(line===null)assert.ok(ready+onset+1-first>FRESH[kind],`${kind} held for ${wait} ticks was silenced although it had room`);
    else {
      assert.equal(host.tick,ready,`${kind} held for ${wait} ticks was delayed further`);
      assert.ok(host.tick+onset-first<=FRESH[kind],`${kind} held for ${wait} ticks starts too late`);
    }
  }
});

test('a line without room to start stays silent through a pause and returns with quicker frames',t=>{
  const {host,step}=start(t,{voice:'at'}),cat=host.match.sim.cats[0];
  host.lineEnd=host.tick+8+64-REST;
  assert.equal(host.speak([hit(cat,30)],8),null);
  for(let i=0;i<8;i++)assert.equal(host.speak([],8),null);
  assert.equal('voice' in step(0,{inputs:[{pause:true}]}),false);
  for(let i=0;i<5;i++)assert.equal('voice' in step(8),false);
  assert.equal(host.lines.size,1,'the waiting reaction was lost during the pause');
  assert.ok(host.speak([],1),'the reaction stayed silent although it had room again');
  assert.equal(host.voiceCat,cat.id);
});

test('an outdated impact adds no weight to the latest hit on the same cat',t=>{
  const {host,cats,lines}=stage(t);
  assert.ok(host.speak([event('turn',cats[0])],1));
  assert.equal(host.speak([hit(cats[1],40)],1,{cat:0}),null);
  assert.equal(host.speak([],FRESH.dmg,{cat:0}),null);
  assert.equal(host.speak([hit(cats[1],20),hit(cats[2],30)],1,{cat:0}),null);
  let line=null;
  for(let i=0;i<=REST&&line===null;i++)line=host.speak([],1);
  assert.ok(line===lines[2]);
  assert.equal(host.voiceCat,2);
});

test('victory clears waiting lines',t=>{
  const {host,cats,turn}=stage(t);
  assert.equal(host.speak([hit(cats[1],30)],1),null);
  turn.phase='over';
  assert.equal(host.speak([],BEAT),null);
  assert.equal(host.speak([event('turn',cats[0])],1),null);
  turn.phase='aim';
  assert.equal(host.speak([],1),null);
  assert.equal(host.lines.size,0);
});

test('real bot match: every line is fresh, spaced and spoken by a living cat',t=>{
  const {host,step}=start(t,{bots:4,botLevel:2,voice:'defamily'});
  const kinds=new Map(),seen=new Map(),ages=[];
  for(const [key,{data}] of host.clips)
    kinds.set(data,Object.keys(SLOTS).find(kind=>SLOTS[kind].includes(Number(key.split('_')[1]))));
  let free=-Infinity;
  for(let i=0;i<1800&&ages.length<6;i++){
    const {voice,voiceCat}=step(8);
    for(const e of host.events)if(SLOTS[e.e]&&(e.e!=='dmg'||e.amount>=15))
      seen.set(`${host.voiceKind(e)}:${e.catId}`,host.tick);
    if(!voice)continue;
    const kind=kinds.get(voice),age=host.tick-seen.get(`${kind}:${voiceCat}`);
    if(!kind){
      assert.ok(kinds.has(voice)&&host.tick>=free,'unexpected or overlapping secondary clip');
      assert.ok(host.events.some(e=>e.catId===voiceCat||e.voiceId===voiceCat||e.e==='over')||host.match.sim.turn.phase==='over');
      free=host.tick+ticksOf(voice);continue;
    }
    assert.ok(age>=0&&age<=FRESH[kind],`${kind} line is ${age} ticks old`);
    assert.ok(host.tick>=free+REST,`${kind} line is too close to the previous one`);
    assert.ok(host.speaker({catId:voiceCat}).hp>0,`${kind} line of a dead cat`);
    free=host.tick+ticksOf(voice);
    ages.push(`${kind} ${age}`);
  }
  t.diagnostic(`event to line in ticks: ${ages.join(', ')}`);
  assert.ok(ages.length>0,'no line sent');
});

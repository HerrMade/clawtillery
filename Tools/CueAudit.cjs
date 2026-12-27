'use strict';
const assert=require('node:assert/strict');
const sceneModule=require('../runtime/Scene.cjs');
const matchModule=require('../runtime/Match.cjs');

const {Scene}=sceneModule,{Match}=matchModule;
class NoScene {}
let shared=null;
sceneModule.Scene=NoScene;
matchModule.Match=class {constructor(options) {return shared??=new Match(options);}};
const {Host}=require('../runtime/Host.cjs');
sceneModule.Scene=Scene;
matchModule.Match=Match;

const BANKS=['at','defamily','enfamily','esfamily','off'];
const SLOTS={dmg:[2,3],rivalry:[15,16],pickup:[4,5],turn:[0,1]};
const FRESH={dmg:84,rivalry:60,pickup:30,turn:60};
const PROFILES=[
  {name:'smooth',frame:1,onset:[2,3],cue:1,miss:0},
  {name:'slow',frame:3,onset:[4,6,5],cue:2,miss:0},
  {name:'choppy',frame:8,onset:[8,14,10],cue:3,miss:5}
];
const CREW={players:4,catsPerTeam:4,bots:4,botLevel:3,scheme:'mayhem'};
const LIVE=[{level:'tavern',seed:476},{level:'abbey',seed:477}];
const LIVE_TICKS=10800,STORM_TICKS=3600,STORM_PACE=2,REPEAT_TICKS=1200;
const LIVE_BUDGET=28000,REPEAT_LIMIT=75000,STORM_LIMIT=82000;
const LEGEND={
  profiles:'assumed playback, in ticks of 1/60 s: frame=ticks per frame, onset=voice start delays in rotation, cue=effect start delay, miss=every nth speech report is lost',
  groups:'live=real bot matches, storm=their recorded events replayed at one event per 2 ticks on a fresh match',
  delays:'[count,p50,p95,max] in ms',
  sendMs:'latest matching event to the clip leaving Host',
  heardMs:'latest matching event to assumed playback start',
  firstMs:'first merged event to assumed playback start',
  freshPct:'largest share of the freshness window used when a line was sent',
  onset:'lines past their freshness, of a dead cat or of a finished turn when playback starts',
  effectsUnder:'effects starting while a line plays'
};

const problems=new Map(),table=new Map();
function expect(ok,text) {
  if(!ok)problems.set(text,(problems.get(text)||0)+1);
}
function add(counts,key) {counts[key]=(counts[key]||0)+1;}
const total=counts=>Object.values(counts).reduce((sum,n)=>sum+n,0);
const ms=ticks=>Math.round(ticks*1000/60);
function spread(list) {
  if(!list.length)return [0];
  const sorted=[...list].sort((a,b)=>a-b);
  const at=share=>ms(sorted[Math.max(0,Math.ceil(share*sorted.length)-1)]);
  return [sorted.length,at(.5),at(.95),at(1)];
}
function ledger(id) {
  if(!table.has(id))table.set(id,{
    voice:{triggers:{},lines:{},merged:0,drops:{},open:0,send:[],heard:{},since:[],fresh:0,gap:Infinity,
      overlaps:0,late:0,dead:0,moved:0,died:0,under:0},
    cues:{events:0,played:{},merged:0,rest:0,masked:0,limit:0,send:[],heard:[],peakFrame:0,peakSecond:0}
  });
  return table.get(id);
}

const probe=new Host('');
function cueId(e,tick=0,cueAt=[]) {
  probe.tick=tick;
  probe.cueAt=new Map(cueAt);
  return probe.cues([e],1)[0]?.id;
}
function mark(e,tick) {
  const kind=probe.voiceKind(e);
  return {e,tick,cue:cueId(e),kind:SLOTS[kind]&&(kind!=='dmg'||e.amount>=15)?kind:null};
}
function living(host,catId) {
  const cat=host.speaker({catId});
  return !!cat&&cat.alive!==false&&cat.hp>0;
}
function onTurn({match},catId) {
  const {turn}=match.sim;
  return turn.catId===catId&&!turn.charging&&(turn.phase==='start'||turn.phase==='aim');
}
const chatter=kind=>kind==='turn'||kind==='rivalry';
const talking=(line,tick)=>!!line&&tick>=line.onset&&tick<line.end;

function openLane(group,config,bank,profile) {
  const id=`${group}/${profile.name}/${bank}`,host=new Host('');
  host.init({...CREW,...config,voice:bank},'low');
  assert.ok(host.match===shared&&host.scene instanceof NoScene,'Host did not take the shared headless match');
  assert.equal(host.clips?.size??0,bank==='off'?0:32,`${bank}: unexpected number of clips`);
  const clips=new Map();
  for(const [key,{data,ticks}] of host.clips||[]) {
    const slot=Number(key.split('_')[1]),clip=clips.get(data)||{ticks,kinds:[]};
    clip.kinds.push(Object.keys(SLOTS).find(kind=>SLOTS[kind].includes(slot)));
    clips.set(data,clip);
  }
  return {id,bank,profile,host,clips,...ledger(id),queue:[],count:0,frames:0,sent:0,
    pending:new Map(),line:null,recent:[],log:[]};
}

function watch({host,line,voice},tick) {
  if(!talking(line,tick))return;
  const alive=living(host,line.cat);
  if(tick===line.onset) {
    if(!alive)voice.dead++;
    if(chatter(line.kind)&&!onTurn(host,line.cat))voice.moved++;
    line.gone=!alive;
  } else if(!alive&&!line.gone) {
    voice.died++;
    line.gone=true;
  }
}
function dropReason(host,{kind,cat,seen}) {
  if(host.match.sim.turn.phase==='over')return 'over';
  if(!living(host,cat))return 'dead';
  if(host.tick>seen+FRESH[kind])return 'expired';
  if(chatter(kind)&&!onTurn(host,cat))return 'moved';
  return 'unexplained';
}
function startLine(lane,{kind,cat,first,last,seen},ticks,now) {
  const {id,host,profile,voice,line}=lane;
  const onset=now+profile.onset[lane.sent++%profile.onset.length];
  expect(now-seen<=FRESH[kind],`${id}: stale ${kind} line sent`);
  expect(living(host,cat),`${id}: ${kind} line of a dead cat sent`);
  if(line) {
    voice.gap=Math.min(voice.gap,onset-line.end);
    if(onset<line.end)voice.overlaps++;
    expect(onset>=line.end,`${id}: overlapping lines`);
  }
  add(voice.lines,kind);
  voice.send.push(now-last);
  (voice.heard[kind]??=[]).push(onset-last);
  voice.since.push(onset-first);
  voice.fresh=Math.max(voice.fresh,(now-seen)/FRESH[kind]);
  if(onset-last>FRESH[kind])voice.late++;
  lane.line={kind,cat,onset,end:onset+ticks,gone:false};
}
function hear(lane,queue,data,now) {
  const {id,host,pending,voice}=lane;
  for(const {e,tick,kind} of queue) {
    if(!kind)continue;
    const key=`${kind}:${e.catId}`,known=pending.get(key);
    add(voice.triggers,kind);
    if(known)voice.merged++;
    pending.set(key,{kind,cat:e.catId,first:known?.first??tick,last:tick,seen:now});
  }
  if(data!==null) {
    const clip=lane.clips.get(data);
    const key=clip?.kinds.map(kind=>`${kind}:${host.voiceCat}`).find(k=>pending.has(k));
    expect(key,`${id}: a line without a matching event`);
    if(key) {
      const cause=pending.get(key);
      pending.delete(key);
      startLine(lane,cause,clip.ticks,now);
    }
  }
  for(const [key,wait] of pending) {
    if(host.lines.has(key))continue;
    pending.delete(key);
    const reason=dropReason(host,wait);
    add(voice.drops,reason);
    expect(reason!=='unexplained',`${id}: ${wait.kind} reaction dropped without a known reason`);
  }
}
function mix(lane,queue,events,count,now) {
  const {id,host,profile,voice,cues}=lane,marks=queue.filter(r=>r.cue),groups=new Map();
  for(const {cue,tick} of marks) {
    const group=groups.get(cue)||{n:0,first:tick};
    group.n++;
    groups.set(cue,group);
  }
  const ready=new Set(marks.filter(r=>cueId(r.e,now,host.cueAt)).map(r=>r.cue));
  const fx=host.cues(events,count),ids=fx.map(f=>f.id);
  expect(ids.length<=3&&new Set(ids).size===ids.length,`${id}: too many or repeated effects in a frame`);
  expect(fx.every(f=>groups.has(f.id)&&f.level>0&&f.level<=1),`${id}: effect without event or with a bad level`);
  cues.events+=marks.length;
  for(const [cue,{n,first}] of groups) {
    if(ids.includes(cue)) {
      add(cues.played,cue);
      cues.merged+=n-1;
      cues.send.push(now-first);
      cues.heard.push(now-first+profile.cue);
    } else if(!ready.has(cue))cues.rest+=n;
    else if(cue==='blast'&&ids.includes('heavy'))cues.masked+=n;
    else {
      cues.limit+=n;
      expect(ids.length===3,`${id}: effect lost below the limit`);
    }
  }
  lane.recent=[...lane.recent.filter(t=>t>now-60),...ids.map(()=>now)];
  cues.peakFrame=Math.max(cues.peakFrame,ids.length);
  cues.peakSecond=Math.max(cues.peakSecond,lane.recent.length);
  if(talking(lane.line,now+profile.cue))voice.under+=ids.length;
  if(fx.length)lane.log.push(`${now}:${fx.map(f=>f.id+f.level).join('+')}`);
}
function advance(lane,now) {
  const {id,host,profile,queue,count,line}=lane,events=queue.map(r=>r.e);
  lane.queue=[];
  lane.count=0;
  lane.frames++;
  const missed=profile.miss>0&&lane.frames%profile.miss===0;
  const speech=!missed&&talking(line,now-count)?{cat:line.cat}:undefined;
  const data=host.speak(events,count,speech);
  expect(host.tick===now,`${id}: Host lost count of the ticks`);
  if(host.clips)hear(lane,queue,data,now);
  else expect(data===null,`${id}: a line was sent without a bank`);
  mix(lane,queue,events,count,now);
}

function run(group,config,source,ticks,deadline) {
  shared=null;
  const lanes=PROFILES.flatMap(profile=>BANKS.map(bank=>openLane(group,config,bank,profile)));
  assert.equal(shared.sim.cats.length,16,'The stress match needs 16 cats');
  const step=source(shared);
  let tick=0,over=false;
  while(tick<ticks&&!over&&(tick%60||Date.now()<deadline)) {
    tick++;
    const now=tick,marks=step(now).map(e=>mark(e,now));
    over=shared.sim.turn.phase==='over';
    for(const lane of lanes) {
      watch(lane,now);
      lane.queue.push(...marks);
      lane.count++;
      if(over||now===ticks||lane.count===lane.profile.frame)advance(lane,now);
    }
  }
  for(const lane of lanes) {
    const first=lanes.find(l=>l.profile===lane.profile);
    lane.voice.open+=lane.pending.size;
    expect(lane.log.join()===first.log.join(),`${lane.id}: the voice bank changed the effects`);
  }
  return {group,...config,ticks:tick,over,truncated:!over&&tick<ticks};
}
const print=events=>events.map(e=>[e.e,e.catId,e.weapon,e.amount,e.r,e.x,e.y,e.z].join()).join(';');
function repeats(prints,deadline) {
  if(!prints.length)return null;
  shared=null;
  new Host('').init({...CREW,...LIVE[0]},'low');
  for(const [i,expected] of prints.entries()) {
    if(i%60===0&&Date.now()>=deadline)return null;
    if(print(shared.step())!==expected)return false;
  }
  return true;
}

function voiceRow(group,id,bank) {
  const {voice:v}=ledger(id),lines=total(v.lines),drops=total(v.drops);
  if(bank==='off')return {bank,lines};
  expect(total(v.triggers)===lines+v.merged+drops+v.open,`${id}: reactions do not add up`);
  expect(lines>0,`${id}: no line sent`);
  if(group==='live')expect(v.triggers.turn&&v.triggers.dmg,`${id}: no turn or no strong hit in the matches`);
  return {bank,triggers:v.triggers,lines:v.lines,merged:v.merged,drops:v.drops,open:v.open,
    dropPct:lines+drops?Math.round(100*drops/(lines+drops)):0,
    sendMs:spread(v.send),heardMs:Object.fromEntries(Object.entries(v.heard).map(([kind,list])=>[kind,spread(list)])),
    firstMs:spread(v.since),freshPct:Math.round(100*v.fresh),
    minGapMs:Number.isFinite(v.gap)?ms(v.gap):null,overlaps:v.overlaps,
    onset:{late:v.late,dead:v.dead,moved:v.moved},diedSpeaking:v.died,effectsUnder:v.under};
}
function cueRow(id) {
  const {cues:c}=ledger(id),played=total(c.played);
  expect(c.events===played+c.merged+c.rest+c.masked+c.limit,`${id}: effects do not add up`);
  expect(played>0,`${id}: no effect sent`);
  return {events:c.events,played:c.played,merged:c.merged,
    drops:{rest:c.rest,masked:c.masked,limit:c.limit},
    sendMs:spread(c.send),heardMs:spread(c.heard),peakFrame:c.peakFrame,peakSecond:c.peakSecond};
}
function summary(group) {
  return Object.fromEntries(PROFILES.map(({name})=>[name,{
    effects:cueRow(`${group}/${name}/${BANKS[0]}`),
    voices:BANKS.map(bank=>voiceRow(group,`${group}/${name}/${bank}`,bank))
  }]));
}

function audit() {
  const born=Date.now(),tape=[],prints=[],scenes=[];
  LIVE.forEach((config,i)=>{
    scenes.push(run('live',config,match=>tick=>{
      const events=match.step();
      if(i===0&&tick<=REPEAT_TICKS)prints.push(print(events));
      for(const e of events) {
        const {cue,kind}=mark(e,tick);
        if(cue||kind||e.e==='die'||e.e==='drown')tape.push(e);
      }
      return events;
    },LIVE_TICKS,born+LIVE_BUDGET*(i+1)));
  });
  const repeatable=repeats(prints,born+REPEAT_LIMIT);
  assert.ok(tape.length,'The matches produced no usable events');
  scenes.push(run('storm',LIVE[0],()=>tick=>
    tick%STORM_PACE?[]:[tape[(tick/STORM_PACE-1)%tape.length]],STORM_TICKS,born+STORM_LIMIT));
  const live=summary('live'),storm=summary('storm');
  return {ok:problems.size===0,problems:Object.fromEntries(problems),elapsedMs:Date.now()-born,repeatable,
    cats:16,tapeEvents:tape.length,scenes,legend:LEGEND,profiles:PROFILES,live,storm};
}

let report;
try {report=audit();}
catch(e) {report={ok:false,error:String(e.stack||e).slice(0,600),problems:Object.fromEntries(problems)};}
console.log(JSON.stringify(report));
if(!report.ok)process.exitCode=1;

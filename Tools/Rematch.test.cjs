'use strict';
// Rematch in the same online room. Production Room and Online, loopback transport only.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Online}=require('../runtime/Online.cjs');
const {Room}=require('../runtime/Room.cjs');

const LIMIT={timeout:60000};
const down=key=>({key,down:true}),up=key=>({key,down:false});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const plain=value=>JSON.parse(JSON.stringify(value));

async function seen(t,what,done,limit=15000) {
  const end=Date.now()+limit;
  while(!done()) {
    t.signal.throwIfAborted();
    if(Date.now()>end)assert.fail('Timeout, '+what);
    await pause(5);
  }
}

// ---------------------------------------------------------------- room only
function open(t,net,init) {
  const room=new Room(net,init,{loopback:true});
  t.after(()=>room.close());
  return room;
}
async function gather(t,count) {
  const host=open(t,{role:'host'},{players:count+1,catsPerTeam:1,level:'tavern',scheme:'standard',seed:476});
  await seen(t,'open room',()=>host.state==='lobby');
  const {code}=host.status(),guests=[];
  while(guests.length<count) {
    const guest=open(t,{role:'join',code},{teams:[{name:'Gast '+(guests.length+1)}]});
    await seen(t,'seat of a guest',()=>guest.state==='lobby');
    guests.push(guest);
  }
  await seen(t,'full room',()=>host.status().ready);
  return {host,guests,code};
}
async function begin(t,{host,guests}) {
  assert.equal(host.start(),true);
  await seen(t,'start',()=>guests.every(g=>g.state==='play'&&g.config));
}
// Four batches, the last one decides. Every guest has to get exactly these, counted from zero.
function finish(host) {
  for(let n=0;n<4;n++)assert.ok(host.publish({first:n,ticks:[{}]}));
  host.finishMatch();
}
async function consume(t,guests) {
  const got=guests.map(()=>[]);
  await seen(t,'last batches',()=>{
    guests.forEach((g,i)=>got[i].push(...g.batches().map(b=>b.first)));
    return got.every(list=>list.length>=4);
  });
  for(const list of got)assert.deepEqual(list,[0,1,2,3]);
}
const say=guest=>guest.control({round:1,team:guest.seat,catId:1,inputs:[down('W')],width:1280,height:720});

test('rematch room: without the wish of the host the public room ends as before',LIMIT,async t=>{
  const table=await gather(t,1),{host,guests:[guest]}=table;
  assert.equal(host.keep(true),false,'kept before the match');
  assert.equal(host.rematch(),false);
  assert.equal(host.choose('harbor'),false,'the first lobby has fixed settings');
  assert.equal(guest.status().agree,false,'a new guest has already agreed by joining');
  await begin(t,table);
  for(const wish of ['keep','rematch','agree','choose'])assert.equal(guest[wish](true),false,'guest: '+wish);
  assert.equal(host.rematch(),false,'called back during the match');
  assert.equal(host.keep(true),true);
  assert.equal(host.keep(false),true);
  finish(host);
  await consume(t,[guest]);
  await seen(t,'closed room',()=>host.state==='error'&&guest.ended,3500);
  assert.equal(host.delivering,false);
  assert.equal(host.keep(true),false);
  assert.equal(host.rematch(),false,'a closed room came back');
  assert.equal(host.status().code,'');
});

test('rematch room: same code, seats and lines, everything else starts from zero',LIMIT,async t=>{
  const table=await gather(t,2),{host,guests,code}=table,[first,second]=guests;
  const seats=guests.map(g=>g.seat),{names}=host.status();
  await begin(t,table);
  const old=plain(host.config);
  assert.equal(host.keep(true),true);
  finish(host);
  assert.equal(host.sending,true,'nobody has the result yet');
  await consume(t,guests);
  await pause(1300); // longer than one heartbeat
  assert.equal(host.delivering,true,'the kept room was closed');
  assert.equal(host.sending,false,'everybody has the result');
  assert.ok(guests.every(g=>g.state==='play'&&!g.ended),'a guest left the result by itself');
  assert.equal(say(first),true);

  assert.equal(host.rematch(),true);
  assert.equal(host.state,'lobby');
  assert.equal(host.config,null);
  assert.equal(host.delivering,false);
  const lobby=host.status();
  assert.equal(lobby.code,code,'the invitation changed');
  assert.deepEqual(lobby.names,names);
  assert.equal(lobby.rounds,1);
  assert.equal(lobby.kept||lobby.asked||lobby.ready,false);
  await seen(t,'guests in the lobby',()=>guests.every(g=>g.state==='lobby'));
  assert.deepEqual(guests.map(g=>g.seat),seats);
  for(const g of guests) {
    assert.equal(g.config,null);
    assert.deepEqual(g.batches(),[]);
    assert.equal(g.status().agree,true);
    assert.ok(!JSON.stringify(g.status()).includes(code),'a guest status holds the invitation');
  }

  // Nobody is taken along without agreeing.
  assert.equal(host.start(),false);
  assert.match(host.status().message,/Gast 1, Gast 2/);
  assert.equal(first.agree(),true);
  assert.equal(first.agree(),false,'agreed twice');
  await seen(t,'consent of the first guest',()=>!host.status().message.includes('Gast 1'));
  assert.equal(host.start(),false,'started without the second guest');
  assert.equal(second.agree(),true);
  await seen(t,'ready room',()=>host.status().ready);
  assert.deepEqual(host.controls(),[],'a key from the result reached the next match');

  assert.equal(host.choose('nowhere'),false);
  assert.equal(host.choose(undefined),false);
  assert.equal(host.choose('harbor'),true);
  await begin(t,table);
  const {level,seed,...kept}=plain(host.config),{level:oldLevel,seed:oldSeed,...before}=old;
  assert.equal(level,'harbor');
  assert.equal(oldLevel,'tavern');
  assert.notEqual(seed,oldSeed);
  assert.deepEqual(kept,before,'the map change touched other settings');
  for(const g of guests)assert.deepEqual(plain(g.config),plain(host.config));

  assert.equal(say(second),true);
  const heard=[];
  await seen(t,'control in the second match',()=>{heard.push(...host.controls());return heard.length>0;});
  assert.deepEqual(heard.map(c=>[c.seat,c.inputs]),[[second.seat,[down('W')]]]);
  finish(host);
  await consume(t,guests);
  await seen(t,'the wish ended with its match',()=>host.state==='error'&&guests.every(g=>g.ended),3500);
});

test('rematch room: a random map is drawn again for every match',LIMIT,async t=>{
  const table=await gather(t,1),{host,guests:[guest]}=table;
  await begin(t,table);
  host.keep(true);
  finish(host);
  await consume(t,[guest]);
  await seen(t,'lobby',()=>{host.rematch();return host.state==='lobby'&&guest.state==='lobby';});
  guest.agree();
  await seen(t,'ready room',()=>host.status().ready);
  assert.equal(host.choose('random'),true);
  await begin(t,table);
  const {level,seed}=host.config,all=CT.Levels.list;
  assert.equal(level,all[seed%all.length].id);
  assert.equal(guest.config.level,level);
});

test('rematch room: a guest without a line finds its own seat in the lobby',LIMIT,async t=>{
  const table=await gather(t,2),{host,guests:[first,second]}=table,{seat}=second;
  await begin(t,table);
  host.keep(true);
  finish(host);
  await consume(t,[first]);
  // The second guest has consumed nothing, and its next attempt takes at least 250 ms.
  assert.ok(second.disconnectForTest());
  await seen(t,'way back without the lost guest',()=>{host.rematch();return host.state==='lobby';});
  assert.equal(host.start(),false);
  await seen(t,'return',()=>first.state==='lobby'&&second.state==='lobby'&&host.status().names.every(Boolean));
  assert.equal(second.seat,seat);
  assert.deepEqual(second.batches(),[],'batches of the finished match survived');
  assert.equal(second.status().agree,true);
  first.agree();second.agree();
  await seen(t,'ready room',()=>host.status().ready);
  await begin(t,table);
  finish(host);
  await consume(t,[first,second]);
});

test('rematch room: a free seat can be filled again, a deserted room closes',LIMIT,async t=>{
  const table=await gather(t,2),{host,guests:[first,second],code}=table;
  await begin(t,table);
  host.keep(true);
  finish(host);
  await consume(t,[first,second]);
  second.close();
  await seen(t,'lobby',()=>{host.rematch();return host.state==='lobby'&&first.state==='lobby';});
  await seen(t,'free seat',()=>host.status().names.filter(Boolean).length===2);
  first.agree();
  const fresh=open(t,{role:'join',code},{teams:[{name:'Neu'}]});
  await seen(t,'new guest',()=>host.status().ready&&fresh.state==='lobby');
  assert.equal(fresh.seat,second.seat);
  assert.equal(fresh.status().agree,false);
  await begin(t,{host,guests:[first,fresh]});
  host.keep(true);
  finish(host);
  await consume(t,[first,fresh]);
  first.close();fresh.close();
  await seen(t,'closed room',()=>host.state==='error',3500);
});

// ---------------------------------------------------------------- game on top of the room
test('rematch match: a late guest sees its backlog to the end before the lobby',()=>{
  const online=new Online('',{loopback:true}),at={round:3,team:1,catId:1,phase:'aim'},played=[];
  online.room={seat:1,config:null,rounds:1,state:'lobby',interrupted:false,ended:false,
    status:()=>({state:'lobby',host:false,seat:1,players:2,names:['Rot','Blau'],code:'',message:'Revanche',ready:false,mine:false}),
    batches:()=>[],controls:()=>[],control() {assert.fail('a key of the finished match was sent');}};
  online.bridge={remote:null,px:.5,py:.5,choice:0,scene:{view:{zoomBy() {}}},frame:()=>({scene:true}),
    match:{sim:{turn:at},ui:{},replay(input) {played.push(input);if(played.length===3)at.phase='over';return [];}}};
  online.ticks=[1,2,3].map(input=>({input,seen:null}));
  online.tick=3;online.keys=[down('W')];online.turn='3/1/1';
  const ask=()=>online.frame({width:1280,height:720,quality:'low',steps:0,inputs:[down('LeftMouseButton')]});
  for(let n=1;n<=3;n++) {
    const {net,scene}=ask();
    assert.equal(net.state,'play',net.message);
    assert.equal(net.mine,false);
    assert.equal(scene,true);
    assert.equal(played.length,n);
  }
  const {net,scene}=ask();
  assert.equal(net.state,'lobby');
  assert.equal(scene,undefined);
  assert.equal(online.bridge,null);
  assert.deepEqual([online.tick,online.ticks,online.keys,online.turn,online.seat],[0,[],[],'',-1]);
});

// One computer. clear() stands for ReturnToLobby() in ClawLobby.cpp: every part of the old scene is
// gone, so the next match has to announce all of its geometry again.
class Peer {
  constructor(t,net,name,options={}) {
    this.signal=t.signal;this.host=net.role==='host';
    this.dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-rematch-'));
    this.online=new Online(this.dir,{loopback:true});
    t.after(()=>{this.online.close();fs.rmSync(this.dir,{recursive:true,force:true,maxRetries:3});});
    this.clear();
    this.ask({net,init:{players:2,catsPerTeam:1,level:'tavern',scheme:'standard',seed:476,voice:'off',sensitivity:1,
      teams:[{name,color:[.9,.2,.1],cats:['Mio'],looks:[]}],...options}},0);
  }
  clear() {this.view=null;this.meshes=new Set();this.parts=new Set();}
  ask(extra={},steps=8,inputs=[]) {
    this.signal.throwIfAborted();
    const f=this.online.frame({width:1280,height:720,quality:'low',steps,inputs,...extra}),before=this.net?.state;
    assert.notEqual(f.net.state,'error',f.net.message);
    this.net=f.net;
    if(f.net.state!=='play') {
      assert.equal(f.instances,undefined,'geometry outside play');
      if(f.net.state==='lobby'&&before==='play')this.clear();
      return f;
    }
    for(const id of f.assets)this.meshes.add(id);
    const data=Buffer.from(f.instances,'base64');
    for(let i=0;i<data.length;i+=80) {
      const part=data.readUInt32LE(i),mesh=data.readUInt32LE(i+4);
      if(!mesh){assert.ok(this.parts.delete(part),'deletion of an unknown part');continue;}
      if(!this.meshes.has(mesh))assert.fail('mesh '+mesh+' was not announced in this match');
      this.parts.add(part);
    }
    assert.ok(this.parts.size,'empty scene');
    this.view=f;
    return f;
  }
}
async function pump(table,{steps=8,hostSteps=steps,inputs=[]}={}) {
  for(const [seat,p] of table.entries()) {
    p.ask({},p.host?hostSteps:steps,inputs[seat]);
    await turn();await turn();
  }
}
async function until(table,what,done,options={}) {
  const end=Date.now()+45000;
  while(!done()) {
    if(Date.now()>end)
      assert.fail(`Timeout, ${what}: ${table.map(p=>p.net.state+' '+(p.view?.turn.phase??'no scene')).join(' | ')}`);
    await pump(table,options);
    if(options.rest)await pause(options.rest);
  }
}
const digest=f=>plain({time:f.time,phase:f.turn.phase,round:f.turn.round,active:f.active,wind:f.wind,
  cats:f.cats.map(c=>[c.id,c.team,c.hp,c.alive,c.x,c.y,c.z])});
// The host stands still until the guest has reached the same tick. Then both states are identical.
async function settle(table) {
  const [host,guest]=table;
  await until(table,'same tick',()=>host.view.time===guest.view.time,{hostSteps:0,rest:5});
  assert.deepEqual(digest(guest.view),digest(host.view));
}
async function launch(table,extra={}) {
  table[0].ask({netAction:'start',...extra},0);
  await until(table,'running match',()=>table.every(p=>p.net.state==='play'&&p.view?.turn.phase==='aim'),{rest:2});
  await settle(table);
}
// Both seats aim once, so the input of the guest has to pass in every match as well.
async function steer(table) {
  for(const last of [false,true]) {
    const seat=table.findIndex(p=>p.net.mine),keys=key=>table.map((_,i)=>i===seat?[key]:[]);
    assert.deepEqual(table.map(p=>p.net.mine),table.map((_,i)=>i===seat));
    assert.ok(seat>=0,'nobody may play');
    await pump(table,{inputs:keys(down('Q'))});
    await until(table,'aim of seat '+seat,()=>table.every(p=>p.online.bridge.match.ui.aimMode));
    await pump(table,{inputs:keys(up('Q'))});
    await settle(table);
    if(last)return;
    for(const p of table)p.online.bridge.match.sim._endControl();
    await until(table,'turn of the other seat',()=>table.every((p,i)=>p.view.turn.phase==='aim'&&p.net.mine===(i!==seat)));
  }
}
// The same elimination on both computers at the same tick. The simulation then ends the match itself.
async function decide(table) {
  await settle(table);
  const {team}=table[0].online.bridge.match.sim.turn;
  for(const p of table) {
    const {sim}=p.online.bridge.match;
    for(const c of sim.cats)if(c.team!==team)Object.assign(c,{alive:false,state:'dead',hp:0});
    sim.teams.forEach((side,i)=>{side.alive=i===team;});
  }
  await until(table,'result',()=>table.every(p=>p.view.turn.phase==='over'));
  assert.deepEqual(digest(table[1].view),digest(table[0].view));
}

test('rematch match: two map changes without a new room or process',{timeout:180000},async t=>{
  const host=new Peer(t,{role:'host'},'Hafenpfoten'),table=[host];
  await until(table,'open lobby',()=>host.net.code,{steps:0,rest:5});
  const {code}=host.net,guest=new Peer(t,{role:'join',code},'Dachkatzen');
  table.push(guest);
  await until(table,'full lobby',()=>host.net.ready,{steps:0,rest:5});
  await launch(table);
  const seeds=new Set([host.view.seed]);

  for(const [round,map] of ['harbor','winter'].entries()) {
    guest.ask({netAction:'keep'},0);
    assert.equal(guest.net.kept,false);
    for(const [wish,kept] of [['keep',true],['drop',false],['keep',true]]) {
      host.ask({netAction:wish},0);
      assert.equal(host.net.kept,kept);
    }
    await decide(table);
    // Longer than a heartbeat. Nobody leaves the result before the host says so.
    for(let n=0;n<4;n++) {await pause(350);await pump(table);}
    guest.ask({netAction:'rematch'},0);
    await pump(table);
    for(const p of table) {
      assert.equal(p.net.state,'play');
      assert.equal(p.net.over&&p.net.open,true);
      assert.equal(p.view.turn.phase,'over');
    }
    assert.equal(host.net.delivering,true,'the HUD would report the room as closed');
    assert.equal(host.net.sending,false,'the HUD would still report a transfer');

    host.ask({netAction:'rematch'},0);
    await until(table,'lobby',()=>table.every(p=>p.net.state==='lobby'),{steps:0,rest:5});
    assert.equal(host.net.code,code);
    assert.equal(host.net.rounds,round+1);
    assert.equal(guest.net.agree,true);
    host.ask({netAction:'start',netLevel:map},0);
    for(let n=0;n<5;n++) {await pump(table,{steps:0});await pause(10);}
    assert.ok(table.every(p=>p.net.state==='lobby'),'started without the consent of the guest');

    guest.ask({netAction:'agree'},0);
    await until(table,'consent',()=>host.net.ready,{steps:0,rest:5});
    await launch(table,{netLevel:map});
    for(const p of table) {
      assert.equal(p.view.level,map);
      assert.equal(p.view.seed,host.view.seed);
      assert.equal(p.view.turn.round,1);
      assert.equal(p.view.cats.length,2);
      assert.ok(p.view.cats.every(c=>c.alive&&c.hp>0),'a cat of the finished match is still down');
      assert.equal(p.net.kept,false,'the wish outlived its match');
    }
    seeds.add(host.view.seed);
    assert.equal(seeds.size,round+2,'the seed was reused');
    await steer(table);
  }

  await decide(table);
  await seen(t,'closed room',()=>{
    for(const p of table)p.ask();
    return host.online.room.state==='error'&&!host.net.open&&!guest.net.open;
  },5000);
  host.ask({netAction:'keep'},0);
  host.ask({netAction:'rematch'},0);
  for(const p of table) {
    p.ask();
    assert.equal(p.net.state,'play','the result disappeared');
    assert.equal(p.net.open,false);
    assert.equal(p.view.turn.phase,'over');
  }
});

// Same lobby, four local clients. We force the winner only after a real
// networked shot has been resolved. Rejoin, start and seat rotation are live.
test('4x4 lobby: replay twice on new maps, first seat rotates, local language stays local',{timeout:180000},async t=>{
  const opts={players:4,catsPerTeam:4,voice:'defamily',level:'tavern'};
  const host=new Peer(t,{role:'host'},'Hafenpfoten',opts),table=[host];
  await until(table,'open lobby',()=>host.net.code,{steps:0,rest:5});
  const code=host.net.code;
  for(const [i,voice] of ['enroast','escartoon','at'].entries()){
    const name=['Union','Gatitos','Theke'][i];
    const looks=Array.from({length:4},(_,j)=>({voice:j,dub:2+i*4+j}));
    const seats={...opts,voice,tipsy:true,mixVoices:true,teams:[{name,cats:['Felix','Mio','Leni','Fritz'],looks}]};
    table.push(new Peer(t,{role:'join',code},name,seats));
    await until(table,'joined',()=>table.at(-1).net.state==='lobby',{steps:0,rest:5});
  }
  await until(table,'full lobby',()=>host.net.ready,{steps:0,rest:5});
  const sync=async()=>{
    await until(table,'everyone at same tick',()=>table.every(p=>p.view.time===host.view.time),{hostSteps:0,rest:6});
    for(const p of table)assert.deepEqual(digest(p.view),digest(host.view));
  };
  let first;
  for(const [round,map] of ['tavern','harbor','orbit'].entries()){
    await launch(table,{netLevel:map});await sync();
    const owner=host.online.bridge.match.sim.turn.team;
    if(round===0)first=owner;
    assert.equal(owner,(first+round)%4,'first team after rematch');
    for(const [i,p] of table.entries()){
      assert.equal(p.view.level,map);assert.equal(p.view.cats.length,16);
      const bridge=p.online.bridge;
      assert.equal(bridge.cast.bank,['defamily','enroast','escartoon','at'][i]);
      assert.equal(bridge.match.sim.cats.filter(c=>c.look?.dub>=2).length,12);
    }
    const keys=key=>table.map(p=>p.net.mine?[key]:[]);
    await pump(table,{inputs:keys(down('LeftMouseButton'))});
    await until(table,'charge',()=>table.every(p=>p.view.turn.charging));
    await pump(table,{inputs:keys(up('LeftMouseButton'))});
    await until(table,'shot',()=>table.every(p=>p.view.turn.phase!=='aim'));
    await sync();
    if(round!==2)host.ask({netAction:'keep'},0);
    await decide(table);
    t.diagnostic('map '+map+' opening seat '+owner+' 16 cats, synced after fire');
    if(round===2)break;
    host.ask({netAction:'rematch'},0);
    await until(table,'back at lobby',()=>table.every(p=>p.net.state==='lobby'),{steps:0,rest:6});
    assert.equal(host.net.code,code);assert.equal(host.net.ready,false);
    for(const p of table.slice(1))p.ask({netAction:'agree'},0);
    await until(table,'all ready',()=>host.net.ready,{steps:0,rest:5});
  }
});

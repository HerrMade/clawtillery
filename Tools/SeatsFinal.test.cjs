'use strict';
/* Four teams, several rematches in one room. The host switches between the random map and a fixed one.
 * Every match has to keep seats and teams, move the opening seat on by one and start only after every
 * guest has agreed again. Production Room and Online, loopback transport only. */
const {once}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test}=require('node:test'),assert=require('node:assert/strict');
const WebSocket=require('../runtime/vendor/ws');
const {Online}=require('../runtime/Online.cjs');
const {Room}=require('../runtime/Room.cjs');
const {Match}=require('../runtime/Match.cjs');
const {CT}=globalThis;

const LIMIT={timeout:180000},SEATS=4,SLOTS=[0,1,2,3];
const CREWS=[
  {name:'Hafenpfoten',cats:['Mio','Luna','Käthe','Tiger'],sensitivity:1},
  {name:'Möwenbande',cats:['Kiki','Strolch','Flöckchen','Nero'],sensitivity:1.25},
  {name:'Dachkatzen',cats:['Paula','Socke','Motte','Rudi'],sensitivity:.5},
  {name:'Mondkrallen',cats:['Zora','Krümel','Anton','Ida'],sensitivity:2}
];
const NAMES=CREWS.map(crew=>crew.name);
// Every cat of the table looks different, so a mixed up team cannot pass by chance.
const looksOf=seat=>SLOTS.map(i=>({breed:(seat+i)%8,fur:(2*seat+i)%8,eyes:i,hat:seat+i,body:i,outfit:seat,
  personality:i,voice:3-i,dub:2+seat*4+i}));
const profile=seat=>({sensitivity:CREWS[seat].sensitivity,
  teams:[{name:CREWS[seat].name,cats:[...CREWS[seat].cats],looks:looksOf(seat)}]});
const crewOf=(seat,cats=4)=>({name:NAMES[seat],cats:CREWS[seat].cats.slice(0,cats),looks:looksOf(seat).slice(0,cats)});

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const plain=value=>JSON.parse(JSON.stringify(value));
const drawn=seed=>CT.Levels.list[seed%CT.Levels.list.length].id;

async function seen(t,what,done,limit=15000) {
  const end=Date.now()+limit;
  while(!done()) {
    t.signal.throwIfAborted();
    if(Date.now()>end)assert.fail('Timeout, '+what);
    await pause(5);
  }
}

// ---------------------------------------------------------------- room
function open(t,net,init) {
  const room=new Room(net,init,{loopback:true});
  t.after(()=>room.close());
  return room;
}
async function openHost(t,level) {
  const host=open(t,{role:'host'},{players:SEATS,catsPerTeam:4,level,scheme:'standard',seed:476,cratesPerRound:3,...profile(0)});
  await seen(t,'open room',()=>host.state==='lobby');
  return host;
}
// Guests one after another, so the seat and the crew have the same number.
async function seat(t,host,number) {
  const guest=open(t,{role:'join',code:host.status().code},profile(number));
  await seen(t,'seat '+number,()=>guest.state==='lobby');
  assert.equal(guest.seat,number);
  return guest;
}
async function gather(t,level) {
  const host=await openHost(t,level),guests=[];
  for(const number of [1,2,3])guests.push(await seat(t,host,number));
  await seen(t,'full room',()=>host.status().ready);
  return [host,...guests];
}
async function begin(t,[host,...guests]) {
  assert.equal(host.start(),true);
  await seen(t,'start',()=>guests.every(g=>g.state==='play'&&g.config));
}
// Four batches, the last one decides. The host reports who has opened the match.
function finish(host,first) {
  assert.equal(host.keep(true),true);
  for(let n=0;n<4;n++)assert.ok(host.publish({first:n,ticks:[{}]}));
  host.finishMatch(first);
}
async function consume(t,guests) {
  const got=guests.map(()=>[]);
  await seen(t,'last batches',()=>{
    guests.forEach((g,i)=>got[i].push(...g.batches().map(b=>b.first)));
    return got.every(list=>list.length>=4);
  });
  for(const list of got)assert.deepEqual(list,[0,1,2,3]);
}
async function regroup(t,table) {
  assert.equal(table[0].rematch(),true);
  await seen(t,'lobby',()=>table.every(room=>room.state==='lobby'));
}
// The seats without a mark, in the words of the host.
const awaited=host=>(/^Warte auf die Zusage von (.+) …$/.exec(host.status().message)?.[1]??'').split(', ').filter(Boolean);

test('seats: six matches with random and fixed maps keep teams, marks and the seat rotation',LIMIT,async t=>{
  const table=await gather(t,'tavern'),[host,...guests]=table,{code}=host.status();
  const maps=['tavern','random','harbor','random','random','winter'],seeds=new Set(),opened=[];
  let colors=null;
  assert.equal(host.choose('harbor'),false,'the first lobby has fixed settings');
  for(const [round,map] of maps.entries()) {
    const what=`match ${round+1}, ${map}`;
    if(round) {
      assert.deepEqual(awaited(host),NAMES.slice(1),what);
      for(const [n,guest] of guests.entries()) {
        assert.equal(host.start(),false,what+': started without every consent');
        // The host may browse the maps at any time. That neither sets nor clears a mark.
        assert.equal(host.choose(n%2?'random':'kitchen'),true);
        assert.equal(guest.agree(),true);
        await seen(t,'mark of seat '+guest.seat,()=>!awaited(host).includes(NAMES[guest.seat]));
        assert.deepEqual(awaited(host),NAMES.slice(n+2),what);
        assert.deepEqual(guests.map(g=>g.status().agree),guests.map((_,i)=>i>n),what);
        assert.equal(host.status().ready,n===guests.length-1,what);
      }
      for(const wish of ['harbor','random',map]) {
        assert.equal(host.choose(wish),true);
        assert.equal(host.status().ready,true,what+': a map change cleared a mark');
      }
    }
    await begin(t,table);
    const config=plain(host.config),{players,catsPerTeam,scheme,cratesPerRound,bots}=config;
    for(const guest of guests)assert.deepEqual(plain(guest.config),config,what);
    assert.deepEqual([players,catsPerTeam,scheme,cratesPerRound,bots],[SEATS,4,'standard',3,0],what);
    assert.equal(config.level,map==='random'?drawn(config.seed):map,what);
    assert.ok(!seeds.has(config.seed),what+': the seed was reused');
    seeds.add(config.seed);
    assert.deepEqual(config.teams.map(({name,cats,looks})=>({name,cats,looks})),SLOTS.map(i=>crewOf(i)),what);
    assert.deepEqual(config.sensitivities,CREWS.map(crew=>crew.sensitivity),what);
    colors??=config.teams.map(team=>team.color);
    assert.equal(new Set(colors.map(String)).size,SEATS);
    assert.deepEqual(config.teams.map(team=>team.color),colors,what);

    // The real rules have to open with the seat the room has asked for.
    const {sensitivities,...options}=config,{sim}=new Match(options);
    opened.push(sim.turn.firstTeam);
    assert.equal(config.startSeat,round?(opened[0]+round)%SEATS:undefined,what);
    assert.equal(sim.turn.firstTeam,(opened[0]+round)%SEATS,what);
    assert.equal(sim.turn.team,sim.turn.firstTeam,what);
    for(const i of SLOTS) {
      const crew=sim.cats.filter(c=>c.team===i);
      assert.deepEqual({name:sim.teams[i].name,cats:crew.map(c=>c.name),looks:crew.map(c=>c.look)},crewOf(i),what);
    }
    if(round===maps.length-1)break;

    // The game may change its own copy. Nothing of that reaches the next match.
    Object.assign(host.config,{level:'abbey',startSeat:0,catsPerTeam:1});
    host.config.teams[1].cats[0]='Verändert';
    finish(host,sim.turn.firstTeam);
    await consume(t,guests);
    await regroup(t,table);
    const lobby=host.status();
    assert.equal(lobby.code,code,what);
    assert.equal(lobby.rounds,round+1);
    assert.deepEqual(lobby.names,NAMES,what);
    assert.equal(lobby.ready||lobby.kept||lobby.asked,false,what);
    for(const room of table)assert.equal(room.config,null,what);
    assert.deepEqual(guests.map(g=>g.seat),[1,2,3],what);
    assert.ok(guests.every(g=>g.status().agree&&!g.batches().length),what);
  }
  assert.equal(new Set(opened.slice(0,SEATS)).size,SEATS,'a seat never opened a match');
  t.diagnostic('opening seats '+opened.join(', '));
});

test('seats: a short interruption in the lobby neither sets nor clears a mark',LIMIT,async t=>{
  const table=await gather(t,'random'),[host,...guests]=table,[first,second,third]=guests;
  await begin(t,table);
  finish(host,3);
  await consume(t,guests);
  await regroup(t,table);
  assert.equal(first.agree(),true);
  await seen(t,'first mark',()=>awaited(host).length===2);

  // The next attempt of a guest takes at least 250 ms, so the host is sure to notice the gap.
  for(const guest of [first,second])assert.ok(guest.disconnectForTest());
  await seen(t,'lost lines',()=>host.status().names.filter(Boolean).length===2);
  assert.equal(host.start(),false);
  await seen(t,'return',()=>host.status().names.every(Boolean)&&
    [first,second].every(g=>!/unterbrochen/.test(g.status().message)));
  assert.deepEqual(guests.map(g=>g.seat),[1,2,3]);
  assert.deepEqual(guests.map(g=>g.status().agree),[false,true,true]);
  assert.deepEqual(awaited(host),NAMES.slice(2));

  second.agree();third.agree();
  await seen(t,'ready room',()=>host.status().ready);
  await begin(t,table);
  assert.equal(host.config.startSeat,0,'the rotation does not wrap around');
  assert.equal(host.config.level,drawn(host.config.seed),'the random wish was lost');
});

/* One beat of a room is one fake second, sockets keep running in real time. Same idea as in
 * Rejoin.test.cjs. It has to be installed before the first room opens. */
function clock(t) {
  const beats=new Map(),every=setInterval,stop=clearInterval;
  let now=Math.ceil(performance.now());
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setInterval',(job,ms,...rest)=>{
    if(ms!==1000)return every(job,ms,...rest);
    const id={unref:()=>id};
    beats.set(id,job);
    return id;
  });
  t.mock.method(globalThis,'clearInterval',id=>{if(!beats.delete(id))stop(id);});
  return async seconds=>{
    for(let n=0;n<seconds;n++) {
      now+=1000;
      for(const job of [...beats.values()])job();
      await pause(10); // ping and pong
    }
  };
}
// The first message of a real guest, made out to the room of the test.
async function greeting(t,code,number) {
  const trap=new WebSocket.Server({host:'127.0.0.1',port:0}),key=code.split('.')[2];
  t.after(()=>{for(const ws of trap.clients)ws.terminate();trap.close();});
  let hello=null;
  trap.on('connection',ws=>{
    ws.on('error',()=>{});
    ws.on('message',data=>{hello??=JSON.parse(String(data));});
  });
  await once(trap,'listening');
  const guest=open(t,{role:'join',code:`CLAWTEST1.${trap.address().port}.${key}`},profile(number));
  await seen(t,'greeting',()=>hello);
  guest.close();
  return hello;
}
// A guest that stays away until the test brings it back.
async function dial(t,code,hello) {
  const ws=new WebSocket(`ws://127.0.0.1:${code.split('.')[1]}/claw/v1`),got=[];
  t.after(()=>ws.terminate());
  ws.on('error',()=>{});
  ws.on('message',data=>got.push(JSON.parse(String(data))));
  const line={ws,all:kind=>got.filter(m=>m.t===kind),last:kind=>got.filter(m=>m.t===kind).at(-1),
    say:message=>ws.send(JSON.stringify(message))};
  await once(ws,'open');
  line.say(hello);
  await seen(t,'welcome',()=>line.last('welcome'));
  return line;
}

test('seats: whoever returns to a freed seat has to agree to the rematch as well',LIMIT,async t=>{
  const pass=clock(t),host=await openHost(t,'random'),{code}=host.status();
  const guests=[await seat(t,host,1),await seat(t,host,2)],hello=await greeting(t,code,3);
  const away=await dial(t,code,hello);
  assert.deepEqual([away.last('welcome').seat,away.last('welcome').agreed],[3,true],'joining for the first time is a consent');
  await seen(t,'full room',()=>host.status().ready);
  await begin(t,[host,...guests]);
  finish(host,1);
  await consume(t,guests);
  await pass(1); // a last receipt may wait for the next beat
  await seen(t,'last batches of seat 3',()=>away.all('batch').length===4);
  away.say({t:'ack',n:4,r:0});
  await regroup(t,[host,...guests]);
  await seen(t,'way back of seat 3',()=>away.last('again')?.r===1);
  assert.deepEqual(awaited(host),NAMES.slice(1));

  // Seat 3 has not agreed. It stays away until the reservation is over and nobody else has come.
  away.ws.terminate();
  await seen(t,'lost line',()=>!host.status().names[3]);
  assert.match(host.status().message,/^Mondkrallen ist getrennt/);
  await pass(16);
  assert.doesNotMatch(host.status().message,/getrennt/,'the seat is still reserved');
  for(const guest of guests)assert.equal(guest.agree(),true);
  await seen(t,'marks of the others',()=>!awaited(host).length);
  assert.equal(host.start(),false,'started with a free seat');

  // This is what a guest sends that has already seen the lobby of the rematch.
  const back=await dial(t,code,{...hello,r:1}),welcome=back.last('welcome');
  assert.deepEqual([welcome.seat,welcome.r],[3,1]);
  assert.equal(welcome.agreed,false,'coming back counted as a consent');
  assert.deepEqual(host.status().names,NAMES);
  assert.deepEqual(awaited(host),[NAMES[3]]);
  assert.equal(host.status().ready,false);
  assert.equal(host.start(),false,'seat 3 was taken along without asking');

  back.say({t:'agree',r:1,e:welcome.e-1});
  await pass(1);
  assert.equal(host.status().ready,false,'a stale seating plan cannot consent');
  back.say({t:'agree',r:1,e:welcome.e});
  await seen(t,'ready room',()=>host.status().ready);
  await begin(t,[host,...guests]);
  await seen(t,'start of seat 3',()=>back.last('start'));
  const config=plain(host.config);
  assert.deepEqual(back.last('start').config,config);
  assert.equal(config.startSeat,2);
  assert.equal(config.level,drawn(config.seed));
  assert.deepEqual(config.teams.map(({name,cats,looks})=>({name,cats,looks})),SLOTS.map(i=>crewOf(i)));
});

// ---------------------------------------------------------------- game on top of the room
class Peer {
  constructor(t,net,number,extra={}) {
    this.signal=t.signal;this.host=net.role==='host';this.view=null;
    this.dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-seats-'));
    this.online=new Online(this.dir,{loopback:true});
    t.after(()=>{this.online.close();fs.rmSync(this.dir,{recursive:true,force:true,maxRetries:3});});
    this.ask({net,init:{players:SEATS,catsPerTeam:1,scheme:'standard',voice:'off',...profile(number),...extra}},0);
  }
  ask(extra={},steps=8) {
    this.signal.throwIfAborted();
    const f=this.online.frame({width:1280,height:720,quality:'low',steps,inputs:[],...extra});
    assert.notEqual(f.net.state,'error',f.net.message);
    this.net=f.net;
    if(f.net.state!=='play')assert.equal(f.instances,undefined,'geometry outside play');
    this.view=f.net.state==='play'?f:null;
  }
}
async function pump(table,{steps=8,hostSteps=steps}={}) {
  for(const p of table) {
    p.ask({},p.host?hostSteps:steps);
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
const digest=f=>plain({time:f.time,level:f.level,seed:f.seed,phase:f.turn.phase,round:f.turn.round,active:f.active,
  wind:f.wind,cats:f.cats.map(c=>[c.id,c.team,c.name,c.hp,c.alive,c.x,c.y,c.z])});
// The host stands still until every guest has reached the same tick.
async function settle(table) {
  await until(table,'same tick',()=>table.every(p=>p.view&&p.view.time===table[0].view?.time),{hostSteps:0,rest:5});
  for(const p of table)assert.deepEqual(digest(p.view),digest(table[0].view));
}
const aiming=table=>table.every(p=>p.view?.turn.phase==='aim');

test('seats: four computers follow random, fixed and random again from match to lobby',LIMIT,async t=>{
  const host=new Peer(t,{role:'host'},0,{level:'random',seed:476}),table=[host];
  await until(table,'open lobby',()=>host.net.code,{steps:0,rest:5});
  const {code}=host.net;
  for(const number of [1,2,3]) {
    // A guest brings its own map wish. Only its team may count.
    const guest=new Peer(t,{role:'join',code},number,{level:'abbey',seed:1});
    table.push(guest);
    await until(table,'seat '+number,()=>guest.net.state==='lobby',{steps:0,rest:5});
  }
  const guests=table.slice(1),maps=['random','harbor','random'];
  await until(table,'full lobby',()=>host.net.ready,{steps:0,rest:5});
  let first=-1;
  for(const [round,map] of maps.entries()) {
    host.ask({netAction:'start',netLevel:map},0);
    await until(table,'running match',()=>aiming(table),{rest:2});
    await settle(table);
    const sims=table.map(p=>p.online.bridge.match.sim),{team:owner}=sims[0].turn;
    if(!round)first=owner;
    assert.equal(owner,(first+round)%SEATS,'opening seat of match '+(round+1));
    assert.deepEqual(table.map(p=>p.net.mine),SLOTS.map(i=>i===owner));
    for(const [i,p] of table.entries()) {
      assert.equal(p.net.seat,i);
      assert.equal(p.view.level,map==='random'?drawn(p.view.seed):map);
      assert.equal(p.view.turn.round,1);
      assert.deepEqual(p.view.teams.map(team=>team.name),NAMES);
      for(const s of SLOTS) {
        const [cat,...more]=p.view.cats.filter(c=>c.team===s),{cats,looks}=crewOf(s,1);
        assert.equal(more.length,0);
        assert.deepEqual([cat.name,plain(cat.look),cat.alive],[cats[0],looks[0],true]);
      }
    }
    if(round===maps.length-1)break;

    // Another seat is to move when the match ends. The rotation still follows the opening seat.
    for(const sim of sims)sim._endControl();
    await until(table,'second turn',()=>aiming(table)&&table.every(p=>p.view.turn.team!==owner));
    host.ask({netAction:'keep'},0);
    await settle(table);
    for(const sim of sims) {
      const {team}=sim.turn;
      for(const c of sim.cats)if(c.team!==team)Object.assign(c,{alive:false,state:'dead',hp:0});
      sim.teams.forEach((side,i)=>{side.alive=i===team;});
    }
    await until(table,'result',()=>table.every(p=>p.view?.turn.phase==='over'));

    host.ask({netAction:'rematch'},0);
    await until(table,'lobby',()=>table.every(p=>p.net.state==='lobby'),{steps:0,rest:5});
    assert.equal(host.net.code,code);
    for(const [i,p] of table.entries()) {
      assert.equal(p.net.seat,i);
      assert.equal(p.net.rounds,round+1);
      assert.deepEqual(p.net.names,NAMES);
      assert.equal(p.online.bridge,null,'the finished match is still there');
      assert.equal(p.net.agree,i>0);
    }
    for(const guest of guests) {
      assert.equal(host.net.ready,false);
      host.ask({netAction:'start',netLevel:maps[round+1]},0);
      assert.equal(host.net.state,'lobby','started without the consent of seat '+guest.net.seat);
      guest.ask({netAction:'agree'},0);
      await until(table,'mark of seat '+guest.net.seat,()=>!host.net.message.includes(NAMES[guest.net.seat]),{steps:0,rest:5});
    }
    await until(table,'ready room',()=>host.net.ready,{steps:0,rest:5});
  }
});

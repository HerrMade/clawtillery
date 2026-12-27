'use strict';
// System under test: the production Room API, with loopback transport only.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Room}=require('../runtime/Room.cjs');

async function waitForState(check, label) {
  const end=Date.now()+10000;
  while (!check()) {
    if (Date.now()>=end) throw Error('Timed out: '+label);
    await new Promise(resolve=>setTimeout(resolve,10));
  }
}

async function makeLobby(players) {
  const host=new Room({role:'host'}, {players,catsPerTeam:4,level:'tavern',scheme:'standard'},{loopback:true});
  const guests=new Map();
  try { await waitForState(()=>host.state==='lobby','open'); }
  catch(e) { host.close();throw e; }
  const allPlaying=()=>host.state==='play' && [...guests.values()].every(g=>g.state==='play');
  return {
    invite:()=>host.status().code,
    count:()=>host.status().names.filter(Boolean).length,
    publicState:()=>[...guests.values()].map(g=>g.status()),
    async join(code) {
      const guest=new Room({role:'join',code},{sensitivity:1},{loopback:true});
      try {
        await waitForState(()=>['lobby','error','play'].includes(guest.state),'join');
        if (guest.state==='error') {guest.close();return null;}
        assert.ok(guest.seat>0 && !guests.has(guest.seat));
        guests.set(guest.seat,guest);
        return guest.seat;
      } catch(e) {guest.close();throw e;}
    },
    async start() {
      if(!host.start()){assert.equal(host.state,'lobby');return false;}
      await waitForState(allPlaying,'play');
      assert.equal(host.config.catsPerTeam,4);
      return true;
    },
    async reconnect(seat) {
      const guest=guests.get(seat);
      assert.ok(guest.disconnectForTest());
      await waitForState(()=>host.state==='hold','hold');
      await waitForState(allPlaying,'resume');
      assert.deepEqual(guest.config,host.config);
      return guest.seat;
    },
    close() {host.close();for(const guest of guests.values())guest.close();}
  };
}

const SEATS = 4;
const BAD_CODE = 'TEST-UNGUELTIG-0000';

async function openRoom(t) {
  const room = await makeLobby(SEATS);
  t.after(() => room.close());
  return room;
}

function codeOf(room) {
  const code = room.invite();
  assert.ok(typeof code === 'string' && code.length > 0, 'Offene Lobby muss einen Code liefern');
  return code;
}

async function addGuest(room) {
  const seat = await room.join(codeOf(room));
  assert.ok(Number.isInteger(seat), 'Gast muss eine Sitznummer erhalten');
  return seat;
}

async function fillRoom(room) {
  const seats = [];
  while (seats.length < SEATS - 1) seats.push(await addGuest(room));
  assert.strictEqual(room.count(), SEATS);
  return seats;
}

// Boolesche Prüfungen, damit der Code bei Fehlschlag nicht im Testlog landet.
function assertCodeHidden(room, code) {
  const json = JSON.stringify(room.publicState());
  assert.strictEqual(typeof json, 'string', 'Gaststatus muss serialisierbar sein');
  const needle = JSON.stringify(code).slice(1, -1);
  assert.ok(!json.includes(needle), 'Gaststatus darf den Code nicht enthalten');
}

function assertInviteEmpty(room) {
  assert.ok(room.invite() === '', 'Im laufenden Spiel muss invite() leer sein');
}

test('ungültige Einladung wird ohne Nebenwirkung abgelehnt', async (t) => {
  const room = await openRoom(t);
  assert.ok(codeOf(room) !== BAD_CODE, 'Testcode darf nicht dem echten Code entsprechen');
  assert.strictEqual(room.count(), 1);
  assert.strictEqual(await room.join(BAD_CODE), null);
  assert.strictEqual(room.count(), 1);
  await addGuest(room);
  assert.strictEqual(room.count(), 2);
});

test('maximal vier Sitze inklusive Host', async (t) => {
  const room = await openRoom(t);
  const seats = await fillRoom(room);
  assert.strictEqual(new Set(seats).size, SEATS - 1, 'Sitznummern müssen eindeutig sein');
  assert.strictEqual(await room.join(codeOf(room)), null);
  assert.strictEqual(room.count(), SEATS);
});

test('kein Start vor vier besetzten Sitzen', async (t) => {
  const room = await openRoom(t);
  for (let present = 1; present < SEATS; present++) {
    assert.strictEqual(room.count(), present);
    assert.notStrictEqual(await room.start(), true, 'Zu früher Start bei ' + present + ' Sitzen');
    await addGuest(room);
  }
  assert.strictEqual(room.count(), SEATS);
  assert.strictEqual(await room.start(), true);
});

test('Einladungscode bleibt vor und nach dem Start privat', async (t) => {
  const room = await openRoom(t);
  await fillRoom(room);
  const code = codeOf(room);
  assertCodeHidden(room, code);
  assert.strictEqual(await room.start(), true);
  assertInviteEmpty(room);
  assertCodeHidden(room, code);
  assert.strictEqual(await room.join(code), null);
  assert.strictEqual(room.count(), SEATS);
});

test('Gäste behalten beim Reconnect ihren Sitz', async (t) => {
  const room = await openRoom(t);
  const seats = await fillRoom(room);
  const code = codeOf(room);
  assert.strictEqual(await room.start(), true);
  for (const seat of seats) {
    assert.strictEqual(await room.reconnect(seat), seat);
    assert.strictEqual(room.count(), SEATS);
  }
  assertInviteEmpty(room);
  assertCodeHidden(room, code);
});


const dns=require('node:dns');
const {roomLookup}=require('../runtime/Room.cjs');
function simulatedDNS(t,answers,servers=['192.168.10.1','192.168.10.2']) {
  const err=Object.assign(new Error('negative cached reply'),{code:'ENOTFOUND'});
  const selected=[];
  t.mock.method(dns,'lookup',(name,opt,cb)=>cb(err));
  t.mock.method(dns,'getServers',()=>servers);
  t.mock.method(dns.Resolver.prototype,'setServers',ips=>selected.push(...ips));
  t.mock.method(dns.Resolver.prototype,'resolve4',(name,cb)=>cb(null,answers));
  return selected;
}
function answer(name='room.test.ts.net',all=true) {
  return new Promise(resolve=>roomLookup(name,{all},(error,result,family)=>resolve({error,result,family})));
}
test('Funnel: normal DNS is authoritative on success',async t=>{
  t.mock.method(dns,'lookup',(name,opt,cb)=>cb(null,[{address:'100.64.0.5',family:4}]));
  const calls=t.mock.method(dns,'getServers',()=>[]);
  assert.equal((await answer()).result[0].address,'100.64.0.5');
  assert.equal(calls.mock.callCount(),0);
});
test('Funnel: fresh public record on second local resolver, preserve both lookup APIs',async t=>{
  const selected=simulatedDNS(t,['127.0.0.1','1.1.1.1','192.168.1.2','100.100.100.100']);
  assert.deepEqual((await answer()).result,[{address:'1.1.1.1',family:4}]);
  assert.deepEqual(await answer(undefined,false),{error:null,result:'1.1.1.1',family:4});
  assert.deepEqual(selected,['192.168.10.2','192.168.10.2']);
});
test('Funnel: ignore private, shared, invalid and link-local replies',async t=>{
  simulatedDNS(t,['127.0.0.1','192.168.1.2','100.64.2.3','::1','169.254.0.5','not-an-ip','224.0.0.1']);
  assert.equal((await answer()).error.code,'ENOTFOUND');
});
test('Funnel: no external resolver fallback, no cross-network DNS',async t=>{
  const selected=simulatedDNS(t,['1.1.1.1'],['192.168.10.1','1.1.1.1','10.91.3.2']);
  assert.equal((await answer()).error.code,'ENOTFOUND');
  assert.deepEqual(selected,[]);
});
test('Funnel: no secondary lookup for unrelated hostnames',async t=>{
  const selected=simulatedDNS(t,['1.1.1.1']);
  assert.equal((await answer('other.invalid')).error.code,'ENOTFOUND');
  assert.deepEqual(selected,[]);
});

test('login: different simulation versions cannot take a seat; the next guest still joins', async t=>{
  // A second module instance reads a slightly different simulation file. No network
  // messages are manufactured, and no files on disk are changed.
  const source=require.resolve('../runtime/Room.cjs'), fs=require('node:fs');
  const current=require.cache[source], read=fs.readFileSync;
  const shadow=t.mock.method(fs,'readFileSync',function(file,...args) {
    const data=read.call(this,file,...args);
    return String(file).endsWith('Match.cjs') && Buffer.isBuffer(data) ? Buffer.concat([data,Buffer.from('\n')]) : data;
  });
  let Other;
  try { delete require.cache[source];Other=require(source).Room; }
  finally { require.cache[source]=current;shadow.mock.restore(); }
  const lobby=await openRoom(t);
  const old=new Other({role:'join',code:codeOf(lobby)},{},{loopback:true});
  t.after(()=>old.close());
  await waitForState(()=>old.state==='error'||old.state==='lobby','version check');
  assert.equal(old.state,'error');
  assert.match(old.status().message,/Spielversionen/);
  assert.equal(lobby.count(),1);
  assert.equal(await addGuest(lobby),1);
});

test('login: a guest leaving a running game is not blamed on the host', async t=>{
  const host=new Room({role:'host'},{players:3,level:'harbor'},{loopback:true});
  t.after(()=>host.close());
  await waitForState(()=>host.state==='lobby','three player room');
  const join=()=>new Room({role:'join',code:host.status().code},{},{loopback:true});
  const first=join(),second=join();
  t.after(()=>first.close());t.after(()=>second.close());
  await waitForState(()=>host.status().ready,'ready');
  assert.ok(host.start());
  await waitForState(()=>first.state==='play'&&second.state==='play','playing');
  first.close();
  await waitForState(()=>second.state==='error','departure');
  assert.match(second.status().message,/Mitspieler/);
  assert.doesNotMatch(second.status().message,/Gastgeber/);
});

test('network: stalled guest game releases controls despite live socket, then recovers', async t=>{
  const host=new Room({role:'host'},{players:2,level:'bath'},{loopback:true});
  t.after(()=>host.close());
  await waitForState(()=>host.state==='lobby','host');
  const guest=new Room({role:'join',code:host.status().code},{},{loopback:true});
  t.after(()=>guest.close());
  await waitForState(()=>host.status().ready,'ready');
  host.start();
  await waitForState(()=>guest.state==='play','match');
  for(let n=0;n<6;n++)assert.ok(host.publish({first:n,ticks:[{}]}));
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.equal(host.inputStale(1),false);
  await waitForState(()=>host.inputStale(1),'stalled guest');
  assert.equal(host.inputStale(0),false);
  assert.equal(host.state,'play');
  assert.equal(guest.batches().length,6);
  await waitForState(()=>!host.inputStale(1),'progress');
});

for (const why of ['leave','error']) test('online delivery: final board survives guest '+why+' and another reconnect',async t=>{
  const host=new Room({role:'host'},{players:4,level:'tavern'},{loopback:true});
  t.after(()=>host.close());
  await waitForState(()=>host.state==='lobby','host');
  const guests=Array.from({length:3},()=>new Room({role:'join',code:host.status().code},{},{loopback:true}));
  t.after(()=>guests.forEach(g=>g.close()));
  await waitForState(()=>host.status().ready,'full lobby');
  assert.ok(host.start());
  await waitForState(()=>guests.every(g=>g.state==='play'),'start');
  const [leaving,slow,returning]=guests;
  for(let n=0;n<4;n++)assert.ok(host.publish({first:n,ticks:[{}]}));
  host.finishMatch();
  assert.ok(returning.disconnectForTest());
  if(why==='leave')leaving.close();else leaving.fail('test');
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.notEqual(host.state,'error');
  assert.equal(host.delivering,true);
  assert.deepEqual(slow.batches().map(b=>b.first),[0,1,2,3]);
  const seen=[];
  await waitForState(()=>{seen.push(...returning.batches().map(b=>b.first));return seen.length>=4;},'last batches');
  assert.deepEqual(seen,[0,1,2,3]);
  await waitForState(()=>host.state==='error' && slow.ended && returning.ended,'room released after delivery');
  assert.equal(host.delivering,false);
});

test('online input: idle host does not count towards a guest stall',async t=>{
  const host=new Room({role:'host'},{players:2,level:'bath'},{loopback:true});
  t.after(()=>host.close());
  await waitForState(()=>host.state==='lobby','host');
  const guest=new Room({role:'join',code:host.status().code},{},{loopback:true});
  t.after(()=>guest.close());
  await waitForState(()=>host.status().ready,'ready');
  assert.ok(host.start());
  await waitForState(()=>guest.state==='play','match');
  await new Promise(resolve=>setTimeout(resolve,1450));
  for(let n=0;n<4;n++)assert.ok(host.publish({first:n,ticks:[{}]}));
  assert.equal(host.inputStale(1),false);
});

test('guard: report important protection and setup problems without the raw diagnostic', ()=>{
  const {guardHelp}=require('../runtime/Room.cjs');
  for(const [text,match] of [
    ['Tailscale fehlt. Bitte auf dem Host installieren und anmelden.',/installieren/],
    ['Shields Up konnte nicht wiederhergestellt werden.',/Shields Up/],
    ['Tailscale hat keinen gültigen DNS-Namen. Bitte MagicDNS prüfen.',/MagicDNS/],
    ['Tailscale ist offline. Bitte Verbindung und Anmeldung prüfen.',/offline/],
    ['Der Funnel-Port ist für dieses Gerät nicht freigegeben.',/8443/],
    ['Schutz wird noch verwaltet.',/erneut/]
  ]){
    const visible=guardHelp('FAIL '+text+' private-diagnostic');
    assert.match(visible,match);
    assert.ok(!visible.includes('private-diagnostic'));
  }
});

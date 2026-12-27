'use strict';
/* "Die Zeche" in local and online matches. Production Room, Online, Host and simulation, everything on
 * 127.0.0.1 with the loopback adapter of the room. A case only puts cats into place, on every computer in
 * the same tick. Triggers pass through the room as raw keys, and bills come from the simulation. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Online}=require('../runtime/Online.cjs');
const {Host}=require('../runtime/Host.cjs');
const {Room}=require('../runtime/Room.cjs');
const {CT}=globalThis;
assert.ok(CT.Bill,'runtime/core ist nicht synchronisiert, zuerst node Tools/Sync-Core.cjs <Web-Quelle> ausführen');

const LIMIT={timeout:60000},LONG={timeout:240000},IDLE={steps:0,rest:5};
const PUB={level:'tavern',seed:476,scheme:'standard',catsPerTeam:1,cratesPerRound:0,voice:'off',sensitivity:1};
const down=key=>({key,down:true});
const plain=value=>JSON.parse(JSON.stringify(value));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const turn=()=>new Promise(resolve=>setImmediate(resolve));

async function seen(t,what,done,limit=15000) {
  const end=Date.now()+limit;
  while(!done()) {
    t.signal.throwIfAborted();
    if(Date.now()>end)assert.fail('Timeout, '+what);
    await pause(2);
  }
}
// A geometry folder of its own. Whoever uses it is closed first.
function folder(t,close=()=>{}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-zeche-'));
  t.after(()=>{close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});});
  return dir;
}

// ---------------------------------------------------------------- room only
function open(t,net,init) {
  const room=new Room(net,init,{loopback:true});
  t.after(()=>room.close());
  return room;
}
async function enter(t,code,name,tavernBill) {
  const guest=open(t,{role:'join',code},{...PUB,tavernBill,teams:[{name}]});
  await seen(t,'seat for '+name,()=>guest.state==='lobby');
  return guest;
}
// The guests bring a switch of their own. It must never count.
async function fill(t,init,own) {
  const host=open(t,{role:'host'},{...PUB,players:3,...init});
  await seen(t,'open room',()=>host.state==='lobby');
  const {code}=host.status(),guests=[];
  for(const name of ['Gast 1','Gast 2'])guests.push(await enter(t,code,name,own));
  await seen(t,'full room',()=>host.status().ready);
  return {host,guests,code};
}
const shown=rooms=>rooms.map(room=>room.status().tavernBill);
const sealed=rooms=>rooms.map(room=>room.config.tavernBill);
const started=guests=>guests.every(g=>g.state==='play'&&g.config);

test('room: the switch of the host reaches both guests before the start, the packet only has it in the pub',LIMIT,async t=>{
  const pub=CT.Levels.list.findIndex(l=>l.id==='tavern');
  assert.ok(pub>=0);
  for(const [asked,level,seed,wish,active] of [
    [true,'tavern',476,true,true],[false,'tavern',476,false,false],[undefined,'tavern',476,false,false],
    ['true','tavern',476,false,false],[1,'tavern',476,false,false],[true,'harbor',476,true,false],
    [true,'random',pub,true,true],[true,'random',pub+1,true,false]]) {
    const what=`${JSON.stringify(asked)} on ${level} ${seed}`;
    // An online room never plays a mission, whatever else its setup contains.
    const {host,guests}=await fill(t,{level,seed,tavernBill:asked,story:3,mission:2,mode:'crown'},!wish);
    const all=[host,...guests];
    assert.deepEqual(shown(all),[wish,wish,wish],what+', lobby');
    assert.equal(host.start(),true,what);
    await seen(t,'start, '+what,()=>started(guests));
    assert.deepEqual(sealed(all),[active,active,active],what+', start packet');
    assert.deepEqual(shown(all),[active,active,active],what+', match');
    for(const guest of guests)assert.deepEqual(plain(guest.config),plain(host.config),what);
    for(const key of ['story','mission','mode'])assert.ok(!(key in host.config),key+' became part of the match');
    for(const room of all)room.close();
  }
});

test('room: a lost start, other maps and two rematches keep the decision of the host',LIMIT,async t=>{
  const {host,code,guests:[near,far]}=await fill(t,{tavernBill:true},false);
  // The line breaks before the start packet arrives. This guest gets the match with its return.
  assert.equal(host.start(),true);
  assert.ok(far.disconnectForTest());
  assert.equal(far.config,null);
  await seen(t,'return',()=>host.state==='play'&&started([near,far]));
  assert.deepEqual(sealed([host,near,far]),[true,true,true]);
  assert.deepEqual(plain(far.config),plain(host.config));

  const back=async guests=>{
    assert.equal(host.keep(true),true);
    for(let n=0;n<4;n++)assert.ok(host.publish({first:n,ticks:[{}]}));
    host.finishMatch();
    const got=guests.map(()=>0);
    await seen(t,'last batches',()=>{
      guests.forEach((g,i)=>{got[i]+=g.batches().length;});
      return got.every(n=>n===4);
    });
    assert.equal(host.rematch(),true);
    await seen(t,'lobby',()=>[host,...guests].every(room=>room.state==='lobby'));
  };
  const play=async(map,guests)=>{
    for(const g of guests)g.agree();
    await seen(t,'ready room',()=>host.status().ready);
    assert.equal(host.choose(map),true);
    assert.equal(host.start(),true);
    await seen(t,'start on '+map,()=>started(guests));
    assert.equal(host.config.level,map);
    for(const g of guests)assert.deepEqual(plain(g.config),plain(host.config));
  };

  await back([near,far]);
  assert.deepEqual(shown([host,near,far]),[true,true,true],'the rule left with the first match');
  far.close();
  await seen(t,'free seat',()=>host.status().names.filter(Boolean).length===2);
  const fresh=await enter(t,code,'Neu',false),all=[host,near,fresh];
  assert.deepEqual(shown(all),[true,true,true],'a new guest does not see the rule');

  await play('harbor',[near,fresh]);
  assert.deepEqual([sealed(all),shown(all)],[[false,false,false],[false,false,false]],'the rule followed to the harbor');
  await back([near,fresh]);
  assert.deepEqual(shown(all),[true,true,true],'the harbor switched the rule off for good');
  await play('tavern',[near,fresh]);
  assert.deepEqual([sealed(all),shown(all)],[[true,true,true],[true,true,true]]);
});

// ---------------------------------------------------------------- one computer without a room
test('local match: only a free game in the pub has the rule, the campaign never does',LIMIT,t=>{
  for(const [init,on] of [[{tavernBill:true},true],[{tavernBill:true,scheme:'quick'},true],[{},false],
    [{tavernBill:'true'},false],[{tavernBill:true,level:'harbor'},false],[{tavernBill:true,story:1},false]]) {
    const host=new Host(folder(t)),what=JSON.stringify(init);
    host.frame({width:640,height:360,quality:'low',steps:0,inputs:[],init:{...PUB,players:2,...init}});
    assert.strictEqual(host.match.snapshot().bill,on?null:undefined,what);
    const {cfg}=host.match.sim;
    if(init.story)assert.deepEqual([cfg.mission,cfg.tavernBill],[0,undefined],what);
  }
});

// ---------------------------------------------------------------- whole matches
class Peer {
  constructor(t,net,init) {
    this.signal=t.signal;this.host=net.role==='host';
    this.bills=[];       // every bill event this computer has shown in the current match
    this.doomed=false;   // the case expects this match to break off
    this.online=new Online(folder(t,()=>this.online?.close()),{loopback:true});
    this.ask({net,init},0);
  }
  get sim() {return this.online.bridge?.match.sim;}
  get saved() {return this.online.bridge.match.snapshot().bill;}
  get steps() {return this.bills.map(e=>e.action);}
  ask(extra={},steps=8,inputs=[]) {
    this.signal.throwIfAborted();
    const {net}=this.online.frame({width:1280,height:720,quality:'low',steps,inputs,...extra});
    if(!this.doomed)assert.notEqual(net.state,'error',net.message);
    if(net.state==='play')this.bills.push(...plain(this.online.bridge.events.filter(e=>e.e==='bill')));
    return this.net=net;
  }
}
async function pump(table,{steps=8,hostSteps=steps,inputs={}}={}) {
  for(const [seat,p] of table.entries()) {
    p.ask({},p.host?hostSteps:steps,inputs[seat]);
    await turn();await turn();
  }
}
async function until(table,what,done,options={}) {
  const end=Date.now()+60000;
  while(!done()) {
    if(Date.now()>end)
      assert.fail(`Timeout, ${what}: ${table.map(p=>p.net.state+' '+(p.sim?.turn.phase??'no match')).join(' | ')}`);
    await pump(table,options);
    if(options.rest)await pause(options.rest);
  }
}
const digest=({sim:{time,turn:T,teams,bill,broken,cats}})=>plain({time,turn:[T.round,T.team,T.catId,T.phase],bill,broken,
  next:teams.map(team=>team.next),cats:cats.map(c=>[c.id,c.hp,c.alive,c.x,c.y,c.z])});
// The host stands still until every guest has reached the same tick. Then all states are identical.
async function settle(table) {
  const [host,...guests]=table;
  await until(table,'same tick',()=>table.every(p=>p.net.state==='play'&&p.sim.time===host.sim.time),{hostSteps:0,rest:3});
  for(const p of guests)assert.deepEqual(digest(p),digest(host));
}
async function gather(t,seats,init) {
  const host=new Peer(t,{role:'host'},{...PUB,players:seats,teams:[{name:'Wirt'}],...init}),table=[host];
  await until(table,'open lobby',()=>host.net.code,IDLE);
  const {code}=host.net;
  while(table.length<seats) {
    const seat=table.length,guest=new Peer(t,{role:'join',code},
      {...PUB,level:'abbey',tavernBill:!init.tavernBill,teams:[{name:'Gast '+seat}]});
    table.push(guest);
    await until(table,'seat '+seat,()=>guest.net.state==='lobby'&&guest.net.seat===seat,IDLE);
  }
  await until(table,'full lobby',()=>host.net.ready,IDLE);
  for(const p of table) {
    assert.equal(p.net.state,'lobby');
    assert.strictEqual(p.net.tavernBill,init.tavernBill,`seat ${p.net.seat} does not see the decision before the start`);
  }
  return table;
}
async function begin(table,extra={}) {
  table[0].ask({netAction:'start',...extra},0);
  await until(table,'running match',()=>table.every(p=>p.net.state==='play'&&p.sim?.turn.phase==='aim'),{rest:2});
  await settle(table);
}
// A match that has just begun, with or without the rule, looks the same on every computer.
function ruled(table,on) {
  const {config}=table[0].online.room;
  assert.strictEqual(config.tavernBill,on);
  for(const p of table) {
    assert.deepEqual(plain(p.online.room.config),plain(config));
    assert.strictEqual(p.net.tavernBill,on);
    assert.strictEqual(p.sim.cfg.tavernBill,on||undefined);
    assert.strictEqual(p.saved,on?null:undefined);
    assert.deepEqual([p.sim.bill,p.bills],[null,[]],'something of another match is left');
  }
}
const place=p=>p.sim.turn.round+'/'+p.sim.turn.team;
async function pass(table) {
  await settle(table);
  const before=place(table[0]);
  for(const {sim} of table)sim._endControl();
  await until(table,'next turn',()=>table.every(p=>place(p)!==before&&p.sim.turn.phase==='aim'));
  await settle(table);
}
async function turnOf(table,seat) {
  do await pass(table); while(table[0].sim.turn.team!==seat);
}

// Free places on the bar, clear of mugs, bottles, barrels and the loose card.
const SPOTS=[[360,800],[410,800],[460,800],[510,800],[560,850],[640,740],[820,740],
  [360,710],[400,710],[440,710],[480,710],[360,750],[400,750],[440,750],[480,750]];
const mugOf=sim=>sim.level.props.findIndex(p=>p.kind==='stein'&&p.x>800&&Math.abs(p.z-800)<100);
function stage(sim,places) {
  const spots=SPOTS.values();
  for(const c of sim.cats)if(c.alive) {
    const [x,z]=places[c.id]??spots.next().value;
    Object.assign(c,{x,y:sim.terrain.topAt(x,z)+12,z,vx:0,vy:0,vz:0,state:'air',grounded:false});
  }
}
// The active player looks along the bar and pulls the trigger. Only this click crosses the room.
async function pull(table,seat,weapon,places) {
  await settle(table);
  const {team,catId}=table[0].sim.turn;
  assert.equal(team,seat);
  for(const {sim} of table)stage(sim,places);
  await until(table,'cats on their feet',()=>table.every(({sim})=>sim.cats.every(c=>!c.alive||c.grounded)));
  await settle(table);
  for(const {sim} of table) {
    assert.equal(sim.turn.phase,'aim');
    sim.turn.weapon=weapon;
    Object.assign(sim.catById(catId),{yaw:0,pitch:0});
  }
  await pump(table,{inputs:{[seat]:[down('LeftMouseButton')]}});
}
async function shootMug(table,seat) {
  const {sim}=table[0],mug=sim.level.props[mugOf(sim)];
  assert.ok(mug,'no mug on the bar');
  await pull(table,seat,'clawShotgun',{[sim.turn.catId]:[mug.x-130,mug.z]});
}
// The host plays on alone and stops right behind the wanted step, before the network can deliver it.
async function ahead(t,host,what,done) {
  for(let n=0;n<200;n++) {
    await pause(2);
    t.signal.throwIfAborted();
    host.ask();
    if(done())return;
  }
  assert.fail('Timeout, '+what);
}
async function rejoin(t,table,guest) {
  const [host]=table,{room}=host.online;
  assert.equal(room.interrupted,false);
  assert.ok(guest.online.room.disconnectForTest());
  await seen(t,'interruption',()=>room.interrupted);
  assert.equal(host.ask().state,'hold');
  await until(table,'return',()=>table.every(p=>p.net.state==='play'),{rest:5});
  await settle(table);
}
// The active crew wins on every computer in the same tick, then the host leads everybody to the next map.
// Returns the bill events that each computer has shown up to the result.
async function rematch(table,map) {
  const [host,...guests]=table;
  await settle(table);
  host.ask({netAction:'keep'},0);
  const {team}=host.sim.turn;
  for(const {sim} of table) {
    for(const c of sim.cats)if(c.team!==team)Object.assign(c,{alive:false,state:'dead',hp:0});
    sim.teams.forEach((crew,i)=>{crew.alive=i===team;});
  }
  await until(table,'result',()=>table.every(p=>p.sim.turn.phase==='over'));
  const ends=table.map(p=>{assert.equal(p.sim.bill,null,'a bill outlived its match');return p.bills;});
  host.ask({netAction:'rematch'},0);
  await until(table,'way back to the lobby',()=>table.every(p=>p.net.state==='lobby'),IDLE);
  for(const p of table) {
    assert.strictEqual(p.net.tavernBill,true,`seat ${p.net.seat} no longer sees the rule`);
    p.bills=[];
  }
  for(const p of guests)p.ask({netAction:'agree'},0);
  await until(table,'consent',()=>host.net.ready,IDLE);
  await begin(table,{netLevel:map});
  return ends;
}

test('two local guests: a bill survives broken lines, is paid once and ends with its match',LONG,async t=>{
  const table=await gather(t,3,{tavernBill:true}),[host,debtor,witness]=table;
  await begin(table);
  ruled(table,true);
  if(host.sim.turn.team!==1)await turnOf(table,1);

  const id=host.sim.turn.catId,{round}=host.sim.turn;
  await shootMug(table,1);
  await ahead(t,host,'bill of the host',()=>host.sim.bill);
  const owed=plain(host.sim.bill),{amount}=owed;
  assert.deepEqual([owed.owner,amount,owed.dueTeam,owed.dueRound],[id,CT.Bill.AMOUNT,1,round+1]);
  assert.equal(host.bills[0].prop,mugOf(host.sim));
  // The line of the shooter breaks while the bill is still on its way.
  assert.equal(debtor.sim.bill,null,'the guest was not behind');
  await rejoin(t,table,debtor);
  for(const p of table)assert.deepEqual([p.saved,p.steps],[owed,['issue']],'seat '+p.net.seat);

  await turnOf(table,1);
  const before=host.sim.catById(id).hp; // read here, so a hard landing after the blast cannot count
  assert.deepEqual([host.sim.turn.round,host.sim.turn.catId,host.steps],[owed.dueRound,id,['issue']]);
  for(const {sim} of table)sim._endControl();
  await ahead(t,host,'payment of the host',()=>!host.sim.bill);
  assert.deepEqual(plain(witness.sim.bill),owed,'the guest was not behind');
  await rejoin(t,table,witness);
  await turnOf(table,1); // a whole round later nobody has paid again
  for(const p of table) {
    assert.deepEqual([p.saved,p.steps],[null,['issue','pay']],'seat '+p.net.seat);
    assert.deepEqual(p.bills,host.bills);
    assert.equal(p.sim.catById(id).hp,before-amount);
  }

  // Another debt is still open when the match ends.
  const late={serial:9,passes:0,owner:id,amount,dueRound:host.sim.turn.round+1,dueTeam:1};
  for(const p of table) {
    p.bills=[];
    assert.ok(CT.Bill.restore(p.sim,late));
  }
  for(const bills of await rematch(table,'harbor'))
    assert.deepEqual(bills,[{e:'bill',action:'clear',...late,reason:'over'}]);
  ruled(table,false);
  for(const bills of await rematch(table,'tavern'))assert.deepEqual(bills,[]);
  ruled(table,true);
});

test('four teams: a paw hands the bill on, the new owner opens the next turn and pays on every computer',LONG,async t=>{
  const table=await gather(t,4,{tavernBill:true,catsPerTeam:4}),[host]=table,seat=2,rival=3;
  await begin(table);
  ruled(table,true);
  if(host.sim.turn.team!==seat)await turnOf(table,seat);
  const id=host.sim.turn.catId;
  await shootMug(table,seat);
  await until(table,'bill on every computer',()=>table.every(p=>p.sim.bill));
  await turnOf(table,seat);
  assert.equal(host.sim.turn.catId,id,'the debtor does not open the next turn of its crew');

  // Not the cat that would be next anyway, so the change of the queue has to arrive as well.
  const {catIds,next}=host.sim.teams[rival],target=catIds.find(c=>c!==catIds[next]);
  await pull(table,seat,'pawSwipe',{[id]:[720,800],[target]:[742,800]});
  await until(table,'transfer on every computer',()=>table.every(p=>p.sim.bill?.passes===1));
  await pass(table);
  // Read after the knocked cat has landed.
  const [mine,theirs]=[id,target].map(cat=>host.sim.catById(cat).hp),{amount}=host.sim.bill;
  assert.deepEqual([host.sim.turn.team,host.sim.turn.catId,host.steps],[rival,target,['issue','pass']]);
  await pass(table);
  for(const p of table) {
    assert.deepEqual([p.saved,p.steps],[null,['issue','pass','pay']],'seat '+p.net.seat);
    assert.deepEqual(p.bills,host.bills);
    assert.deepEqual([id,target].map(cat=>p.sim.catById(cat).hp),[mine,theirs-amount]);
  }
  assert.deepEqual(host.bills.map(e=>e.owner),[id,target,target]);
});

// Artillery normally has no paw. With a bill, every player must have the same way to send it on.
for (const scheme of ['standard','artillery']) test('four crews of four: a coaster hands the bill over once while its recipient reconnects ('+scheme+')',LONG,async t=>{
  const table=await gather(t,4,{tavernBill:true,catsPerTeam:4,scheme}),[host]=table,seat=2,rival=3;
  await begin(table);
  ruled(table,true);
  for(const p of table){
    assert.equal(p.sim.cats.length,16);
    assert.equal(p.sim.cfg.scheme,scheme);
    assert.deepEqual(p.sim.teams.map(team=>team.ammo.pawSwipe),[-1,-1,-1,-1]);
  }
  if(host.sim.turn.team!==seat)await turnOf(table,seat);
  const debtor=host.sim.turn.catId;
  await shootMug(table,seat);
  await until(table,'one ticket',()=>table.every(p=>p.sim.bill?.owner===debtor));
  await turnOf(table,seat);
  const {catIds,next}=host.sim.teams[rival],target=catIds.find(id=>id!==catIds[next]);
  const {x,z}=host.sim.coaster;
  await pull(table,seat,'pawSwipe',{[debtor]:[x-30,z],[target]:[x+90,z]});
  await until(table,'coaster leaves the paw',()=>CT.Coaster.moving(host.sim),{steps:1,rest:3});
  assert.equal(host.sim.bill.owner,debtor);
  assert.equal(host.sim.coaster.owner,debtor);
  await ahead(t,host,'first contact',()=>host.sim.bill?.passes===1);
  assert.equal(host.sim.bill.owner,target);
  assert.ok(host.sim.coaster.hit.includes(target));
  assert.equal(table[rival].sim.bill.owner,debtor,'the recipient still has to see the pass');
  await rejoin(t,table,table[rival]);
  for(const p of table){
    assert.equal(p.sim.teams[rival].ammo.pawSwipe,-1);
    assert.deepEqual(p.steps,['issue','pass']);
    assert.equal(p.saved.owner,target);
    assert.equal(p.saved.passes,1);
  }
  await pass(table);
  assert.deepEqual([host.sim.turn.team,host.sim.turn.catId],[rival,target]);
  const hp=host.sim.catById(target).hp;
  await pass(table);
  for(const p of table){
    assert.equal(p.saved,null);
    assert.deepEqual(p.steps,['issue','pass','pay']);
    assert.equal(p.sim.catById(target).hp,hp-20);
    assert.deepEqual(p.bills,host.bills);
  }
});

test('comparison: a guest that knows another due round is stopped long before the payment',LONG,async t=>{
  const table=await gather(t,2,{tavernBill:true}),[host,guest]=table;
  await begin(table);
  const {round,team,catId}=host.sim.turn;
  for(const {sim} of table)
    assert.ok(CT.Bill.restore(sim,{serial:1,passes:0,owner:catId,amount:20,dueRound:round+1,dueTeam:team}));
  for(let n=0;n<16;n++)await pump(table); // 128 ticks hold at least two checksums
  await settle(table);

  // Positions, health and stock stay equal. Only the bill itself gives the difference away.
  guest.sim.bill.dueRound++;
  for(const p of table)p.doomed=true;
  for(let n=0;n<40&&guest.net.state!=='error';n++)await pump(table);
  assert.equal(guest.net.state,'error','the different bill went unnoticed');
  assert.match(guest.net.message,/auseinandergelaufen/);
});

for(const [field,change] of [
  ['queue',s=>{s.teams[1].next=(s.teams[1].next+1)%s.teams[1].catIds.length;}],
  ['status',s=>{s.cats[3].charm=!s.cats[3].charm;}],
  ['loot',s=>{s.teams[1].freshLoot.push('catnipCluster');}],
  ['next drop',s=>{s.lootRng();}]
])test('comparison: a difference in '+field+' is detected before use without a bill',LONG,async t=>{
  const table=await gather(t,2,{tavernBill:false,catsPerTeam:4}),[host,guest]=table;
  await begin(table);
  for(let n=0;n<12;n++)await pump(table);
  await settle(table);
  assert.equal(guest.sim.cats.length,8);
  assert.ok(!host.sim.bill&&!guest.sim.bill);
  change(guest.sim);
  for(const p of table)p.doomed=true;
  for(let n=0;n<40&&guest.net.state!=='error';n++)await pump(table);
  assert.equal(guest.net.state,'error','the different '+field+' went unnoticed');
  assert.match(guest.net.message,/auseinandergelaufen/);
});


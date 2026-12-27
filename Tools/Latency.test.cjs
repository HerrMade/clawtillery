'use strict';
/* Four computers with four cats each play one real online match over slow lines.
 * Every guest reaches the loopback room through its own relay in this process. The relay delays the
 * WebSocket bytes but never drops or reorders them: a lost segment is repeated one round trip later
 * and holds up everything behind it, as TCP does. Nothing leaves this machine.
 * While somebody charges, the match runs no faster than real time. In between it is fast-forwarded. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),tcp=require('node:net');
const {createHash}=require('node:crypto');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Online}=require('../runtime/Online.cjs');

const LIMIT={timeout:45000},STEP=20000; // hard stops in ms: whole test, one wait
const LOBBY={steps:0,every:10},REAL={steps:2,every:1000/30},STILL={hostSteps:0,every:5};
const JITTER=[0,.1,.04,.15,.02,.08,.12]; // extra delay as a share of the round trip
const FIRST_LOSS=8;                      // early enough to hit every turn, then at the nominal rate
const CREWS=[
 {name:'Hafenpfoten',cats:['Mio','Luna','Käthe','Tiger'],sensitivity:1,
  local:{voice:'defamily',mixVoices:false,onlyMyLanguage:true,tipsy:false}},
 {name:'Möwenbande',cats:['Kiki','Strolch','Flöckchen','Nero'],sensitivity:1.25,
  local:{voice:'enfamily',mixVoices:false,onlyMyLanguage:false,tipsy:false}},
 {name:'Dachkatzen',cats:['Paula','Socke','Motte','Rudi'],sensitivity:.5,
  local:{voice:'esfamily',mixVoices:false,onlyMyLanguage:false,tipsy:false}},
 {name:'Mondkrallen',cats:['Zora','Krümel','Anton','Ida'],sensitivity:2,
  local:{voice:'at',mixVoices:true,onlyMyLanguage:true,tipsy:true}}
];
// Events that have to be the same on every computer, with their shared fields.
const FACTS={turn:['team','catId','round'],fire:['weapon','catId','power','x','y','z','yaw','pitch'],
 boom:['weapon','sourceId','x','y','z','r'],dmg:['catId','sourceId','amount'],die:['catId'],drown:['catId']};

const down=key=>({key,down:true}),up=key=>({key,down:false});
const CLICK=[down('LeftMouseButton'),up('LeftMouseButton')];
const breathe=()=>new Promise(resolve=>setImmediate(resolve));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const plain=value=>JSON.parse(JSON.stringify(value));
const pick=(from,keys)=>Object.fromEntries(keys.filter(k=>from[k]!==undefined).map(k=>[k,from[k]]));
const command=c=>plain(pick(c,['round','team','catId','inputs']));

// ------------------------------------------------------------ simulated line
const profile=(rtt,loss)=>({rtt,loss,segments:0,lost:0});

// One direction. It outlives a reconnect, each connection has its own queue.
class Flow {
 constructor() {this.set(profile(0,0));}
 set(weather) {this.weather=weather;this.count=0;this.next=weather.loss?FIRST_LOSS:Infinity;}
 // The next segment is the lost one.
 lose() {if(this.weather.loss)this.next=this.count+1;}
 delay() {
  const {weather}=this,{rtt,loss}=weather;
  this.count++;weather.segments++;
  const once=rtt*(.5+JITTER[this.count%JITTER.length]);
  if(this.count<this.next)return once;
  this.next=this.count+Math.round(1/loss);weather.lost++;
  return once+rtt;
 }
 carry(from,to) {
  const queue=[];
  let timer=null,due=0,over=false;
  const deliver=()=>{
   timer=null;
   while(queue.length&&queue[0].due<=performance.now()) {
    const {chunk}=queue.shift();
    if(to.destroyed)continue;
    if(!chunk)to.end();
    else if(to.writable)to.write(chunk);
   }
   if(queue.length)timer=setTimeout(deliver,Math.ceil(queue[0].due-performance.now()));
  };
  const add=(chunk,ms)=>{
   due=Math.max(due,performance.now()+ms); // nothing overtakes
   queue.push({chunk,due});
   if(!timer)deliver();
  };
  const finish=()=>{if(!over){over=true;add(null,0);}};
  from.on('data',chunk=>add(chunk,this.delay()));
  from.on('end',finish);
  from.on('close',finish);
  to.on('close',()=>{clearTimeout(timer);timer=null;queue.length=0;});
 }
}

// The route of one guest to the host.
class Line {
 constructor(t) {
  this.up=new Flow();this.down=new Flow();
  this.links=0;this.sockets=new Set();
  this.server=tcp.createServer({allowHalfOpen:true},guest=>this.join(guest));
  t.after(()=>this.close());
 }
 // Returns the invitation with the port of this relay.
 async open(code) {
  const [tag,port,key]=code.split('.');
  this.port=Number(port);
  await new Promise((resolve,reject)=>{
   this.server.once('error',reject);
   this.server.listen(0,'127.0.0.1',resolve);
  });
  return [tag,this.server.address().port,key].join('.');
 }
 join(guest) {
  const host=tcp.connect({port:this.port,host:'127.0.0.1',allowHalfOpen:true});
  this.links++;
  for(const socket of [guest,host]) {
   this.sockets.add(socket);
   socket.setNoDelay(true);
   socket.on('error',()=>{}); // close always follows
   socket.on('close',()=>this.sockets.delete(socket));
  }
  this.up.carry(guest,host);this.down.carry(host,guest);
 }
 set(weather) {this.up.set(weather);this.down.set(weather);}
 close() {
  this.server.close();
  for(const socket of this.sockets)socket.destroy();
 }
}

// ------------------------------------------------------------ one computer
class Peer {
 constructor(t,net,crew,line=null) {
  Object.assign(this,{crew,line,signal:t.signal,host:net.role==='host',net:null,view:null,
   story:[],sent:[],heard:[],received:[],lines:0});
  this.dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-latency-'));
  t.after(()=>this.close());
  this.online=new Online(this.dir,{loopback:true});
  this.ask({net,init:{players:4,catsPerTeam:4,level:'tavern',scheme:'standard',seed:476,...crew.local,
   teams:[{name:crew.name,color:[.9,.2,.1],cats:[...crew.cats],looks:[]}],sensitivity:crew.sensitivity}});
  this.tap();
 }
 // Notes what crosses the border between the match and its room, without changing it.
 tap() {
  const {room}=this.online,{control,controls,batches}=room;
  room.control=c=>{
   const ok=control.call(room,c);
   if(ok)this.sent.push(command(c));
   return ok;
  };
  room.controls=()=>{
   const list=controls.call(room);
   this.heard.push(...list.map(command));
   return list;
  };
  room.batches=()=>{
   const list=batches.call(room);
   this.received.push(...list.map(b=>[b.first,b.ticks.length]));
   return list;
  };
 }
 ask(extra={},steps=0,inputs=[]) {
  this.signal.throwIfAborted();
  const f=this.online.frame({width:1280,height:720,quality:'low',steps,inputs,...extra});
  this.net=f.net;
  assert.notEqual(f.net.state,'error',`seat ${f.net.seat}: ${f.net.message}`);
  if(f.net.state!=='play'||!f.cats)return;
  this.view=f;
  if(f.voice)this.lines++;
  for(const e of this.online.bridge.events)if(FACTS[e.e])this.story.push(plain(pick(e,['e',...FACTS[e.e]])));
 }
 get shots() {return this.story.filter(({e})=>e==='fire');}
 close() {
  try {this.online?.close();}
  finally {fs.rmSync(this.dir,{recursive:true,force:true,maxRetries:3});}
 }
}

// ------------------------------------------------------------ playing
function describe({net,view,line}) {
 const {rtt,loss}=line?.up.weather??{};
 return `seat ${net.seat} ${net.state} ${view?view.turn.phase+' t='+view.time.toFixed(2):'no scene'}`+
  (line?` ${rtt} ms ${100*loss} %`:'');
}
// One frame on every computer. The event loop runs in between, so sockets and relays can work.
async function round(table,{steps=8,hostSteps=steps,every=0,inputs={},after}={}) {
 const start=performance.now();
 for(const [seat,peer] of table.entries()) {
  peer.ask({},peer.host?hostSteps:steps,inputs[seat]);
  after?.(peer);
  await breathe();await breathe();
 }
 const rest=start+every-performance.now();
 if(rest>0)await pause(rest);
}
async function until(table,what,done,options) {
 const end=performance.now()+STEP;
 while(!done()) {
  if(performance.now()>end)assert.fail(`Timeout, ${what}: ${table.map(describe).join(' | ')}`);
  await round(table,options);
 }
}
async function gather(t) {
 const host=new Peer(t,{role:'host'},CREWS[0]),table=[host];
 await until(table,'open lobby',()=>host.net.state==='lobby'&&host.net.code,LOBBY);
 for(const crew of CREWS.slice(1)) {
  const line=new Line(t),code=await line.open(host.net.code);
  table.push(new Peer(t,{role:'join',code},crew,line));
 }
 await until(table,'full lobby',()=>host.net.ready&&table.every(p=>p.net.state==='lobby'&&
  p.net.names.filter(Boolean).length===table.length),LOBBY);
 table.sort((a,b)=>a.net.seat-b.net.seat);
 assert.deepEqual(table.map(p=>p.net.seat),[0,1,2,3]);
 host.ask({netAction:'start'});
 await until(table,'match start',()=>table.every(p=>p.view),LOBBY);
 return table;
}

const active=table=>table.findIndex(p=>p.net.mine);
// Next seat to aim. The host then stands still until every guest has replayed the same tick.
async function aiming(table,previous=-1) {
 await until(table,'next aim phase',()=>table.every(p=>p.net.state==='play'&&p.view.turn.phase==='aim')&&
  table.filter(p=>p.net.mine).length===1&&active(table)!==previous);
 await until(table,'same tick',()=>table.every(p=>p.net.state==='play'&&p.view.time===table[0].view.time),STILL);
 return active(table);
}
// The whole shared state straight from the simulation, craters included. Only the picture is local.
function state(p) {
 const {match}=p.online.bridge,{ui,paused,...shared}=match.snapshot();
 return {...shared,tick:p.online.tick,terrain:createHash('sha256').update(match.sim.terrain.d).digest('hex')};
}
function compare(table) {
 const [first,...others]=table.map(state);
 others.forEach((other,i)=>{
  for(const key of Object.keys(first))
   assert.deepEqual(other[key],first[key],`seat ${i+1} differs from the host in ${key}`);
  assert.deepEqual(table[i+1].story,table[0].story,`seat ${i+1} saw other events than the host`);
 });
 return first;
}

/* One shot at the own feet. The release is the segment that gets lost, and an impatient second click
 * follows while the shot is not visible yet. With cut the line of the shooter also breaks in the very
 * moment the shot leaves the host, so the shot has to be sent again after the rejoin. */
async function shoot(table,seat,own,cut) {
 const host=table[0],shooter=table[seat],{line}=shooter,base=host.shots.length,links=line?.links;
 const play=inputs=>round(table,{...REAL,inputs:{[seat]:inputs}}),dy=100/shooter.crew.sensitivity;
 const pressed=performance.now();
 await play([down('Q'),...Array.from({length:4},()=>({dx:0,dy})),down('LeftMouseButton')]);
 await until(table,'charge on the screen of the shooter',()=>shooter.view.turn.charging,REAL);
 const wait=performance.now()-pressed;
 if(own)assert.ok(wait>=own.rtt,`the line answered after ${wait} ms instead of ${own.rtt}`);
 for(let n=0;n<2;n++)await play([]);

 line?.up.lose();
 await play([up('LeftMouseButton'),up('Q')]);
 if(cut) {
  let dropped=false;
  const after=peer=>{
   if(dropped||peer!==host||host.shots.length===base)return;
   dropped=true;
   assert.equal(shooter.shots.length,base,'the shot was visible before it was sent');
   assert.ok(shooter.online.room.disconnectForTest());
  };
  await until(table,'shot and broken line',()=>dropped,{...REAL,after});
  await until(table,'return of the shooter',()=>line.links>links&&table.every(p=>p.net.state==='play'),REAL);
 }
 await play(CLICK);
 await until(table,'shot of the host',()=>host.shots.length>base,REAL);
 await until(table,'shot on every computer',()=>table.every(p=>p.shots.length>base));
 return wait;
}

test('online latency: 4x4 cats at 0/60/120/200 ms and 0-3 % loss stay identical and fire once',LIMIT,async t=>{
 const began=performance.now(),table=await gather(t),[host,...guests]=table;

 // Language, voices and filter stay on each computer. The shared setup does not mention them.
 for(const p of table) {
  const {cast}=p.online.bridge,{voice,...options}=p.crew.local;
  assert.equal(cast.bank,voice);
  assert.deepEqual(cast.opts,options);
  assert.deepEqual(plain(p.online.room.config),plain(host.online.room.config));
  assert.equal(p.view.cats.length,16);
 }
 for(const key of ['voice','mixVoices','onlyMyLanguage','tipsy'])
  assert.ok(!(key in host.online.room.config),key+' crossed the network');
 const banks=table.map(p=>p.online.bridge.clips);
 if(banks.every(Boolean))assert.equal(new Set(banks.map(b=>b.get('v0_0')?.data)).size,4,'two computers share a language');
 else t.diagnostic('voice files are missing here, only the settings differ');

 // Every guest shoots once, over the worst line first. The others watch over the remaining lines.
 const weather=[profile(0,0),profile(60,.01),profile(120,.02),profile(200,.03)],worst=[...weather].reverse();
 const seats=[];
 let seat=await aiming(table),before=compare(table);
 const {terrain}=before;
 for(let n=0;n<4;n++) {
  assert.ok(!seats.includes(seat),'a seat was skipped');
  seats.push(seat);
  const own=seat?worst.shift():null,rest=weather.filter(w=>w!==own),cut=own?.rtt===120;
  guests.filter(p=>p!==table[seat]).forEach((p,i)=>p.line.set(rest[(n+i)%rest.length]));
  if(own)table[seat].line.set(own);

  const base=host.shots.length,wait=await shoot(table,seat,own,cut);
  const next=await aiming(table,seat),after=compare(table),shots=host.shots.slice(base);
  assert.equal(shots.length,1,'one trigger pull has to give one shot');
  assert.equal(shots[0].catId,before.active);
  assert.ok(shots[0].power<1,'the release came too late and the shot went off at full power');
  assert.ok(after.time>before.time);
  t.diagnostic(`seat ${seat+1}, ${own?`${own.rtt} ms, ${100*own.loss} % loss`:'host'}${cut?', line cut':''}: `+
   `charge visible after ${Math.round(wait)} ms, power ${shots[0].power.toFixed(2)}`);
  seat=next;before=after;
 }
 assert.notEqual(before.terrain,terrain,'no shot left a crater');

 // Nothing lost, nothing twice, nothing out of order, in both directions.
 await until(table,'last inputs',()=>host.heard.length>=guests.reduce((sum,p)=>sum+p.sent.length,0),STILL);
 for(const p of guests) {
  const {seat:own}=p.net;
  assert.ok(p.sent.length>0);
  assert.deepEqual(host.heard.filter(c=>c.team===own),p.sent,`inputs of seat ${own} were lost or repeated`);
  let tick=0;
  for(const [first,count] of p.received) {
   assert.equal(first,tick,`gap or repetition in the ticks of seat ${own}`);
   tick+=count;
  }
  assert.equal(tick,host.online.tick);
 }
 compare(table);
 assert.equal(host.shots.length,4);
 assert.deepEqual(guests.map(p=>p.line.links).sort(),[1,1,2],'only the cut line may reconnect');
 for(const {rtt,loss,segments,lost} of weather) {
  assert.ok(segments>0,`nobody used the line with ${rtt} ms`);
  assert.equal(lost>0,loss>0,`wrong repetitions at ${rtt} ms`);
 }
 t.diagnostic('repeated segments: '+weather.map(w=>`${w.lost} of ${w.segments} at ${w.rtt} ms`).join(', '));
 t.diagnostic(`voice lines per seat ${table.map(p=>p.lines).join('/')}, ${Math.round(performance.now()-began)} ms in total`);
});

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
// Each invocation starts a separate room. Default is the standard evening from the review.
const scheme=process.argv.includes('--craze')?'cratecraze':process.argv.includes('--quick')?'quick':process.argv.includes('--crates')?'cratechaos':'standard';
const rareCrates=!process.argv.includes('--no-rare');
const itinerary=process.argv.includes('--courtyards')?['casa','hdorf']:
  process.argv.includes('--region')?['hirnsdorf','graz','schloss','weedshop','casa','hdorf','b54','tankstelle']:
  process.argv.includes('--all')?['tavern','market','rooftops','harbor','pirates','bath','lounge','winter','backyard','kitchen','aquarium','abbey','orbit','hirnsdorf','graz','schloss','weedshop','casa','hdorf','b54','tankstelle']:['tavern','market','rooftops'];
async function gather(t,relay){
  const opts={players:4,catsPerTeam:4,voice:'defamily',level:itinerary[0],scheme,tideRule:scheme==='quick'?'points':'draw',tavernBill:scheme==='quick'};
  if(scheme==='cratecraze')opts.rareCrates=rareCrates;
  const host=new Peer(t,{role:'host',keep:true},'Hafenpfoten',opts),table=[host];
  await until(table,'open lobby',()=>host.net.code,{steps:0,rest:5});
  const code=host.net.code;
  for(const [i,voice] of ['enroast','escartoon','at'].entries()){
    const name=['Union','Gatitos','Theke'][i];
    const looks=Array.from({length:4},(_,j)=>({voice:j,dub:2+i*4+j}));
    const seats={...opts,voice,tipsy:true,mixVoices:true,teams:[{name,cats:['Felix','Mio','Leni','Fritz'],looks}]};
    const link=i===2&&relay?await relay(code):code;
    table.push(new Peer(t,{role:'join',code:link},name,seats));
    await until(table,'joined',()=>table.at(-1).net.state==='lobby',{steps:0,rest:5});
  }
  await until(table,'full lobby',()=>host.net.ready,{steps:0,rest:5});
  const sync=async()=>{
    await until(table,'everyone at same tick',()=>table.every(p=>p.view.time===host.view.time),{hostSteps:0,rest:6});
    for(const p of table)assert.deepEqual(digest(p.view),digest(host.view));
  };
  return {table,sync,host,code};
}
if(!process.argv.includes('--gaps'))test('4x4 lobby: full matches, one invitation, verify every peer at every turn boundary',{timeout:1800000},async t=>{
  const {table,sync,host,code}=await gather(t);
  let first;
  for(const [round,map] of itinerary.entries()){
    await launch(table,round?{netLevel:map}:{});await sync();
    const owner=host.online.bridge.match.sim.turn.team;
    if(round===0)first=owner;
    assert.equal(owner,(first+round)%4,'first team after rematch');
    for(const [i,p] of table.entries()){
      assert.equal(p.view.level,map);assert.equal(p.view.cats.length,16);
      const bridge=p.online.bridge;
      assert.equal(bridge.match.sim.cfg.scheme,scheme);
      if(scheme==='cratecraze')assert.equal(bridge.match.sim.cfg.rareCrates!==false,rareCrates);
      assert.equal(bridge.cast.bank,['defamily','enroast','escartoon','at'][i]);
      assert.equal(bridge.match.sim.cats.filter(c=>c.look?.dub>=2).length,12);
    }

    assert.ok(host.net.kept);
    let active='',armed=false,sent=false,begin=0,shots=0,turns=0,settled=0,damage=0,firstShot=0;
    for(let i=0;i<10500;i++){
      const s=host.online.bridge.match.sim,T=s.turn;
      if(T.phase==='over')break;
      const inputs=table.map(()=>[]),now=T.round+'/'+T.catId;
      if(T.phase==='aim'&&now!==active){
        if(now!==active)await sync();
        active=now;begin=s.time;armed=false;sent=false;turns++;settled++;
      }
      const mine=table.findIndex(p=>p.net.mine);
      if(mine>=0&&T.phase==='aim'&&s.time>begin+.23){
        if(!armed){
          inputs[mine]=[down('Q'),{dx:T.round%2?25:-24,dy:[305,405,155,360][T.round%4]},down('LeftMouseButton')];
          armed=true;firstShot=s.time;
        }else if(!sent&&T.charging&&s.time>firstShot+.53){
          inputs[mine]=[up('LeftMouseButton'),up('Q')];sent=true;
        }
      }
      await pump(table,{inputs});
      for(const event of host.online.bridge.events){
        if(event.e==='fire')shots++;
        if(event.e==='dmg')damage+=event.loss;
      }
    }
    await sync();
    console.log("run",map,host.view.time,host.view.turn.phase,turns,shots,damage);
    assert.equal(host.view.turn.phase,'over');
    assert.ok(shots>=4&&shots<=turns,'one trigger per turn '+shots+'/'+turns);
    for(const p of table){
      assert.equal(p.view.roundReport,host.view.roundReport);
      assert.equal(p.view.turn.winner,host.view.turn.winner);
    }
    t.diagnostic(JSON.stringify({scheme,map,owner,shots,turns,damage,checks:settled,time:host.view.time,rounds:host.view.turn.round,winner:host.view.turn.winner,report:host.view.roundReport}));
    if(round===itinerary.length-1)break;
    host.ask({netAction:'rematch'},0);
    await until(table,'back at lobby',()=>table.every(p=>p.net.state==='lobby'),{steps:0,rest:6});
    assert.equal(host.net.code,code);assert.equal(host.net.ready,false);
    for(const p of table.slice(1))p.ask({netAction:'agree'},0);
    await until(table,'all ready',()=>host.net.ready,{steps:0,rest:5});
  }
});
// Optional wall-clock regression. A test-only local relay isolates one guest. No changes to the room timer,
// to the invitation key, or to the other three connections. Start with node Tools/Serie77.cjs --gaps.
if(process.argv.includes('--gaps'))test('4x4 lobby: 10 s and 40 s return, 55 s fallback to a smaller lobby',{timeout:180000},async t=>{
  const net=require('node:net'),sockets=new Set();
  let stopped=false;
  async function relay(code){
    const [prefix,port,key]=code.split('.');
    assert.equal(prefix,'CLAWTEST1');
    const loop='127.0.0.1';
    const proxy=net.createServer(g=>{
      if(stopped)return g.destroy();
      const h=net.connect(Number(port),loop);
      for(const s of [h,g]){
        sockets.add(s);
        s.on('error',()=>s.destroy());
        s.on('close',()=>{sockets.delete(s);g.destroy();h.destroy()});
      }
      g.pipe(h).pipe(g);
    });
    t.after(()=>{proxy.close();for(const s of sockets)s.destroy()});
    await new Promise((ok,no)=>proxy.once('error',no).listen(0,loop,ok));
    return [prefix,proxy.address().port,key].join('.');
  }
  const {table,sync,host}=await gather(t,relay);
  await launch(table);await sync();
  const rest=table.slice(0,3),guest=table[3],seat=guest.net.seat;
  for(const ms of [10000,40000,55000]){
    const before=digest(host.view);
    stopped=true;
    const began=Date.now();
    for(const s of sockets)s.destroy();
    await until(table,'hold',()=>table.every(p=>p.net.state==='hold'),{steps:0,rest:10});
    while(Date.now()-began<ms){
      // A guest past its grace period receives a terminal error. It cannot inherit a seat.
      if(ms===55000&&guest.net.state!=='error')guest.net=guest.online.frame({width:1280,height:720,quality:'low',steps:0,inputs:[]}).net;
      await pump(ms===55000?rest:table,{steps:2});
      if(Date.now()-began<44000){
        assert.equal(host.net.state,'hold');assert.deepEqual(digest(host.view),before);
      }
      await pause(40);
    }
    stopped=false;
    if(ms<45000){
      await until(table,'return',()=>table.every(p=>p.net.state==='play'),{steps:0,rest:12});
      await sync();assert.equal(guest.net.seat,seat);assert.deepEqual(digest(host.view),before);
      await pump(table,{steps:3});await sync();
      assert.ok(host.view.time>before.time);
      console.log(ms,'ms outage, recovered after',Date.now()-began,'ms, seat',seat);
    }else{
      assert.equal(guest.net.state,'error');
      assert.ok(rest.every(p=>p.net.state==='lobby'));
      host.ask({netAction:'trim3'},0);
      await until(rest,'three seats',()=>rest.every(p=>p.net.players===3),{steps:0,rest:10});
      assert.ok(!host.net.ready);
      for(const p of rest.slice(1))p.ask({netAction:'agree'},0);
      await until(rest,'new votes',()=>host.net.ready,{steps:0,rest:10});
      await launch(rest);assert.equal(host.view.cats.length,12);assert.equal(host.view.teams.length,3);
      console.log(ms,'ms outage, new vote and three teams of four');
    }
  }
});

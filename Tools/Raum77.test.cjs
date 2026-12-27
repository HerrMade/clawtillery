'use strict';
// Four real Room transports on loopback. Nothing is published or read from player profiles.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {Room}=require('../runtime/Room.cjs')
async function until(done){
 const end=Date.now()+10000
 while(!done()){if(Date.now()>end)assert.fail('Timeout waiting for lobby');await new Promise(r=>setTimeout(r,10))}
}
async function group(t,keep=true,tideRule='draw'){
 function make(net,init){const r=new Room(net,init,{loopback:true});t.after(()=>r.close());return r}
 const host=make({role:'host',keep},{players:4,catsPerTeam:4,level:'tavern',scheme:'standard',seed:476,tideRule})
 await until(()=>host.state==='lobby')
 const {code}=host.status()
 assert.equal(host.status().link,'shared')
 const guests=[]
 for(let i=1;i<4;i++){
  const g=make({role:'join',code},{teams:[{name:'Gast '+i}],sensitivity:i/2})
  guests.push(g)
  await until(()=>g.state==='lobby')
  assert.equal(g.seat,i)
  assert.equal(host.status().link,'guest')
 }
 await until(()=>host.status().ready)
 return {host,guests,code}
}
test('four seats see the opt-in flood tiebreaker before agreeing and in the sealed match',async t=>{
 const {host,guests}=await group(t,true,'points');
 assert.ok(host.status().tidePoints);
 await until(()=>guests.every(g=>g.status().tidePoints));
 assert(host.start());
 await until(()=>guests.every(g=>g.config));
 for(const r of [host,...guests])assert.equal(r.config.tideRule,'points');
});
async function consent(host,guests){
 await until(()=>guests.every(g=>g.status().agree))
 assert.equal(host.start(),false)
 for(const g of guests)assert(g.agree())
 await until(()=>host.status().ready)
 assert(host.start())
 await until(()=>guests.every(g=>g.config))
 for(const g of guests)assert.deepEqual(g.config,host.config)
}
test('four to three to two seats without reusing stale consent, a second code or a missing team',async t=>{
 const {host,guests:[a,b,c],code}=await group(t)
 assert(!host.compact(3));assert(!a.compact(3))
 b.close()
 await until(()=>host.status().compact===3)
 assert(!host.compact(2))
 assert(host.compact(3))
 await until(()=>c.seat===2&&c.status().players===3)
 assert.equal(host.status().code,code)
 assert.match(c.status().message,/^Die Plätze wurden neu verteilt\./)
 await consent(host,[a,c])
 assert.equal(host.config.catsPerTeam,4)
 assert.deepEqual(host.config.sensitivities.slice(1),[.5,1.5])
 assert(!host.compact(2))
 a.close()
 await until(()=>c.state==='lobby'&&host.status().compact===2)
 assert(host.status().left>0&&host.status().left<=120)
 assert(host.compact(2))
 await until(()=>c.seat===1)
 assert.equal(host.status().code,code)
 await consent(host,[c])
 assert.equal(host.config.players,2)
 assert.equal(host.config.sensitivities[1],1.5)
})
test('one opt-in opens three consecutive four-player matches with renewed consent',async t=>{
 const {host,guests,code}=await group(t)
 assert(host.start())
 for(const map of ['market','rooftops']){
  await until(()=>guests.every(g=>g.config))
  assert(host.status().kept)
  host.finishMatch(0)
  assert(host.delivering)
  assert(host.status().left>0&&host.status().left<=120)
  assert(host.rematch())
  await until(()=>guests.every(g=>g.state==='lobby'))
  assert(host.choose(map))
  assert.equal(host.status().code,code)
  await consent(host,guests)
  assert.equal(host.config.level,map)
 }
 host.finishMatch(1)
 assert(host.keep(false))
 await until(()=>host.state==='error')
 assert(!host.status().code)
})
// Fake clock for every room opened afterwards, as in Rejoin.test.cjs. One beat is two seconds, the most a
// room accepts at once. Sockets and retries stay in real time, a dropped guest tries again after 250 ms.
function clock(t){
 const beats=new Map(),every=setInterval,stop=clearInterval
 let now=Math.ceil(performance.now())
 t.mock.method(performance,'now',()=>now)
 t.mock.method(globalThis,'setInterval',(job,ms,...rest)=>{
  if(ms!==1000)return every(job,ms,...rest)
  const id={unref:()=>id}
  beats.set(id,job)
  return id
 })
 t.mock.method(globalThis,'clearInterval',id=>{if(!beats.delete(id))stop(id)})
 return async seconds=>{
  for(let n=0;n<seconds;n+=2){
   now+=2000
   for(const job of [...beats.values()])job()
   await new Promise(r=>setTimeout(r,10)) // ping and pong
  }
 }
}
test('guests leave during a hold: the missing middle guest keeps its seat, its time and its team',async t=>{
 const pass=clock(t),{host,guests:[a,b,c],code}=await group(t)
 assert(host.start())
 await until(()=>[a,b,c].every(g=>g.config))
 assert(b.disconnectForTest())
 await until(()=>host.state==='hold')
 a.close()
 await until(()=>host.state==='lobby')
 // Leaving must not cut the promised 45 seconds of somebody else down to the 15 of a lobby.
 assert.equal(host.status().message,'Partie abgebrochen. Gast 2 ist getrennt. Der Platz bleibt noch 45 s reserviert.')
 assert.equal(host.status().compact,0)
 assert(!host.compact(3))
 await until(()=>/^Die Partie wurde abgebrochen\./.test(c.status().message)&&c.status().left===120)
 await pass(20)
 await until(()=>b.state==='lobby'&&host.status().compact===3)
 assert.equal(b.seat,2)
 assert(host.compact(3))
 await until(()=>b.seat===1&&c.seat===2)
 await consent(host,[b,c])
 assert.deepEqual(host.config.sensitivities.slice(1),[1,1.5])

 // Now only the missing guest is left. Its time is not over, so the kept room waits in the lobby.
 assert(b.disconnectForTest())
 await until(()=>host.state==='hold')
 c.close()
 await until(()=>host.state==='lobby')
 await until(()=>b.state==='lobby'&&host.status().compact===2)
 assert.equal(b.seat,1)
 assert.match(host.status().message,/^Partie abgebrochen\./)
 assert(host.compact(2))
 // The mark that is missing now counts more than the old notice, see StartLock in ClawLobby.cpp.
 assert.equal(host.status().message,'Warte auf die Zusage von Gast 2 …')
 await until(()=>b.status().players===2)
 assert.equal(host.status().code,code)
 await consent(host,[b])
 assert.equal(host.config.players,2)
 assert.equal(host.config.sensitivities[1],1)
})
test('guests leave behind the result: the rest closes ranks and the opening team moves on',async t=>{
 const {host,guests:[a,b,c]}=await group(t)
 assert(host.start())
 await until(()=>[a,b,c].every(g=>g.config))
 host.finishMatch(1)
 b.close()
 await new Promise(r=>setTimeout(r,100)) // the goodbye arrives while the result is still open
 assert(host.delivering)
 assert(host.rematch())
 await until(()=>host.status().compact===3)
 assert(host.compact(3))
 await until(()=>c.seat===2&&[a,c].every(g=>g.status().players===3))
 await consent(host,[a,c])
 // Seat 2 would have opened. It is empty, so the next team in line does and now sits there.
 assert.equal(host.config.startSeat,2)
 assert.deepEqual(host.config.sensitivities.slice(1),[.5,1.5])
})
test('an aborted match keeps the room for two minutes at most and names the reason',async t=>{
 const pass=clock(t),{host,guests:[a,...rest]}=await group(t)
 assert(host.start())
 await until(()=>[a,...rest].every(g=>g.config))
 a.close()
 await until(()=>rest.every(g=>g.status().left===120))
 await pass(118)
 assert.equal(host.state,'lobby')
 for(const r of [host,...rest])assert.equal(r.status().left,2)
 await pass(2)
 assert.equal(host.state,'error')
 assert.match(host.status().message,/abgelaufen/)
 assert.equal(host.status().code,'')
 await until(()=>rest.every(g=>g.state==='error'))
})
test('no prior consent, no extra exposure when a guest leaves',async t=>{
 const {host,guests}=await group(t,false)
 assert(host.start())
 await until(()=>guests.every(g=>g.config))
 guests[0].close()
 await until(()=>host.state==='error')
 assert.equal(host.status().code,'')
})

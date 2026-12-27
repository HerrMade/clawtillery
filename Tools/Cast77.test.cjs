'use strict';
/* What the cats say next: greetings, shared pools and their refill, for every pack and many seeds.
 * Real Cast, roles and captions, and a real Host for the last test. Only the recordings are stand-ins of
 * one second, one for every caption of a combat bank. No voice file is read. */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {banks,roles}=require('../runtime/VoiceBanks.json');
const TEXT=require('../runtime/VoiceText.json');

test('local family preference filters every fixed guest role, mixture and package including tipsy overrides',()=>{
 const allowed=new Set(banks.filter(b=>b.safe).map(b=>b.id));
 assert.equal(allowed.size,9);
 for(const {id} of banks)for(const onlyMyLanguage of [true,false]){
   const a=cast(id,{familyOnly:true,mixVoices:true,onlyMyLanguage,tipsy:true},'tavern');
   assert.ok(allowed.has(a.bank),id);
   for(let dub=0;dub<roles.length+2;dub++)for(const c of crew(dub)){
     const pick=a.actor(c);
     assert.ok(allowed.has(pick),id+'/'+dub+'/'+pick);
   }
 }
});

function clip(name) {
  const head=Buffer.alloc(44);
  head.write('OggS',0,'latin1');
  head.writeBigUInt64LE(24000n,6);
  head[39]=1;
  head.writeUInt32LE(24000,40);
  return Buffer.concat([head,Buffer.from(name)]).toString('base64');
}
const read=fs.readFileSync,shelf=new Map();
fs.readFileSync=function(file,...rest) {
  const [,bank]=/^voices-([a-z]+)-combat\.js$/.exec(typeof file==='string'?path.basename(file):'')||[];
  if(!bank)return read.call(this,file,...rest);
  if(!shelf.has(bank))shelf.set(bank,'x='+JSON.stringify(Object.fromEntries(Object.keys(TEXT[bank])
    .filter(key=>!/^m\d/.test(key)).map(key=>[key,clip(`${bank} ${key}`)]))));
  return shelf.get(bank);
};
const {Cast,slotSets}=require('../runtime/Cast.cjs'),{Host}=require('../runtime/Host.cjs');

const SEEDS=Array.from({length:20},(_,i)=>476+i),REQUESTS=48,LOADED=new Map();
// Frozen, so a line that touches a cat fails.
const crew=dub=>Array.from({length:16},(_,i)=>Object.freeze({id:i+1,look:Object.freeze({voice:i&3,dub})}));
const texts=(id,n,kind)=>new Set(slotSets[kind].map(slot=>TEXT[id][`v${n}_${slot}`]?.[0]).filter(Boolean));
function cast(bank,opts={},level='winter',seed=476) {
  const made=new Cast(bank,opts,level,seed,[],-1);
  made.loaded=LOADED; // clips never change, so every cast of this file can share them
  return made;
}

// Options, level, one role for all 16 cats, occasions.
for(const [name,opts,level,fixed,kinds] of [
  ['own pack',{},'winter',false,['turn','dmg','pickup','rivalry']],
  ['mixed cast',{mixVoices:true},'winter',false,['turn']],
  ['one fixed role',{},'winter',true,['turn']],
  ['tavern',{tipsy:true},'tavern',true,['turn']]
])test(`36 packs, 20 seeds, 48 requests: no text returns before its pool is empty / ${name}`,t=>{
  let toasts=0,refills=0;
  banks.forEach(({id:bank},b)=>{
    const orders=new Set();
    for(const seed of SEEDS) {
      const voices=cast(bank,opts,level,seed),cats=crew(fixed?2+(b+seed)%roles.length:0);
      const pools=new Map(),met=new Set(),order=[];
      for(const kind of kinds)for(let i=0;i<REQUESTS;i++) {
        const cat=cats[i%16],line=voices.take(cat,1+(i>>2),kind),what=`${bank}, seed ${seed}, ${kind} ${i}: ${line?.clipKey}`;
        assert.ok(line,what);
        order.push(line.id+line.clipKey);
        const role=roles.includes(line.id),first=kind==='turn'&&role&&!met.has(cat.id),n=role?0:cat.look.voice;
        if(kind==='turn')met.add(cat.id);
        if(line.clipKey.startsWith('vpub')){toasts++;continue;}
        if(first){assert.equal(line.clipKey,`v${cat.look.voice}_30`,what+' is not the own greeting');continue;}
        const key=`${line.id} ${n} ${kind}`,pool=pools.get(key)||{all:texts(line.id,n,kind),heard:new Set(),last:[]};
        pools.set(key,pool);
        const {all,heard}=pool;
        if(heard.size===all.size){heard.clear();refills++;}
        assert.ok(all.has(line.caption),what+' is not a line for this voice and occasion');
        assert.ok(!heard.has(line.caption),what+' came back too early');
        assert.ok(!pool.last.slice(0,Math.min(2,all.size-1)).includes(line.caption),what+' was one of the last two');
        heard.add(line.caption);pool.last=[line.caption,...pool.last].slice(0,2);
      }
      orders.add(order.join());
    }
    assert.equal(orders.size,SEEDS.length,`${bank}: two seeds talk alike`);
  });
  t.diagnostic(`${refills} refills, ${toasts} toasts`);
  assert.ok(refills>0,'no pool was ever refilled');
  assert.equal(toasts>0,level==='tavern');
});

test('16 cats of one role: first their greetings, then the whole supply instead of a single line',()=>{
  roles.forEach((role,r)=>{
    const voices=cast('at'),cats=crew(2+r),pass=()=>cats.map(cat=>voices.take(cat,1,'turn'));
    assert.deepEqual(pass().map(({clipKey})=>clipKey),cats.map(({look})=>`v${look.voice}_30`),role);
    assert.deepEqual(new Set(pass().map(({caption})=>caption)),texts(role,0,'turn'),role);
  });
});

test('family filter: every line, reply and aside in reach is from an approved pack and has its subtitle',()=>{
  const safe=banks.filter(b=>b.safe),allowed=new Set(safe.map(b=>b.id));
  for(const {id,film} of safe)assert.ok(allowed.has(film),`${id} borrows the film of ${film}`);
  const asks=[...Object.keys(slotSets).map(kind=>[kind]),
    ...[...'fphrscdgtjqwab'].flatMap(part=>[0,1,2].map(series=>['talk',{part,series}])),
    ...['vchain','vbounce','vflight','vlaugh','vcurse','vsob','vgloat'].flatMap(cue=>[0,1].map(cuePick=>['aside',{cue,cuePick}]))];
  for(const {id} of banks) {
    const voices=cast(id,{familyOnly:true,tipsy:true},'tavern');
    // Dub 0 is the chosen pack, 1 the mixed cast, all others are fixed roles.
    for(let dub=0;dub<roles.length+2;dub++)for(const cat of crew(dub).slice(0,4))for(const [kind,event] of asks) {
      const line=voices.take(cat,8,kind,event);
      if(!line&&kind==='aside')continue; // only roles have recorded asides
      const what=`${id}, dub ${dub}, ${kind} ${event?.part??event?.cue??''}: ${line?.id} ${line?.clipKey}`;
      assert.ok(line&&allowed.has(line.id),what);
      assert.ok(line.caption,what+' has no subtitle');
      assert.equal(line.caption,TEXT[line.id][line.clipKey][0],what);
      assert.equal(line.wet,0,what+' is slurred');
      assert.ok(!['decartoon:bar3p','encartoon:bar3s','estoon:bar0r1','estoon:bar0s1'].includes(line.id+':'+line.clipKey),what);
    }
  }
});

test('the same seed gives the same lines, whatever else was said, without a random number of the game',t=>{
  const {random}=Math;
  t.after(()=>{Math.random=random;});
  Math.random=()=>{throw Error('speech took a random number');};
  for(const {id} of banks) {
    const say=noisy=>{
      const voices=cast(id),cats=crew(0);
      return Array.from({length:REQUESTS},(_,i)=>{
        if(noisy)voices.take(cats[i%5],1,'dmg');
        return voices.take(cats[i%16],1,'turn').clipKey;
      });
    };
    assert.deepEqual(say(true),say(false),id);
  }
});

test('recordings of one text count as one line and a small supply never falls silent',()=>{
  const say=(captions,count)=>{
    const voices=cast('ennature'),[cat]=crew(0);
    voices.loaded=new Map([['ennature',new Map(captions.map((caption,i)=>[`v0_${slotSets.dmg[i]}`,{caption,ticks:60}]))]]);
    return Array.from({length:count},()=>voices.take(cat,1,'dmg'));
  };
  assert.deepEqual(say(['A'],3).map(({caption})=>caption),['A','A','A']);
  const two=say(['A','A','B'],40);
  two.slice(1).forEach(({caption},i)=>assert.notEqual(caption,two[i].caption,`line ${i+1} repeats the one before`));
  assert.equal(new Set(two.map(({clipKey})=>clipKey)).size,3,'one recording is never heard');
  const three=say(['A','B','C'],30).map(({caption})=>caption);
  for(let i=2;i<three.length;i++)assert.equal(new Set(three.slice(i-2,i+1)).size,3,three.join(''));
});

test('sound on or off: the same match and the same next random numbers',t=>{
  // Two crews share one role, the other two are mixed.
  const teams=[10,10,0,0].map(dub=>({looks:[0,1,2,3].map(voice=>({dub,voice}))}));
  const run=voice=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-cast77-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
    const host=new Host(dir),states=[];
    const frame=extra=>host.frame({width:640,height:360,steps:8,inputs:[],...extra});
    frame({steps:0,quality:'low',init:{voice,mixVoices:true,tipsy:true,level:'tavern',seed:476,players:4,catsPerTeam:4,teams}});
    const {sim}=host.match;
    let lines=0;
    for(let i=1;i<=360;i++) {
      if(frame().voice)lines++;
      const {turn,cats}=sim;
      states.push(JSON.stringify([sim.time,turn.phase,turn.catId,turn.timer,turn.wind,cats.map(({hp,alive,x,y,z})=>[hp,alive,x,y,z]),
        ...['rng','lootRng','rewardRng','dialogueRng'].map(key=>sim[key].state())]));
      if(i%45===15)sim.damage(cats.find(c=>c.alive&&c.hp>50&&c.team!==turn.team),16,turn.catId);
      if(i%45===0)sim._nextTurn();
    }
    return {lines,states};
  };
  const off=run('off'),on=run('at');
  assert.equal(off.lines,0);
  assert.ok(on.lines>=6,`only ${on.lines} lines, too few to compare`);
  assert.equal(on.states.findIndex((state,i)=>state!==off.states[i]),-1);
});

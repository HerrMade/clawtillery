'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const {Online}=require('../runtime/Online.cjs');

const IDS=['launch','cannon','scatter','rapid','throw','swing','jet','beam','blast','heavy','splash','bounce',
  'pickup','jump','land','crack','winder','seek','tin','spool','boop'];
const FIRE={
  winder:['yarnRocket'],seek:['laserMissile'],tin:['tunaTnt'],spool:['yarnSwing'],boop:['pawSwipe'],
  launch:['tomcatAce','kamikaze','meteorStorm'],
  cannon:['sniper','iceCannon'],
  scatter:['clawShotgun'],
  throw:['hairball','catnipCluster','saintBell','sardineSwarm','milkBomb','fishbone','chainTuna','litter','wool','fishStrike'],
  swing:['slugger','bigPaw','royalClaw','luckyCat','midnight'],
  jet:['blowDryer','flamethrower','hoover','mintMist','jetpack'],
  beam:['sunbeam','thunder','nova','dot','ufo','disco','purrwave'],
  splash:['tsunami'],
  crack:['trojan']
};
const SILENT=['alleySMG','mouseTrap','roboVac','hound','teleport','plank','scratchDig',
  'parachute','deflector','magnet','zoomies','hideBox','flap','life','skip','swap'];
const LONG=60*3600;
const SPLASH={e:'splash',x:0,y:0,z:0,big:true},BOUNCE={e:'bounce',x:0,y:0,z:0};
const REQUEST={width:1280,height:720,steps:1,inputs:[]};

function start(t,init){
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-effects-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true}));
  const host=new Host(cache);
  const step=(steps,extra={})=>host.frame({...REQUEST,steps,...extra});
  step(0,{init:{level:'tavern',seed:476,...init},quality:'low'});
  return {host,step};
}
function connect(bridge){
  const online=new Online(''),net={host:false,seat:1,state:'play',players:2,names:[]},batches=[];
  online.room={config:{},state:'play',ended:false,interrupted:false,seat:1,status:()=>({...net}),
    batches:()=>batches.splice(0),controls:()=>[],control(){}};
  online.bridge=bridge;
  return {online,batches};
}
function later(host,ticks,events){
  host.speak([],ticks);
  return host.cues(events,1);
}
const fire=weapon=>({e:'fire',weapon});
const shot=weapon=>({e:'shot',weapon});
const boom=(r,weapon)=>({e:'boom',x:0,y:0,z:0,r,weapon});
const ids=fx=>fx.map(f=>f.id);

test('weapons have their chosen sound, utilities stay silent',t=>{
  const {host}=start(t);
  for(const [id,weapons] of Object.entries(FIRE))for(const weapon of weapons)
    assert.deepEqual(ids(later(host,LONG,[fire(weapon)])),[id],weapon);
  for(const weapon of SILENT)assert.deepEqual(later(host,LONG,[fire(weapon)]),[],weapon);
  const known=new Set([...Object.values(FIRE).flat(),...SILENT]);
  const rest=CT.WEAPON_ORDER.filter(w=>!known.has(w));
  if(rest.length)t.diagnostic(`Weapons without a chosen sound: ${rest.join(', ')}`);
});

test('events pick sound and level',t=>{
  const {host}=start(t);
  for(const [event,id,level] of [
    [boom(113),'heavy',1],[boom(72),'heavy',1],[boom(62),'blast',.75],[boom(24),'blast',.55],
    [SPLASH,'splash',.7],[{...SPLASH,big:false},'splash',.4],[BOUNCE,'bounce',.45],
    [{e:'pickup',catId:0},'pickup',.6],[{e:'jump',catId:0},'jump',.3],
    [{e:'land',catId:0,hard:true},'land',.7],[{e:'land',catId:0,hard:false},'land',.35],
    [{e:'build',cardboard:true},'crack',.5],[shot('alleySMG'),'rapid',.6]
  ])assert.deepEqual(later(host,LONG,[event]),[{id,level}]);
  for(const event of [{e:'turn',catId:0},{e:'msg',text:''},{e:'swipe',catId:0},{e:'carve',r:8}])
    assert.deepEqual(later(host,LONG,[event]),[],event.e);
});

test('the simulation emits every event a sound listens to',()=>{
  const core=path.join(__dirname,'..','runtime','core');
  const code=fs.readdirSync(core).filter(f=>f.endsWith('.js')&&!f.startsWith('voices-'))
    .map(f=>fs.readFileSync(path.join(core,f),'utf8')).join(' ').replace(/\s/g,'');
  for(const kind of ['fire','shot','boom','splash','bounce','pickup','jump','land','build'])
    assert.ok(code.includes(`{e:'${kind}'`),`${kind} is never emitted`);
});

test('one trigger pull is one sound',t=>{
  const {host}=start(t);
  assert.deepEqual(ids(later(host,LONG,[shot('clawShotgun'),boom(15,'clawShotgun'),fire('clawShotgun')])),['scatter']);
  assert.deepEqual(ids(later(host,LONG,[{e:'swipe',catId:0},fire('pawSwipe')])),['boop']);
  host.speak([],LONG);
  let heard=0;
  for(let i=0;i<10;i++){
    const fx=later(host,8,i?[shot('alleySMG')]:[shot('alleySMG'),fire('alleySMG')]);
    assert.ok(fx.every(f=>f.id==='rapid'));
    heard+=fx.length;
  }
  assert.equal(heard,5);
});

test('a frame merges equal sounds and keeps the three loudest',t=>{
  const {host}=start(t);
  assert.deepEqual(later(host,LONG,Array(5).fill(boom(24))),[{id:'blast',level:.55}]);
  assert.deepEqual(later(host,LONG,[boom(24),boom(48),boom(24)]),[{id:'blast',level:.75}]);
  assert.deepEqual(later(host,LONG,[boom(48),boom(113),boom(24)]),[{id:'heavy',level:1}]);
  const crowd=[{e:'jump',catId:0},BOUNCE,{e:'land',catId:1,hard:false},fire('clawShotgun'),fire('sniper'),boom(125)];
  assert.deepEqual(ids(later(host,LONG,crowd)),['heavy','cannon','scatter']);
  assert.deepEqual(ids(later(host,1,crowd)),['bounce','land','jump']);
});

test('repeats wait for real ticks, whatever the frame size',t=>{
  const {host}=start(t);
  for(const size of [1,3,8]){
    assert.equal(later(host,LONG,[BOUNCE]).length,1);
    let elapsed=0;
    do elapsed+=size;while(!later(host,size,[BOUNCE]).length);
    assert.equal(elapsed,Math.ceil(8/size)*size);
  }
});

test('speech leaves the levels alone, only the game ducks',t=>{
  const {host}=start(t,{voice:'at'}),cat=host.match.sim.cats[0];
  const turn={e:'turn',team:cat.team,catId:cat.id,round:1,rivalry:false};
  const full=[{id:'bounce',level:.45}];
  assert.notEqual(host.speak([turn],1),null);
  assert.deepEqual(host.cues([BOUNCE],1),full);
  host.speak([],LONG,{cat:cat.id});
  assert.deepEqual(host.cues([BOUNCE],1),full);
  assert.deepEqual(later(host,LONG,[BOUNCE]),full);
});

test('a louder sound waits only half the rest of a quieter one',t=>{
  const {host}=start(t),small={...SPLASH,big:false};
  assert.deepEqual(later(host,LONG,[small]),[{id:'splash',level:.4}]);
  assert.deepEqual(later(host,7,[SPLASH]),[]);
  assert.deepEqual(later(host,1,[SPLASH]),[{id:'splash',level:.7}]);
  assert.deepEqual(later(host,14,[SPLASH]),[]);
  assert.deepEqual(later(host,1,[small]),[{id:'splash',level:.4}]);
});

test('selection reads nothing from the game',t=>{
  const {host}=start(t);
  host.match=null;
  assert.deepEqual(ids(later(host,LONG,[fire('yarnRocket')])),['winder']);
});

test('equal matches give equal, bounded sounds',t=>{
  const play=()=>{
    const {step}=start(t);
    return Array.from({length:60},()=>step(8).fx);
  };
  const first=play();
  assert.deepEqual(play(),first);
  for(const fx of first){
    if(fx===undefined)continue;
    assert.ok(fx.length>0&&fx.length<=3);
    assert.equal(new Set(ids(fx)).size,fx.length);
    for(const {id,level} of fx){
      assert.ok(IDS.includes(id),id);
      assert.ok(level>0&&level<=1);
    }
  }
});

test('a backlog is replayed silently and does not block the next sound',t=>{
  const {host}=start(t);
  host.scene.frame=()=>({});
  assert.equal('fx' in host.frame(REQUEST,{count:8,events:[SPLASH],passed:40}),false);
  assert.deepEqual(host.frame(REQUEST,{count:1,events:[SPLASH],passed:1}).fx,[{id:'splash',level:.7}]);
  assert.equal('fx' in host.frame(REQUEST,{count:1,events:[],passed:1}),false);
});

test('an online guest hears a replayed tick once',t=>{
  const {host,step}=start(t),ticks=[];
  host.match.record=input=>{ticks.push(input);return input;};
  step(1);
  assert.equal(ticks.length,1);
  host.match.replay=()=>[SPLASH];
  host.scene.frame=()=>({});
  const {online,batches}=connect(host),batch={first:0,ticks,ui:{...host.match.ui,aspect:16/9}};
  batches.push(batch);
  assert.deepEqual(online.play(REQUEST).fx,[{id:'splash',level:.7}]);
  host.speak([],LONG);
  batches.push(batch);
  assert.equal('fx' in online.play(REQUEST),false);
});

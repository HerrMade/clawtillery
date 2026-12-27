'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Host}=require('../runtime/Host.cjs');
const {Match}=require('../runtime/Match.cjs');
const {Cast,loadVoices}=require('../runtime/Cast.cjs');
const {resolve,strength}=require('../runtime/VoiceRoles.cjs');
const {banks,roles,files}=require('../runtime/VoiceBanks.json');
const safe=new Set(banks.filter(b=>b.safe).map(b=>b.id));
const cat=(id,dub,voice=0)=>({id,look:{voice,dub}});
test('36 complete banks, all casts, 33 scenes and 4,799 validated recordings',()=>{
  assert.equal(new Set(banks.map(b=>b.id)).size,36);
  assert.equal(new Set(roles).size,24);assert.equal(new Set(files).size,56);
  let count=0;
  for(const {id} of banks){
    const c=new Cast(id,{},'tavern',476,[],-1);
    for(const clip of c.base.values())assert.ok(clip.caption&&clip.score&&clip.score.length%2===0);
    count+=c.base.size;
    for(let n=0;n<4;n++){
      const actor=cat(n,0,n);
      for(const kind of ['turn','dmg','pickup','rivalry','solo','win']){
        const line=c.take(actor,4,kind);
        assert.equal(line?.id,id,id+' '+n+' '+kind);assert.ok(line.ticks>0);
      }
      for(const part of 'fphrscdgtjqwab')assert.ok(c.take(actor,3,'talk',{part}),id+':'+n+part);
    }
  }
  for(const id of new Set(banks.map(b=>b.film)))for(let i=0;i<33;i++){
    const clips=loadVoices(id,i);
    assert.deepEqual([...clips.keys()].sort(),['m'+i+'a','m'+i+'b',...(i===15?['m15c']:[])]);count+=clips.size;
  }
  assert.equal(count,4799);
  for(const id of ['','__proto__','../at','off','toString',null])assert.equal(loadVoices(id),null);
});
test('all fixed roles, four voice colours, safe replacement and language lock',()=>{
  const actor=(bank,dub,opts={})=>resolve(bank,dub,1,476,opts,roles,safe);
  roles.forEach((role,i)=>{
    const cast=new Cast('at',{mixVoices:true},'tavern',476,[],-1);
    for(let n=0;n<4;n++){
      const c=cat(n,i+2,n);
      assert.equal(cast.actor(c),role);assert.equal(cast.take(c,1,'turn').clipKey,'v'+n+'_30');
      assert.equal(cast.take(c,3,'dmg').tone,n);
      for(const bank of safe){
        const id=actor(bank,i+2);
        assert.ok(safe.has(id));assert.equal(strength(id,'tavern',8,{tipsy:true},safe),0);
      }
    }
  });
  assert.equal(actor('enfamily',10),'entoon');
  assert.equal(actor('at',10,{onlyMyLanguage:true}),'at');
  assert.equal(actor('at',10),'enroast');assert.equal(actor('off',10),'off');
  const pool=Array.from({length:16},(_,i)=>resolve('endry',0,i+1,476,{mixVoices:true},roles,safe));
  assert.equal(new Set(pool).size,16);
  for(let i=0;i<16;i++)assert.equal(pool[i],resolve('en',1,i+1,476,{},roles,safe));
});
test('real 4x4 host carries speech, slur, two toasts and no extra team preferences',t=>{
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-cast-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true}));
  const h=new Host(cache),frame=(events,steps=1)=>h.frame({width:1280,height:720},{count:steps,events});
  const teams=Array.from({length:4},(_,i)=>({looks:Array.from({length:4},(_,j)=>({dub:2+i*4+j,voice:j}))}));
  h.init({voice:'at',tipsy:true,mixVoices:true,level:'tavern',players:4,catsPerTeam:4,seed:476,teams},'low');
  const {sim}=h.match;assert.equal(sim.cats.length,16);
  for(const k of ['tipsy','mixVoices','onlyMyLanguage','voice'])assert.ok(!(k in sim.cfg));
  const actor=sim.cats.find(c=>c.look.dub===10);assert.ok(actor);
  const clips=h.cast.clips('enroast'),pub=[];
  for(let round=1;round<=8;round++){
    h.speak([],500);
    const line=frame([{e:'turn',catId:actor.id,round}]);
    assert.equal(line.voiceCat,actor.id);assert.equal(line.voiceTipsy,Math.min(1,(round-1)/5));
    const key=[...clips].find(([,v])=>v.data===line.voice)?.[0];
    assert.ok(key);assert.equal(line.voiceScore,clips.get(key).score);assert.equal(line.voiceText,clips.get(key).caption);if(key.startsWith('vpub'))pub.push(key);
  }
  assert.deepEqual(pub,['vpub1','vpub2']);
  for(const [id,level,opt] of [['enroast','winter',true],['enroast','tavern',false],['entoon','tavern',true]])
    assert.equal(strength(id,level,8,{tipsy:opt},safe),0);
  h.speak([],500);
  const [a,b]=sim.cats;
  const line=(speaker,partner,part)=>({e:'banter',catId:speaker.id,partnerId:partner.id,part,series:0});
  assert.equal(frame([line(b,a,'r')]).voice,undefined);
  assert.equal(frame([line(a,b,'h')]).voiceCat,a.id);
  h.speak([],Math.max(1,h.lineEnd-h.tick+12));
  assert.equal(frame([line(b,a,'r')]).voiceCat,b.id);
});
function hit(weapon='pawSwipe',{edge=Infinity,level='winter',pitch=0,power=1,wall=false,range=21}={}){
  const sim=new Match({level,players:2,catsPerTeam:2,seed:476,scheme:'mayhem',safeStart:false}).sim;
  const c=sim.activeCat(),v=sim.cats.find(v=>v.team!==c.team);
  const friend=sim.cats.find(v=>v.team===c.team&&v!==c),back=sim.cats.find(e=>e!==v&&e.team===v.team);
  sim.level={...sim.level,props:[],fixtures:[]};
  const floor=(x,y)=>x<200+range+edge&&y<100;
  sim.terrain.solid=(x,y)=>floor(x,y)||wall&&x>=207&&x<213;
  sim.terrain.sphereHit=(x,y,z,r)=>floor(x,y-r);
  sim.terrain.sphereNormal=()=>[0,1,0];
  sim.terrain.rayCast=()=>null;
  sim.objs=[];
  const place=(cat,x,z=0)=>Object.assign(cat,{x:200+x,y:110,z:200+z,yaw:0,pitch,vx:0,vy:0,vz:0,hp:100,alive:true,grounded:true,state:'idle',box:false});
  place(c,0);place(v,range);place(friend,23,17);place(back,-17);
  Object.assign(sim.turn,{weapon,team:c.team,phase:'aim',catId:c.id,round:6});
  sim.activeTeam().ammo[weapon]=5;
  const hits=new Set();
  const cue=CT.closeCue(sim,c,weapon,()=>false,hits);
  const x=v.x;
  sim._fire(c,power);
  for(let i=0;i<220&&!v.grounded&&v.y>65;i++)sim._catAir(v,1/60);
  return {dist:+(v.x-x).toFixed(2),loss:100-v.hp,fell:v.y<=65,friend:100-friend.hp,back:100-back.hp,cue,marks:hits.size};
}
test('prod, cone and bat occupy separate distance bands using live 60Hz flight',t=>{
  const paw=hit(),orbit=hit('pawSwipe',{level:'orbit'}),gust=hit('blowDryer'),bat=hit('slugger');
  t.diagnostic(JSON.stringify({paw,orbit,gust,bat}));
  for(const h of [paw,orbit,hit('pawSwipe',{pitch:1.2}),hit('pawSwipe',{pitch:-1.2})]){
    assert.ok(h.dist>=18&&h.dist<=24);
    assert.deepEqual([h.loss,h.friend,h.back,h.cue,h.marks],[1,0,0,'hit',1]);
  }
  assert.equal(hit('pawSwipe',{edge:12}).fell,true);
  assert.equal(hit('pawSwipe',{edge:35}).fell,false);
  assert.equal(hit('pawSwipe',{wall:true}).loss,0);
  assert.ok(gust.dist>60&&gust.dist<110&&gust.loss===3);
  assert.ok(bat.dist>240&&bat.dist<340&&bat.loss===28);
});

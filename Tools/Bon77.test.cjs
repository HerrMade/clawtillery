'use strict';
const {Recap,Match}=require('../runtime/Match.cjs'),{test}=require('node:test'),assert=require('node:assert/strict');
const sim={catById:id=>({name:['Mizzi','Sissi','Josef'][id]})};
const bill=(action,passes=0,owner=0,more={})=>({e:'bill',serial:1,owner,passes,action,...more});
const end={e:'over',winner:0};
function run(events,pattern){
 const participants=[new Recap(),new Recap(),new Recap(),new Recap()];
 const expected=JSON.stringify(events);
 for(let i=0;i<participants.length;i++){
   const r=participants[i];
   for(let j=0;j<events.length;j+=i+1)r.note(sim,events.slice(j,j+i+1));
   assert.match(r.result,pattern);
   const one=r.result;r.note(sim,events);
   assert.equal(r.result,one);assert.equal(r.result,participants[0].result);
 }
 assert.equal(JSON.stringify(events),expected);
}
test('four passes, one chain, exactly one receipt with actual loss',()=>{
 run([bill('issue'),...[1,2,3,4].map(n=>bill('pass',n,n%2)),bill('pay',4,0,{loss:20}),end],/^4× weitergereicht\. Mizzi zahlt 20 LP\.$/);
 run([bill('issue'),bill('pay',0,0,{loss:7,fatal:true}),{e:'dmg',catId:0,fatal:true},end],/^Mizzi zahlt 7 LP\.$/);
});
test('vanished debt cannot become a payment, even on a chain or a reconnect',()=>{
 for(const reason of ['death','over'])run([bill('issue'),bill('pass',1,1),bill('clear',1,1,{reason}),bill('issue'),end],/^1× weitergereicht\. Zeche erloschen\. Keine Zahlung\.$/);
 run([bill('issue'),bill('pay',0,0,{loss:20}),bill('issue',0,1,{serial:2}),bill('clear',0,1,{serial:2,reason:'death'}),end],/^Zeche erloschen/);
});
test('weapon, water and final flood stay distinct',()=>{
 run([{e:'fire',catId:1,weapon:'yarnRocket'},{e:'drown',catId:0,sourceId:1},end],/Mizzi geht baden.*Wollrakete/);
 run([{e:'dmg',fatal:true,attack:{weapon:'mouseTrap'},catId:1},end],/Sissi verliert die letzten LP\. Waffe/);
 run([{e:'fire',catId:1,weapon:'pawSwipe'},{e:'drown',tide:true,catId:0},{...end,winner:-1}],/^Remis\. Die Flut erwischt Mizzi\.$/);
 run([{...end,tideVerdict:'LP',tideScore:[31,27]}],/31 zu 27 LP/);
});
// Two crews with a Mizzi each. Every list is one tick, exactly as Match hands it over.
const crews=(names=['Mizzi','Mizzi','Josef','Sissi'],teams=['Rot','Blau'])=>{
 const cats=names.map((name,id)=>({id,name,team:id%2}));
 return {cats,teams:teams.map(name=>({name})),catById:id=>cats[id]};
};
function told(ticks,world=crews()){
 const live=new Recap(),back=new Recap();
 for(const t of ticks)live.note(world,t);
 // A guest who returns replays the match from its first tick, and the last batch may come twice.
 for(const t of [...ticks,ticks.at(-1)])back.note(world,t);
 assert.equal(back.result,live.result);
 return live.result;
}
const turn={e:'turn'},fire=(catId,weapon='yarnRocket')=>({e:'fire',catId,weapon});
const boom=(weapon,sourceId=0,x=0)=>({e:'boom',x,y:0,z:0,r:40,sourceId,weapon});
const hit=(catId,sourceId=0,more={})=>({e:'dmg',catId,sourceId,fatal:true,x:0,y:16,z:0,...more});
const wet=(catId,sourceId,more={})=>({e:'drown',catId,sourceId,...more});
test('a name that two crews share carries its team, any other name stays short',()=>{
 assert.equal(told([[bill('issue',0,1)],[bill('pay',0,1,{loss:20})],[end]]),'Mizzi (Blau) zahlt 20 LP.');
 assert.equal(told([[bill('issue',0,3)],[bill('pay',0,3,{loss:20})],[end]]),'Sissi zahlt 20 LP.');
 assert.equal(told([[wet(1,undefined,{tide:true}),{...end,winner:-1}]]),'Remis. Die Flut erwischt Mizzi (Blau).');
});
test('a second bill neither inherits the first one nor denies its payment',()=>{
 const again={serial:2};
 assert.equal(told([[bill('issue')],[bill('pass',1,2)],[bill('pay',1,2,{loss:20})],[turn],
  [bill('issue',0,3,again)],[bill('clear',0,3,{...again,reason:'over'}),end]]),'Zeche erloschen.');
 assert.equal(told([[bill('issue')],[bill('pay',0,0,{loss:20})],[turn],[bill('issue',0,3,again)],
  [bill('pass',1,2,again)],[bill('pay',1,2,{...again,loss:7})],[end]]),'1× weitergereicht. Josef zahlt 7 LP.');
});
test('the decisive loss comes before a bill, a fatal payment is told once',()=>{
 const settled=[[bill('issue')],[bill('pass',1,2)],[bill('pay',1,2,{loss:20})],[turn]];
 assert.equal(told([...settled,[fire(0)],[wet(3,0)],[end]]),
  'Sissi geht baden. Schuss · Wollrakete. 1× weitergereicht. Josef zahlt 20 LP.');
 assert.equal(told([[bill('issue',0,3)],[bill('pay',0,3,{loss:7,fatal:true}),hit(3,null)],[end]]),'Sissi zahlt 7 LP.');
});
test('no weapon and no loss survive the turn they belong to',()=>{
 assert.equal(told([[fire(0)],[turn],[wet(3,0)],[end]]),'Sissi geht baden.');
 assert.equal(told([[fire(0)],[wet(3,0)],[turn],[end]]),'');
 assert.equal(told([[fire(2)],[wet(3,0)],[end]]),'Sissi geht baden.','the shot of somebody else');
});
test('a chain names what really went off, also when the water finishes the job',()=>{
 const after=(...ticks)=>told([[fire(0)],...ticks,[end]]);
 assert.equal(after([boom('yarnRocket'),hit(3)]),'Sissi verliert die letzten LP. Waffe · Wollrakete.');
 assert.equal(after([boom('stein'),hit(3)]),'Sissi verliert die letzten LP. Kettenreaktion · Krügerl.');
 assert.equal(after([boom(undefined),hit(3)]),'Sissi verliert die letzten LP. Kettenreaktion.');
 assert.equal(after([boom('stein'),hit(3,0,{fatal:false})],[wet(3,0)]),'Sissi geht baden. Kettenreaktion · Krügerl.');
 assert.equal(after([boom('stein',0,400),hit(3)]),'Sissi verliert die letzten LP. Schuss · Wollrakete.','out of its range');
 // The trap of a cat that is not on turn.
 assert.equal(told([[fire(1)],[boom('trojan'),hit(3,0,{fatal:false})],[wet(3,0)],[end]]),
  'Sissi geht baden. Waffe · Trojanische Katze.');
 // A later direct hit replaces the chain before it.
 assert.equal(after([boom('stein'),hit(3,0,{fatal:false})],[fire(0,'pawSwipe'),hit(3)]),
  'Sissi verliert die letzten LP. Schuss · Pfotenhieb.');
});
test('a fall is a fall, a shove keeps its weapon, a decoy crate claims nothing',()=>{
 const land={e:'land',catId:3,hard:true};
 assert.equal(told([[fire(3)],[hit(3,null),land],[end]]),'Sissi verliert die letzten LP. Ursache · Sturz.');
 assert.equal(told([[fire(0,'pawSwipe'),hit(3,0,{fatal:false})],[hit(3),land],[end]]),
  'Sissi verliert die letzten LP. Schuss · Pfotenhieb.');
 assert.equal(told([[fire(3)],[wet(3)],[end]]),'Sissi geht baden.');
 assert.equal(told([[fire(3)],[boom(undefined,-1),hit(3,-1)],[end]]),'Sissi verliert die letzten LP.');
});
test('a cat of the winner lost in the same blast is not the reason for the win',()=>{
 const last=[boom('yarnRocket'),hit(3),hit(2)];
 assert.match(told([[fire(0)],last,[end]]),/^Sissi verliert/);
 assert.match(told([[fire(0)],last,[{...end,winner:-1}]]),/^Remis\. Josef verliert/);
});
test('the longest local names keep every cause within the 90 characters of the panel',()=>{
 const name='W'.repeat(16),world=crews([name,name,name,name],['R'.repeat(20),'B'.repeat(20)]);
 const debts=[[],[[bill('issue',0,1)],[bill('pass',4,3)],[bill('pay',4,3,{loss:20})]]];
 for(const [id,{name:weapon}] of Object.entries(globalThis.CT.WEAPONS))for(const winner of [0,-1])
  for(const debt of debts)for(const loss of [hit(1,0,{attack:{weapon:id}}),wet(1,0,{attack:{weapon:id}})]){
   const line=told([...debt,[loss],[{...end,winner}]],world);
   assert.ok(line.length<=90,line.length+' '+line);
   assert.ok(line.includes('Waffe · '+weapon),line);
  }
 // With usual names the receipt fits as well.
 assert.equal(told([[bill('pay',4,2,{loss:20})],[boom('yarnRocket'),hit(3)],[end]]),
  'Sissi verliert die letzten LP. Waffe · Wollrakete. 4× weitergereicht. Josef zahlt 20 LP.');
});
test('the real blast reports its hits in the order the receipt relies on',()=>{
 const m=new Match({level:'backyard',seed:476,scheme:'mayhem',players:2,catsPerTeam:1,safeStart:false,
  teams:[{cats:['Mizzi']},{cats:['Mizzi']}]}),s=m.sim,[a,b]=s.cats;
 m.recap.note(s,s.takeEvents());
 b.hp=1;
 s.explode(b.x,b.y,b.z,20,18,a.id,undefined,'stein');
 m.recap.note(s,s.takeEvents());
 s._finish(a.team);
 m.recap.note(s,s.takeEvents());
 assert.equal(m.recap.result,'Mizzi (Blau) verliert die letzten LP. Kettenreaktion · Krügerl.');
});
test('no report crosses a match boundary',()=>{
 const m=new Match(),n=new Match();
 m.recap.note(sim,[bill('issue'),bill('pay',0,0,{loss:20}),end]);
 assert.equal(n.recap.result,'');assert.equal(n.recap.receipt,null);
});

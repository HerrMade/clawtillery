'use strict';
/* Live mouse speed online: which speed does the host apply to which travel?
 * The real Online objects of all computers run here, only room, scene and simulation are replaced.
 * The tests carry the packets themselves, so late and bunched ones arrive exactly when they should. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Online}=require('../runtime/Online.cjs');

const SPEEDS=[.2,.4,.8,1.3,1.9,2.6,3];
const plain=value=>JSON.parse(JSON.stringify(value));
const move=dx=>[{dx,dy:0}];
const moved=(seat,dx,gain)=>({seat,dx,gain});

class Player {
 constructor(seat,profiles) {
  const sent=this.sent=[];
  this.used=[];     // host: travel that reached the match, with the speed that counted for it
  this.released=[]; // host: releases sent straight to the match
  this.at={round:0,team:0,catId:0,phase:'aim'};
  this.room={seat,config:{},phase:'play',rounds:0,interrupted:false,ended:false,stale:-1,queue:[],
   get state() {return this.phase;},
   status() {
    return {state:this.phase,host:seat===0,seat,players:4,names:[],code:'',message:'',ready:false,mine:false};
   },
   inputStale(team) {return team===this.stale;},
   controls() {return this.queue.splice(0);},
   batches() {return [];},
   control(command) {sent.push({...plain(command),seat});return true;},
   fail() {},close() {}};
  this.online=new Online('',{loopback:true});
  this.online.room=this.room;
  this.begin(profiles);
 }
 // A new match with the speeds from the profiles, as Online.open() takes them from the room.
 begin(profiles) {
  const {at,used,released}=this;
  const match=this.match={sim:{turn:at},ui:{},down:new Set(),sensitivity:1,replay:()=>[],
   input(msg) {released.push(plain(msg));return true;}};
  this.online.sensitivities=[...profiles];
  this.online.bridge={match,remote:null,px:.5,py:.5,choice:0,scene:{view:{zoomBy() {}}},
   frame(req) {
    for(const msg of req.inputs)if('dx' in msg)used.push(moved(at.team,msg.dx,match.sensitivity));
    return {};
   }};
  this.room.phase='play';
 }
 // Like the game, the speed is only part of a request when it has changed.
 ask(inputs=[],speed,steps=1) {
  const {net}=this.online.frame({width:1280,height:720,quality:'low',steps,inputs,
   ...(speed===undefined?{}:{mouseSensitivity:speed})});
  assert.notEqual(net.state,'error',net.message);
  return net;
 }
}
const seats=profiles=>profiles.map((_,seat)=>new Player(seat,profiles));
const turnTo=(table,turn)=>{for(const p of table)Object.assign(p.at,turn);};
const post=(host,guest)=>host.room.queue.push(...guest.sent.splice(0));
// One mouse move of one player. Returns the travel that reached the match of the host.
function act(host,own,dx,speed) {
 const from=host.used.length;
 own.ask(move(dx),speed);
 if(own!==host) {post(host,own);host.ask();}
 return host.used.slice(from);
}

test('mouse speed: 240 turns on four seats always use the latest speed of the active player',()=>{
 const live=[1,1.25,.5,2],table=seats(live),[host]=table;
 let late=[];
 for(let n=0;n<240;n++) {
  const team=n%4,round=1+Math.floor(n/4),own=table[team],waiting=(team+1+n%3)%4;
  // Somebody who is not up next opens the panel in the meantime.
  live[waiting]=SPEEDS[n%7];
  table[waiting].ask([],live[waiting],0);
  turnTo(table,{round,team,catId:team+4*(round%4)});
  // The last packet of the previous player arrives together with the first one of this turn.
  host.room.queue.push(...late);
  assert.deepEqual(act(host,own,n+1),[moved(team,n+1,live[team])],'first move of turn '+n);
  live[team]=SPEEDS[(n+3)%7];
  assert.deepEqual(act(host,own,n+1,live[team]),[moved(team,n+1,live[team])],'change during turn '+n);
  live[team]=SPEEDS[(n+5)%7];
  own.ask(move(9),live[team]);
  late=own.sent.splice(0);
  assert.equal(late.length,team?1:0);
 }
});

test('mouse speed: a late packet of the previous guest leaves the next guest alone',()=>{
 const table=seats([1,1.25,.5]),[host,a,b]=table;
 turnTo(table,{round:1,team:1,catId:4});
 assert.deepEqual(act(host,a,10),[moved(1,10,1.25)],'the profile counts until the first change');
 assert.deepEqual(act(host,a,11,3),[moved(1,11,3)]);
 a.ask(move(12));a.ask(move(13));
 const [before,after]=a.sent.splice(0);
 turnTo(table,{round:1,team:2,catId:8});
 // The second guest has never touched its speed, so its packets do not name one.
 b.ask(move(20));
 assert.equal(b.sent[0].mouseSensitivity,undefined);
 host.room.queue.push(before,...b.sent.splice(0),after);
 host.ask();
 assert.deepEqual(host.used.slice(2),[moved(2,20,.5)]);
 // The watching host changes its own speed. It has to wait for the own turn.
 host.ask([],2.2);
 assert.deepEqual(act(host,b,21),[moved(2,21,.5)]);
 turnTo(table,{round:2,team:0,catId:1});
 assert.deepEqual(act(host,host,30),[moved(0,30,2.2)]);
 turnTo(table,{round:2,team:1,catId:5});
 assert.deepEqual(act(host,a,40),[moved(1,40,3)],'the first move fell back to the profile');
});

test('mouse speed: packets of a stalled guest change nothing, the next one brings the latest speed',()=>{
 const table=seats([1,1.25,.5]),[host,a,b]=table;
 turnTo(table,{round:1,team:1,catId:4});
 assert.deepEqual(act(host,a,10,.4),[moved(1,10,.4)]);
 host.room.stale=1;
 assert.deepEqual(act(host,a,11,2),[]);
 host.ask();
 assert.equal(host.match.sensitivity,.4);
 assert.deepEqual(host.released,[{clear:true}],'the keys have to be released exactly once');
 host.room.stale=-1;
 assert.deepEqual(act(host,a,12),[moved(1,12,2)]);
 // Stalled again, and this time the turn ends before the line recovers.
 host.room.stale=1;
 a.ask(move(13),3);
 turnTo(table,{round:1,team:2,catId:8});
 post(host,a);
 assert.deepEqual(act(host,b,20),[moved(2,20,.5)]);
 host.room.stale=-1;
 turnTo(table,{round:2,team:1,catId:5});
 assert.deepEqual(act(host,a,14),[moved(1,14,3)]);
});

/* The host sets one speed per frame, before all input of that frame. That is only right because the
 * panel releases everything when it opens: travel from before the change never meets the new speed. */
test('mouse speed: bunched packets around the panel never scale old travel with the new speed',()=>{
 const table=seats([1,1.25]),[host,a]=table;
 turnTo(table,{round:1,team:1,catId:4});
 a.ask(move(10),.4);a.ask(move(20));
 post(host,a);host.ask();
 assert.deepEqual(host.used.splice(0),[moved(1,30,.4)],'travel at one speed was lost');
 a.ask(move(500));
 a.ask([{clear:true}],undefined,0); // the panel opens
 a.ask([],1.9,0);a.ask([],3);       // two notches, no input
 a.ask(move(7));                    // closed again
 assert.deepEqual(a.sent.map(c=>c.mouseSensitivity),[.4,.4,3]);
 post(host,a);host.ask();
 assert.deepEqual(host.used,[moved(1,7,3)]);
});

test('mouse speed: a change during an interruption counts from the first move after it',()=>{
 const table=seats([1,1.25]),[host,a]=table;
 turnTo(table,{round:1,team:1,catId:4});
 assert.deepEqual(act(host,a,10,.4),[moved(1,10,.4)]);
 for(const p of table)p.room.phase='hold';
 a.ask(move(50),.7);host.ask([],2.2);
 assert.deepEqual(a.sent,[]);
 for(const p of table)p.room.phase='play';
 assert.deepEqual(act(host,a,11),[moved(1,11,.7)]);
 // Line lost and back between two frames: this request is dropped, but not the speed in it.
 a.room.interrupted=true;
 assert.deepEqual(act(host,a,12,1.6),[]);
 assert.deepEqual(act(host,a,13),[moved(1,13,1.6)]);
 turnTo(table,{round:2,team:0,catId:1});
 assert.deepEqual(act(host,host,20),[moved(0,20,2.2)]);
});

test('mouse speed: a rematch keeps the speed of a guest, a new guest does not inherit one',()=>{
 const table=seats([1,1.25,.5]),[host,a,b]=table;
 turnTo(table,{round:1,team:1,catId:4});
 assert.deepEqual(act(host,a,10,2.6),[moved(1,10,2.6)]);
 turnTo(table,{round:1,team:2,catId:8});
 assert.deepEqual(act(host,b,20,3),[moved(2,20,3)]);
 for(const p of [host,a]) {
  p.room.rounds=1;p.room.phase='lobby';p.ask();
  assert.equal(p.online.bridge,null,'the finished match is still there');
 }
 // The room still knows the join profile of the guest who stayed. Somebody else takes the other seat.
 const profiles=[1,1.25,.8],c=new Player(2,profiles),next=[host,a,c];
 for(const p of [host,a])p.begin(profiles);
 // The same round, seat and cat as at the end of the finished match.
 turnTo(next,{round:1,team:2,catId:8});
 assert.deepEqual(act(host,c,30),[moved(2,30,.8)]);
 turnTo(next,{round:2,team:1,catId:4});
 assert.deepEqual(act(host,a,11),[moved(1,11,2.6)]);
});

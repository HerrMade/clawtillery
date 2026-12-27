'use strict';
// Pair starting seats on identical terrain. The wall-clock allocator is replaced only in this offline tool.
// Usage: node Tools/Duelle77.cjs 20 > Duelle.jsonl
const {Match}=require('../runtime/Match.cjs')
const {CT}=globalThis
const assert=require('node:assert/strict')
const iterations=Number(process.argv[2]||20)
assert(Number.isInteger(iterations)&&iterations>0&&iterations<=100)
const clock={t:0,now(){return this.t+=.25}}
const saved=Object.getOwnPropertyDescriptor(globalThis,'performance'),rnd=Math.random
const out=x=>console.log(JSON.stringify(x))
const summary={games:0,early:0,firstWon:0,secondWon:0,draw:0,noVerdict:0,byMap:{}}
try{
 Object.defineProperty(globalThis,'performance',{configurable:true,value:clock})
 for(let i=0;i<iterations;i++) for(const {id:level} of CT.Levels.list) for(const startSeat of [0,1]){
  const seed=476+37*i,scheme='quick'
  Math.random=CT.rng(seed^0x7722)
  const match=new Match({level,seed,scheme,players:2,bots:2,catsPerTeam:1,botLevel:2,retreat:5,startSeat,safeStart:false,mode:'classic',tideRule:'draw'})
  const s=match.sim,second=1-startSeat
  assert.equal(s.turn.team,startSeat)
  const seen=new Set(),marks={};let steps=0,ended=false,early=false,winner=-2
  while(!ended&&steps<72000){
    clock.t+=16.5;steps++
    if(s.turn.phase==='aim')seen.add(s.turn.team)
    const events=match.step()
    if(!seen.has(second)&&!s.cats.some(c=>c.team===second&&c.alive&&c.hp>0))early=true
    for(const ev of events){
      if(ev.e==='over'){ended=true;winner=ev.winner}
      if(ev.e==='fire'||ev.e==='shot')marks[ev.weapon||s.turn.weapon]=(marks[ev.weapon||s.turn.weapon]||0)+1
    }
    if(s.turn.phase==='over')break
  }
  const stat=summary.byMap[level]??={games:0,early:0,firstWon:0}
  summary.games++;stat.games++
  if(early){summary.early++;stat.early++}
  if(!ended)summary.noVerdict++
  else if(winner===startSeat){summary.firstWon++;stat.firstWon++}
  else if(winner===second)summary.secondWon++
  else summary.draw++
  out({level,seed,startSeat,early,winner,steps,round:s.turn.round,marks})
 }
}finally{Math.random=rnd;Object.defineProperty(globalThis,'performance',saved)}
out(summary)
if(summary.early||summary.noVerdict)process.exitCode=1

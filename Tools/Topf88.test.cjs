'use strict';
// The lounge had two sets of potted plants on almost the same spots, so every pot stood inside another one.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
const {createView}=require('../runtime/Visuals.cjs');
const {land}=require('../runtime/Facades.cjs');

test('every pot of the backdrop has its own place',t=>{
  const pots=[],planter=land.planter;
  land.planter=function(b,at,...more){pots.push({b,at:[...at]});return planter.call(this,b,at,...more);};
  t.after(()=>{land.planter=planter;});
  for(const level of ['lounge','kitchen','bath','rooftops']) {
    pots.length=0;
    const {sim}=new Match({level,seed:476,scheme:'standard',players:2,catsPerTeam:1,bots:0});
    createView(sim,'ultra').update(1/60,sim,[],{});
    assert.ok(pots.length>=8,`${level} has ${pots.length} pots`);
    pots.forEach((p,i)=>{for(const q of pots.slice(i+1))
      assert.ok(p.b!==q.b||Math.hypot(p.at[0]-q.at[0],p.at[2]-q.at[2])>170,`${level}: two pots at ${p.at.map(Math.round)}`);});
  }
});

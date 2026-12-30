'use strict';
const test=require('node:test'),assert=require('node:assert/strict')
const {Match}=require('../runtime/Match.cjs')
const {CT}=globalThis
const fixture=(extra={})=>new Match({players:2,catsPerTeam:1,scheme:'quick',level:'tavern',seed:476,startSeat:0,...extra}).sim
for(const {id:level} of CT.Levels.list)test('Letzte Katze wird vor dem ersten Zug auf '+level+' geschützt',()=>{
 for(const players of [2,3]){
  const s=fixture({level,players}),victim=s.cats.find(c=>c.team===1)
  assert.equal(victim.hp,60)
  s.explode(victim.x,victim.y,victim.z,...CT.WEAPONS.tunaTnt.boom,s.turn.catId,undefined,'tunaTnt')
  assert.equal(victim.hp,1)
  s.damage(victim,10);assert.equal(victim.hp,1)
  s.teams[1].played=true
  s.damage(victim,1);assert.equal(victim.hp,0)
 }
})
test('Wasserrettung braucht trockenes Land und endet nach dem ersten Zug',()=>{
 const s=fixture(),c=s.cats[1]
 assert.ok(CT.Arcade.rescue(s,c))
 assert.equal(CT.Arcade.respawn(s,c),true)
 assert.ok(c.hp>0&&c.hp<=30)
 s.teams[1].played=true
 assert.equal(CT.Arcade.rescue(s,c),null)
 s.teams[1].played=false
 s.turn.waterLevel=s.level.height+500
 assert.equal(CT.Arcade.rescue(s,c),null)
})
test('Schutz nur für die letzte Katze und im passenden Regelwerk',()=>{
 for(const scheme of ['standard','quick','cratechaos','cratecraze']){
   const s=fixture({scheme,catsPerTeam:2}),[cat,mate]=s.cats.filter(c=>c.team===1)
   assert.equal(s.openingGuard(cat),false)
   mate.hp=0
   assert.equal(s.openingGuard(cat),true)
 }
 for(const opts of [{mode:'coop'},{mode:'boss'},{scheme:'artillery'},{mission:0}]){
   const s=fixture(opts)
   assert.equal(s.openingGuard(s.cats[1]),false)
 }
})
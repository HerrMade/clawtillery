'use strict';
/* The boss of the last mission stands in low gravity, where a single shove carries her into the water.
 * With one recovery she was gone after two weak hits, at 52 of 651 HP. She gets a second one, no other boss does. */
const test=require('node:test');
const assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
const {Host}=require('../runtime/Host.cjs');
const {CT}=globalThis;
const cache={};

function boss(i){
  const h=new Host(cache);
  h.init({story:i+1},'low');
  const s=h.match.sim;
  return {s,c:s.cats.find(c=>c.boss)};
}
// Push the boss into the water until she stays there. Counts her returns.
function returns({s,c}){
  let n=0;
  while(c.alive&&n<9){
    const hp=c.hp;
    Object.assign(c,{y:s.turn.waterLevel-9,grounded:false,state:'air',vx:0,vy:0,vz:0});
    s._drown(c,false);
    if(c.alive){n++;assert.equal(c.hp,Math.ceil(hp*.65),'price of recovery '+n);}
  }
  return n;
}

test('the boss of the finale comes back twice, every other boss once',()=>{
  const seen=CT.MISSIONS.flatMap((m,i)=>m.goal==='boss'?[[m.boss,m.level,returns(boss(i))]]:[]);
  assert.deepEqual(seen.map(([,level,n])=>[level,n]),
    [['backyard',1],['pirates',1],['winter',1],['kitchen',1],['orbit',2]]);
  assert.equal(seen.at(-1)[0],'Lady Velvet');
});

test('the second recovery belongs to the boss alone',()=>{
  const {s}=boss(CT.MISSIONS.length-1);
  assert.deepEqual(s.cats.filter(c=>c.extraSave).map(c=>c.name),['Lady Velvet']);
  const free=new Match({level:'orbit',seed:5}).sim;
  assert.ok(free.cats.every(c=>!c.extraSave&&!c.charm));
});

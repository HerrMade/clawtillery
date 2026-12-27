'use strict';
// Replays of landings where the centre column looked safe but the descending crate
// struck an overhanging ledge, a bow, or coral. No player data or recorded match is required.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
const cases=[
  [886844310,1075.7171955501212,1115.071941705182,285.03],
  [4101453422,523.7619057739545,485.7614554896522,280.73],
  [1557015040,1024,1200,329.47],
  [4138776484,880,768,376.7,'kitchen',180],
  [1054536284,323.56961583857014,377.0440616951419,318.87,'aquarium',201],
  [3212297423,1360.6088304233238,797.2173682544059,311.9,'aquarium',141],
];
for(const [seed,x,z,previous,level='winter',floor=246] of cases)test('the descent clears overhangs in '+level+' / '+seed,t=>{
  const m=new Match({level,seed,players:4,catsPerTeam:4,bots:0,scheme:'standard',cratesPerRound:0});
  const s=m.sim;
  // Reproduce the broken top parcel while leaving the bow attached on the far side.
  if(x===1024)s.terrain.carve(x+8,303,z-7,58);
  const top=s.terrain.topAt(x,z);
  assert.equal(top,floor);
  const crate=()=>({kind:'crate',id:s.nextId++,type:'epic',x,y:top+200,z,vx:0,vy:-86,vz:0,yaw:3.74,landed:false,rest:false});
  const drop=o=>{
    for(let i=0;i<230&&!o.landed;i++)s._stepCrate(o,1/60);
    assert.ok(o.landed);
    return o.y;
  };
  assert.ok(Math.abs(drop(crate())-previous)<2,'the old spot still exhibits the early contact');
  assert.equal(s._crateFooting(x,z,top),false,'the original lane must now be rejected before ranking');
  const box=s._dropCrate();
  assert.ok(box);
  const event=s.events.at(-1),height=s.terrain.topAt(box.x,box.z);
  assert.deepEqual([event.x,event.z],[box.x,box.z]);
  const y=drop(box);
  t.diagnostic('gap before '+(previous-top).toFixed(1)+', after '+(y-height).toFixed(1));
  assert.ok(y-height<12,'must reach the walkable landing patch');
});

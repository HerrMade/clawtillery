'use strict';
// The view outside the kitchen window was always a sunny morning, also in the missions at sunset and at night.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Match}=require('../runtime/Match.cjs');
const {createView}=require('../runtime/Visuals.cjs');

// Mean colour of the picture in the upper part of the window, and all of its numbers.
function outside(sky,quality) {
  const {sim}=new Match({level:'kitchen',seed:1423,scheme:'standard',players:2,catsPerTeam:1,bots:0,sky});
  const view=createView(sim,quality),sum=[0,0,0];
  view.update(1/60,sim,[],{});
  let data,n=0;
  view.root.traverse(node=>{if(node.name==='breakfast light'&&node.mesh&&(!data||node.mesh.data.length>data.length))data=node.mesh.data;});
  assert.ok(data,'no window');
  for(let i=0;i<data.length;i+=9) {
    if(data[i+1]<900||data[i+1]>1150||data[i+2]<-1100)continue;
    for(let k=0;k<3;k++)sum[k]+=data[i+6+k]%2; // two and above name a material
    n++;
  }
  assert.ok(n>20,'only '+n+' corners');
  return {mean:sum.map(v=>v/n),data:Array.from(data)};
}

for(const quality of ['ultra','low'])test('the kitchen window shows the hour of the mission: '+quality,()=>{
  const [auto,day,sunset,night]=['auto','day','sunset','night'].map(sky=>outside(sky,quality)),light=v=>v.mean[0]+v.mean[1]+v.mean[2];
  assert.deepEqual(day.data,auto.data,'the usual morning stays');
  assert.ok(light(night)<.6*light(day),`night ${night.mean} day ${day.mean}`);
  assert.ok(sunset.mean[0]>sunset.mean[2]+.15,`sunset ${sunset.mean}`);
});

'use strict';
// Warning bands on explosive props, see runtime/Visuals.cjs, and the crater data behind them.
// Runs the real Host and reads the records that Unreal draws. Colour of a fresh break is native,
// see Clawtillery.Stage.FreshBreaks in ClawStage.cpp.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Match}=require('../runtime/Match.cjs');
// Every option is fixed, so a match without a picture starts from the same state.
const RULES={seed:476,players:4,catsPerTeam:4,bots:0,retreat:5,mode:'classic',scheme:'standard',weather:'auto',
  sky:'auto',safeStart:false,tideRule:'draw',funLoot:false};
const BARE=new Set(['backyard','kitchen','rooftops','harbor']);
const TURN=2*Math.PI;

function open(t,level,quality) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-hazard-')),host=new Host(dir);
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const frame=(steps,more)=>host.frame({width:1280,height:720,quality,steps,...more});
  frame(0,{init:{...RULES,level}});
  const {scene,match:{sim}}=host;
  return {host,scene,view:scene.view,sim,props:sim.level.props||[],frame};
}
// The last record of a node, or null when Unreal does not draw it.
function sent({scene},node) {
  const bytes=scene.last.get(scene.instances.get(node));
  return bytes?{alpha:bytes.readFloatLE(68),glow:bytes.readFloatLE(72),flags:bytes.readUInt32LE(76)}:null;
}
// Compares all bands with the state of the match. Returns those that are drawn.
function check(game) {
  const {view,sim,props}=game,bands=[];
  for(const root of view.roots)root?.traverse(n=>{if(n.name==='hazard band')bands.push(n);});
  assert.equal(bands.length,props.length,'a band without an explosive prop or the other way round');
  return props.flatMap((p,i)=>{
    const body=view.stageDetails.props[i].children[0],own=bands.filter(b=>b.parent===body),label=`${p.kind} ${i}`;
    assert.equal(own.length,1,`${label} has no band of its own`);
    const live=!sim.broken.includes(i)&&CT.Levels.supported(sim,p),shell=sent(game,body),mark=sent(game,own[0]);
    assert.equal(!!mark,live&&!!shell,`${label} is ${live?'whole':'gone'}, band drawn: ${!!mark}`);
    if(!mark)return [];
    // Plain opaque paint without shadow. Glow 1 would mean unlit.
    assert.equal(mark.flags,0,label);
    assert.ok(mark.glow<.2,label);
    assert.ok(Math.abs(mark.alpha*(p.kind==='glass'?.71:1)-shell.alpha)<1e-5,`${label} fades without its band`);
    return [{p,body,band:own[0]}];
  });
}
// Outermost surface on a level line towards the axis of a prop, shift units beside it.
function outer({data},[sx,sy,sz],angle,height,shift=0) {
  const c=Math.cos(angle),s=Math.sin(angle),cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
  let best=null;
  for(let i=0;i<data.length;i+=27) {
    const [p,q,r]=[i,i+9,i+18].map(k=>{
      const x=data[k]*sx,z=data[k+2]*sz;
      return [c*z-s*x-shift,data[k+1]*sy-height,c*x+s*z];
    });
    const w=[cross(q,r),cross(r,p),cross(p,q)],sum=w[0]+w[1]+w[2];
    if(!sum||w.some(x=>x*sum<0))continue;
    const far=(w[0]*p[2]+w[1]*q[2]+w[2]*r[2])/sum;
    if(!best||far>best.far)best={far,color:[...data.subarray(i+6,i+9)]};
  }
  return best;
}
const light=([r,g,b])=>.2126*r+.7152*g+.0722*b;
let palette;
// The band surrounds its prop, shows both colours from every side and carries the "!" at least twice.
function legible({p,body,band}) {
  const {data}=band.mesh,unit=[1,1,1],tones=new Map();
  let low=Infinity,high=-Infinity;
  for(let i=0;i<data.length;i+=9) {
    low=Math.min(low,data[i+1]);high=Math.max(high,data[i+1]);
    const color=[...data.subarray(i+6,i+9)];
    tones.set(color.join(),light(color));
  }
  palette??=[...tones.keys()].sort();
  assert.deepEqual([...tones.keys()].sort(),palette,`${p.kind} has colours of its own`);
  const [dark,bright]=[...tones.values()].sort((a,b)=>a-b);
  assert.equal(tones.size,2);
  assert.ok((bright+.05)/(dark+.05)>=7,'too little contrast');
  assert.ok(low>0&&high<p.h,`the band of a ${p.kind} leaves its prop`);
  const mid=(low+high)/2,isBright=hit=>light(hit.color)>.5*(dark+bright);
  for(let k=0;k<8;k++) {
    const angle=(k/8+1/18)*TURN,mark=outer(band.mesh,unit,angle,mid),shell=outer(body.mesh,body.scale,angle,mid);
    assert.ok(mark&&(!shell||mark.far>shell.far),`the ${p.kind} covers its band at side ${k}`);
  }
  const around=Array.from({length:72},(_,k)=>isBright(outer(band.mesh,unit,(k+.3)/72*TURN,mid)));
  const share=around.filter(Boolean).length/72;
  assert.ok(share>.15&&share<.85,`${p.kind}: ${share} of the band is bright`);
  // A dark stroke between two bright spots is far too narrow for a stripe.
  const beside=.15*(high-low),signs=Array.from({length:8},(_,k)=>k/8*TURN).filter(a=>
    !isBright(outer(band.mesh,unit,a,mid))&&[-beside,beside].every(x=>isBright(outer(band.mesh,unit,a,mid,x))));
  assert.ok(signs.length>=2,`${p.kind}: ${signs.length} symbols`);
}

test('there are 17 maps',()=>assert.equal(CT.Levels.list.length,17));
for(const [level,quality] of [...CT.Levels.list.map(l=>[l.id,'low']),['tavern','ultra'],['orbit','ultra']])
  test(`${level} (${quality}): exactly the explosive props wear a band, until they break`,t=>{
    const game=open(t,level,quality),{host,sim,props,frame}=game,start=check(game);
    assert.equal(!props.length,BARE.has(level));
    assert.equal(start.length>0,props.length>0);
    const seen=new Set();
    for(const mark of start)if(!seen.has(mark.band.mesh)){seen.add(mark.band.mesh);legible(mark);}
    const blown=new Set();
    for(const kind of new Set(props.map(p=>p.kind))) {
      const p=props.find((p,i)=>p.kind===kind&&!sim.broken.includes(i)&&CT.Levels.supported(sim,p));
      if(p)sim.explode(p.x,p.y+p.h/2,p.z,4,0);
      for(let k=0;k<24;k++) {
        frame(2);
        for(const e of host.events)if(e.e==='boom')props.forEach((q,i)=>{
          if(e.x===q.x&&e.y===q.y+10&&e.z===q.z&&e.r===CT.Levels.breakRadius(q))blown.add(i);
        });
        check(game);
      }
      assert.ok([...blown].some(i=>props[i].kind===kind),`${kind} wears a band but did not go off`);
    }
  });

test('the picture changes neither damage nor collision',t=>{
  const game=open(t,'tavern','low'),bare=new Match({...RULES,level:'tavern'}),sims=[game.sim,bare.sim];
  const touch=sim=>sim.level.props.flatMap(p=>Array.from({length:8},(_,k)=>CT.Levels.contact(sim,
    p.x+.95*p.r*Math.cos(k/8*TURN),p.y+.6*p.h,p.z+.95*p.r*Math.sin(k/8*TURN),2)));
  const same=()=>{
    const [a,b]=sims.map(s=>({touch:touch(s),broken:s.broken,time:s.time,
      cats:s.cats.map(({id,x,y,z,hp,alive})=>({id,x,y,z,hp,alive}))}));
    assert.deepEqual(a,b);
    assert.ok(Buffer.from(sims[0].terrain.d).equals(Buffer.from(sims[1].terrain.d)),'different craters');
    return a;
  };
  const before=same();
  assert.ok(before.touch.some(Boolean));
  const {x,y,z}=bare.sim.cats[0],p=bare.sim.level.props[0];
  for(const sim of sims){sim.explode(x,y,z,40,20);sim.explode(p.x,p.y+p.h/2,p.z,4,0);}
  for(let i=0;i<120;i++){game.frame(1);bare.step();}
  const after=same();
  assert.ok(after.broken.includes(0));
  assert.ok(after.cats[0].hp<before.cats[0].hp);
});

test('a tavern crater reaches Unreal as cut faces, intact ground does not',t=>{
  const {view,sim,frame}=open(t,'tavern','low');
  // Red from 3 upwards marks a fresh face, blue then holds the share of the cut. Pigment() reads both.
  const cuts=()=>{
    const list=[];
    for(const {mesh:{data}} of view.mesher.tiles.values())
      for(let i=0;i<data.length;i+=9)if(data[i+6]>=3)list.push(data[i+8]);
    return list;
  };
  assert.equal(cuts().length,0);
  sim.explode(800,sim.terrain.topAt(800,800),800,40,0);
  frame(1);
  view.mesher.update(view.camera.pos,Infinity);
  const shares=cuts();
  assert.ok(shares.length>100);
  assert.ok(shares.every(x=>x>=0&&x<=1));
  assert.ok(shares.some(x=>x===1)&&shares.some(x=>x<1),'no way from the rim to the full cut');
});

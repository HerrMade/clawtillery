'use strict';
// The last moments of a match as Unreal receives them: the final blow, a self hit, the water and the
// victory. The first half drives the expression layer alone, the second half plays real endings.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {describe,before,after,test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Acting}=require('../runtime/Acting.cjs');
const OPEN={open:1,wide:.3,round:0,press:0,loud:1,accent:.4};
const CLOSED={open:0,wide:0,round:0,press:1,loud:0,accent:0};
const PARTS=['earL','earR','eyeL','eyeR','pupilL','pupilR','whiskers','mouth'];
const SIZE={width:1280,height:720,inputs:[]};
const flat=nodes=>PARTS.flatMap(k=>[...nodes[k].pos,...nodes[k].rot,...nodes[k].scale]);
const gap=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])));
// A wince pulls the whiskers back. The core never scales them, so nothing else hides it.
const sweep=nodes=>nodes.whiskers.scale[0];
const folds=nodes=>[nodes.earL.rot[0],-nodes.earR.rot[0]];
function open(t,init) {
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-final-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(cache);
  host.frame({...SIZE,steps:0,init:{level:'tavern',seed:476,bots:0,...init},quality:'low'});
  return host;
}

describe('expression layer',()=>{
  let dir,source;
  before(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-final-'));
    const host=new Host(dir);
    host.frame({...SIZE,steps:0,init:{level:'tavern',seed:476,bots:0},quality:'low'});
    source=[...host.scene.view.cats.values()].find(r=>r.nodes);
    assert.ok(source,'no rig');
  });
  after(()=>{if(dir)fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});});

  // One idle cat that is not on turn, with a neutral core pose. Its even id leads with the right side.
  function stage() {
    const id=2,{rest}=source,nodes=Object.fromEntries(PARTS.map(k=>{
      const {name,pos,rot,scale}=source.nodes[k],m=[...source.nodes[k].worldMatrix()];
      return [k,{name,pos:[...pos],rot:[...rot],scale:[...scale],worldMatrix:()=>m}];
    }));
    for(const s of [1,-1]) {
      const k=s>0?'L':'R',pupil=nodes['pupil'+k],[x,y]=rest[pupil.name];
      nodes['ear'+k].rot=[s*.2,0,.1];
      nodes['eye'+k].rot=[0,0,0];
      nodes['eye'+k].scale[1]=1;
      pupil.pos[0]=x;pupil.pos[1]=y;
    }
    nodes.whiskers.scale=[1,1,1];
    nodes.mouth.rot[0]=0;
    const voice={on:0,open:0,wide:0,round:0,press:0,loud:0,accent:0};
    const cat={id,hp:100,alive:true,grounded:true,state:'idle',hurtT:99},turn={catId:id+1,phase:'settle',charging:false,power:0};
    const rig={nodes,rest,jaw:{visible:false},voice,personality:0};
    return {nodes,voice,cat,turn,rig,view:{clock:0,cats:new Map([[id,rig]]),state:{cats:[cat],turn}}};
  }
  const dmg=amount=>({e:'dmg',catId:2,amount});
  // A blast beside the left ear.
  function blast(s,...amounts) {
    const m=s.nodes.earL.worldMatrix();
    return [{e:'boom',x:m[12],y:m[13],z:m[14]},...amounts.map(dmg)];
  }
  // What pick reads after every tick. script changes the stage and returns the events of a tick.
  function trace(s,ticks,script,pick) {
    const layer=new Acting();
    return Array.from({length:ticks},(_,i)=>layer.draw(s.view,script(i)||[],1,()=>pick(s.nodes)));
  }

  test('the blow that takes the last life hurts like one that is survived',()=>{
    for(const hp of [40,0]) {
      const run=hit=>{
        const s=stage();
        s.cat.hp=hp;
        return trace(s,20,i=>hit&&!i&&blast(s,60),sweep).at(-1);
      };
      assert.ok(run(true)-run(false)>.3,'no wince with '+hp+' lives left');
    }
  });

  test('the last words take over from the pain, with level lips',()=>{
    const run=words=>{
      const s=stage();
      s.cat.hp=0;
      return trace(s,60,i=>{
        Object.assign(s.voice,i%8<4?OPEN:CLOSED,{on:1});
        s.rig.jaw.visible=i%8<4;
        return !i?blast(s,60):words&&i===30?[{e:'farewell',catId:2}]:[];
      },n=>[sweep(n)-1,n.mouth.rot[0]]);
    };
    const plain=run(false),words=run(true);
    assert.ok(plain.at(-1)[0]>.2,'without a farewell the wince ebbs away slowly');
    assert.ok(Math.abs(words.at(-1)[0])<.1,'the wince covers the farewell');
    for(const [,lips] of [...plain,...words])assert.ok(Math.abs(lips)<1e-9,'the pain tilts the speaking lips');
  });

  test('the water and the victory end the pain',()=>{
    const s=stage(),core=flat(s.nodes);
    const sunk=trace(s,260,i=>{
      if(i===20)Object.assign(s.cat,{alive:false,hp:0,state:'drown'});
      return !i?blast(s,60):i===20?[dmg(60),{e:'drown',catId:2}]:[];
    },flat);
    assert.ok(gap(sunk[19],core)>.1,'no wince before the water');
    assert.ok(gap(sunk.at(-1),core)<.002,'the wince goes on in the water');
    const cheer=hit=>{
      const s=stage();
      return trace(s,60,i=>{
        if(i===20)s.turn.phase='over';
        return hit&&!i&&blast(s,60);
      },sweep);
    };
    const hurt=cheer(true),calm=cheer(false);
    assert.ok(hurt[19]-calm[19]>.3,'no wince before the end');
    assert.ok(Math.abs(hurt.at(-1)-calm.at(-1))<.1,'the winner celebrates in pain');
  });

  test('a hard landing after a blast neither relaxes nor turns the face',()=>{
    const run=landing=>{
      const s=stage();
      return trace(s,38,i=>!i?blast(s,60):landing&&i===12?[dmg(5)]:[],folds);
    };
    const one=run(false),two=run(true);
    two.forEach(([left,right],i)=>{
      assert.ok(left>=one[i][0]-1e-9,'the struck ear rises at tick '+i);
      if(i>=12)assert.ok(left>right,'the face changes sides at tick '+i);
    });
  });

  test('a burst holds the wince instead of starting it again',()=>{
    const run=every=>{
      const s=stage();
      return trace(s,28,i=>i%every?[]:[dmg(5)],n=>[sweep(n),...folds(n)]);
    };
    const one=run(28),burst=run(8);
    burst.forEach((pose,i)=>assert.ok(gap(pose,one[i])<1e-9,'the face twitches at tick '+i));
  });

  test('the strongest of several blows in one frame counts, in any order',()=>{
    const run=(...amounts)=>{
      const s=stage();
      return trace(s,12,i=>!i&&blast(s,...amounts),flat);
    };
    const alone=run(60);
    assert.deepEqual(run(60,5),alone);
    assert.deepEqual(run(5,60),alone);
  });
});

// A duel of two single cats, both on their feet and the first one aiming.
function duel(t) {
  const host=open(t,{players:2,catsPerTeam:1}),{sim}=host.match,step=(steps=1)=>host.frame({...SIZE,steps});
  const ready=()=>sim.turn.phase==='aim'&&sim.cats.every(c=>c.alive&&c.grounded);
  for(let i=0;i<900&&!ready();i++)step();
  assert.ok(ready(),'the duel does not open');
  // Reads every rig while the layer is on it, together with the core values below it.
  const {acting}=host.scene,draw=acting.draw,seen=new Map();
  const read=({nodes:n})=>({sweep:sweep(n),fold:n.earL.rot[0],eyes:n.eyeL.visible&&n.eyeR.visible,
    crosses:n.xEyeL.visible||n.xEyeR.visible});
  acting.draw=function(view,events,steps,collect) {
    const core=new Map([...view.cats].map(([id,rig])=>[id,read(rig)]));
    const result=draw.call(this,view,events,steps,()=>{
      for(const [id,rig] of view.cats) {
        const now=read(rig),was=core.get(id);
        seen.set(id,{...now,core:was,pain:now.sweep/was.sweep-1});
      }
      return collect();
    });
    for(const [id,rig] of view.cats)assert.deepEqual(read(rig),core.get(id),'the core pose must come back');
    return result;
  };
  const active=sim.activeCat();
  return {host,sim,step,seen,active,other:sim.cats.find(c=>c!==active)};
}

test('the last cat beats itself: pain, farewell, then a clean victory',t=>{
  const {host,sim,step,seen,active:loser,other:winner}=duel(t),pain=[];
  sim.damage(loser,loser.hp,loser.id);
  assert.ok(loser.alive&&loser.hp===0,'the beaten cat has to stay for its farewell');
  let farewell=-1,over=-1;
  for(let i=0;i<2000&&(over<0||i<over+60);i++) {
    step();
    pain.push(seen.get(loser.id)?.pain);
    if(farewell<0&&host.events.some(e=>e.e==='farewell'&&e.catId===loser.id))farewell=i;
    if(over<0&&sim.turn.phase==='over')over=i;
  }
  t.diagnostic('farewell at tick '+farewell+', victory at tick '+over);
  assert.ok(farewell>20,'no farewell');
  assert.ok(pain[20]>.3,'the final self hit shows no pain');
  assert.ok(Math.abs(pain[farewell+45])<.05,'the pain covers the farewell');
  assert.ok(over>farewell&&sim.turn.winner===winner.team,'no victory');
  assert.ok(Math.abs(seen.get(winner.id).pain)<.05,'the winner celebrates in pain');
});

test('a rival drowns and the winner is hurt in the last moment: the eyes open again',t=>{
  const {sim,step,seen,active:winner,other:loser}=duel(t);
  sim.teams[loser.team].played=true; // end of match, the second team has already moved
  sim._drown(loser,false);
  let struck=false;
  for(let i=0;i<2000&&sim.turn.phase!=='over';i++) {
    // Cat litter or a hard landing can hurt this late, just before the match is called.
    if(!struck&&sim.turn.phase==='settle'&&sim._quiet()&&sim.time>=sim.exitUntil-.1) {
      sim.damage(winner,6,winner.id,true);struck=true;
    }
    step();
  }
  assert.equal(sim.turn.phase,'over','no victory');
  assert.equal(sim.turn.winner,winner.team);
  assert.ok(struck&&winner.hp>0&&winner.hurtT<.33,'the blow has to fall into the last third of a second');
  step();
  assert.ok(seen.get(winner.id).crosses,'the blow itself must stay visible');
  for(let i=0;i<60;i++)step();
  const {core,...face}=seen.get(winner.id);
  t.diagnostic('a second later the core '+(core.crosses?'still':'no longer')+' crosses the eyes');
  assert.ok(face.eyes&&!face.crosses,'the winner celebrates with crossed eyes');
  if(core.crosses)assert.ok(face.fold<core.fold-.5,'the ears stay pinned');
});

// A dark X with a light rim looked like a military cross as soon as the hit cat was tilted. Squeezed eyes, > <,
// close towards the nose and open outwards, so no angle turns them into one.
test('the eyes of a hit cat are squeezed shut and never form a cross',t=>{
  const {host}=duel(t),{nodes}=host.scene.view.cats.get(host.match.sim.cats[0].id);
  for(const [side,s] of [['L',1],['R',-1]]) {
    const {data}=nodes['xEye'+side].mesh,points=[];
    for(let i=0;i<data.length;i+=9)points.push([s*data[i],Math.abs(data[i+1])]);
    const nose=points.filter(p=>p[0]<-1.5),ear=points.filter(p=>p[0]>1.5);
    assert.ok(nose.length&&ear.length,`eye ${side} has two ends`);
    const tip=Math.max(...nose.map(p=>p[1])),gap=Math.min(...ear.map(p=>p[1]));
    assert.ok(tip<gap,`eye ${side}: strokes meet at the nose within ${tip.toFixed(2)}, open from ${gap.toFixed(2)}`);
  }
});

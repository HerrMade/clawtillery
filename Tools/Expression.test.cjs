'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {describe,before,after,test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Acting}=require('../runtime/Acting.cjs');
const OPEN={open:1,wide:.3,round:0,press:0,loud:1,accent:.4};
const CLOSED={open:0,wide:0,round:0,press:1,loud:0,accent:0};
const SMILE={open:.3,wide:1,round:0,press:0,loud:0,accent:1};
const ROUND={open:.6,wide:0,round:1,press:0,loud:.5,accent:0};
const PARTS=['earL','earR','eyeL','eyeR','pupilL','pupilR','whiskers','mouth'];
const EPS=1e-6,skip=()=>{};
const copy=nodes=>Object.fromEntries(PARTS.map(k=>{
  const {name,pos,rot,scale}=nodes[k];
  return [k,{name,pos:[...pos],rot:[...rot],scale:[...scale]}];
}));
const flat=nodes=>PARTS.flatMap(k=>[...nodes[k].pos,...nodes[k].rot,...nodes[k].scale]);
const gap=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])));
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
function within(x,core,lo,hi,what) {
  assert.ok(Number.isFinite(x)&&x>=Math.min(core,lo)-EPS&&x<=Math.max(core,hi)+EPS,what+': '+core+' became '+x);
}
function checkFace(core,now,rest) {
  for(const s of [1,-1]) {
    const k=s>0?'L':'R',ear='ear'+k,eye='eye'+k,pupil='pupil'+k,[x,y]=rest[core[pupil].name];
    within(s*now[ear].rot[0],s*core[ear].rot[0],-.31,1.12,ear+' fold');
    within(now[ear].rot[2],core[ear].rot[2],-.3,.65,ear+' back');
    within(now[pupil].pos[0]-x,core[pupil].pos[0]-x,-.5,.5,pupil+' x');
    within(now[pupil].pos[1]-y,core[pupil].pos[1]-y,-.29,.26,pupil+' y');
    const was=core[eye].scale[1],lid=now[eye].scale[1];
    within(lid,was,0,1.3,eye+' lid');
    assert.ok(lid>=.45*was-EPS&&lid<=1.32*was+EPS,eye+' leaves the core blink: '+was+' became '+lid);
  }
  within(now.mouth.rot[0],core.mouth.rot[0],-.16,.16,'lip tilt');
  assert.deepEqual([...now.mouth.pos,...now.mouth.scale],[...core.mouth.pos,...core.mouth.scale],'the measured mouth moved');
}
function stage(source,id,personality) {
  const nodes=copy(source.nodes),{rest}=source;
  for(const k of PARTS) {
    const m=[...source.nodes[k].worldMatrix()];
    nodes[k].worldMatrix=()=>m;
  }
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
  const cat={id,hp:100,alive:true,grounded:true,state:'idle'},turn={catId:id+1,phase:'aim',charging:false,power:0};
  const rig={nodes,rest,jaw:{visible:false},voice,personality};
  return {nodes,voice,cat,turn,rig,view:{cats:new Map([[id,rig]]),state:{cats:[cat],turn}}};
}
function hit(s,ear,amount=60) {
  const m=s.nodes[ear].worldMatrix();
  return [{e:'boom',x:m[12],y:m[13],z:m[14]},{e:'dmg',catId:s.cat.id,amount}];
}

describe('expression layer',()=>{
  const size={width:1280,height:720,inputs:[]};
  let dir,host,source;
  before(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-expression-'));
    host=new Host(dir);
    host.frame({...size,steps:0,init:{level:'tavern',seed:476,bots:4,botLevel:2},quality:'low'});
    source=[...host.scene.view.cats.values()].find(r=>r.nodes);
    assert.ok(source,'no rig');
  });
  after(()=>{if(dir)fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});});

  test('a running match with speech never clips a face',t=>{
    const {acting}=host.scene,draw=acting.draw,{id}=host.match.sim.cats[3],errors=[];
    let faces=0,shut=0;
    acting.draw=function(view,events,steps,collect) {
      const rigs=view.state.cats.map(c=>view.cats.get(c.id)).filter(r=>r?.nodes),cores=rigs.map(r=>copy(r.nodes));
      return draw.call(this,view,events,steps,()=>{
        rigs.forEach((r,i)=>{
          try{checkFace(cores[i],r.nodes,r.rest);}catch(e){errors.push(e);}
          faces++;
          if(cores[i].eyeL.scale[1]<.3)shut++;
        });
        return collect();
      });
    };
    try {
      for(let i=0;i<75;i++) {
        const speech={cat:id,...(i%4<2?OPEN:CLOSED)};
        host.frame({...size,steps:8,...(i%30<20?{speech}:{})});
      }
    } finally {acting.draw=draw;}
    if(errors.length)throw errors[0];
    assert.ok(faces>0,'no face was drawn');
    t.diagnostic(faces+' faces checked, '+shut+' with a nearly closed core lid');
  });

  test('speech, charging and hits stay in range at every core extreme and blinks still close',()=>{
    for(const p of [0,1,2,3])for(const face of [OPEN,CLOSED,SMILE,ROUND])for(const charging of [false,true]) {
      const s=stage(source,1+p,p),{nodes,rig}=s,layer=new Acting();
      Object.assign(s.voice,face,{on:1});
      rig.jaw.visible=face.open>0;
      s.turn.catId=s.cat.id+(charging?0:1);
      s.turn.charging=charging;
      for(let tick=0;tick<48;tick++) {
        layer.draw(s.view,tick===12?hit(s,p%2?'earL':'earR'):[],1,skip);
        if(tick%6!==5)continue;
        let last=[0,0];
        [0,.05,.4,1,1.3].forEach((lid,i)=>{
          for(const side of [1,-1]) {
            const k=side>0?'L':'R',pupil=nodes['pupil'+k],[x,y]=rig.rest[pupil.name];
            nodes['ear'+k].rot[0]=side*(-.4+.4*i);
            nodes['ear'+k].rot[2]=-.4+.3*i;
            nodes['eye'+k].scale[1]=lid;
            pupil.pos[0]=x-.6+.3*i;pupil.pos[1]=y-.35+.17*i;
          }
          nodes.mouth.rot[0]=-.2+.1*i;
          const core=copy(nodes);
          const lids=layer.draw(s.view,[],0,()=>{
            checkFace(core,nodes,rig.rest);
            if(rig.jaw.visible)assert.ok(Math.abs(nodes.mouth.rot[0]-core.mouth.rot[0])<EPS,'an open jaw was tilted');
            return [nodes.eyeL.scale[1],nodes.eyeR.scale[1]];
          });
          for(const k of [0,1])assert.ok(lids[k]>=last[k]-EPS,'a wider core lid looks more closed');
          last=lids;
        });
      }
    }
  });

  test('the eye slant only turns about the eye normal in every direction',()=>{
    const axes=rot=>{
      const m=CT3D.M4.trs([0,0,0],rot,[1,1,1]);
      return {side:[m[0],m[1],m[2]],normal:[m[8],m[9],m[10]]};
    };
    const s=stage(source,1,3),layer=new Acting();
    Object.assign(s.voice,CLOSED,{on:1});
    s.turn.catId=s.cat.id;s.turn.charging=true;
    layer.draw(s.view,[],30,skip);
    let most=0;
    for(const rot of [[0,0,0],[.35,-.5,.2],[-.4,.6,-.3],[.2,1.1,0]]) {
      s.nodes.eyeL.rot=[...rot];s.nodes.eyeR.rot=[...rot];
      const core=axes(rot),eyes=layer.draw(s.view,[],0,()=>[axes(s.nodes.eyeL.rot),axes(s.nodes.eyeR.rot)]);
      for(const eye of eyes) {
        assert.ok(dot(eye.normal,core.normal)>1-1e-5,'the eye leaves its socket at '+rot);
        const turned=Math.acos(Math.min(1,dot(eye.side,core.side)));
        assert.ok(turned<.302,'the slant is too large at '+rot);
        most=Math.max(most,turned);
      }
    }
    assert.ok(most>.1,'no slant to check');
  });

  test('interrupted speech, turns, charging, walking and hits never snap the face',()=>{
    const shape=n=>[...n.earL.rot,...n.earR.rot,n.eyeL.scale[1],n.eyeR.scale[1],n.whiskers.scale[0],n.whiskers.scale[1]];
    for(const p of [0,1,2,3]) {
      const s=stage(source,1+p,p),layer=new Acting(),folds=[];
      let last;
      for(let tick=0;tick<900;tick++) {
        Object.assign(s.voice,tick%12<7?OPEN:CLOSED,{on:tick>=400&&tick<760?1:0});
        s.turn.catId=s.cat.id+Math.floor(tick/20)%2;
        s.turn.charging=tick%50<18;
        s.cat.state=tick>330&&tick%70<25?'walk':'idle';
        if(tick===700)s.cat.hp=0;
        const events=tick===450||tick===680?hit(s,'earL'):tick===460?hit(s,'earR'):[];
        const now=layer.draw(s.view,events,1,()=>shape(s.nodes));
        assert.ok(now.every(Number.isFinite),'nonfinite face at tick '+tick);
        if(last)now.forEach((x,i)=>assert.ok(Math.abs(x-last[i])<.16,'personality '+p+', channel '+i+' snaps at tick '+tick));
        last=now;folds.push(now[0]);
      }
      assert.ok(Math.max(...folds)-Math.min(...folds)>.3,'the script did not move the ears');
    }
  });

  test('phrases, a shot, a walk and a hit look the same at every frame rate',()=>{
    const run=(steps,pauses)=>{
      const s=stage(source,2,2),layer=new Acting();
      return Array.from({length:90},(_,k)=>{
        const talking=k>=20&&k<36||k>=56&&k<70,shot=k>=72&&k<84;
        Object.assign(s.voice,k%2?CLOSED:OPEN,{on:talking?1:0});
        s.cat.state=k>=40&&k<48?'walk':'idle';
        s.turn.catId=s.cat.id+(shot?0:1);s.turn.charging=shot;
        for(let i=0;i<8;i+=steps) {
          layer.draw(s.view,k===30&&i===0?hit(s,'earL'):[],steps,skip);
          if(pauses)layer.draw(s.view,[],0,skip);
        }
        return layer.draw(s.view,[],0,()=>flat(s.nodes));
      });
    };
    const fine=run(1,false);
    assert.deepEqual(run(8,false),fine,'eight ticks per frame');
    assert.deepEqual(run(4,true),fine,'four ticks per frame with pauses');
  });

  test('speech, charging and a hit stay on their own cat and never write game state',()=>{
    const run=busy=>{
      const a=stage(source,1,1),b=stage(source,2,0),layer=new Acting(),{turn}=a;
      const view={cats:new Map([[1,a.rig],[2,b.rig]]),state:{cats:[a.cat,{id:3,hp:100},b.cat],turn}};
      turn.catId=1;turn.charging=busy;
      Object.assign(a.voice,OPEN,{on:busy?1:0});
      const state=()=>JSON.stringify([view.state,a.voice,b.voice]),old=state();
      const poses=Array.from({length:90},(_,i)=>
        layer.draw(view,busy&&i===20?hit(a,'earL'):[],1,()=>[flat(a.nodes),flat(b.nodes)]));
      assert.equal(state(),old,'the layer changed game state');
      return poses;
    };
    const calm=run(false),busy=run(true);
    assert.ok(gap(calm.at(-1)[0],busy.at(-1)[0])>.05,'the busy cat shows nothing');
    assert.deepEqual(busy.map(p=>p[1]),calm.map(p=>p[1]),'the neighbour reacts');
  });

  test('a failed draw restores the core and a new rig starts with a clean face',()=>{
    const s=stage(source,1,3),layer=new Acting(),core=flat(s.nodes);
    Object.assign(s.voice,OPEN,{on:1});
    assert.throws(()=>layer.draw(s.view,hit(s,'earL'),30,()=>{
      assert.ok(gap(flat(s.nodes),core)>.1,'no expression to restore');
      throw new Error('collect');
    }),/^Error: collect$/);
    assert.deepEqual(flat(s.nodes),core);
    s.view.cats.set(s.cat.id,{...s.rig});
    assert.ok(gap(layer.draw(s.view,[],0,()=>flat(s.nodes)),core)<EPS,'the new rig inherits an expression');
  });

  test('walking, falling and a knock-out hand the face back to the core pose',()=>{
    const changes={
      walk:s=>{s.cat.state='walk';},
      fall:s=>{s.cat.grounded=false;},
      knockout:s=>{
        s.cat.hp=0;Object.assign(s.voice,OPEN,{on:1});
        s.turn.catId=s.cat.id;s.turn.charging=true;
      }
    };
    for(const [name,change] of Object.entries(changes)) {
      const s=stage(source,2,2),layer=new Acting(),core=flat(s.nodes);
      const draw=(events,ticks)=>layer.draw(s.view,events,ticks,()=>flat(s.nodes));
      assert.ok(gap(draw(hit(s,'earR'),40),core)>.1,name+' starts without an expression');
      change(s);
      assert.ok(gap(draw([],240),core)<.002,name+' keeps an expression');
    }
  });

  test('the lips stay put under an open jaw and ease back after speech',()=>{
    const s=stage(source,1,3),layer=new Acting(),lips=()=>s.nodes.mouth.rot[0],core=lips();
    const run=ticks=>Array.from({length:ticks},()=>layer.draw(s.view,[],1,lips));
    s.turn.catId=s.cat.id;
    run(90);
    Object.assign(s.voice,OPEN,{on:1});s.rig.jaw.visible=true;
    assert.ok(run(60).every(x=>Math.abs(x-core)<EPS),'the open jaw was tilted');
    Object.assign(s.voice,CLOSED,{on:0});s.rig.jaw.visible=false;
    const back=[core,...run(150)];
    assert.ok(back.every((x,i)=>!i||Math.abs(x-back[i-1])<.02),'the lips snap back');
    assert.ok(Math.abs(back.at(-1)-core)>.03,'the resting tilt does not return');
  });

  test('a blast folds the nearer ear and broken input never poisons the face',()=>{
    const lean=ear=>{
      const s=stage(source,1,0);
      return new Acting().draw(s.view,hit(s,ear),15,()=>s.nodes.earL.rot[0]+s.nodes.earR.rot[0]);
    };
    assert.ok(lean('earL')>.1,'left blast');
    assert.ok(lean('earR')<-.1,'right blast');
    const s=stage(source,1,0),{id}=s.cat;
    Object.assign(s.voice,{on:1,open:NaN,wide:undefined,round:undefined,press:null,loud:NaN,accent:undefined});
    const events=[{e:'boom',x:NaN,y:0,z:0},{e:'boom'},{e:'dmg',catId:id,amount:NaN},{e:'dmg',catId:id,amount:20}];
    const pose=new Acting().draw(s.view,events,60,()=>flat(s.nodes));
    assert.ok(pose.every(Number.isFinite),'nonfinite face');
  });
});

'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const {Acting,SHAPES,MARK,measure}=require('../runtime/Acting.cjs');
const BREEDS=[1,2,3,4,5,6,7],SILENT={on:0,open:0,wide:0,round:0,press:0,loud:0,accent:0};
const look=breed=>({breed,fur:1,eyes:1,hat:0,body:0,outfit:0,personality:0,voice:0});
// Eight cats that only differ in their breed, unless breeds says otherwise.
function start(t,quality='ultra',breeds=[0,...BREEDS],init={}) {
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-groom-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true,maxRetries:3}));
  const host=new Host(cache),step=(steps,extra={})=>host.frame({width:1280,height:720,steps,inputs:[],...extra});
  const teams=[0,1].map(i=>({name:'Team '+i,cats:[0,1,2,3].map(k=>'Katze '+(4*i+k)),looks:breeds.slice(4*i,4*i+4).map(look)}));
  step(0,{init:{level:'tavern',seed:476,players:2,teams,...init},quality});
  const {cats}=host.match.sim,view=host.scene.view;
  const rigs=new Map(cats.map(c=>[c.look.breed,{cat:c,rig:view.cats.get(c.id)}]));
  return {host,step,view,cats,rigs};
}
// The same cat straight from the core, without any shaping.
const raw=({cat,rig},quality)=>Art.createCat({teamColor:rig.color,seed:cat.id+1,look:cat.look,ultra:quality!=='low'});
const floats=(d,i)=>[d[i],d[i+1],d[i+2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

for(const quality of ['ultra','low'])test('every breed leaves the outline of the house cat / '+quality,t=>{
  const {rigs}=start(t,quality);
  assert.equal(rigs.size,8);
  const house=measure(name=>rigs.get(0).rig.nodes[name]);
  for(const breed of BREEDS) {
    const {nodes}=rigs.get(breed).rig,own=measure(name=>nodes[name]),{ear,jowl}=SHAPES[breed];
    // At least half of the way to the goal has to arrive in the mesh that Unreal gets.
    for(const [key,goal] of [['earLong',ear[0]],['jowl',jowl]]) {
      const got=own[key]/house[key];
      // Differences below a tenth are a nuance and not an outline.
      if(Math.abs(goal-1)<.099)continue;
      assert.ok((got-1)/(goal-1)>.5,`breed ${breed}: ${key} is ${got.toFixed(2)}, goal ${goal}`);
    }
    t.diagnostic(`breed ${breed}: ear ${(own.earLong/house.earLong).toFixed(2)}, cheeks ${(own.jowl/house.jowl).toFixed(2)}`);
  }
});

for(const quality of ['ultra','low'])test('shaped skins stay sound and keep the face in place / '+quality,t=>{
  const {rigs}=start(t,quality);
  for(const breed of BREEDS) {
    const entry=rigs.get(breed),{nodes}=entry.rig,core=raw(entry,quality);
    let shaped=0;
    for(const name of ['head','earL','earR','body','legFL','tail']) {
      const mesh=nodes[name]?.mesh,from=core.find(name)?.mesh,label=`breed ${breed}, ${name}`;
      if(!mesh||!from||mesh.data.length===from.data.length)continue;
      const d=mesh.data,s=from.data,end=s.length;
      shaped++;
      // One invisible triangle more, on any quality.
      assert.equal(d.length,end+27,label);assert.equal(mesh.count,d.length/9,label);
      let folded=0,moved=0,rough=0,dyed=0,face=0;
      for(let i=0;i<end;i+=9) {
        const n=Math.hypot(d[i+3],d[i+4],d[i+5]),old=Math.hypot(s[i+3],s[i+4],s[i+5]);
        if(!Number.isFinite(d[i]+d[i+1]+d[i+2])||!(Math.abs(n-old)<1e-3*Math.max(1,old)))rough++;
        if(d[i+6]!==s[i+6]||d[i+7]!==s[i+7]||d[i+8]!==s[i+8])dyed++;
        const same=d[i]===s[i]&&d[i+1]===s[i+1]&&d[i+2]===s[i+2];
        if(same)continue;
        moved++;
        // Nose, lips and socket rims carry other parts, so not a single bit may change.
        const y=s[i+1],u=s[i]-8.84,flank=Math.abs(s[i+2]),v=flank-4.14;
        const rim=Math.hypot((.485*u-.875*v)/3.2,(y-6.19)/3.1),front=.875*u+.485*v>-3;
        if(name==='head'&&y<5.7&&(flank<2.3||front&&rim<1.03))face++;
      }
      assert.deepEqual({rough,dyed,face},{rough:0,dyed:0,face:0},label+': normals, pigment, fixed face');
      for(let i=0;i<end;i+=27) {
        const side=a=>{
          const [p,q,r]=[0,9,18].map(k=>floats(a,i+k)),n=[0,9,18].map(k=>floats(a,i+k+3));
          const face=cross(q.map((x,k)=>x-p[k]),r.map((x,k)=>x-p[k])),mean=[0,1,2].map(k=>n[0][k]+n[1][k]+n[2][k]);
          const size=Math.hypot(...face)*Math.hypot(...mean);
          return size>1e-6?dot(face,mean)/size:0;
        };
        const before=side(s),after=side(d);
        if(Math.abs(before)>.3&&before*after<0)folded++;
      }
      assert.ok(folded<=1+end/27*.01,label+': '+folded+' of '+end/27+' triangles are folded over');
      if(name==='head'||name.startsWith('ear'))assert.ok(moved>0,label+' was not shaped');
      if(from.masks)assert.ok(mesh.masks.length===4*mesh.count&&from.masks.every((x,i)=>mesh.masks[i]===x),label+' masks');
      // The mark, as ReadBreed() sees it after either way of rounding to bytes.
      const mark=[0,9,18].map(k=>floats(d,end+k));
      assert.deepEqual(mark[1],mark[0],label);assert.deepEqual(mark[2],mark[0],label);
      for(const byte of [x=>Math.floor(x*255),x=>Math.round(x*255),x=>Math.floor(x*255.999)])
        assert.deepEqual(floats(d,end+6).map(byte),[MARK.crest,MARK.seal,MARK.pitch*breed],label+' mark');
    }
    assert.ok(shaped>=3,`breed ${breed}: head and ears were not shaped`);
  }
  const {rig}=rigs.get(0);
  assert.equal(rig.nodes.head.mesh.data.length,raw(rigs.get(0),quality).find('head').mesh.data.length,'the house cat keeps the core skin');
});

test('a rig is shaped once, and the draw hands every scale back',t=>{
  const {view,rigs}=start(t);
  for(const breed of BREEDS) {
    const {rig}=rigs.get(breed),{nodes}=rig,skin=nodes.head.mesh;
    const scales=()=>['body','legFL','legBR','tail','whiskers'].map(k=>[...nodes[k].scale]);
    const before=scales();
    const during=new Acting().draw(view,[],0,scales);
    assert.equal(nodes.head.mesh,skin,'a second layer shaped the skin again');
    assert.deepEqual(scales(),before);
    // Paws keep their height, or the cat would hover.
    for(const i of [1,2])assert.equal(during[i][1],before[i][1]);
    assert.ok(Math.abs(during[4][2]/before[4][2]-SHAPES[breed].hair)<1e-9,'whisker length');
  }
});

test('the breed never reaches the simulation',t=>{
  // A second independent bot can choose a different shot: both its aiming
  // error and how many plans it has time to evaluate vary. Record the exact
  // bot inputs, then play them back with a different look like an online guest.
  const inputs=[];
  const run=(breed,record)=>{
    const {host,step,cats}=start(t,'low',Array(8).fill(breed),{bots:2,botLevel:2}),states=[];
    const match=host.match;
    let at=0;
    if(record)match.record=input=>{inputs.push(structuredClone(input));return input;};
    else match.step=()=>match.replay(structuredClone(inputs[at++]));
    for(let i=0;i<180;i++){
      step(8);
      const {turn,objs,teams}=match.sim;
      states.push([turn.team,turn.phase,turn.round,turn.weapon,
        cats.map(c=>[c.id,c.x,c.y,c.z,c.hp,c.state,c.yaw,c.pitch,c.vx,c.vy,c.vz]),
        objs.map(o=>[o.id,o.type,o.x,o.y,o.z]),teams.map(team=>({...team.ammo}))]);
    }
    assert.equal(record?inputs.length:at,1440);
    return states;
  };
  const expected=run(7,true);
  assert.ok(inputs.some(u=>u?.actions?.some(a=>a.a==='fireDown')),'exercise an actual attack');
  assert.deepEqual(run(0,false),expected);
});

test('same controls move the two most different breeds over the same ground',t=>{
  const run=breed=>{
    const {host,step,cats}=start(t,'low',Array(8).fill(breed),{bots:0}),path=[];
    for(let i=0;i<30 && host.match.sim.turn.phase==='start';i++)step(8);
    const cat=cats.find(c=>c.id===host.match.sim.turn.catId);
    const startX=cat.x,startZ=cat.z;
    for(let i=0;i<68;i++){
      const inputs=i===0?[{key:'W',down:true}]:i===26?[{key:'W',down:false}]:[];
      step(1,{inputs});path.push([cat.x,cat.y,cat.z,cat.state]);
    }
    assert.ok(path.some(([x,y,z])=>Math.hypot(x-startX,z-startZ)>1),'the walk must move the cat');
    return path;
  };
  assert.deepEqual(run(0),run(7));
});

// One cat of the match with its own voice, eyes open.
function solo(t) {
  const {view,cats}=start(t),cat=cats[0],{nodes,rest,jaw}=view.cats.get(cat.id),voice={...SILENT};
  for(const side of ['L','R'])nodes['eye'+side].scale[1]=1;
  const rig={nodes,rest,jaw,voice,personality:0};
  const state={cats:[{...cat,grounded:true,state:'idle'}],turn:{...view.state.turn,catId:cat.id,charging:false}};
  const layer=new Acting(),stage={cats:new Map([[cat.id,rig]]),state};
  const say=(face,ticks)=>Array.from({length:ticks},()=>{
    Object.assign(voice,SILENT,{on:1},face);
    return layer.draw(stage,[],1,()=>({fan:nodes.whiskers.scale[1],sweep:nodes.whiskers.scale[0],
      pads:nodes.whiskers.pos[0],cheek:nodes.lidBaseL.pos[1],lips:JSON.stringify([jaw.pos,jaw.scale,nodes.mouth.pos,nodes.mouth.scale])}));
  });
  return {say,lips:JSON.stringify([jaw.pos,jaw.scale,nodes.mouth.pos,nodes.mouth.scale])};
}
test('E, O and closed lips look different around the measured mouth',t=>{
  const {say,lips}=solo(t);
  const shut=say({press:1},90).at(-1),wide=say({open:.4,wide:1},90).at(-1),round=say({open:.4,round:1},90).at(-1);
  assert.ok(wide.fan-round.fan>.15,'an O gathers the whiskers');
  assert.ok(round.pads-wide.pads>.1,'an O pushes the pads forward');
  assert.ok(wide.cheek-round.cheek>.1,'an E lifts the cheeks below the eyes');
  assert.ok(wide.fan-shut.fan>.2,'pressed lips pull the whiskers in');
  for(const pose of [shut,wide,round])assert.equal(pose.lips,lips,'the measured mouth moved');
});
test('single syllables and the pop after M, B and P stay visible',t=>{
  const {say}=solo(t);
  say({open:.7},60);
  const run=[];
  for(let i=0;i<8;i++)run.push(...say({press:0,open:0},6),...say({open:1},6));
  const late=run.slice(48).map(p=>p.fan);
  assert.ok(Math.max(...late)-Math.min(...late)>.04,'the syllables blur into one pose');
  const plain=say({open:0},12)&&Math.max(...say({open:.7},12).map(p=>p.pads));
  const burst=say({press:1},12)&&Math.max(...say({open:.7},12).map(p=>p.pads));
  assert.ok(burst-plain>.08,'no pop after closed lips');
  const calm=say({open:.7},60).map(p=>p.pads);
  assert.ok(Math.abs(calm.at(-1)-calm.at(-10))<.01,'the pop does not settle');
});

test('both sides of the breed mark agree',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../Source/ClawtilleryUE/ClawGroom.cpp'),'utf8');
  const [,crest,seal,pitch]=source.match(/Crest=(\d+),Seal=(\d+),Pitch=(\d+);/).map(Number);
  assert.deepEqual({crest,seal,pitch},MARK);
  const rows=source.match(/FCoat Coats\[\]=\{([\s\S]*?)\}\};/)[1].match(/\/\/ \d /g).map(x=>Number(x.slice(3)));
  // The last row closes the table, so its comment stands behind the match.
  assert.deepEqual(rows,SHAPES.map((_,i)=>i).slice(0,-1));
});

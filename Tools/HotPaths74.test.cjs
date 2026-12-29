'use strict';
// Scene packets of a real match with four crews, through turn changes and explosions.
//   node --test Tools/HotPaths74.test.cjs
// The first test encodes every picture a second time in the plain way the hot paths replaced and compares
// the bytes. It has no time limits. For the cost per kind of packet, which the traces of the game do not
// contain, set CLAW_PROFILE=1. That only reports and never fails on a number.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {performance}=require('node:perf_hooks');
const {Host,encodeLine}=require('../runtime/Host.cjs');
const {Scene,RECORD}=require('../runtime/Scene.cjs');
const {Acting}=require('../runtime/Acting.cjs');

const REQUEST={width:1280,height:720,inputs:[]};
function open(t) {
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-hot-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true}));
  const host=new Host(cache);
  host.init({players:4,bots:4,botLevel:2,catsPerTeam:4,level:'abbey',seed:74},'ultra');
  return host;
}
// Runs until three turns have changed and something has exploded, at most to the end of round three.
function play(host,picture) {
  const {match,scene}=host,{sim}=match,seen={turns:0,booms:0};
  picture(()=>host.frame({...REQUEST,steps:0}),()=>'opening');
  while(sim.turn.phase!=='over'&&sim.turn.round<=3&&!(seen.turns>=3&&seen.booms)) {
    const before=match.turnKey;
    picture(()=>host.frame({...REQUEST,steps:2}),()=>{
      if(match.turnKey!==before)seen.turns++;
      if(host.events.some(e=>e.e==='boom'&&e.r>0))seen.booms++;
      return scene.bursts.length?'explosion':sim.turn.phase==='start'?'turn':'other';
    });
  }
  return seen;
}

// ------------------------------------------------------------ the plain encoding
function plainCoat(n,fluffy) {
  const name=n.name,finish=n.userData.finish;
  if(/^eye[LR]$/.test(name))return 32;
  if(/^pupil[LR]$/.test(name))return 64;
  if(finish!==1&&finish!==5)return 0;
  const region=name==='head'?(fluffy?7:1):
    name==='body'?(n.children.some(c=>c.name==='jacket')?5:fluffy?6:0):
    name.startsWith('ear')?2:name.startsWith('leg')?3:4;
  return 16|(region<<5);
}
function plainWear(n,hats) {
  if(hats.has(n))return hats.get(n);
  const finish=n.userData.finish;
  if(finish===1||finish===5||/^(eye[LR]|pupil[LR]|mouth|fans)$/.test(n.name))return 0;
  return {3:1,7:1,4:2,6:3}[finish]||0;
}
// Undefined for a name that only the table in Scene.cjs knows. See crafts below.
const TABLE={vase:9,coaster:9,'tap-1':10,fork:10,food:11,ball:11,duck:11,glass:13,shelf:14,tree:15};
function plainCraft(n) {
  const label=String(n.name||''),prop=/\b(barrel|stein|bottle)s?\b/i.exec(label);
  if(n.userData.weaponFinish)return n.userData.weaponFinish;
  if(/^(weapon:|armory\b)/.test(label))return 1;
  if(prop)return {barrel:6,stein:7,bottle:8}[prop[1].toLowerCase()];
  return n.alpha<.995?0:TABLE[label.toLowerCase()];
}
// Everything after id and key, written while the matrices of the picture are still in place.
function plainRecord(scene,{n,m,cat,coat},veils,camera,part) {
  const v=scene.view,bytes=Buffer.alloc(RECORD),fields=new Float32Array(20);let tint=n.tint||[1,1,1];
  for(let i=0;i<4;i++)for(let j=0;j<3;j++)fields[2+3*i+j]=m[4*i+j];
  if(part){
   const rim=part.kind==='flash',range=Math.hypot(...camera.pos.map((v,k)=>m[12+k]-v));
   const width=rim?.61:Math.min(.7,range*Math.tan(camera.fov*.5)*.021/Math.max(.1,part.size));
   for(let j=2;j<=10;j++)fields[j]*=width;
   if(!rim){
     for(let j=5;j<=7;j++)fields[j]*=.58;
     const palette=v.theme.particles;
     tint=tint.map((c,k)=>Math.min(.95,c*.46+(palette.debris||palette.dust)[k]*.54));
   }
 }
 const veil=cat?1:veils.get(n)??1;
  fields.set([tint[0],tint[1],tint[2],n.alpha*veil,n.unlit?1:(n.emissive||0)],14);
  Buffer.from(fields.buffer).copy(bytes);
  const flags=(n===v.water?1:0)|(n.castShadow?2:0)|(n.userData.terrain?4:0)|(cat?8:0)|(coat||0)|
    (cat&&scene.quality!=='low'?plainWear(n,scene.hats)<<12:0);
  const crafted=veil===1&&!cat&&!n.unlit&&!n.userData.terrain&&(v.quality==='high'||v.quality==='ultra');
  return {n,cat,bytes,flags,craft:crafted?plainCraft(n):0};
}
// Listens in on the steps of Scene.frame. Nothing is called twice, because holdCats remembers its answers.
function watch(scene) {
  const now={},acting=scene.acting=new Acting(),sight=scene.sight=new Scene.Sight();
  const {draw}=acting,{update}=sight,{holdCats}=scene;
  acting.draw=function(...args){return now.drawn=draw.apply(this,args);};
  scene.holdCats=function(...args) {
    const keep=holdCats.apply(this,args);
    now.kept=new Set();
    return d=>{const yes=keep(d);if(yes)now.kept.add(d);return yes;};
  };
  sight.update=function(nodes,...rest) {
    const v=scene.view,veils=update.call(this,nodes,...rest),fluffy=new Set();
    for(const rig of v.cats.values())if(rig.breed===1||rig.breed===3)fluffy.add(rig.batch);
    const plain=now.drawn.flatMap(d=>d.parts?(now.kept.has(d)?d.parts.filter(Boolean):[])
      .map(p=>({n:p.n,m:p.m,cat:true,coat:plainCoat(p.n,fluffy.has(d.n))})):[d]);
    assert.equal(nodes.length,plain.length,'the list of nodes has changed');
    plain.forEach((d,i)=>assert.ok(d.n===nodes[i].n&&d.m===nodes[i].m,'the order of the nodes has changed'));
    const legacy=new Set(v.fx.active.filter(i=>i.kind==='puff'&&(i.hot&&i.cool||i.opacity===.51)).map(i=>i.n));
    const parts=new Map();
   for(const a of v.fx.active){
     if(a.blastRay||a.jet==='spark') legacy.add(a.n);
     if(a.kind==='chip') parts.set(a.n,a);
   }
   for(const a of v.spectacle?.active||[]){
     if(['fire','dust'].includes(a.kind))legacy.add(a.n);
     if(['shard','flash'].includes(a.kind))parts.set(a.n,a);
   }
   now.records=plain.filter(({n})=>!legacy.has(n)&&n.mesh?.count&&!(n.alpha<.06)).map(d=>plainRecord(scene,d,veils,rest[0],parts.get(d.n)));
    // The full scene packet also holds the heavy Ultra sets behind the lens.
    // Reconstruct them from the hierarchy, independently of Scene.resident and
    // of the encoded flags. A resident may not leak into the visible picture.
    if(scene.quality==='ultra'){
      function behind(node,hidden){
        if(!node)return;
        hidden=hidden||!node.visible;
        if(hidden && node.mesh?.data?.byteLength>=1048576 && node.alpha>=.06 &&
           /^(distant set|local express|painted miniatures)$/.test(node.name)){
          const ref=plainRecord(scene,{n:node,m:node.worldMatrix()},veils,rest[0]);
          ref.flags|=1<<17;
          now.records.push(ref);
        }
        for(const child of node.children)behind(child,hidden);
      }
      for(const root of v.roots)behind(root,false);
    }
    return veils;
  };
  return now;
}
const pack=list=>Buffer.from(new Float32Array(list).buffer).toString('base64');

test('packets keep every byte through turn changes and explosions',t=>{
  const host=open(t),{scene}=host,now=watch(scene),client=new Map(),crafts=new Map(),kinds=new Set();
  let rested=0,tails=0;
  const seen=play(host,(draw,kindOf)=>{
    const previous=scene.last,before=new Map(client),frame=draw(),kind=kindOf();
    kinds.add(kind);

    // What the game knows after this packet is exactly the picture, without a needless record.
    const moves=Buffer.from(frame.instances,'base64');
    assert.equal(moves.length%RECORD,0);
    for(let at=0;at<moves.length;at+=RECORD) {
      const rec=moves.subarray(at,at+RECORD),id=rec.readUInt32LE(0);
      if(!rec.readUInt32LE(4)){assert.ok(client.delete(id),'an unknown node was removed');continue;}
      assert.ok(!before.get(id)?.equals(rec),'a resting node was sent again');
      client.set(id,rec);
    }
    assert.equal(client.size,scene.last.size);
    for(const [id,rec] of scene.last)assert.ok(client.get(id)?.equals(rec),'the game holds another record');

    // Resting nodes share their buffer with the last picture, all others leave that picture intact.
    assert.equal(new Set(scene.last.values()).size,scene.last.size,'two nodes share a buffer');
    for(const [id,old] of previous) {
      assert.ok(before.get(id).equals(old),'a record of the last picture was overwritten');
      if(!scene.last.get(id)?.equals(old))continue;
      assert.ok(scene.last.get(id)===old,'a resting node got a new buffer');rested++;
    }

    // Every record against the plain encoding.
    const drawn=new Set();
    for(const {n,cat,bytes,flags,craft} of now.records) {
      const id=scene.instances.get(n),geo=scene.geometry.get(n.mesh),rec=scene.last.get(id);
      drawn.add(id);
      assert.ok(rec,'a node is missing: '+n.name);
      let finish=craft;
      if(finish===undefined) {
        // The table decides by name alone, so an opaque name always has to give the same finish.
        finish=rec.readUInt32LE(76)>>>8&15;
        assert.equal(crafts.get(n.name)??finish,finish,'the finish of a name has changed: '+n.name);
        assert.ok(!finish||finish>=9,'a finish that no table holds: '+n.name);
        crafts.set(n.name,finish);
      }
      const tissue=cat&&n.name==='head'&&geo.kin?1<<16:0;
      bytes.writeUInt32LE(id,0);bytes.writeUInt32LE(geo.key,4);
      bytes.writeUInt32LE((flags|tissue|(finish>0&&finish<16?finish<<8:0))>>>0,76);
      assert.ok(rec.equals(bytes),'the record differs: '+n.name);
    }
    assert.equal(drawn.size,scene.last.size);

    // Dots and flecks in their order.
    const lit=scene.view.fx.parts.filter(p=>p.a>=.008&&p.size>0&&!Scene.bead(p));
    const dot=p=>[p.x,p.y,p.z,p.size,p.r,p.g,p.b,p.a];
    assert.equal(frame.particles,pack(lit.filter(p=>!Scene.swift(p)).flatMap(dot)));
    assert.equal(frame.flecks,pack(lit.filter(p=>Scene.swift(p)).flatMap(p=>[...dot(p),p.vx,p.vy,p.vz])));

    // send() writes latin1, which is only the same as UTF-8 for ASCII. Both forms still hold the whole frame.
    const text=JSON.stringify(frame);
    for(const tail of [false,true]) {
      const line=encodeLine(frame,tail);
      assert.ok(Buffer.from(line,'latin1').equals(Buffer.from(line,'utf8')),'a line is not ASCII');
      assert.ok(line.endsWith('\n')&&line.indexOf('\n')===line.length-1,'a packet is not one line');
      const [head,bulk]=line.slice(0,-1).split('\t'),read=JSON.parse(head);
      if(bulk!==undefined) {
        let at=0;
        read.inline=Object.fromEntries(read.inline.map(([key,size])=>[key,bulk.slice(at,at+=size)]));
        assert.equal(at,bulk.length);tails++;
      }
      assert.ok(JSON.stringify(read)===text,'a line has lost data');
    }
  });
  t.diagnostic(`${seen.turns} turn changes, ${seen.booms} explosions, ${rested} resting records, ${tails} geometry tails`);
  // Otherwise the match did not show what this test is about.
  assert.ok(seen.turns&&seen.booms&&rested,'the match has no turn change, no explosion or no resting node');
  assert.ok(kinds.has('turn')&&kinds.has('explosion'));
});

test('cost by kind of packet',{skip:!process.env.CLAW_PROFILE&&'set CLAW_PROFILE=1'},t=>{
  const host=open(t),{scene}=host,{frame:draw}=scene,rows=new Map();
  let sceneMs=0;
  scene.frame=function(...args) {
    const from=performance.now();
    try {return draw.apply(this,args);}
    finally {sceneMs=performance.now()-from;}
  };
  play(host,(next,kindOf)=>{
    const start=performance.now(),frame=next(),drawn=performance.now(),line=encodeLine(frame,true),end=performance.now();
    const kind=kindOf(),size=text=>text?.length||0;
    if(!rows.has(kind))rows.set(kind,[]);
    rows.get(kind).push({host_ms:drawn-start-sceneMs,scene_ms:sceneMs,encode_ms:end-drawn,line_chars:line.length,
      moved_nodes:Buffer.byteLength(frame.instances,'base64')/RECORD,all_nodes:scene.last.size,
      inline_chars:Object.values(frame.inline).reduce((sum,data)=>sum+size(data),0),
      chart_chars:size(frame.chart),assets:frame.assets.length});
  });
  for(const [kind,list] of rows) {
    t.diagnostic(`${kind}: ${list.length} packets (median / p95 / max)`);
    for(const key of Object.keys(list[0])) {
      const all=list.map(row=>row[key]).sort((a,b)=>a-b),at=share=>all[Math.ceil(share*all.length)-1];
      t.diagnostic(`  ${key}: ${[at(.5),at(.95),at(1)].map(x=>key.endsWith('_ms')?x.toFixed(2):Math.round(x)).join(' / ')}`);
    }
  }
});

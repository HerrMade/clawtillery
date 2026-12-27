'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const {Scene}=require('../runtime/Scene.cjs');

const TICKS=60,LONGEST=180,TEAMS=4,TOP=10,BURSTS=5,RECORD_CAP=8*1024*1024;
const KINDS={overflow:'dynamic overflow',fresh:'new without inline',mask:'mask',backed:'backing copy, not blocking'};
const USAGE='Usage: node Tools/StreamAudit.cjs level seed skill scheme seconds [steps 1..8 [width height]] | check';
const size=n=>n<1048576?(n/1024).toFixed(1)+'K':(n/1048576).toFixed(2)+'M';
const label=text=>String(text||'unnamed').replace(/[^\x20-\x7e]/g,'?').replace(/\d+/g,'#').slice(0,36);
const largest=(map,count)=>[...map.values()].sort((a,b)=>b.bytes-a.bytes).slice(0,count);
const listed=entries=>entries.map(e=>e.name+' '+size(e.bytes)).join(', ')||'none';

function options(args) {
  const [level='market',seedText='4106',skillText='3',scheme='brawl',secondsText='80',
    stepsText='2',widthText='1920',heightText='1080']=args;
  const known=CT.Levels.list.map(l=>l.id);
  if(!known.includes(level))throw new Error('Unknown level. Known: '+known.join(' '));
  const [seed,skill,seconds,steps,width,height]=
    [seedText,skillText,secondsText,stepsText,widthText,heightText].map(Number);
  const whole=(n,low,high)=>Number.isInteger(n)&&n>=low&&n<=high;
  if(![seed,skill].every(n=>Number.isInteger(n)&&n>=0)||!(seconds>0))throw new Error(USAGE);
  if(args.length===7||args.length>8||!whole(steps,1,8)||![width,height].every(n=>whole(n,64,16384)))throw new Error(USAGE);
  return {level,seed,skill,scheme,seconds:Math.min(LONGEST,seconds),steps,width,height};
}

function pipeBytes(frame) {
  const text=JSON.stringify(frame);
  return text.length+5*(text.match(/[^\x00-\x7f]/g)||[]).length+1;
}

function sourceOf({n,cat},water) {
  const data=n.userData||{},batch=data.joint?.batch;
  const type=data.terrain?'terrain':n===water?'water':batch?.userData?.hero?'cat':
    batch?label(batch.name):cat?'rig':data.stream?'stream':'node';
  return type+'/'+label(n.name);
}

function ownersOf(nodes,scene) {
  const owners=new Map();
  for(const item of nodes) {
    const id=scene.instances.get(item.n),record=scene.last.get(id);
    if(!record)continue;
    const key=record.readUInt32LE(4);
    if(!owners.has(key))owners.set(key,{id,source:sourceOf(item,scene.view.water),terrain:!!item.n.userData?.terrain,
      stream:!!item.n.userData?.stream,vertex:item.n.mesh?.data?.byteLength||0});
  }
  return owners;
}

function add(map,name,bytes) {
  let e=map.get(name);
  if(!e)map.set(name,e={name,count:0,bytes:0,max:0,fresh:0,nodes:new Set(),moved:new Set()});
  e.count++;e.bytes+=bytes;e.max=Math.max(e.max,bytes);
  return e;
}

const tally=()=>({files:0,bytes:0,frames:0,at:-1});

class Detail {
  constructor() {
    this.kinds={overflow:tally(),fresh:tally(),mask:tally(),backed:tally()};
    this.rows=new Map();this.frames=[];
  }
  frame(at,boom,writes,inline,load) {
    const raw=new Map(inline.map(([key,text])=>[Number(key),Buffer.byteLength(text,'base64')]));
    const total=[...raw.values()].reduce((a,b)=>a+b,0);
    const f={at,boom,load,total,files:0,blocked:0,overflow:0,sent:total,pipe:load};
    for(const {key,mask,dynamic,source,vertex,bytes} of writes) {
      const twin=mask?0:raw.get(key)||0,kind=mask?'mask':twin?'backed':dynamic?'overflow':'fresh';
      const sum=this.kinds[kind],file=key+(mask?'.ctm.kin':'.ctm'),id=file+' '+kind;
      sum.files++;sum.bytes+=bytes;
      if(sum.at!==at){sum.at=at;sum.frames++;}
      if(twin)f.sent-=twin;
      else {
        f.files++;f.blocked+=bytes;f.pipe+=4*Math.ceil(bytes/3);
        if(kind==='overflow')f.overflow+=bytes;
      }
      let row=this.rows.get(id);
      if(!row)this.rows.set(id,row={file,kind,count:0,bytes:-1,times:[]});
      row.count++;
      if(row.times.length<6)row.times.push(at.toFixed(2));
      if(bytes>row.bytes)Object.assign(row,{at,bytes,vertex,source,twin,total,load});
    }
    f.demand=f.sent+f.overflow;
    this.frames.push(f);
  }
  top() {
    return [...this.rows.values()].sort((a,b)=>(a.kind==='backed')-(b.kind==='backed')||
      b.bytes-a.bytes||b.count-a.count).slice(0,TOP);
  }
  report({steps,width,height}) {
    const {frames,kinds}=this;
    const stalls=frames.filter(f=>f.files).sort((a,b)=>b.blocked-a.blocked);
    const files=stalls.reduce((n,f)=>n+f.files,0),bytes=stalls.reduce((n,f)=>n+f.blocked,0);
    const most=name=>{
      const f=frames.reduce((a,b)=>b[name]>a[name]?b:a);
      return `${size(f[name])} at ${f.at.toFixed(2)} s`;
    };
    const demand=frames.map(f=>f.demand).sort((a,b)=>a-b);
    const p95=demand[Math.min(demand.length-1,Math.floor(.95*demand.length))];
    return [
      `detail at ${width}x${height}, ${steps} ticks per frame, opening ignored, raw bytes except json:`,
      `blocking non-terrain: ${files} files ${size(bytes)} in ${stalls.length} of ${frames.length} frames`,
      ...Object.entries(KINDS).map(([kind,name])=>{
        const t=kinds[kind];
        return `${name}: ${t.files} files ${size(t.bytes)} in ${t.frames} frames`;
      }),
      `inline demand (sent + overflow): p95 ${size(p95)}, max ${most('demand')}; sent max ${most('sent')}; overflow max ${most('overflow')}`,
      `json max if every blocking file went inline: about ${most('pipe')}, UE record cap ${size(RECORD_CAP)}`,
      ...stalls.slice(0,BURSTS).map(f=>`blocking burst at ${f.at.toFixed(2)} s${f.boom?' (boom)':''}: ${f.files} files ${size(f.blocked)}, overflow ${size(f.overflow)}, demand ${size(f.demand)}, frame inline ${size(f.total)}, json ${size(f.load)}`),
      `top ${TOP} non-terrain files by largest write, blocking first:`,
      ...this.top().map((r,i)=>`${i+1}. ${r.file} ${r.source}: ${KINDS[r.kind]}, x${r.count}, largest at ${r.at.toFixed(2)} s: vertex ${r.vertex} B, disk ${r.bytes} B, matched inline ${r.twin} B, frame inline ${r.total} B, json ${size(r.load)}; written at ${r.times.join(', ')}${r.count>r.times.length?', ...':''} s`)
    ];
  }
}

function check() {
  const assert=require('node:assert/strict');
  const text=n=>Buffer.alloc(n).toString('base64');
  const write=(key,bytes,more)=>({key,bytes,vertex:bytes,source:'node/test',mask:false,dynamic:false,...more});
  const detail=new Detail();
  detail.frame(1,false,[write(1,300),write(2,500,{dynamic:true}),write(3,700),write(3,40,{mask:true,vertex:700})],
    [['1',text(300)],['4',text(200)]],1000);
  detail.frame(2,true,[write(2,600,{dynamic:true})],[],100);
  const {overflow,fresh,mask,backed}=detail.kinds,[first]=detail.frames;
  assert.deepEqual([overflow,fresh,mask,backed].map(t=>[t.files,t.bytes,t.frames]),
    [[2,1100,2],[1,700,1],[1,40,1],[1,300,1]]);
  assert.deepEqual([first.files,first.blocked,first.total,first.sent,first.demand,first.pipe],[3,1240,500,200,700,2660]);
  assert.deepEqual(detail.top().map(r=>`${r.file} x${r.count} ${r.bytes} ${r.twin}`),
    ['3.ctm x1 700 0','2.ctm x2 600 0','3.ctm.kin x1 40 0','1.ctm x1 300 300']);
  assert.ok(detail.report({steps:2,width:1920,height:1080}).some(l=>l.startsWith('blocking non-terrain: 4 files')));
  const base=['market','1','3','brawl','10'],view=o=>[o.steps,o.width,o.height];
  assert.deepEqual(view(options([])),[2,1920,1080]);
  assert.deepEqual(view(options([...base,'4','3440','1440'])),[4,3440,1440]);
  for(const tail of [['0'],['9'],['1.5'],['2','3440'],['2','3440','0'],['2','3440','1440','1']])
    assert.throws(()=>options([...base,...tail]),{message:USAGE});
  return 'StreamAudit check passed';
}

function audit({level,seed,skill,scheme,seconds,steps,width,height}) {
  const sight=Scene.Sight.prototype,look=sight.update,write=fs.writeFileSync;
  if(typeof look!=='function')throw new Error('Scene.Sight.prototype.update is missing');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-stream-audit-'));
  let files=[],nodes=[];
  try {
    fs.writeFileSync=function(file,data,...rest) {
      const result=write.call(fs,file,data,...rest);
      if(typeof file==='string'&&path.dirname(file)===dir)files.push({name:path.basename(file),bytes:Buffer.byteLength(data)});
      return result;
    };
    sight.update=function(list,...rest) {
      nodes=list;
      return look.call(this,list,...rest);
    };

    const host=new Host(dir),screen={width,height},detail=new Detail();
    const opening=host.frame({...screen,steps:0,quality:'ultra',
      init:{level,seed,scheme,skill,botSkill:skill,players:TEAMS,catsPerTeam:4,bots:TEAMS}});
    const start={files:files.length,bytes:files.reduce((sum,f)=>sum+f.bytes,0),pipe:pipeBytes(opening)};
    const {scene}=host,teams=host.match.sim.teams||[],bots=teams.filter(t=>t.cpu).length;
    const seen=new Set(opening.assets),frames=Math.ceil(seconds*TICKS/steps);
    const groups=new Map(),rewritten=new Map(),piped=new Map(),bursts=[],loads=[];
    const land={files:0,bytes:0},share={meshes:0,instances:0,particles:0};
    let cat=opening.turn.catId,turns=0,booms=0,peak=0;

    for(let i=1;i<=frames;i++) {
      files=[];nodes=[];
      const before=scene.last,frame=host.frame({...screen,steps}),writes=[];
      const inline=Object.entries(frame.inline);
      const owners=files.length||inline.length?ownersOf(nodes,scene):new Map();
      const ownerOf=key=>owners.get(key)||{id:0,source:'unknown',terrain:false};
      const blasts=host.events.filter(e=>e.e==='boom').length;
      const burst={at:i*steps/TICKS,files:0,bytes:0,boom:blasts>0,sources:new Map()};
      let extra=0;
      for(const {name,bytes} of files) {
        const hit=/^(\d+)\.ctm(\.kin)?$/.exec(name);
        if(!hit)continue;
        const key=Number(hit[1]),owner=ownerOf(key);
        if(owner.terrain){land.files++;land.bytes+=bytes;continue;}
        const source=owner.source+(hit[2]?' kin':''),group=add(groups,source,bytes);
        group.nodes.add(owner.id);
        if(hit[2]||!seen.has(key))group.fresh++;
        else add(rewritten,key+'.ctm '+source,bytes);
        burst.files++;burst.bytes+=bytes;add(burst.sources,source,bytes);
        writes.push({key,mask:!!hit[2],dynamic:seen.has(key)||!!owner.stream,source,vertex:owner.vertex||bytes,bytes});
        extra+=4*Math.ceil(bytes/3);
      }
      for(const [key,text] of inline) {
        add(piped,ownerOf(Number(key)).source,text.length);
        share.meshes+=text.length;
      }
      for(const key of frame.assets)seen.add(key);
      for(const group of groups.values())for(const id of group.nodes) {
        if(group.moved.has(id))continue;
        const old=before.get(id),now=scene.last.get(id);
        if(old&&now&&old.compare(now,8,56,8,56)!==0)group.moved.add(id);
      }
      if(burst.files)bursts.push(burst);
      const load=pipeBytes(frame);
      detail.frame(burst.at,burst.boom,writes,inline,load);
      loads.push(load);peak=Math.max(peak,load+extra);
      share.instances+=frame.instances.length;share.particles+=frame.particles.length;
      booms+=blasts;
      if(frame.turn.catId!==cat){cat=frame.turn.catId;turns++;}
    }

    const total=loads.reduce((a,b)=>a+b,0),sorted=loads.slice().sort((a,b)=>a-b);
    const p95=sorted[Math.min(frames-1,Math.floor(.95*frames))],mean=n=>size(n/frames);
    const disk=bursts.reduce((sum,b)=>({files:sum.files+b.files,bytes:sum.bytes+b.bytes}),{files:0,bytes:0});
    const again=largest(rewritten,4).map(e=>`${e.name} x${e.count} max ${size(e.max)}`).join('; ');
    return [
      `${level} seed ${seed} skill ${skill} ${scheme}: ${frames} frames of ${steps} ticks, cpu teams ${bots}/${teams.length}, turns ${turns}, booms ${booms}`,
      `opening (not counted below): ${start.files} files ${size(start.bytes)}, pipe ${size(start.pipe)}`,
      `disk later: non-terrain ${disk.files} files ${size(disk.bytes)} in ${bursts.length} frames; terrain ${land.files} files ${size(land.bytes)}`,
      `pipe per frame: avg ${mean(total)}, p95 ${size(p95)}, max ${size(sorted[frames-1])}; avg meshes ${mean(share.meshes)}, instances ${mean(share.instances)}, particles ${mean(share.particles)}, other ${mean(total-share.meshes-share.instances-share.particles)}`,
      `pipe max if every non-terrain file went inline: about ${size(peak)}`,
      ...largest(groups,5).map(e=>`file ${e.name}: ${e.count} (${e.fresh} new, ${e.count-e.fresh} rewrites) ${size(e.bytes)}, max ${size(e.max)}, moving ${e.moved.size}/${e.nodes.size} nodes`),
      'rewritten non-terrain keys: '+(again||'none'),
      ...bursts.sort((a,b)=>b.bytes-a.bytes).slice(0,3).map(b=>`burst at ${b.at.toFixed(2)} s${b.boom?' (boom)':''}: ${b.files} files ${size(b.bytes)}: ${listed(largest(b.sources,3))}`),
      'largest inline sources, whole run: '+listed(largest(piped,4)),
      ...detail.report({steps,width,height})
    ];
  } finally {
    fs.writeFileSync=write;
    sight.update=look;
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
}

try {
  const args=process.argv.slice(2);
  console.log(args.length===1&&args[0]==='check'?check():audit(options(args)).join('\n'));
} catch(error) {
  const text=String(error?.message||error).split('\n')[0];
  console.error('StreamAudit: '+text.split(path.resolve(__dirname,'..')).join('.').split(os.tmpdir()).join('<temp>'));
  process.exitCode=1;
}

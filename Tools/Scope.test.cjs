'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Host}=require('../runtime/Host.cjs');
const WIDTH=640,HEIGHT=360,PX720=720/HEIGHT,NEAR=1,DEGREE=Math.PI/180;
const CASES=[
 {level:'harbor',seed:910,width:1280,height:720,quality:'low',pitch:-80,sweep:[0],descent:[-20,-35,-45,-55,-65],clear:{px:10,from:-35},headings:[0,1,2,3]},
 {level:'aquarium',seed:859,width:3840,height:2160,quality:'ultra',pitch:86,sweep:[0],headings:[0,1,2,3]},
 {level:'tavern',seed:603,width:1920,height:1080,quality:'ultra',pitch:33,sweep:[0],headings:[0],normal:true}
];
const sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const round=(x,digits=0)=>Number.isFinite(x)?Number(x.toFixed(digits)):null;
const isGun=n=>!!n.userData?.weaponFinish||/^(weapon:|armory\b)/.test(n.name||'');
function drawnParts(scene,rig) {
 const found=[],visited=new Set();
 const walk=(n,held)=>{
   if(!n||visited.has(n))return;
   visited.add(n);
   const gun=held||isGun(n),sent=scene.last.get(scene.instances.get(n));
   if(sent&&!n.unlit&&sent.readFloatLE(68)>=.5)
     found.push({name:n.name||'',gun,data:n.mesh.data,matrix:Array.from({length:12},(_,i)=>sent.readFloatLE(8+4*i))});
   for(const child of n.children||[])walk(child,gun);
 };
 walk(rig.root,false);walk(rig.cat,false);
 return found;
}
const clipPoint=(vp,p)=>[0,1,3].map(r=>vp[r]*p[0]+vp[r+4]*p[1]+vp[r+8]*p[2]+vp[r+12]);
const onScreen=([x,y,w])=>[(1+x/w)*WIDTH/2,(1-y/w)*HEIGHT/2,1/w];
const clipRows=(vp,matrix)=>[0,1,3].map(r=>[0,1,2,3].map(c=>
 [0,1,2].reduce((s,j)=>s+vp[r+4*j]*matrix[3*c+j],c===3?vp[r+12]:0)));
const along=(row,d,i)=>row[0]*d[i]+row[1]*d[i+1]+row[2]*d[i+2]+row[3];
const corner=(rows,d,i)=>[along(rows[0],d,i),along(rows[1],d,i),along(rows[2],d,i)];
function clipNear(corners) {
 return corners.flatMap((a,i)=>{
   const b=corners[(i+1)%corners.length],inside=a[2]>=NEAR,kept=inside?[a]:[];
   if(inside===(b[2]>=NEAR))return kept;
   const t=(NEAR-a[2])/(b[2]-a[2]);
   return [...kept,a.map((x,k)=>x+t*(b[k]-x))];
 });
}
function fill(layer,a,b,c) {
 const area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 if(!area)return;
 const left=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0])));
 const right=Math.min(WIDTH-1,Math.floor(Math.max(a[0],b[0],c[0])));
 const top=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1])));
 const bottom=Math.min(HEIGHT-1,Math.floor(Math.max(a[1],b[1],c[1])));
 for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++) {
   const px=x+.5,py=y+.5;
   const u=((b[0]-px)*(c[1]-py)-(b[1]-py)*(c[0]-px))/area;
   const v=((c[0]-px)*(a[1]-py)-(c[1]-py)*(a[0]-px))/area,w=1-u-v;
   if(u<-1e-9||v<-1e-9||w<-1e-9)continue;
   const cell=y*WIDTH+x;
   layer[cell]=Math.max(layer[cell],u*a[2]+v*b[2]+w*c[2]);
 }
}
function paint(parts,vp) {
 const layer=new Float32Array(WIDTH*HEIGHT);
 let corners=0,inside=0;
 for(const {data,matrix} of parts) {
   const rows=clipRows(vp,matrix);
   for(let i=0;i<data.length;i+=27) {
     const face=[corner(rows,data,i),corner(rows,data,i+9),corner(rows,data,i+18)];
     for(const [x,y,w] of face) {
       corners++;
       if(w>=NEAR&&Math.abs(x)<=w&&Math.abs(y)<=w)inside++;
     }
     const ring=(face.every(p=>p[2]>=NEAR)?face:clipNear(face)).map(onScreen);
     for(let k=2;k<ring.length;k++)fill(layer,ring[0],ring[k-1],ring[k]);
   }
 }
 return {layer,inside:corners?inside/corners:0};
}
function dotGap(layer,front) {
 let best=Infinity;
 for(let i=0;i<layer.length;i++) {
   if(!(layer[i]>(front?front[i]:0)))continue;
   const x=i%WIDTH+.5-WIDTH/2,y=Math.floor(i/WIDTH)+.5-HEIGHT/2;
   best=Math.min(best,x*x+y*y);
 }
 return best<1?0:PX720*Math.sqrt(best);
}
function clearLine(vp,layers,muzzle,aim) {
 const a=clipPoint(vp,muzzle),b=clipPoint(vp,aim);
 if(a[2]<NEAR||b[2]<NEAR)return null;
 const from=onScreen(a),to=onScreen(b);
 let count=0,free=0;
 for(let k=0;k<200;k++) {
   const t=(k+.5)/200,[x,y,q]=from.map((p,i)=>p+t*(to[i]-p)),column=Math.floor(x),row=Math.floor(y);
   if(column<0||column>=WIDTH||row<0||row>=HEIGHT)continue;
   count++;
   if(layers.every(layer=>layer[row*WIDTH+column]<=q))free++;
 }
 return count?free/count:null;
}
function measure(parts,vp,muzzle,aim) {
 const cat=parts.filter(p=>!p.gun),front=paint(cat,vp).layer,gun=paint(parts.filter(p=>p.gun),vp);
 const named=name=>dotGap(paint(cat.filter(p=>p.name===name),vp).layer);
 let held=0,seen=0,shift=0;
 for(let i=0;i<front.length;i++) {
   if(!gun.layer[i])continue;
   held++;
   if(gun.layer[i]>front[i]){seen++;shift+=i%WIDTH+.5-WIDTH/2;}
 }
 return {headPx:named('head'),bodyPx:named('body'),catPx:dotGap(front),gunPx:dotGap(gun.layer,front),
   gunShown:held?seen/held:0,gunInside:gun.inside,gunArea:seen/front.length,gunSidePx:seen?PX720*shift/seen:null,
   lineClear:clearLine(vp,[front,gun.layer],muzzle,aim)};
}
function enter(t,{level,seed,width,height,quality}) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-scope-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const host=new Host(dir),frame=(steps,extra={})=>host.frame({steps,width,height,...extra});
 frame(0,{init:{level,seed,bots:0},quality});
 for(let i=0;i<38;i++)frame(8);
 const {scene}=host,v=scene.view,cat=v.state.cats.find(c=>c.id===v.state.turn.catId);
 frame(1,{inputs:[{key:'Q',down:true}]});
 return {frame,scene,v,cat,rig:v.cats.get(cat.id)};
}
test('the survey measures free and covered pixels of plain shapes',()=>{
 const vp=[9/16,0,0,0,0,1,0,0,0,0,0,1,0,0,0,0];
 const slab=(name,gun,z,left,right,tall)=>{
   const point=(x,y)=>[x,y,z,0,0,0,0,0,0];
   const a=point(left,-tall),b=point(right,-tall),c=point(right,tall),d=point(left,tall);
   return {name,gun,data:new Float32Array([...a,...b,...c,...a,...c,...d]),matrix:[1,0,0,0,1,0,0,0,1,0,0,0]};
 };
 const near=(value,wanted,slack,label)=>assert.ok(Math.abs(value-wanted)<slack,`${label}: ${value}, expected ${wanted}`);
 const beside=measure([slab('body',false,5,1,2,1),slab('weapon:probe',true,10,2,6,1)],vp,[0,0,1],[0,0,100]);
 near(beside.bodyPx,72,3,'body gap');near(beside.catPx,72,3,'cat gap');
 near(beside.gunPx,144,3,'gap to the visible half of the gun');
 near(beside.gunSidePx,180,3,'side of the visible gun');
 near(beside.gunShown,.5,.02,'visible share of the gun');
 assert.equal(beside.headPx,Infinity);assert.equal(beside.lineClear,1);
 const covered=measure([slab('head',false,5,-1,1,1)],vp,[0,0,1],[0,0,100]);
 assert.equal(covered.headPx,0);assert.equal(covered.catPx,0);assert.equal(covered.gunShown,0);
 near(covered.lineClear,.81,.02,'free share of the firing line');
});
// Each heading of a descent gets a fresh game, so the survey needs no more of a turn than before.
const SURVEYS=CASES.flatMap(c=>c.descent?c.headings.map(k=>({...c,headings:[k]})):[c]);
for(const setup of SURVEYS)test(`scope survey: ${setup.level} ${setup.seed}${setup.descent?' heading '+setup.headings[0]:''}`,t=>{
 const began=performance.now(),levels=CT.Levels.list.map(l=>l.id);
 assert.ok(levels.includes(setup.level),`unknown level ${setup.level}, known: ${levels}`);
 const {frame,scene,v,cat,rig}=enter(t,setup),start=cat.yaw;
 const {clear,descent=[]}=setup,covered=[],tight=[];
 const views=setup.headings.flatMap(k=>[...(k?[]:setup.sweep),...descent,setup.pitch].map(pitch=>[pitch,k]));
 for(const [pitch,heading] of views) {
   const at=` at pitch ${pitch}, heading ${heading}`,reported=pitch===setup.pitch&&heading===0;
   const guarded=!!clear&&heading===0&&pitch<=clear.from;
   cat.yaw=start+heading*Math.PI/2;cat.pitch=pitch*DEGREE;
   let f;
   for(let i=0;i<10;i++)f=frame(8);
   assert.equal(v.director.mode,'aim','Q ended'+at);
   assert.ok(Math.abs(cat.pitch/DEGREE-pitch)<1,`pitch moved to ${cat.pitch/DEGREE}`+at);
   const pose={level:setup.level,seed:setup.seed,pitch,heading,weapon:v.state.turn.weapon};
   if(scene.stage.last?.kind!=='aim'||scene.stage.from) {
     assert.ok(!reported&&!guarded,'no shoulder view to measure'+at);
     t.diagnostic('SCOPE '+JSON.stringify({...pose,view:scene.stage.from?'blend':'core'}));
     continue;
   }
   const {camera}=f,{vp}=v.renderer,parts=drawnParts(scene,rig),muzzle=[cat.x,cat.y+4,cat.z];
   const barrel=[Math.cos(cat.yaw)*Math.cos(cat.pitch),Math.sin(cat.pitch),Math.sin(cat.yaw)*Math.cos(cat.pitch)];
   const ray=sub(camera.target,muzzle),[x,y]=onScreen(clipPoint(vp,camera.target));
   assert.ok(dot(ray,barrel)>0&&Math.hypot(...cross(ray,barrel))<.05,'crosshair off the firing ray'+at);
   assert.ok(Math.hypot(x-WIDTH/2,y-HEIGHT/2)<.5,'the matrices do not belong to the drawn camera'+at);
   const m=measure(parts,vp,muzzle,camera.target),[rx,ry,rz]=rig.root.pos;
   assert.ok(Number.isFinite(m.headPx),'the head left the picture'+at);
   if(reported)assert.ok(parts.some(p=>p.gun),'no held weapon was sent'+at);
   if(reported&&setup.normal) {
     assert.ok(m.catPx>0,'the cat covers the crosshair'+at);
     assert.ok(m.gunShown>0,'the cat hides the whole weapon'+at);
   }
   const {side,lift,spread}=scene.stage.arm||{};
   // Collected first, so one run reports every view even when some of them fail.
   if(clear&&pitch<0&&!(m.catPx>=clear.px&&m.gunShown>0))
     (guarded?covered:tight).push(`cat ${round(m.catPx)} px, weapon shown ${round(m.gunShown,3)}${at}`);
   t.diagnostic('SCOPE '+JSON.stringify({...pose,view:'aim',
     headPx:round(m.headPx),bodyPx:round(m.bodyPx),catPx:round(m.catPx),gunPx:round(m.gunPx),
     gunShown:round(m.gunShown,3),gunInside:round(m.gunInside,3),gunArea:round(m.gunArea,4),gunSidePx:round(m.gunSidePx),
     lineClear:round(m.lineClear,3),fov:round(camera.fov,3),
     lens:round(Math.hypot(...sub(camera.pos,[rx,ry+6,rz])),1),arm:[side,lift,spread]}));
 }
 t.diagnostic(`${setup.level} ${setup.seed}: ${views.length} views in ${Math.round(performance.now()-began)} ms`);
 if(tight.length)t.diagnostic('TIGHT '+tight.join('; '));
 assert.deepEqual(covered,[],'the main descent covers the crosshair or the weapon');
});

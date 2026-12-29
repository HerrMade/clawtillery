'use strict';
// Houses, walls, hills and showpieces of the Ultra backdrop: sound geometry, the old outline, and no influence on the match.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {test}=require('node:test');
const root=path.join(__dirname,'..');
const visuals=require('../runtime/Visuals.cjs');
// The core meshes the ground within a time budget and leaves parts for later on a busy computer.
// With the clock stopped every view is complete.
const createView=(...a)=>{const now=performance.now;performance.now=()=>0;try{return visuals.createView(...a);}finally{performance.now=now;}};
const facades=require('../runtime/Facades.cjs');
const {land,stage,craft,plain,KINDS,SPAN,STEP}=facades;
const {V3,MeshBuilder}=CT3D;
const maps='backyard kitchen rooftops harbor abbey tavern lounge market bath aquarium winter orbit pirates'.split(' ');
const match=(level,seed=476)=>new CT.Sim({level,seed,teams:[{name:'a',color:[1,0,0],cats:['x','y']},{name:'b',color:[0,0,1],cats:['x','y']}]});
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
const paint=(hex,kind)=>Object.assign(hex.match(/../g).map(v=>parseInt(v,16)/255),kind?{kind}:{});
// The same split as in ClawStage.cpp.
const split=(v,i)=>{const part=[6,7,8].map(k=>Math.floor(v[i+k]/2));return {part,colour:part.map((p,k)=>v[i+6+k]-2*p)};};
const build=draw=>{const b=new MeshBuilder(),before=CT.craft;CT.craft=land;try{stage(()=>draw(b));}finally{CT.craft=before;}return b.v;};
const extent=(v,a)=>{let low=Infinity,high=-Infinity;for(let i=a;i<v.length;i+=9){low=Math.min(low,v[i]);high=Math.max(high,v[i]);}return [low,high];};
const backdrop=view=>{
  const found=[],walk=(n,on)=>{on||=/^(backdrop|panorama|Ultra diorama)$/.test(n.name);if(on&&n.mesh)found.push(n);for(const c of n.children)walk(c,on);};
  walk(view.root,false);return found;
};
// Everything else: ground, cats, tools and the objects on the board.
const board=view=>{
  const found=[],walk=n=>{if(/^(backdrop|panorama|Ultra diorama)$/.test(n.name))return;if(n.mesh)found.push(n);n.children.forEach(walk);};
  walk(view.root);return found;
};
// The same map with the drawing calls of the core.
const untouched=(level,quality='ultra')=>{const old=facades.land;facades.land=null;try{return createView(match(level),quality);}finally{facades.land=old;}};

test('A packed colour comes back with its material and its place',()=>{
  for(const kind of Object.keys(KINDS)) {
    const colour=paint('e97f03',kind),v=build(b=>b.box(120,80,40,colour,{pos:[-1900,300,-700]}));
    let clad=0;
    for(let i=0;i<v.length;i+=9) {
      const f=Float32Array.from(v.slice(i,i+9)),{part,colour:back}=split(f,0);
      back.forEach((c,k)=>assert.ok(Math.abs(c-colour[k])<1/256,kind+' '+back));
      assert.ok(part[0]===0||part[0]===KINDS[kind]);
      assert.ok(part.every(p=>p>=0&&p<4096*STEP));
      if(part[0])clad++;
    }
    assert.ok(clad>0,kind);
  }
});

test('Worn edges keep the size of a box and face outwards',()=>{
  const v=build(b=>b.box(100,60,30,paint('808080'))),old=new MeshBuilder().box(100,60,30,[.5,.5,.5]).v;
  for(const a of [0,1,2])extent(v,a).forEach((x,i)=>assert.ok(Math.abs(x-extent(old,a)[i])<1e-9));
  for(let i=0;i<v.length;i+=27) {
    const [a,b,c]=[0,9,18].map(k=>v.slice(i+k,i+k+3)),n=V3.cross(V3.sub(b,a),V3.sub(c,a));
    assert.ok(V3.dot(n,a)>0,'a side of the box is turned inwards');
    for(const k of [3,12,21])assert.ok(Math.abs(V3.len(v.slice(i+k,i+k+3))-1)<1e-6);
  }
});

test('Pictures keep their scale on walls, and a narrow beam lies on a single board',()=>{
  for(const [w,h,d,rot] of [[300,200,90,[0,0,0]],[220,14,260,[0,0,.6]],[500,400,20,[0,.7,0]]])for(const kind of ['brick','roof','plaster','block']) {
    const v=build(b=>b.box(w,h,d,paint('a08060',kind),{pos:[40,50,-60],rot}));
    for(let i=0;i<v.length;i+=27)if(v[i+6]>=2)for(const k of [9,18]) {
      const p=split(v,i).part,q=split(v,i+k).part;
      const far=Math.hypot(...[0,1,2].map(a=>v[i+a]-v[i+k+a])),laid=Math.hypot(p[1]-q[1],p[2]-q[2])/STEP;
      assert.ok(Math.abs(far-laid)<.6,`${kind}: ${far} units show ${laid}`);
    }
  }
  const beam=build(b=>b.box(18,240,18,paint('774435'),{pos:[5,6,7]})),board=SPAN/10;
  for(let i=0;i<beam.length;i+=27)if(beam[i+6]>=2) {
    const at=[0,9,18].map(k=>split(beam,i+k).part),low=Math.min(...at.map(p=>p[1])),high=Math.max(...at.map(p=>p[1]));
    if(Math.max(...at.map(p=>p[2]))-Math.min(...at.map(p=>p[2]))>200*STEP)
      assert.equal(Math.floor(low/STEP/board),Math.floor((high/STEP-.01)/board),'the beam spans a joint');
  }
});

test('Boards belong to timber, not to everything that is brown',()=>{
  const boards=hex=>build(b=>b.box(90,60,40,paint(hex))).filter((x,i)=>i%9===6&&x>=2).length;
  for(const hex of ['734332','774435','a75e3f','b86832'])assert.ok(boards(hex)>0,hex);
  // Copper, brick, cake, cardboard and awning.
  for(const hex of ['aa5933','8e4038','ad5038','f49867','bd6c32','cf573e'])assert.equal(boards(hex),0,hex);
  // A gable in the colour of the roof has no tiles.
  const gable=build(b=>b.tri([0,0,0],[90,0,0],[45,50,0],paint('ad5358','roof')));
  assert.equal(split(gable,0).part[0],KINDS.board);
});

test('Every surface turns its front to the side of its normals',()=>{
  const pos=[-300,40,-800],size=[300,260,240],grey=paint('7f959d');
  for(const [name,draw] of Object.entries({hill:b=>land.hill(b,pos,size,grey),peak:b=>land.peak(b,pos,size,grey),treetop:b=>land.treetop(b,pos,size,grey),
    ivy:b=>land.ivy(b,pos,30,grey),reed:b=>land.reed(b,pos,120,.2,grey),conifer:b=>land.conifer(b,pos,400,1,false)})) {
    const v=build(draw);let wrong=0;
    for(let i=0;i<v.length;i+=27) {
      const [a,b,c]=[0,9,18].map(k=>v.slice(i+k,i+k+3)),n=V3.cross(V3.sub(b,a),V3.sub(c,a)),l=V3.len(n);
      const mean=[3,4,5].map(k=>v[i+k]+v[i+9+k]+v[i+18+k]);
      if(l>1e-4&&V3.dot(n,mean)/l<-.6)wrong++;
    }
    assert.ok(wrong<=v.length/27*.01,`${name}: ${wrong} of ${v.length/27}`);
  }
});

test('Hills, trees and mountains stay inside the shape they replace',()=>{
  const pos=[100,20,-900],size=[400,300,250],grey=paint('7f959d');
  const inside=(v,[w,h,d],spare,name)=>[w,h,d].forEach((r,a)=>{
    const [low,high]=extent(v,a);
    assert.ok(low>=pos[a]-r*spare&&high<=pos[a]+r*spare,`${name} axis ${a}: ${low} to ${high}`);
  });
  inside(build(b=>land.hill(b,pos,size,grey)),size,1.12,'hill');
  inside(build(b=>land.peak(b,pos,size,grey,{snow:[1,1,1]})),size,1.04,'peak');
  inside(build(b=>land.treetop(b,pos,size,grey)),size,1.08,'treetop');
  const fir=build(b=>land.conifer(b,pos,400,1,true)),[foot,tip]=extent(fir,1);
  assert.ok(Math.abs(foot-pos[1])<1&&tip>pos[1]+380&&tip<pos[1]+440,foot+' '+tip);
  const reed=build(b=>land.reed(b,pos,120,.2,grey)),[low,high]=extent(reed,1);
  assert.ok(low>=pos[1]-2&&high<=pos[1]+125&&high>pos[1]+95,low+' '+high);
  const ivy=build(b=>land.ivy(b,pos,30,grey)),[back,front]=extent(ivy,2);
  assert.ok(back>=pos[2]&&front<=pos[2]+30,back+' '+front);
  // Two calls at the same place give the same shape.
  assert.deepEqual(build(b=>land.peak(b,pos,size,grey)),build(b=>land.peak(b,pos,size,grey)));
});

for(const level of maps)test('The backdrop is sound and keeps its outline / '+level,t=>{
  const view=createView(match(level),'ultra'),old=untouched(level),now=backdrop(view);
  // Ultra shows the modelled moon only, without the painted one and its haze.
  const then=backdrop(old).filter(n=>n.name!=='moon haze');
  assert.deepEqual(now.map(n=>n.name),then.map(n=>n.name));
  let clad=0,sum=0;
  now.forEach((n,i)=>{
    const v=n.mesh.data;sum+=v.length/27;
    for(let k=0;k<v.length;k+=9) {
      for(let a=0;a<9;a++)if(!Number.isFinite(v[k+a]))assert.fail(n.name+' has a broken vertex');
      const {part,colour}=split(v,k);
      if(part[0])clad++;
      if(!(part[0]>=0&&part[0]<=KINDS.steel&&colour.every(c=>c>=0&&c<=1.005)))assert.fail(n.name+' colour '+[...v.slice(k+6,k+9)]);
      // The core leaves a few normals empty. Unreal then takes the one of the triangle.
      const long=Math.hypot(v[k+3],v[k+4],v[k+5]);
      if(long>.01&&Math.abs(long-1)>.01)assert.fail(n.name+' normal '+long);
    }
    // Nothing may grow towards the board. +Z of every side points into play.
    const [,front]=extent(v,2),[,limit]=extent(then[i].mesh.data,2);
    assert.ok(front<=limit+6||front+n.pos[2]<-300,`${n.name} comes ${(front-limit).toFixed(1)} closer`);
    // The sun stands far out at sea. Seen from the board it is no higher than before.
    if(n.name==='last light')return assert.ok(extent(v,1)[1]<2000&&extent(v,2)[1]<-10000);
    const [,top]=extent(v,1),[,high]=extent(then[i].mesh.data,1);
    assert.ok(top<=high+110,`${n.name} rises ${(top-high).toFixed(1)} higher`);
  });
  // Space and sea have hardly any timber or masonry.
  assert.ok(clad>(/orbit|aquarium/.test(level)?50:1000),'only '+clad+' corners carry a material');
  assert.ok(sum<600000,sum+' triangles');
  t.diagnostic(sum+' triangles, '+(100*clad/sum/3).toFixed(0)+' % clad');
  // Outside of the backdrop the facades change nothing. Props.cjs furnishes both views alike, see Props.test.cjs.
  const mine=board(view),core=board(old),changed=new Set();
  assert.equal(mine.length,core.length);
  mine.forEach((n,i)=>{
    assert.equal(n.name,core[i].name);
    const p=n.mesh.data,q=core[i].mesh.data;
    if(p.length!==q.length||p.some((x,k)=>x!==q[k]))changed.add(n.name);
  });
  assert.deepEqual([...changed].sort(),[]);
  // The random stream and everything on the board stay the same.
  const cells=v=>[...v.cells.values()].flat().map(({x,y,z,yaw,size})=>[x,y,z,yaw,size]);
  assert.deepEqual(cells(view),cells(old));
  assert.deepEqual(view.props.map(({x,y,z,size})=>[x,y,z,size]),old.props.map(({x,y,z,size})=>[x,y,z,size]));
});

test('Baubles hang on the branches of the Christmas tree',()=>{
  const v=build(b=>land.conifer(b,[0,0,0],1,0,true,true));
  // The same places as in propModel of the core.
  for(let i=0;i<19;i++) {
    const a=i*2.39,y=.2+i*.036,r=.349-y*.283,at=[r*Math.cos(a),y,r*Math.sin(a)];
    let near=Infinity;
    for(let k=0;k<v.length;k+=9)near=Math.min(near,Math.hypot(v[k]-at[0],v[k+1]-at[1],v[k+2]-at[2]));
    assert.ok(near<.075,'bauble '+i+' hangs '+near.toFixed(3)+' away from the branches');
  }
});

test('The calls of the core return after every backdrop, also after an error',()=>{
  for(const [name,call] of Object.entries(plain))assert.equal(MeshBuilder.prototype[name],call,name);
  assert.throws(()=>build(()=>{throw Error('broken');}),/broken/);
  for(const [name,call] of Object.entries(plain))assert.equal(MeshBuilder.prototype[name],call,name);
  assert.equal(Object.keys(craft).length,Object.keys(plain).length);
});

test('The tip of a round piece points straight away from its middle',()=>{
  const v=build(b=>land.turned(b,[0,0,0],[[8,0],[6,2],[3,3],[0,3.4]],paint('e6a23e'),{seg:18}));
  let tips=0;
  for(let i=0;i<v.length;i+=9)if(Math.abs(v[i])+Math.abs(v[i+2])<1e-6&&v[i+1]>3){tips++;assert.ok(v[i+4]>.9999,'the tip leans, up '+v[i+4].toFixed(3));}
  assert.ok(tips>=18);
});

test('Lit panes and lamps of the backdrop never show the rain streaks of a wall',()=>{
  let seen=0;
  for(const level of maps) {
    const view=createView(match(level),'ultra');
    for(const {side} of view.ultraSet?.sides||[])for(const n of side.children)if(n.name==='lamplight') {
      const v=n.mesh.data;seen++;
      for(let i=0;i<v.length;i+=9)if(split(v,i).part[0]<KINDS.glass)assert.fail(level+' has a pane of kind '+split(v,i).part[0]);
    }
  }
  assert.ok(seen>20,'only '+seen+' sides with lamps');
});

test('Signs, sweets, ships, machines and reef are sound and keep their size',()=>{
  const at=[100,20,-900],red=paint('bb344d'),pale=paint('e9d8b5'),dark=paint('212531'),gold=paint('e6a23e'),leaf=[[paint('205030'),paint('80b050')]],lamps=new MeshBuilder();
  // Size limits: [x from, x to, y from, y to, z from, z to] around the place of the piece, and the most triangles.
  const pieces={
    letters:[b=>land.letters(b,{A:'024406 1434'},'A',at,60,red),400],
    awning:[b=>land.awning(b,at,200,90,40,24,[red,pale]),2600,[-107,107,-80,4,-4,95]],
    flag:[b=>land.flag(b,at,80,30,red,.4),800],
    ship:[b=>land.ship(b,lamps,at,{colour:paint('774435'),trim:gold,sails:[pale,red],flag:{colour:dark,notch:.3,pub:false},lamp:gold}),16000],
    sloop:[b=>land.sloop(b,0,320,red,pale,gold),6000],
    launch:[b=>land.launch(b,false),9000],
    truss:[b=>land.truss(b,[0,0,0],[300,200,0],40,40,gold),4000],
    wheel:[b=>land.wheel(b,at,60,8,dark,pale),4000],
    balloon:[b=>land.balloon(b,[red,pale,gold]),16000],
    mixer:[b=>land.mixer(b,at,red),12000],
    parasol:[b=>land.parasol(b,at,150,62,34,[red,pale]),2500],
    tier:[b=>land.tier(b,at,140,100,gold,pale,red,3),6000,[-150,150,-1,112,-150,150]],
    rosette:[b=>land.rosette(b,at,20,pale),800,[-23,23,-1,28,-23,23]],
    berry:[b=>land.berry(b,at,16,red,leaf[0][0]),600],
    onion:[b=>land.onion(b,at,[[37,0],[47,14],[31,38],[11,62],[15,72],[1,118]],red),2500],
    cow:[b=>land.cow(b,at,1.1,-1,pale,red,gold,gold),9000],
    pillow:[b=>land.pillow(b,at,[100,60,40],12,red),2000,[-50.1,50.1,-30.1,30.1,-20.1,20.1]],
    planter:[b=>land.planter(b,at,red,leaf,3),4000,[-135,135,-20,260,-135,95]],
    rock:[b=>land.rock(b,at,[118,108,85],pale),1000,[-140,140,-130,130,-102,102]],
    kelp:[b=>land.kelp(b,at,400,...leaf[0]),500,[-120,330,-5,480,-110,110]],
    seagrass:[b=>land.seagrass(b,at,120,leaf,3),1000],
    coral:[b=>land.coral(b,at,160,red,pale,2),4000,[-150,150,-15,215,-90,90]],
    fan:[b=>land.fan(b,at,200,red,1),3000],
    sponge:[b=>land.sponge(b,null,at,22,130,gold,red),600],
    jelly:[b=>land.jelly(b,at,60,red,pale,1),2000],
    bubble:[b=>land.bubble(b,at,10),140,[-10.7,10.7,-10.7,10.7,-1,2.1]],
    fish:[b=>land.fish(b,at,50,red),1300],
    casement:[b=>land.casement(b,at,166,166,{cat:true}),7000,[-140,140,-108,110,-4,40]],
    drift:[b=>land.drift(b,at,200,30,9),700,[-101,101,-6,13,-17,17]],
    door:[b=>land.door(b,at,136,254,red),2600,[-93,93,-131,158,-9,49]],
    wreath:[b=>land.wreath(b,at,41,red,gold),8000,[-62,62,-68,62,-9,22]],
    snowman:[b=>land.snowman(b,at,[pale,red,dark]),8000,[-92,92,-20,215,-92,92]],
    tiles:[b=>land.tiles(b,at,4,3,79,red,1),600,[-160,160,-1,238,-10,2]],
    dispenser:[b=>land.dispenser(b,at,red,pale,1),9000,[-149,149,-1,682,-149,149]],
    towel:[b=>land.towel(b,at,[336,81,143],pale),7000,[-173,173,-45,45,-80,80]],
    shower:[b=>land.shower(b,at,630,66),30000,[-90,90,-645,8,-90,90]],
    tomes:[b=>land.tomes(b,at,57,160,81,red),500,[-30,30,-1,161,-90,6]],
    television:[b=>land.television(b,at,[900,508,190]),24000,[-451,451,-255,255,-96,135]],
    lamp:[b=>land.lamp(b,at,170,101,178,at[1]-627),30000,[-174,174,-628,183,-174,174]],
    porthole:[b=>land.porthole(b,at,341),12000,[-387,387,-387,387,-1,52]],
    frosted:[b=>land.frosted(b,at,303,399),7000,[-184,184,-230,222,-3,56]],
    hanging:[b=>land.hanging(b,at,82,117,red),2600,[-42,42,-120,10,-17,17]],
    'packet, tin and jar':[b=>{for(let k=0;k<3;k++)land.goods(b,at,k,100,red,k);},2700,[-29,29,-1,104,-29,30]],
    pendant:[b=>land.pendant(b,at,at[1]+460),2600,[-90,90,-11,461,-90,90]],
    outlook:[b=>land.outlook(b,at,1070,806),12000,[-536,536,-404,404,-1,7]],
    'outlook at night':[b=>land.outlook(b,at,1070,806,'night'),12200,[-536,536,-404,404,-1,7]],
    'outlook at sunset':[b=>land.outlook(b,at,1070,806,'sunset'),12000,[-536,536,-404,404,-1,7]],
    'large fish':[b=>land.fish(b,at,67,pale),2200,[-125,75,-60,62,-42,42]],
    sun:[b=>land.sun(b,at,196),4000,[-197,197,-197,197,-1,1]],
    skull:[b=>land.skull(b,at,70),12000,[-76,76,-100,72,-48,56]],
    vane:[b=>{const part=new MeshBuilder();land.vane(part,0,pale,red,red,true);b.merge(part,{pos:at});},5000,[-12,54,-4,228,-7,18]],
    planet:[b=>land.planet(b,at,400,[red,pale,dark],{craters:20}),6000,[-410,410,-410,410,-410,410]],
    airship:[b=>land.airship(b,red,pale,dark,gold),16000],
    satellite:[b=>land.satellite(b,gold,dark,pale,dark),9000],
  };
  for(const [name,[draw,most,box]] of Object.entries(pieces)) {
    const v=build(draw);let wrong=0;
    assert.ok(v.length>0&&v.length/27<=most,`${name}: ${v.length/27} triangles`);
    for(let i=0;i<v.length;i+=27) {
      const [a,b,c]=[0,9,18].map(k=>v.slice(i+k,i+k+3)),n=V3.cross(V3.sub(b,a),V3.sub(c,a)),l=V3.len(n);
      if(l>1e-4&&V3.dot(n,[3,4,5].map(k=>v[i+k]+v[i+9+k]+v[i+18+k]))/l<-.6)wrong++;
      for(const k of [0,9,18]) {
        const {part,colour}=split(v,i+k);
        assert.ok(v.slice(i+k,i+k+9).every(Number.isFinite),name+' has a broken corner');
        assert.ok(Math.abs(V3.len(v.slice(i+k+3,i+k+6))-1)<.01,name+' normal');
        assert.ok(part[0]>=0&&part[0]<=KINDS.steel&&colour.every(q=>q>=0&&q<=1.005),name+' colour '+colour);
      }
    }
    assert.ok(wrong<=v.length/27*.01,`${name}: ${wrong} of ${v.length/27} turned inwards`);
    assert.deepEqual(build(draw),v,name+' changes from one time to the next');
    if(box)for(const a of [0,1,2]) {
      const [low,high]=extent(v,a).map(x=>x-at[a]);
      assert.ok(low>=box[2*a]&&high<=box[2*a+1],`${name} axis ${a}: ${low.toFixed(1)} to ${high.toFixed(1)}`);
    }
  }
});

test('The reef lies under water at every hour',()=>{
  const stage=read('Source/ClawtilleryUE/ClawStage.cpp'),depths=/FMood Depths\[\]=\s*\{(.+?)\};/s.exec(stage)[1];
  assert.deepEqual([...depths.matchAll(/\{TEXT\("(\w+)"\),TEXT\("(\w+)"\)/g)].map(m=>m.slice(1,3)),[['day','Lagoon'],['sunset','Lagoon'],['night','Lagoon']]);
  assert.match(stage,/\{TEXT\("aquarium"\),TEXT\("Lagoon"\)/);
  // The picture undoes the mapping of the dome.
  const paints=read('Tools/RenderLagoon.py'),[,line,crop,bend]=/^SKYLINE, CROP, BEND = ([.\d]+), ([.\d]+), ([.\d]+)$/m.exec(paints);
  assert.ok(stage.includes('Skyline='+line+';')&&stage.includes('Crop='+crop+';'));
  assert.equal(/FPlate Lagoon\{.+?,([.\d]+),0\.0\};/.exec(stage)[1],bend);
  assert.ok(fs.existsSync(path.join(root,'Tools/Surfaces/Lagoon.png')));
  const pack=read('Tools/Package-Windows.ps1');
  assert.ok(pack.includes("'Lagoon'")&&pack.includes("'T_Lagoon'")&&read('Tools/BuildMaterials.py').includes("'Lagoon'"));
});

test('Lower grades keep the light shapes',()=>{
  createView(match('harbor'),'ultra');
  for(const quality of ['low','high'])for(const level of ['harbor','winter','abbey']) {
    const view=createView(match(level),quality),old=untouched(level,quality);
    assert.equal(CT.craft,null);
    backdrop(view).forEach((n,i)=>{
      assert.deepEqual(n.mesh.data,backdrop(old)[i].mesh.data,n.name);
      for(let k=6;k<n.mesh.data.length;k+=9)if(n.mesh.data[k]>=2)assert.fail(quality+' got a wall picture');
    });
  }
});

test('Unreal, Blender and the package know the same materials',()=>{
  const materials=read('Tools/BuildMaterials.py'),render=read('Tools/RenderSurfaces.py'),pack=read('Tools/Package-Windows.ps1');
  const names=text=>[...text.matchAll(/'Wall_([a-z]+)'/g)].map(m=>m[1]);
  const order=Object.entries(KINDS).filter(([,k])=>k<KINDS.glass).map(([k])=>k);
  assert.deepEqual(names(/^walls = (.+)$/m.exec(materials)[1]),order);
  assert.deepEqual(names(/^WALLS = (.+?)\}/ms.exec(render)[1]).sort(),[...order].sort());
  // Glass, gloss and steel follow without a picture, in this order.
  assert.deepEqual(['glass','gloss','steel'].map(k=>KINDS[k]-order.length),[1,2,3]);
  assert.equal(/^WHITE = ([\d.]+)/m.exec(materials)[1],/^WHITE = ([\d.]+)/m.exec(render)[1]);
  for(const name of order) {
    assert.ok(pack.includes("'Wall_"+name+"'"),name);
    assert.ok(fs.existsSync(path.join(root,'Tools/Surfaces/Wall_'+name+'.png')),name);
  }
  assert.ok(pack.includes("'Facades.cjs'")&&pack.includes("'Showpieces.cjs'"));
  // Quarter units and pictures of 128 units, also in the C++ part.
  assert.ok(read('Source/ClawtilleryUE/ClawStage.cpp').includes('Part[1]/'+(SPAN*STEP)+'.0'));
});

test('The core carries every patch',()=>{
  for(const name of ['art','dioramas','scenery']) {
    const patch=JSON.parse(read('Tools/'+name+'.balance.json')).filter(p=>/CT\.craft|Facades|(plaster|roof|brick|board|block|glass|cloth|metal|rock|gloss|steel):/.test(p.replace));
    assert.ok(patch.length>0,name);
    for(const {replace} of patch)assert.equal(read('runtime/core/'+name+'.js').split(replace).length,2,name+': '+replace.slice(0,60));
  }
  assert.match(read('Tools/Sync-Core.cjs'),/\['art\/art','game\/sim'/);
  assert.ok(read('runtime/core/dioramas.js').includes(read('Tools/Districts71.js').trim()),'Districts71.js and the core differ');
});

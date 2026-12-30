/* Clawtillery – toy box, objective art and short reaction shots.
 * Animation is sampled from the host's arena clock, including on replays. */
'use strict';
(function ({CT,CT3D,Art}) {
  const {MeshBuilder:Builder, Node, V3:V}=CT3D;
  const {min,max,cos,sin,PI}=Math, TAU=2*PI;
  const {smooth,lerp}=CT;
  const milk=[1,.94,.79],ink=[.145,.1,.23],gold=[1,.73,.11],pink=[1,.19,.39],
    sky=[.18,.71,.99],mint=[.22,.96,.68],lime=[.56,.94,.17],leaf=[.21,.62,.15],
    plum=[.64,.3,.97],tan=[.87,.55,.27],brown=[.52,.25,.13],white=[1,1,1],rose=[1,.55,.64];
  const oval=(b,x,y,z,w,h,d,c,rot)=>b.sphere(1,c,{pos:[x,y,z],scale:[w,h,d],seg:10,ring:7,rot});
  const box=(b,x,y,z,w,h,d,c,rot)=>b.box(w,h,d,c,{pos:[x,y,z],rot});
  const pipe=(b,p,r,c)=>b.tube(p,r,c,{seg:6});
  const loop=(b,x,y,z,r,w,c,rot)=>b.torus(r,w,c,{pos:[x,y,z],rot,seg:22,ring:5});
  const toEye=(v,p)=>Math.atan2(v.camera.pos[0]-p[0],v.camera.pos[2]-p[2]);
  const xyz=(p,dy=0)=>[p.x,p.y+dy,p.z];
  const heart=[[-5,1.8],[-4,4],[-2,4.7],[0,3.2],[2,4.7],[4,4],[5,1.8],[4,0],[0,-4],[-4,0]];
  const zap=[[-1,7],[5,7],[1,1],[5,1],[-4,-8],[-1,-1],[-5,-1]];
  function emblem(b,x,y,z,s,c) {
    oval(b,x,y-s*.28,z,s*.66,s*.53,s*.14,c);
    for(const i of [-1.5,-.5,.5,1.5]) oval(b,x+i*s*.5,y+(.76-.2*Math.abs(i))*s,z,s*.21,s*.27,s*.14,c);
  }

  // Local origin is the centre of each toy. A separate grip transform
  // lets the handheld and animated versions share geometry.
  const shapes={
    pickleRain(b) {
      b.capsule(2.7,14,leaf,{seg:10});
      for(let j=0;j<20;j++){
        const a=j*2.39;
        oval(b,2.52*cos(a),j%9-4,2.52*sin(a),.31,.45,.31,lime);
      }
      pipe(b,[[0,6,0],[.2,7.3,0],[1.2,7.9,0]],[.68,.54,.35],lime);
      for(const s of [-1,1]){
        oval(b,s,1,2.49,.72,1,.48,milk);
        oval(b,s,.91,2.88,.41,.62,.24,ink);
      }
      oval(b,0,-1.4,2.7,.67,.95,.25,ink);
    },
    wool(b) {
      b.sphere(5.4,[.74,.06,.33],{seg:20,ring:14});
      for(let j=0;j<3;j++)for(let i=-2;i<=2;i++){
        const y=i*1.14, r=Math.sqrt(29-y*y);
        const rot=[.32+j*1.06,j*2.1,i*.07], axis=CT3D.M4.rot3(rot);
        loop(b,axis[1]*y,axis[4]*y,axis[7]*y,r,.64,[pink,rose,[.98,.4,.18]][j],rot);
      }
      pipe(b,[[0,2,4.9],[2,-1,5.5],[1,-5,4],[-2,-6,5],[-5,-4,4]],.63,pink);
    },
    hoover(b) {
      oval(b,0,0,0,5,4.5,4.1,pink);
      for(const s of [-1,1]) {
        oval(b,0,-2.5,3.5*s,2.9,2.9,1.16,ink);
        oval(b,0,-2.5,4.55*s,1.49,1.49,.52,sky);
      }
      pipe(b,[[-3,2,0],[-3,5,0],[1,5,0],[2,3,0]],.82,ink);
      pipe(b,[[2,1.5,0],[4,3.6,0],[6.5,3.6,0],[9,0,0]],1.37,ink);
      box(b,9,0,0,3.2,3.7,9,sky);
      box(b,10.6,0,0,.7,2.25,8,ink);
      for(const s of [-1,1])box(b,-1,1,3.9*s,4,.78,.62,gold);
    },
    mintMist(b) {
      b.lathe([[0,-5],[3.3,-5],[4.6,-3.3],[4,2],[2.5,3.2],[2.5,4.2],[0,4.2]],mint);
      b.cylinder(2.95,2.95,1.4,ink,{pos:[0,3.55,0]});
      oval(b,-1.9,6,0,2.6,.89,1.1,leaf,[0,0,-.61]);
      oval(b,1.9,6,0,2.9,1.17,1.3,lime,[0,0,.52]);
      for(const s of [-1,1]) {
        oval(b,0,-.97,4.12*s,2.9,2.6,.45,milk);
        emblem(b,0,-1.1,4.59*s,1.96,leaf);
      }
    },
    hideBox(b) {
      box(b,0,0,0,10,8.5,9,tan);
      box(b,0,3.65,0,10.36,1.64,9.3,brown);
      box(b,0,3.35,0,2.6,2.75,9.41,[1,.82,.49]);
      for(const s of [-1,1]){
        emblem(b,0,-.98,4.5*s,2.42,brown);
        // A folded grip and a small shipping label on both end panels.
        box(b,s*5,1,0,.09,1.08,4.02,[.99,.73,.43]);
        box(b,s*5,1.1,0,.14,.67,3.66,[.25,.12,.08]);
        box(b,s*5,1.54,0,.22,.21,3.9,brown);
        box(b,s*5,-1.62,1.32*s,.1,2.1,4.12,milk);
        for(let i=0;i<11;i++)box(b,s*5,-1.45,(i*.32-.28)*s,.15,i%4?1.06:1.41,.09+.045*(i%3),ink);
        box(b,s*5,-2.36,1.35*s,.15,.1,3.42,brown);
        box(b,s*5.02,2.18,0,.09,.13,8.94,brown);
        box(b,0,2.18,s*4.51,9.98,.13,.09,brown);
      }
    },
    dot(b) {
      const alongX=[0,0,-PI/2];
      b.cylinder(1.91,1.91,11,ink,{pos:[-5,0,0],rot:alongX});
      b.cylinder(2.02,2.02,5,pink,{pos:[-3.5,0,0],rot:alongX});
      b.cylinder(2.23,1.4,3,sky,{pos:[5,0,0],rot:alongX});
      oval(b,8,0,0,.73,1.3,1.3,pink);
      oval(b,2,1.75,0,1.12,.75,1,gold);
      loop(b,-5.7,0,0,1.49,.37,gold,[PI/2,0,0]);
    },
    life(b) {
      b.extrude(heart,2.6,pink,{sideCol:[.69,.035,.28]});
      loop(b,0,6,0,3.44,.58,gold);
      for(const s of [-1,1])for(let i=0;i<3;i++)
        oval(b,(5.2-i*.23)*s,2-i*1.33,0,2.85-i*.48,.86,.88,milk,[0,0,.41*s]);
      emblem(b,0,.81,1.37,2.4,milk);
    },
    flap(b) {
      loop(b,0,0,0,5.28,1.27,plum,[PI/2,0,0]);
      loop(b,0,0,0,4.18,.5,mint,[PI/2,0,0]);
      for(const s of [-1,1]){
        b.extrude([[-2,0],[2,0],[s*1.72,3.6]],2.33,plum,{pos:[s*3.47,4,0]});
        oval(b,s*1.41,5.04,1.16,.41,.65,.41,gold);
      }
      box(b,0,-5,0,14,1.8,4,ink);
    },
    bigPaw(b) {
      oval(b,0,-.72,0,5.49,4.72,3.62,milk);
      oval(b,0,-1,3.21,3.27,2.73,.98,pink);
      for(const i of [-1.5,-.5,.5,1.5]){
        const y=5.1-1.42*Math.abs(i);
        oval(b,i*3.04,y,0,1.98,2.53,2.28,milk,[0,0,-i*.23]);
        oval(b,i*3.04,y,2.01,1.05,1.38,.55,rose);
      }
    },
    zoomies(b) {
      b.extrude(zap,2.9,gold,{sideCol:[1,.34,.12]});
      for(let i=0;i<3;i++)box(b,-6.2-i*.98,3-i*2.34,0,6-i*.6,.9,1.38,mint);
    }
  };
  // Weapons face local +X. Use the same meshes for a carried item and its payload.
  const hot=[1,.27,.055], steel=[.31,.45,.57],cold=[.35,.95,1];
  function launcher(b,color,length,scope=false){
    box(b,-1,0,0,11,4.2,3.8,ink);
    box(b,-1,.3,0,10,3.1,4,color);
    box(b,-3,-3,0,2.4,5,2.9,brown,[0,0,-.25]);
    pipe(b,[[3,0,0],[length,0,0]],[1.35,1],steel);
    box(b,length,.1,0,2.6,3,3,ink);
    for(let i=0;i<3;i++)box(b,.4-1.6*i,0,0,.7,2.9,4.2,ink,[0,0,-.21]);
    if(scope){
      box(b,-8,0,0,6,3,2.4,brown);
      box(b,-11,-.5,0,1.3,5,2.6,ink);
      box(b,0,2.6,0,2,2,1.8,steel);
      pipe(b,[[-4,4,0],[2,4,0],[5,4,0]],[1.56,1.3,2.15],ink);
      oval(b,5.1,4,0,.4,1.72,1.72,cold);
    }
  }
  function critter(b,dog){
    const coat=dog?brown:tan;
    box(b,-1,0,0,11,6.6,6.2,coat);box(b,4,3,0,6,6.5,6.8,coat);
    for(const k of [-1,1]){
      box(b,3.5,dog?3.5:7,k*2.9,dog?3:2,dog?6:3.1,1.4,dog?ink:brown,[k*.21,0,dog?-.4:.18]);
      oval(b,7,3.65,1.53*k,.5,.75,.7,ink);
      for(const x of [-4,3]){
        box(b,x,-4,2*k,2.7,3.5,1.9,coat);
        if(!dog)oval(b,x,-5,2.9*k,1.6,1.6,.6,brown);
      }
    }
    oval(b,7,1.6,0,2,1.5,2.4,milk);oval(b,8.75,2,0,.64,.55,.72,ink);
    pipe(b,[[-6,0,0],[-8,2,0],[-8,5,0]],[1.1,.9,.42],coat);
    if(dog){
      oval(b,-2,4,0,3.7,3.7,3.7,ink);
      pipe(b,[[-2,7,0],[-3,9,0],[-5,9,0]],.5,tan);
      oval(b,-5,9,0,1.2,1.2,1.2,hot);
      box(b,3,.6,0,2,1.3,7,pink);
    }else{
      for(const x of [-4,-1,2])box(b,x,0,0,.44,6.8,6.4,brown);
      box(b,-1,0,0,11.4,.85,6.65,gold,[0,0,.4]);
    }
  }
  Object.assign(shapes,{
    slugger(b){
      pipe(b,[[-7,-6,0],[-3,-2,0],[2,3,0],[8,9,0]],[1.2,1.1,2.6,2.8],tan);
      oval(b,8,9,0,2.72,2.72,2.72,tan);
      for(let i=0;i<4;i++)pipe(b,[[-7+i,-6+i,0],[-6.3+i,-5.3+i,0]],1.37,i%2?pink:ink);
      emblem(b,6,7,2.5,1.7,brown);
    },
    flamethrower(b){
      launcher(b,hot,10);
      pipe(b,[[7,0,0],[11,0,0]],[1.45,3.13],ink);
      for(const k of [-1,1])oval(b,-5,1,k*2,2.8,4,1.75,pink);
      oval(b,11.6,0,0,1.7,1.6,1.6,gold);
    },
    sniper(b){launcher(b,mint,15,true);},
    iceCannon(b){
      launcher(b,sky,9);pipe(b,[[4,0,0],[9,0,0]],[2.5,3],cold);
      for(let i=0;i<4;i++)box(b,5+i,0,0,.36,5,5,sky);
      oval(b,10,0,0,2.6,2.2,2.2,white);
    },
    hound(b){critter(b,true);},trojan(b){critter(b,false);},
    litter(b){
      b.cylinder(4.5,3.6,10,gold,{seg:12});loop(b,0,5,0,4.5,.58,ink);
      oval(b,0,4.9,0,4.4,1.6,4.4,lime);
      for(let i=0;i<3;i++){
        const a=i*TAU/3;oval(b,2.3*cos(a),2.3*sin(a),3.7,1.54,1.34,.66,ink);
        oval(b,2*cos(a),6+i,2*sin(a),.75,.75,.75,mint);
      }
    },
    tsunami(b){
      for(let i=-1;i<=1;i++)pipe(b,[[-7,-4,i*2],[-2,-3,i*2],[0,2,i*2],[3,5,i*2],[7,4,i*2],[8,2,i*2]],[3.3,3.8,3,2.5,1.9,.8],i?sky:cold);
      for(let i=0;i<6;i++)oval(b,4+cos(i)*2,6+sin(i),i-3,1.66,1.6,1.5,white);
    },
    nova(b){
      b.sphere(5.5,ink,{seg:16,ring:10});
      loop(b,0,0,0,7,.9,plum,[.33,0,.49]);
      loop(b,0,0,0,8.4,.42,gold,[-.6,0,.42]);
      for(let j=0;j<5;j++)oval(b,6*cos(1.256*j),2*sin(1.256*j),6*sin(1.256*j),.9,.9,.9,rose);
    },
    royalClaw(b){
      box(b,-3,0,0,7,5.5,13,ink);
      box(b,-5,0,0,1.8,6,14,gold);
      for(let j=-1;j<=1;j++){
        pipe(b,[[-2,1,j*4],[2,4,j*4],[6,2,j*4],[9,-4,j*4]],[1.9,1.75,1.3,.14],gold);
        oval(b,0,4,j*4,1.35,1.35,1.38,j?milk:pink);
      }
    },
    meteorStorm(b){
      b.sphere(5,ink,{seg:9,ring:7,flat:true});
      for(let i=0;i<9;i++)oval(b,4*cos(i*2.4),i-4,4*sin(i*2.4),1.6,1.5,1.6,i%2?hot:brown);
      pipe(b,[[0,2,0],[-3,6,0],[-6,11,0]],[4,2,.25],hot);
      pipe(b,[[0,2,3],[-1,6,3],[-1,8,3]],[1.9,1,.1],gold);
    },
    chainTuna(b){
      oval(b,0,0,0,7,3.55,3,sky);oval(b,1,-1.7,0,5.85,2,2.7,milk);
      for(const k of [-1,1]){
        oval(b,4,1,k*2.45,1.22,1.15,.55,white);oval(b,4.3,1,k*2.94,.58,.58,.3,ink);
        box(b,-7,k*1.7,0,3,5,1.5,pink,[0,0,k*.65]);
      }
      box(b,-1,0,0,1.9,7.5,6.2,ink);oval(b,-1,4,0,1.45,1.45,1.45,hot);
    },
    deflector(b){
      b.extrude([[-6,6],[0,8],[6,6],[6,-1],[4,-5],[0,-8],[-4,-5],[-6,-1]],2,cold,{sideCol:steel});
      oval(b,0,1,1.5,5,5,1.3,sky);emblem(b,0,.6,3,3.3,milk);
    },
    thunder(b){b.extrude(zap,3.3,gold,{sideCol:hot});loop(b,0,0,0,7,.54,cold,[PI/2,0,0]);},
    magnet(b){
      pipe(b,[[-5,5,0],[-5,-2,0],[-3,-5,0],[0,-6,0],[3,-5,0],[5,-2,0],[5,5,0]],2.2,pink);
      for(const k of [-1,1])box(b,k*5,5,0,4.2,3.6,4.2,k===1?sky:milk);
    },
    parachute(b){
      for(let i=0;i<8;i++){
        const a=i*TAU/8,x=5.1*cos(a),z=5.1*sin(a);
        oval(b,x,4,z,4.1,3.2,4.1,i%2?gold:pink);
        pipe(b,[[1.5*cos(a),-6,1.5*sin(a)],[x*1.46,3,z*1.46]],.16,ink);
      }
      oval(b,0,5,0,6.3,3.4,6.3,milk);box(b,0,-6,0,4,3,3,brown);
    },
    kamikaze(b){
      pipe(b,[[-7,0,0],[5,0,0],[10,0,0]],[2.9,3.8,.2],pink);
      box(b,-2,0,0,5,1,15,ink);
      for(const k of [-1,1])box(b,-5,3,k*1.8,2,3,1.8,gold,[k*.4,0,0]);
      loop(b,0,0,0,3.6,.65,milk,[0,0,PI/2]);
    }
  });
  const oldProjectile=Art.createProjectile;
  Art.createProjectile=function(id){
    if(id!=='chainTuna' && id!=='litter')return oldProjectile(id);
    const b=new Builder();shapes[id](b);return new Node(id,b.build());
  };
  const makeWeapon=Art.createWeapon, drawIcon=Art.drawWeaponIcon;
  const held=new Map();
  Art.createWeapon=function(id){
    if(!Object.hasOwn(shapes,id))return makeWeapon(id);
    if(!held.has(id)){
      const b=new Builder();
      shapes[id](b);
      const n=new Node('toy',b.build());
      n.pos=[5,3,0]; n.emissive=.095;
      held.set(id,new Node('weapon:'+id).add(n));
    }
    return held.get(id).clone();
  };
  // Match the rounded sticker keyline used by the original inventory.
  function drawExtraIcon(id, g, size) {
    const T = Math.PI, K = '#120e1a', W = '#ffffff', FL = ['#ff4b2b', '#ffb21e', '#fff3a0'], cos = Math.cos, sin = Math.sin;
    const fs = (f, w = 3.4) => { if (f) { g.fillStyle = f; g.fill(); } if (w) { g.lineWidth = w; g.strokeStyle = K; g.stroke(); } };
    const P = (pts, cl = true) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); if (cl) g.closePath(); };
    const C = (x, y, r, f, w) => { g.beginPath(); g.arc(x, y, r, 0, T * 2); fs(f, w); };
    const E = (x, y, rx, ry, a, f, w) => { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, T * 2); fs(f, w); };
    const R = (x, y, w, h, r, f, lw) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); fs(f, lw); };
    const L = (x0, y0, x1, y1, ...c) => { const q = g.createLinearGradient(x0, y0, x1, y1); c.forEach((s, i) => q.addColorStop(i / (c.length - 1), s)); return q; };
    const G = (x, y, r, c) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${c},.7)`); q.addColorStop(1, `rgba(${c},0)`); C(x, y, r, q, 0); };
    const H = (x, y, rx, ry, a = -0.5) => E(x, y, rx, ry, a, 'rgba(255,255,255,.78)', 0);
    const S = (p, c, w) => { if (typeof p == 'function') { g.beginPath(); p(); } else P(p, false); g.lineWidth = w + 3.4; g.strokeStyle = K; g.stroke(); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
    const X = (x, y, a, fn, s = 1) => { g.save(); g.translate(x, y); g.rotate(a); g.scale(s, s); fn(); g.restore(); };
    const B = (x, y, ro, ri, n, f, w, a = 0) => { const p = []; for (let i = 0; i < n * 2; i++) { const r = i % 2 ? ri : ro, t = a + i * T / n; p.push([x + cos(t) * r, y + sin(t) * r]); } P(p); fs(f, w); };
    const F = (x, y, s, a, cs = FL) => cs.forEach((c, i) => { const k = s * (1 - i * 0.3); X(x, y, a, () => { g.translate(0, i * 2.6 * s); g.scale(k, k); g.beginPath(); g.moveTo(0, -14); g.bezierCurveTo(8, -6, 9, 5, 0, 8); g.bezierCurveTo(-9, 5, -8, -6, 0, -14); }); fs(c, i ? 0 : 3.4); });
    const SP = (x, y) => { B(x, y, 5.5, 2.2, 8, '#ffe14d', 2, 0.2); C(x, y, 1.7, W, 0); };
    const ink = (w, c = K) => { g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
    const I = {
      slugger() {
        G(46, 18, 20, '255,225,80'); B(46, 18, 12, 6, 8, '#ffe14d', 3, 0.2);
        S(() => g.arc(32, 32, 24.5, T * 1.05, T * 1.45), '#7df9ff', 3); S(() => g.arc(32, 32, 18, T * 1.12, T * 1.38), W, 2.2);
        X(32, 32, -T / 4, () => {
          g.beginPath(); g.moveTo(-23, -2.6); g.lineTo(-4, -3.2); g.quadraticCurveTo(8, -7.5, 19, -7.5); g.arc(19, 0, 7.5, -T / 2, T / 2);
          g.quadraticCurveTo(8, 7.5, -4, 3.2); g.lineTo(-23, 2.6); g.closePath(); fs(L(0, -8, 0, 8, '#ffe0a0', '#f0932f', '#a8551c'));
          R(-22, -3.2, 12, 6.4, 2, '#ff3d6e', 2.4); E(-24, 0, 2.6, 4.8, 0, '#a8551c'); E(9, -3.6, 9, 1.5, -0.07, 'rgba(255,255,255,.8)', 0);
        });
        B(54, 32, 4.5, 1.4, 4, W, 1.6); B(14, 22, 3.5, 1.2, 4, W, 1.4);
      },
      flamethrower() {
        G(50, 34, 15, '255,140,40'); F(47, 34, 0.95, T / 2);
        R(30, 30, 10, 8, 2, '#7c86a8'); R(38, 28.5, 5, 11, 1.5, '#3b4260');
        P([[12, 40], [20, 40], [17, 54], [9, 54]]); fs('#3b4260'); R(13, 24, 4, 6, 1, '#3b4260', 2.4);
        R(5, 29, 28, 12, 4, L(0, 29, 0, 41, '#b4bedc', '#56607e')); H(16, 32, 8, 1.4, 0);
        R(7, 14, 22, 12, 6, L(0, 14, 0, 26, '#ff8a9a', '#d61f45')); H(15, 17.5, 5, 1.6, 0);
        C(55, 22, 1.8, '#ffb21e', 1.5); C(56, 47, 1.5, '#ffb21e', 1.4);
      },
      sniper() {
        P([[6, 33], [21, 31], [23, 40], [15, 41], [11, 48], [6, 48]]); fs(L(0, 31, 0, 48, '#e39a55', '#8a4a22'));
        R(40, 32.5, 15, 5, 2, '#4a5272'); R(53, 31, 5, 8, 1.5, '#2c3148');
        P([[26, 38], [33, 38], [31, 49], [25, 49]]); fs('#2c3148');
        R(19, 30, 23, 10, 3, L(0, 30, 0, 40, '#a3addb', '#4a5272')); H(30, 33, 8, 1.3, 0);
        R(25, 24, 3, 7, 1, '#2c3148'); R(34, 24, 3, 7, 1, '#2c3148'); R(13, 18, 4, 7, 1.5, '#262b40');
        R(16, 17, 26, 9, 4.5, L(0, 17, 0, 26, '#6a76a8', '#262b40')); H(27, 19.5, 7, 1.3, 0);
        E(43, 21.5, 3.5, 6, 0, '#7df9ff'); H(42.3, 19.3, 1.3, 2.3, 0); B(49, 14, 5, 1.4, 4, W, 0);
      },
      iceCannon() {
        G(50, 14, 14, '140,230,255');
        X(24, 44, -T / 5, () => {
          P([[2, 7], [5, 15], [8, 7]]); fs('#bdf4ff', 2.4); P([[11, 7], [14, 17], [17, 7]]); fs('#bdf4ff', 2.4);
          R(-8, -9, 28, 18, 8, L(0, -9, 0, 9, '#f0fdff', '#6fd3ff', '#2a7fd6')); R(18, -11, 7, 22, 2.5, '#bdf4ff'); H(5, -4.5, 9, 1.8, 0);
        });
        C(20, 50, 8, '#3b4a7a'); g.beginPath();
        for (let i = 0; i < 4; i++) { const a = i * T / 4; g.moveTo(20 + cos(a) * 7, 50 + sin(a) * 7); g.lineTo(20 - cos(a) * 7, 50 - sin(a) * 7); }
        ink(2, '#8fa8e8'); C(20, 50, 2.8, '#bdf4ff', 2);
        S(() => { for (let i = 0; i < 6; i++) { const a = i * T / 3 - T / 2, c = cos(a), s = sin(a); g.moveTo(50, 14); g.lineTo(50 + c * 7, 14 + s * 7);
          for (const d of [-0.7, 0.7]) { g.moveTo(50 + c * 3.8, 14 + s * 3.8); g.lineTo(50 + c * 3.8 + cos(a + d) * 3, 14 + s * 3.8 + sin(a + d) * 3); } } }, '#e6fbff', 2.6);
      },
      hound() {
        const fur = L(0, 20, 0, 48, '#ffd08a', '#e0913e', '#b4642a');
        S([[7, 36], [12, 36]], W, 2); S([[8, 44], [13, 44]], W, 2);
        S([[22, 42], [12, 53]], '#b4642a', 4.5); S([[38, 42], [47, 55]], '#b4642a', 4.5);
        S([[20, 42], [9, 47]], '#e0913e', 4.5); S([[40, 42], [54, 49]], '#e0913e', 4.5);
        S(() => { g.moveTo(17, 34); g.quadraticCurveTo(9, 31, 10, 22); }, '#e0913e', 4);
        E(30, 38, 15, 8.5, -0.06, fur); H(30, 33, 8, 1.6, 0);
        C(28, 24, 8, L(0, 16, 0, 32, '#5a6488', '#1c1f30')); H(25, 21, 2.6, 1.4, -0.6); R(21, 29, 14, 4, 2, '#ff3d6e', 2.4);
        R(25, 14, 6, 4, 1, '#9aa6c8', 2.4); S(() => { g.moveTo(28, 14); g.quadraticCurveTo(29, 8, 35, 10); }, '#e8d29a', 1.8); SP(37, 11);
        E(52, 37.5, 2, 3, 0.3, '#ff5f8a', 1.8); C(46, 29, 8.5, fur); E(53, 32.5, 5.5, 4, 0, '#ffe2b8'); C(57.5, 31, 2.1, K, 0);
        C(47, 26, 2.6, W, 1.6); C(48, 26, 1.3, K, 0); P([[41, 23], [38, 35], [45, 29]]); fs('#8a4a22');
      },
      litter() {
        G(32, 32, 26, '150,255,60');
        S(() => { g.moveTo(22, 28); g.bezierCurveTo(16, 22, 26, 16, 20, 9); }, '#9dff3c', 3);
        S(() => { g.moveTo(42, 28); g.bezierCurveTo(48, 22, 38, 16, 44, 9); }, '#9dff3c', 3);
        C(31, 12, 2.4, '#d8ff9a', 1.8); C(52, 20, 1.8, '#d8ff9a', 1.6); C(12, 22, 1.6, '#d8ff9a', 1.5);
        g.beginPath(); g.moveTo(9, 40); g.bezierCurveTo(14, 22, 50, 22, 55, 40); g.closePath(); fs(L(0, 26, 0, 40, '#f0ff8a', '#5fd62a'));
        C(24, 34, 2.2, '#3fae1e', 0); C(39, 31, 1.8, '#3fae1e', 0); C(45, 36, 1.5, '#3fae1e', 0); H(26, 29, 6, 1.6, -0.15);
        P([[6, 40], [58, 40], [52, 57], [12, 57]]); fs(L(0, 40, 0, 57, '#ff9ad0', '#c2348a')); R(4, 37, 56, 5, 2.5, '#ffc0e0');
        C(32, 49.5, 6.2, '#ffe14d', 2.2);
        for (let i = 0; i < 3; i++) { const a = T / 2 + i * T * 2 / 3; g.beginPath(); g.arc(32, 49.5, 5.2, a - 0.52, a + 0.52); g.arc(32, 49.5, 1.8, a + 0.52, a - 0.52, true); g.closePath(); fs(K, 0); }
        C(32, 49.5, 1.1, K, 0);
      },
      tsunami() {
        g.beginPath(); g.moveTo(6, 57); g.lineTo(58, 57); g.lineTo(58, 34); g.bezierCurveTo(58, 15, 45, 6, 31, 7); g.bezierCurveTo(15, 8, 6, 20, 6, 34); g.closePath();
        fs(L(0, 7, 0, 57, '#7ff0ff', '#2a8cff', '#1745b8')); C(29, 33, 9, '#1646a8', 0);
        S(() => { for (let i = 0; i <= 36; i++) { const t = i / 36, a = -t * T * 1.75, r = 20 - 15 * t; g.lineTo(30 + cos(a) * r, 32 + sin(a) * r); } }, W, 3.4);
        S(() => { g.moveTo(10, 50); for (let x = 10; x < 50; x += 10) g.quadraticCurveTo(x + 5, 45, x + 10, 50); }, '#9ff3ff', 2);
        H(44, 14, 5, 1.8, 0.5); C(55, 9, 2, W, 1.8); C(10, 11, 1.8, W, 1.6); C(16, 7, 1.3, W, 1.4);
      },
      nova(){
        G(32,32,31,'187,88,255');C(32,32,21,L(16,12,52,54,'#fb66ff','#6534fa','#23112d'));
        C(32,32,14,K,0);S(()=>g.ellipse(32,32,29,8,-.4,0,2*T),'#ffc043',3);
        H(24,18,6,2);SP(48,11);SP(13,50);
      },
      royalClaw(){
        R(5,11,45,19,6,'#8137bb');R(6,13,8,15,2,'#ffe287');
        for(let x of [16,30,44]){
          P([[x-5,24],[x+5,23],[x+10,33],[x+7,53],[x+2,35],[x-5,33]]);
          fs(L(9,24,9,53,'#fff5b4','#ffb921','#ed691b'),2.6);
          C(x,21,4,x===30?'#ff3a6a':W,2);
        }
        SP(53,10);
      },
      meteorStorm() {
        G(20, 44, 20, '255,120,40');
        [[19, 45, 10], [45, 34, 6.5], [22, 17, 5]].forEach(([x, y, r]) => { const s = r / 5.5; F(x + 1.4 * s, y - 1.4 * s, s, T / 4);
          C(x, y, r, L(x - r, y - r, x + r, y + r, '#d99a66', '#7a4128')); C(x + r * 0.3, y + r * 0.25, r * 0.3, '#5a2e1e', 0);
          C(x - r * 0.35, y - r * 0.1, r * 0.18, '#5a2e1e', 0); H(x - r * 0.3, y - r * 0.5, r * 0.35, r * 0.16, -0.6); });
        B(50, 51, 5, 2, 4, '#fff3a0', 1.5, 0.4); C(36, 52, 1.6, '#ffb21e', 1.4);
      },
      trojan() {
        const WD = L(0, 6, 0, 44, '#f2c07a', '#c47f3e', '#8a5228');
        [[16, 38, 9, 55], [22, 38, 26, 55], [38, 38, 34, 55], [44, 38, 51, 55]].forEach(([a, b, c, d], i) => S([[a, b], [c, d]], i % 2 ? '#d1914e' : '#9c5e2c', 5));
        S(() => { g.moveTo(13, 28); g.quadraticCurveTo(5, 24, 9, 12); }, '#c47f3e', 4);
        P([[34, 25], [39, 17], [50, 19], [46, 31]]); fs(WD); R(10, 22, 36, 19, 6, WD);
        g.beginPath(); g.moveTo(14, 29); g.lineTo(43, 29); g.moveTo(14, 35); g.lineTo(43, 35); ink(1.5, 'rgba(70,30,10,.55)');
        R(19, 25, 12, 11, 2, '#2a1810', 2.4); C(23, 30.5, 1.5, '#ffe14d', 0); C(27.5, 30.5, 1.5, '#ffe14d', 0);
        P([[38.5, 14], [40, 6], [46, 11]]); fs(WD); P([[48, 11], [53.5, 6], [55.5, 14]]); fs(WD);
        R(37, 10, 19, 15, 5, WD); H(42, 13, 4, 1.4, 0); E(49, 16.5, 2.7, 2.7, 0, '#ffe14d', 1.6); E(49.6, 16.5, 0.9, 2, 0, K, 0);
        C(55, 20.5, 1.4, '#ff5f8a', 1.2); H(22, 24.5, 7, 1.2, 0);
      },
      chainTuna() {
        const BL = '#3a6fd8'; G(40, 12, 11, '255,220,80');
        P([[46, 36], [57, 24], [53.5, 36], [57, 48]]); fs(BL); P([[14, 27], [24, 16], [30, 25]]); fs(BL); P([[24, 45], [29, 53], [35, 46]]); fs(BL);
        E(30, 36, 21, 11.5, 0, L(0, 24, 0, 48, '#4f86ff', '#9cc8ff', '#f2f9ff'));
        g.save(); E(30, 36, 21, 11.5, 0, null, 0); g.clip(); R(29, 22, 9, 30, 0, '#ff3d4e', 2.4); R(31.5, 22, 4, 30, 0, '#ffd23f', 0); g.restore();
        E(30, 36, 21, 11.5, 0, null); g.beginPath(); g.arc(13, 36, 9, -0.75, 0.75); g.moveTo(9.5, 40); g.lineTo(13.5, 39); ink(2);
        H(22, 29, 6, 1.6, -0.1); C(15, 32, 3.6, W, 2); C(14, 32, 1.8, K, 0);
        S(() => { g.moveTo(33.5, 25); g.bezierCurveTo(34, 16, 40, 19, 40, 12); }, '#e8d29a', 1.8); SP(40, 11);
      },
      deflector() {
        G(30, 32, 28, '90,220,255');
        const sp = () => { g.beginPath(); g.moveTo(30, 6); g.bezierCurveTo(37, 10, 44, 10, 50, 10); g.bezierCurveTo(50, 34, 44, 49, 30, 58); g.bezierCurveTo(16, 49, 10, 34, 10, 10); g.bezierCurveTo(16, 10, 23, 10, 30, 6); g.closePath(); };
        sp(); fs(L(10, 6, 50, 58, '#a8faff', '#3fb0ff', '#6a3dff')); X(30, 32, 0, () => { g.translate(-30, -32); sp(); }, 0.76); ink(2, 'rgba(255,255,255,.6)');
        H(19, 17, 5, 2.2, -1.1); E(30, 38, 7, 5.5, 0, '#fff2fa', 2.2);
        [[22.5, 29.5], [27, 25.5], [33, 25.5], [37.5, 29.5]].forEach(([x, y]) => C(x, y, 2.7, '#fff2fa', 2));
        S([[56, 8], [51, 17]], W, 1.5); B(49, 22, 7, 2.8, 8, '#ffe14d', 2); S([[52, 28], [54, 36]], W, 1.5); C(55, 41, 3, '#c9d2ea', 2);
      },
      thunder() {
        G(32, 32, 27, '255,235,90');
        S([[16, 34], [12, 38], [14, 42], [9, 47]], '#9ef0ff', 2.4); C(9, 48, 3.2, '#dffbff', 2);
        S([[49, 25], [53, 30], [51, 35], [55, 39]], '#9ef0ff', 2.4); C(55, 42, 3, '#dffbff', 2);
        P([[37, 6], [16, 34], [29, 34], [22, 58], [49, 25], [36, 25], [45, 6]]); fs(L(0, 6, 0, 58, '#fff9c4', '#ffd21e', '#ff8a1e'), 3.6);
        P([[38.5, 9], [21, 32], [24.5, 32], [41, 9]]); fs('rgba(255,255,255,.75)', 0);
      },
      magnet() {
        G(30, 26, 22, '255,80,110');
        X(30, 28, -T / 8, () => {
          g.beginPath(); g.moveTo(-21, 20); g.lineTo(-21, 0); g.arc(0, 0, 21, T, 0); g.lineTo(21, 20); g.lineTo(10, 20); g.lineTo(10, 0); g.arc(0, 0, 10, 0, T, true); g.lineTo(-10, 20); g.closePath();
          fs(L(0, -21, 0, 20, '#ff9aa8', '#ff2d4a', '#a8102c')); const st = L(0, 12, 0, 21, '#ffffff', '#9aa6c8');
          R(-21, 12, 11, 9, 1.5, st); R(10, 12, 11, 9, 1.5, st); g.beginPath(); g.arc(0, 0, 15.5, T * 1.12, T * 1.45); ink(2.6, 'rgba(255,255,255,.8)');
          S(() => g.arc(0, 38, 15, -T * 0.78, -T * 0.22), '#7df9ff', 2.2);
        }, 0.88);
        B(52, 48, 4.5, 1.5, 4, W, 1.5); B(10, 44, 3.5, 1.2, 4, W, 1.4);
      },
      parachute() {
        const cp = () => { g.beginPath(); g.moveTo(6, 26); g.bezierCurveTo(6, 10, 18, 5, 32, 5); g.bezierCurveTo(46, 5, 58, 10, 58, 26); for (let x = 58; x > 6; x -= 13) g.quadraticCurveTo(x - 6.5, 21, x - 13, 26); g.closePath(); };
        g.beginPath(); [6, 19, 32, 45, 58].forEach(x => { g.moveTo(x, 26); g.lineTo(32, 43); }); ink(1.8);
        cp(); fs('#ff3d6e', 0); g.save(); cp(); g.clip(); g.beginPath(); g.moveTo(19, 26); g.quadraticCurveTo(20, 8, 32, 5); g.lineTo(32, 26);
        g.moveTo(45, 26); g.quadraticCurveTo(44, 8, 32, 5); g.lineTo(62, 0); g.lineTo(62, 30); fs('#fff4fa', 0); H(17, 13, 6, 2.4, -0.7); g.restore();
        cp(); fs(null); g.beginPath(); g.moveTo(19, 26); g.quadraticCurveTo(20, 8, 32, 5); g.lineTo(32, 26); g.moveTo(45, 26); g.quadraticCurveTo(44, 8, 32, 5); ink(1.8);
        P([[25.5, 47], [25, 38.5], [31, 43.5]]); fs('#ffa94d'); P([[33, 43.5], [39, 38.5], [38.5, 47]]); fs('#ffa94d');
        C(32, 50, 7.5, L(0, 42, 0, 58, '#ffc27a', '#f08a2e')); C(29, 49, 1.4, K, 0); C(35, 49, 1.4, K, 0);
        C(32, 52, 1.1, '#ff5f8a', 0); E(27, 52.5, 1.6, 1, 0, 'rgba(255,95,138,.6)', 0); E(37, 52.5, 1.6, 1, 0, 'rgba(255,95,138,.6)', 0);
      },
      kamikaze() {
        S([[7, 32], [14, 25]], W, 2); S([[40, 56], [46, 50]], W, 2); S([[12, 22], [16, 18]], W, 1.6);
        X(34, 32, -T / 4, () => {
          F(-17, 0, 0.95, -T / 2); P([[-10, -7], [-19, -14], [-17, -5]]); fs('#ff3d6e'); P([[-10, 7], [-19, 14], [-17, 5]]); fs('#ff3d6e');
          R(-15, -8, 26, 16, 8, L(0, -8, 0, 8, '#f4f7ff', '#a9b4dc', '#6c78a8')); R(-6, -8, 5, 16, 0, '#ff3d6e', 2); H(-4, -4.5, 7, 1.4, 0);
          S(() => { g.moveTo(9, -6); g.quadraticCurveTo(2, -14, -6, -13); }, '#ff3d4e', 2.6);
          P([[9, -6], [10, -14], [16, -9]]); fs('#e0782a'); P([[16, -9.5], [21, -13], [22, -5]]); fs('#e0782a');
          C(16, 0, 10, L(0, -10, 0, 10, '#ffc27a', '#e0782a')); S([[10, -7], [10, 7]], '#ff3d4e', 2.6);
          E(20, -3, 3, 3.4, 0, W, 1.6); C(21.5, -3, 1.6, K, 0); g.beginPath(); g.moveTo(16, -8); g.lineTo(23, -5.5); ink(2.2);
          E(21, 4.5, 3, 2.2, 0.2, '#ff5f8a', 1.8); C(25.5, -0.5, 1.3, '#ff5f8a', 1.2);
        });
      },
    };
    if (!Object.prototype.hasOwnProperty.call(I, id)) return false;
    g.save(); g.scale(size / 64, size / 64); g.lineJoin = 'round'; g.lineCap = 'round';
    try { I[id](); } finally { g.restore(); }
    return true;
  }
  Art.drawWeaponIcon=function(id,g,size) {
    if(CT.Arsenal && Object.hasOwn(CT.Arsenal.weapons,id))return drawExtraIcon(id,g,size);
    if(!Object.hasOwn(shapes,id))return drawIcon(id,g,size);
    const k='#241b3d', w='#fff9e6', p='#ff4269', y='#ffda47', c='#55edd7',
      green='#53bd39', l='#a8fa4a', blue='#5bbdfa', violet='#ac71ff';
    g.save();g.scale(size/64,size/64);g.lineJoin='round';g.lineCap='round';
    function paint(fill,line,width){
      if(fill){g.fillStyle=fill;g.fill()}
      if(line){g.strokeStyle=line;g.lineWidth=width;g.stroke()}
    }
    function disk(x,z,a,b,col,line=k,width=3,tilt=0){
      g.beginPath();g.ellipse(x,z,a,b,tilt,0,TAU);paint(col,line,width);
    }
    function poly(points,col,line=k,width=3){
      g.beginPath();
      for(let i=0;i<points.length;i+=2)g.lineTo(points[i],points[i+1]);
      if(col)g.closePath();paint(col,line,width);
    }
    const bar=(pts,col,width)=>poly(pts,null,col,width);
    const spin=a=>{g.translate(32,32);g.rotate(a);g.translate(-32,-32)};
    switch(id){
      case 'pickleRain':
        spin(.38);
        bar([30,13,28,8,33,4],k,7);bar([30,13,28,8,33,4],l,3);
        bar([30,22,34,32,34,41,31,46],k,28);
        bar([30,22,34,32,34,41,31,46],green,22);
        for(const [x,z] of [[25,18],[26,37],[39,32],[32,50],[40,42]])disk(x,z,2,2,l,null);
        for(const x of [26,35]) {disk(x,25,5,6,w,k,2);disk(x,26,2,3,k,null)}
        disk(32,35,3.8,4.4,k,null);break;
      case 'wool':
        bar([30,52,43,59,50,59,59,48],k,8);bar([30,52,43,59,50,59,59,48],p,4);
        disk(30,30,24,24,p);
        g.save();g.beginPath();g.arc(30,30,24,0,TAU);g.clip();
        for(const i of [-1,0,1]){
          bar([10+i*2,36+i*5,25+i*4,25+i*4,39+i*5,18+i*4],'#a31d4b',3.3);
          bar([23+i*6,10,37+i*5,20,47+i*3,33],'#ffafbb',3.3);
          bar([18+i*7,49+i*1.6,29+i*6,39,45+i*4,33+i*4],y,2.4);
        }
        g.restore();disk(30,30,24,24,null);break;
      case 'hoover':
        bar([13,30,11,16,19,12,25,20],k,6);
        disk(24,36,19,17,p);disk(17,45,9,9,k);disk(17,45,4,4,c,null);
        bar([14,30,22,27],w,4);
        bar([36,32,36,18,44,13,52,17,51,39],k,9);
        bar([36,32,36,18,44,13,52,17,51,39],blue,4);
        poly([47,36,54,38,61,51,35,52],y);break;
      case 'mintMist':
        spin(.35);
        poly([24,15,40,15,40,24,49,32,51,49,44,56,20,56,13,49,15,32,24,24],c);
        poly([21,13,43,13,43,21,21,21],violet);
        disk(32,42,12,12,w,null);
        poly([24,44,28,35,41,31,39,44,31,49],green,k,2);
        bar([24,49,34,40],k,2);
        disk(24,9,8,4,l,k,2,.48);disk(39,9,8,4,l,k,2,-.48);break;
      case 'hideBox':
        poly([6,19,33,7,58,18,57,47,32,58,7,46],'#fcba65');
        poly([32,29,58,18,57,47,32,58],'#bb713d');
        poly([6,19,33,7,58,18,32,30],'#ffdf95');
        poly([14,15,24,11,47,23,47,34,39,37,39,27],w,k,1.8);
        disk(20,41,5,4,k,null);for(const x of [14,19,24])disk(x,34,2,2.5,k,null);break;
      case 'dot':
        spin(-.72);
        poly([5,29,33,29,38,34,35,43,5,43],p);
        poly([28,28,37,28,43,32,43,40,37,44,28,44],blue);
        bar([45,36,53,36],p,4);disk(56,36,5,5,p,k,1.8);
        bar([10,33,22,33],w,2.8);break;
      case 'life':
        for(const side of [-1,1]){
          g.save();g.translate(32,0);g.scale(side,1);
          poly([12,32,29,20,27,34,23,33,24,40,18,40,17,45,8,44],w);g.restore();
        }
        disk(32,11,13,5,null,k,7);disk(32,11,13,5,null,y,3.5);
        poly([32,56,14,39,13,28,21,22,28,22,32,27,36,22,43,22,51,28,50,39],p);
        disk(29,34,4,4,null,w,3);bar([33,34,31,43,27,45],w,3);break;
      case 'flap':
        poly([9,49,10,7,23,15,41,15,54,7,55,49,32,53],violet);
        disk(32,35,17,19,k);disk(32,35,13,15,null,c,3);
        for(const x of [26,38])disk(x,15,2.8,3.7,y,k,2);
        poly([27,29,40,35,27,41],w,null);poly([6,50,58,50,60,57,4,57],blue);break;
      case 'bigPaw':
        spin(-.33);disk(32,40,21,18,w);disk(32,41,13,11,p,null);
        for(const i of [-1.5,-.5,.5,1.5]){
          const x=32+i*13,h=13+Math.abs(i)*7;
          disk(x,h,7.7,10.5,w,k,2.7,i*.19);disk(x,h,4.6,6,p,null);
        }break;
      case 'zoomies':
        for(let i=0;i<3;i++) {
          const points=[5,21+i*10,19-i*2,21+i*10];
          bar(points,k,8);bar(points,c,4);
        }
        poly([32,6,56,6,40,27,56,27,20,58,29,36,16,36],y);
        bar([35,12,27,25],w,4);break;
    }
    g.restore();
  };
  const scenery={
    raceFish(b) {
      // A rotating foil sprat with a forked tail and eyes on both sides.
      oval(b,2,0,0,15,8,6,gold);
      oval(b,2,-3,0,12,5,5.8,milk);
      for(const sign of [-1,1]){
        oval(b,-13,sign*4,0,8,3,2,pink,[0,0,-.7*sign]);
        oval(b,10,2,sign*4.5,2.1,2.1,.9,ink);
        oval(b,9.7,2.6,sign*5.2,.8,.8,.6,white);
        oval(b,0,-1,sign*6,5,2.4,.85,rose,[0,0,.4]);
      }
    },
    tree(b) {
      // Sisal scratching posts, plush shelves and a hanging pompom.
      for(const [x,y,z,h] of [[0,0,0,77],[-30,0,5,39],[25,0,-12,56]]){
        b.cylinder(6,6,h,tan,{pos:[x,y,z]});
        for(let i=3;i<h-1;i+=5)loop(b,x,y+i,z,5.75,.91,milk);
        const r=x?18:24;
        b.cylinder(r,r,5,plum,{pos:[x,h,z],seg:18});
        loop(b,x,h+5,z,r-1,2.1,rose);
        b.cylinder(r-2,r-2,2,milk,{pos:[x,h+5,z],seg:16});
      }
      pipe(b,[[12,76,15],[12,53,15]],.64,milk);
      oval(b,12,51,15,4.6,4.6,4.6,pink);
      oval(b,0,2,0,50,5,35,plum);
    },
    crown(b) {
      b.cylinder(8,10,6,gold,{seg:16});
      for(let i=0;i<7;i++){
        const a=i*TAU/7, x=9*cos(a),z=9*sin(a);
        b.cone(3.84,7,gold,{pos:[x,5,z],seg:6});
        oval(b,x,12,z,1.53,1.53,1.53,milk);
        oval(b,x,4,z,1.6,2.11,1.6,i%2?pink:mint);
      }
    },
    fort(b) {
      b.cylinder(24,22,44,brown,{seg:12});
      for(let y=0;y<40;y+=10) {
        b.cylinder(24.4-y*.04,24-y*.04,9.37,tan,{pos:[0,y,0],seg:12});
        for(let j=0;j<8;j++){
          const a=j*PI/4+(y%20?.4:0);
          box(b,23*cos(a),y+5,23*sin(a),2.65,10,1.8,brown,[0,-a,0]);
        }
      }
      for(const s of [-1,1]) {
        box(b,0,15,23*s,16,30,3,ink);
        emblem(b,0,21,24.7*s,8,milk);
      }
      b.cylinder(24,27,6,brown,{pos:[0,40,0]});
      for(let j=0;j<10;j++){
        const a=j*TAU/10;
        box(b,22*cos(a),51,22*sin(a),9,12,9,milk,[0,-a,0]);
      }
      b.cylinder(1.7,1.4,55,ink,{pos:[0,44,0]});
      oval(b,0,99,0,3.8,3.8,3.8,gold);
    },
    flag(b) {
      b.extrude([[0,0],[35,0],[26,-10],[35,-20],[0,-20]],2,white);
      loop(b,0,-50,0,24,2.5,white);
    },
    stroke(b) {
      for(let i=0;i<28;i++){
        const a=TAU*i/28;
        box(b,cos(a),0,sin(a),.035,.037,.154,white,[0,-a,0]);
      }
    },
    // One segment of the stroke above, for partly covered areas.
    dash(b) {box(b,1,0,0,.035,.037,.154,white)},
    // The same two for wide areas, where a share of the radius would make planks of them.
    rim(b) {
      for(let i=0;i<28;i++){
        const a=TAU*i/28;
        box(b,cos(a),0,sin(a),.014,.008,.13,white,[0,-a,0]);
      }
    },
    sliver(b) {box(b,1,0,0,.014,.02,.13,white)},
    mist(b) {b.sphere(1,white,{seg:9,ring:7,flat:true})},
    aura(b) {b.sphere(1,white,{seg:16,ring:12})},
    jetFlame(b){
      b.lathe([[.09,0],[.27,.14],[.52,.41],[.76,.62],[1,.74],[.51,.91],[0,1]],white,{seg:12});
    },
    arc(b){b.cylinder(1,.87,1,white,{seg:6});},
    crystal(b){
      b.lathe([[0,0],[.57,.14],[.47,.56],[0,1]],white,{seg:5,flat:true});
    },
    foreleg(b) {
      // Soft striped sleeve, rolled cuff and a small tag facing the viewer.
      b.cylinder(38,42,37,milk,{seg:18});
      b.cylinder(41,49,245,[1,.59,.22],{pos:[0,34,0],seg:18});
      for(let i=0;i<5;i++){
        const y=60+i*44, r=42.6+i*1.46;
        b.cylinder(r,r+.46,11,[.86,.34,.15],{pos:[0,y,0],seg:18});
      }
      loop(b,0,32,0,40,9,pink);
      oval(b,0,29,48,13,13,4,gold);
      emblem(b,0,29,52,9,brown);
    },
    breeze(b) {
      for(let j=0;j<3;j++){
        const p=[];
        for(let k=0;k<=24;k++){
          const u=k/24,a=j*TAU/3+u*5;
          p.push([cos(a)*(.18+.82*u),.3*u,sin(a)*(.18+.82*u)]);
        }
        pipe(b,p,.012,white);
      }
    },
    leaf(b) {
      b.extrude([[-1,-1],[.3,-.89],[1.3,.1],[1.2,1.37],[.12,1.4],[-1,.35]],.25,white);
      pipe(b,[[-1,-1,.19],[.65,.76,.19]],.09,milk);
    },
    streak(b) {
      for(const side of [-1,1])for(let i=0;i<3;i++){
        pipe(b,[[-6,i*3,side*9],[-21-7*i,i*3+1,side*9]], [.84,.09],i===1?milk:mint);
      }
    },
    pin(b) {
      b.cone(5,9,white,{rot:[PI,0,0]});
      oval(b,0,3,0,8,7.5,8,white);
    }
  };

  function frame(view,arena,now) {
    // Recycle a compact list per scene. Mesh ownership follows View's
    // normal cleanup, even when an effect ends before leaving the game.
    const pool=view.toyNodes ||= [], library=view.toyMeshes ||= new Map();
    const eye=view.camera.pos, s=view.state;
    let count=0;
    function draw(id,pos,scale=1,rot=[0,0,0],tint=white,opacity=1,glow=0) {
      let n=pool[count++];
      if(!n) {
        n=new Node('arena');
        n.userData.instance=true;
        pool.push(n);
        view.root.add(n);
      }
      if(!library.has(id)) {
        const b=new Builder();
        (scenery[id] || shapes[id])(b);
        const mesh=b.build();
        view.meshes.add(mesh);
        library.set(id,mesh);
      }
      n.mesh=library.get(id);
      n.userData.flame=id==='jetFlame';
      n.userData.aura=id==='aura';
      n.pos=pos;n.rot=rot;n.tint=tint;
      n.scale=typeof scale==='number'?[scale,scale,scale]:scale;
      n.alpha=opacity;n.emissive=glow;n.unlit=glow>=.5;
      n.castShadow=glow<.5 && opacity===1;
      n.visible=opacity>.01 && V.len(V.sub(pos,eye))>7;
      return n;
    }
    const low=view.quality==='low';
    const align=d=>[Math.asin(CT.clamp(d[2],-1,1)),0,Math.atan2(-d[0],d[1])];
    // Sample persistent beams from the arena clock. A 144 Hz client must
    // not accumulate more overlapping cylinders than a 30 Hz spectator.
    const segment=(from,to,width,tint,alpha,glow=.8,mesh='arc')=>{
      const v=V.sub(to,from),len=V.len(v);
      if(len<.01 || alpha<.01)return;
      draw(mesh,from,[width,len,width],align(V.scale(v,1/len)),tint,alpha,glow);
    };
    const team=i=>s.teams[i]?.color || gold;
    const ring=(p,r,color,strength=.9,spin=.18)=>draw('stroke',p,r,[0,now*spin,0],color,strength,.56);
    const c=s.cats.find(c=>c.id===s.turn.catId && c.alive);
    function fade(pos,radius){
      if(!c || view.overview)return 1;
      const axis=V.sub(xyz(c),eye), delta=V.sub(pos,eye);
      const u=V.dot(delta,axis)/max(1,V.dot(axis,axis));
      if(u<0 || u>1.17)return 1;
      return .18+.82*smooth(radius,radius*1.7,V.len(V.sub(delta,V.scale(axis,u))));
    }
    view.env.goal=null;
    // Weapon areas are collected first, then painted onto the terrain.
    const zones=[];
    const zone=(p,r,color,strength,first,tall)=>zones[first?'unshift':'push']([p,r,color,strength,tall]);
    // The surface closest to height y, so a circle below a roof stays on the floor.
    const footing=(x,y,z,band)=>{
      const top=h=>s.terrain.solid(x,h,z)&&!s.terrain.solid(x,h+3,z);
      for(let d=0;d<=band;d+=3)for(const h of [y-d,y+d])if(top(h)){
        let low=h,high=h+3;
        for(let i=0;i<4;i++){const m=(low+high)/2;if(s.terrain.solid(x,m,z))low=m;else high=m;}
        return high;
      }
      return s.terrain.topAt?.(x,z)??y;
    };
    if(arena.stops?.length && arena.stage<arena.stops.length){
      for(let j=arena.stage;j<arena.stops.length;j++){
        const p=arena.stops[j],current=j===arena.stage;
        if(!current&&!view.overview)continue;
        const xy=xyz(p,41+6*sin(3*now)),a=current?1:.4;
        ring(xyz(p,0),83,gold,a);
        if(current)ring(xyz(p,5),72+8*sin(now*4),milk,.7,-.39);
        draw('raceFish',xy,(view.overview?3.5:1.55)*(current?1:.65),[0,now*1.6,.12*sin(now*3)],white,a*fade(xy,25),current?.36:0);
      }
    }
    if(arena.goal){
      const p=arena.finish||arena.goal;
      const tree=s.cfg.mode==='crown'?CT.Arcade.perch(s):null;
      const tint=tree?.contested?[1,.46,.07]:team(tree?.owner);
      const active=arena.goal;
      view.env.goal=[active.x,active.y,active.z,85];
      view.env.goalColor=tint;
      // On a slope the rings below float or lie buried. This line shows on the ground where a cat
      // starts to count, with the limits of inGoal in rules.js. A cat stands nine units tall.
      zone(xyz(active,-9),85,tint,.9,false,75);
      ring(xyz(p,-6),85,tint);
      ring(xyz(p,2),84,milk,tree?.contested?.73+.24*sin(now*5):.54,-.27);
      if(s.cfg.mode==='crown' && (view.overview||s.turn.weapon==='flap'||s.turn.weapon==='teleport'))ring(xyz(p,4),125,[1,.32,.2],.7,.09);
      draw('tree',xyz(p,-14),1,[0,0,0],white,fade(xyz(p,13),46));
      draw('crown',xyz(p,85+4*sin(3*now)),view.overview?2.54:1.55,[0,now,0],white,1,.32);
    }
    arena.forts.forEach((f,i)=>{
      if(f.hp<=0)return;
      // Overlapping battlements accumulate alpha when the camera backs through the fort.
      const centre=xyz(f,24), near=V.len(V.sub(eye,centre));
      const alpha=min(fade(centre,36),.18+.82*smooth(38,70,near));
      const wallOpacity=alpha<1 ? .025+.975*((alpha-.18)/.82)**2 : 1;
      const angle=Math.atan2(s.level.width/2-f.x,s.level.depth/2-f.z);
      draw('fort',xyz(f,-5),1,[0,angle,0],V.lerp([.58,.44,.49],white,f.hp/125),wallOpacity);
      draw('flag',xyz(f,90),1,[0,angle+.23*sin(5*now),0],team(i),alpha,.28);
      ring(xyz(f,3),34,team(i));
      if(view.overview)draw('pin',xyz(f,126),2.67,[0,0,0],team(i),1,.55);
    });
    for(const g of arena.gates){
      const yaw=Math.atan2(g.b.x-g.a.x,g.b.z-g.a.z);
      for(const p of [g.a,g.b]){
        const color=p===g.a?sky:mint;
        draw('flap',xyz(p,5),3.12,[0,yaw,0],white,fade(xyz(p),18),.32);
        ring(xyz(p,-5),22,team(g.team));
        draw('stroke',xyz(p,5),12+sin(5*now),[PI/2,yaw,0],color,.87,.61);
      }
    }
    for(const cat of s.cats){
      const rig=view.cats.get(cat.id);
      if(!cat.alive || !rig?.pivot.visible)continue;
      const yaw=-rig.yaw;
      if(cat.box && s.turn.phase!=='over'){
        const centre=xyz(cat,1);
        // Opaque cardboard should occlude its wearer. Fade only for the follow camera.
        const opacity=cat===c && !view.overview ? .82 : fade(centre,18);
        draw('hideBox',centre,2.52,[0,yaw,0],white,opacity);
      }
      if(cat.zoom) {
        draw('streak',xyz(cat,-3),1,[0,yaw,0],white,.82,.57);
        ring(xyz(cat,-7),15,mint,.75,1.9);
      }
      if(cat.ice>0){
        ring(xyz(cat,-7),15,cold,.96,2);
        for(let i=0;i<6;i++)draw('mist',[cat.x+11*cos(i*TAU/6),cat.y-3,cat.z+11*sin(i*TAU/6)],[5,11+3*sin(i),5],[.2,i,.24],cold,.62,.49);
      }
      if(cat.charm) {
        const pos=xyz(cat,20+2*sin(now*4));
        pos[0]+=14*cos(now*2);pos[2]+=14*sin(now*2);
        draw('life',pos,.79,[0,toEye(view,pos),0],white,1,.42);
      }
      if(cat.boss || cat.dizzy>0) {
        for(let i=0;i<4;i++){
          const a=i*PI/2+now*2.7;
          const p=[cat.x+15*cos(a),cat.y+(cat.boss?43:20)+2*sin(3*a),cat.z+15*sin(a)];
          draw(cat.boss?'zoomies':'leaf',p,cat.boss?.53:2.55,[0,toEye(view,p),.49*sin(a)],cat.boss?white:mint,1,.61);
        }
      }
    }
    for(const f of arena.effects){
      const age=max(0,now-f.start), life=max(.01,f.until-f.start), u=min(1,age/life);
      if(u>=1)continue;
      const out=1-smooth(.73,1,u), r=f.r;
      const a=age*3;
      switch(f.type){
        case 'slugger':{
          const th=f.yaw+(u-.5)*2.65;
          const p=[f.x+20*cos(th),f.y+6,f.z+20*sin(th)];
          draw('slugger',p,1.8,[0,-th,-.64]);
          for(let i=0;i<6;i++)draw('mist',[f.x+34*cos(th-i*.09),f.y+8,f.z+34*sin(th-i*.09)],2,[0,0,0],gold,.65*out,.7);
          break;
        }
        case 'flamethrower':case 'sniper':case 'iceCannon':{
          const dir=[f.dx,f.dy,f.dz],origin=xyz(f),end=V.add(origin,V.scale(dir,r));
          const near=V.add(origin,V.scale(dir,min(9,r*.24)));
          const start=view.muzzlePoint(f.owner,f.type,near,dir,max(0,r-9));
          const side=V.norm(V.cross(dir,Math.abs(dir[1])>.98?[0,0,1]:[0,1,0])),up=V.cross(side,dir);
          const point=(k,theta=0,rad=0)=>V.add(V.lerp(start,end,k),
            V.add(V.scale(side,cos(theta)*rad),V.scale(up,sin(theta)*rad)));
          if(f.type==='sniper'){
            const fade=1-smooth(.09,.89,u);
            segment(start,end,.44,milk,.76*fade);
            segment(point(.47*u),end,1.35,gold,.19*fade);
            if(f.hit)draw('aura',end,5+9*u,[0,0,0],gold,.73*fade,.85);
          }else if(f.type==='iceCannon'){
            const energy=out*(1-.33*u);
            segment(start,end,1.13,white,energy);
            segment(start,end,3.8,sky,.31*energy);
            const steps=min(low?12:35,max(3,Math.ceil(r/6)));
            let prev=start;
            for(let i=1;i<=steps;i++){
              const k=i/steps,angle=k*18-20*age;
              const q=point(k,angle,4.7*sin(k*PI));
              segment(prev,q,.56,cold,.82*energy);
              prev=q;
            }
            if(r>14)for(let i=0;i<(low?7:16);i++){
              const j=i*2.4,drift=2+(8+i%6)*smooth(0,.63,u);
              const tip=point(1-(i%5)*min(.06,3/r)*u,j,drift);
              tip[1]-=14*u*u;
              draw('crystal',tip,[2.2,5+i%6,2.2],[j,u*5,j],i%3?cold:white,out,.34);
            }
            draw('aura',end,12+16*u,[0,0,0],sky,.53*energy,1.08);
            view.illuminate(end,85*energy,[.13,.77,1.21]);
          }else{
            const strength=out*(view.aiming?.58:1);
            view.illuminate(point(.43),strength*(88+11*cos(age*31)),[1,.28,.044]);
            segment(start,end,15,white,.78*strength,.02,'jetFlame');
            for(let i=0;i<(low?5:11);i++){
              const phase=(age*2.34+i*.618)%1,theta=i*2.4+age*4.8;
              const q=point(.84*phase,theta,phase*(7+3*sin(i)));
              const tip=point(min(1,.84*phase+.3),theta+.46,phase*(13+5*sin(i)));
              q[1]+=phase*3;tip[1]+=phase*9;
              segment(q,tip,3+6*phase,white,strength*(1-.3*phase),.045,'jetFlame');
              if(!low){
                const ember=point(phase,theta,(4+phase*19));
                ember[1]+=14*phase*phase;
                draw('mist',ember,.54+i%3*.38,[0,0,0],gold,out,1.32);
              }
            }
          }
          break;
        }
        case 'hound':case 'trojan':{
          const step=f.walking?sin(24*age):0;
          draw(f.type,xyz(f,2+Math.abs(step)*2.5),1.42,[0,-Math.atan2(f.dz,f.dx),.16*step],white,out);
          if(!f.walking)zone(xyz(f,-4),34,pink,.54+.2*sin(now*7));
          draw('mist',xyz(f,14),1.7+.7*cos(age*22),[0,0,0],pink,1,1);
          break;
        }
        case 'litter':{
          zone(xyz(f,3),r,lime,.85);
          for(let i=0;i<14;i++){
            const x=f.x+.82*r*sin(i*2.39)*Math.sqrt(i/14),z=f.z+.82*r*cos(i*2.39)*Math.sqrt(i/14);
            const h=(now*.49+i*.73)%1;
            draw('mist',[x,f.y+26*h,z],[13,7+6*h,13],[i,now,0],i%3?lime:mint,.42*(1-h),.41);
          }
          break;
        }
        case 'tsunami':{
          const d=r*(2*u-1);
          for(let i=-21;i<=21;i++){
            const j=i*f.span/42,x=f.x+f.dx*d-f.dz*j,z=f.z+f.dz*d+f.dx*j;
            if(x< -100||x>s.level.width+100||z< -100||z>s.level.depth+100)continue;
            const h=94+10*cos(i*2+now*6);
            draw('mist',[x,f.y+22,z],[43,h-18,46],[0,0,0],sky,.49,.21);
            draw('mist',[x+14*f.dx,f.y+h,z+14*f.dz],[32,16,32],[0,i,0],cold,.74,.45);
            draw('mist',[x+29*f.dx,f.y+h-14,z+29*f.dz],13,[0,i,0],milk,.88,.48);
          }
          break;
        }
        case 'nova':{
          if(f.used)break;
          const p=xyz(f,4);
          draw('nova',p,1.85+1.6*u,[a*.5,a,0],white,1,.33);
          for(let j=0;j<4;j++){
            const t=(u*2+j*.25)%1,rad=r*(1-t);
            ring(xyz(f,1+12*t),rad,j%2?plum:gold,.68,1.5);
            for(let k=0;k<5;k++){
              const b=a*2+TAU*k/5+j*1.35;
              draw('mist',[f.x+cos(b)*rad,f.y+24*t,f.z+sin(b)*rad],3.7*(1-t),[0,b,0],j%2?rose:gold,.88,.78);
            }
          }
          break;
        }
        case 'royalClaw':{
          const q=CT.clamp((age-.45)/1.16,0,1),dist=(2*q-1)*r;
          const x=f.x+dist*f.dx,z=f.z+dist*f.dz,y=max(s.turn.waterLevel,s.terrain.topAt(x,z));
          draw('royalClaw',[x,y+18+max(0,.45-age)*220,z],4.6,[0,-Math.atan2(f.dz,f.dx),-.23],white,out,.23);
          for(let i=-1;i<=1;i++){
            const trail=dist-78*min(1,q*3);
            view.fx.line([f.x+trail*f.dx-i*24*f.dz,y+4,f.z+trail*f.dz+i*24*f.dx],[x-i*24*f.dz,y+6,z+i*24*f.dx],gold,2.1,.075);
          }
          break;
        }
        case 'meteorStorm':{
          if(f.used)break;
          const fall=1-CT.clamp((now-f.start)/1.30,0,1);
          zone(xyz(f,5),r,hot,.74);
          const p=[f.x+130*fall,f.y+645*fall,f.z-60*fall];
          draw('meteorStorm',p,3.2,[a,a*.73,-a]);
          for(let i=1;i<=5;i++)draw('mist',[p[0]+4*i,p[1]+20*i,p[2]-2*i],16-i*2.5,[a,i,a],i%2?hot:gold,.77,1);
          break;
        }
        case 'chainTuna':if(!f.used)draw('chainTuna',xyz(f,8),1.33,[age*7,-f.yaw,0],white,1,.6);break;
        case 'thunder':{
          if(age<.42)ring(xyz(f,4),24,cold,.6*(1-smooth(.22,.42,age)));
          if(age<.25)break;
          const src=xyz(f.from),dst=xyz(f),span=V.len(V.sub(dst,src));
          const pieces=min(low?10:21,max(5,Math.ceil(span*.092))), phase=Math.floor(age*16);
          const pulse=out*(.82+.18*cos((age-.42)*48));
          let prev=src;
          for(let i=1;i<=pieces;i++){
            const k=i/pieces,j=min(13,span*.077)*sin(k*PI),h=phase+23*i;
            const p=V.add(V.lerp(src,dst,k),[j*cos(h),.6*j*cos(7*h),j*sin(h*1.83)]);
            segment(prev,p,3.48,plum,.25*pulse);
            segment(prev,p,1.04,cold,pulse,1.5);
            if(!low && i%4===2 && k<.9){
              const q=V.add(p,[18*cos(h),-6,21*sin(h)]);
              const b=V.add(q,[13*sin(h),-16,15*cos(h)]);
              segment(p,q,.64,sky,.84*pulse,1.3);
              segment(q,b,.35,cold,.72*pulse,1.4);
            }
            prev=p;
          }
          view.illuminate(V.add(dst,[0,10,0]),112*pulse,[.35,.61,1.23]);
          // Unreal has no soft glow for this ball. Any denser and it hides the cat that was hit.
          draw('aura',dst,16+7*pulse,[0,0,0],cold,.2*out,1.21);
          for(let i=0;i<(low?4:9);i++){
            const u=(age*3.2+i*.39)%1,theta=i*2.4;
            const ray=[cos(theta)*32,(i%3+1)*8,sin(theta)*32];
            segment(V.add(dst,V.scale(ray,u)),V.add(dst,V.scale(ray,u+.22)),.65,cold,(1-u)*out,1.25);
          }
          break;
        }
        case 'magnet':{
          draw('magnet',xyz(f,11),1.6,[0,now*1.4,0]);
          zone(xyz(f,3),r,sky,.45);
          ring(xyz(f,4),r*(1-now%1),pink,.56);
          break;
        }
        case 'parachute':
          if(f.open)draw('parachute',xyz(f,26),3.3,[0,now*.4,.14*sin(now*3)]);
          else draw('parachute',xyz(f,22),.6,[0,toEye(view,xyz(f)),0]);
          break;
        case 'deflector':
          draw('mist',xyz(f),r,[0,0,0],cold,.105,.32);
          ring(xyz(f),r,cold,.6,1);
          draw('deflector',xyz(f,24),.83,[0,toEye(view,xyz(f)),0]);break;
        case 'parry':ring(xyz(f),r*u,white,out,3);break;
        case 'kamikaze':
          if(!f.used){
            draw('kamikaze',xyz(f),1.94,[0,-Math.atan2(f.dz,f.dx),Math.asin(f.dy)]);
            for(let i=1;i<=9;i++)draw('mist',[f.x-i*f.dx*7,f.y-i*f.dy*7,f.z-i*f.dz*7],12-i,[0,i,a],i%3?hot:milk,.72,1);
          }
          break;
        case 'pickleRain':
          zone(xyz(f,4),r,lime,.78*out);
          for(let i=0;i<18;i++){
            const angle=i*2.4, radius=r*Math.sqrt(i/19);
            const x=f.x+cos(angle)*radius,z=f.z+sin(angle)*radius;
            const elapsed=age-.32-.032*i, bounce=max(0,elapsed);
            const ground=i===0?f.y:max(s.terrain.topAt(x,z),s.turn.waterLevel);
            const y=ground+11+min(0,elapsed)**2*2350+max(0,bounce*(156-bounce*318));
            draw('pickleRain',[x,y,z],2.65,[.28*sin(angle),angle+a,bounce*5],white,out);
          }
          break;
        case 'bigPaw': {
          if(f.pending || now<f.start) {
            // Mark only the true radius. A flat inner ring misleads on slopes.
            zone(xyz(f,5),r,pink,.85,true);
            break;
          }
          const y=360*(1-smooth(.13,.65,age))+288*smooth(.8,1.15,age);
          const squish=sin(PI*smooth(.57,.84,age));
          const size=10.5+squish*2.2;
          zone(xyz(f,5),r,pink,out,true);
          // The underside carries the pink pads. The toes land first.
          draw('bigPaw',xyz(f,y+37-squish*14),[size,size,10-squish*3.1],[PI/2-.16+.2*squish,.31,0],white,out);
          draw('foreleg',xyz(f,y+48),1,[0,toEye(view,xyz(f)),0],white,out);
          if(age>.65) ring(xyz(f,8),r*(1+smooth(.65,1.15,age)),gold,out);
          break;
        }
        case 'wool':
          draw('wool',xyz(f),5.2,[f.dz*age*8,0,-f.dx*age*8],white,.75+.25*out);
          draw('streak',xyz(f),2.52,[0,-Math.atan2(f.dz,f.dx),0],rose,.76*out,.55);
          break;
        case 'hoover': {
          const inhale=age<.88, yaw=-Math.atan2(f.dz,f.dx);
          const p=[f.x+f.dx*21,f.y+6,f.z+f.dz*21];
          draw('hoover',p,1.45,[0,yaw,0],white,out);
          const swirl=inhale?r*(1-.5*age):80;
          draw('breeze',xyz(f,2),[swirl,swirl,swirl],[0,age*9,0],sky,.45*out,.69);
          for(let i=0;i<20;i++) {
            const q=(age*1.72+i*.618)%1,ang=i*2.4+age*6;
            const d=r*(1-q), burst=(age-.88)*504;
            const x=inhale?d*cos(ang):burst*f.dx+i*1.2;
            const z=inhale?d*sin(ang):burst*f.dz+i*.98;
            const y=inhale?sin(PI*q)*32:burst*(.15+.35*sin(i));
            draw('leaf',[p[0]+x,p[1]+y,p[2]+z],2.7,[ang,ang*.5,a],i%2?milk:mint,out,.35);
          }
          break;
        }
        case 'dot': {
          const pulse=sin(a*4);
          draw('mist',xyz(f,6),[15,10,15],[0,0,0],[1,.03,.07],.42*out,.75);
          draw('pin',xyz(f,31+3*pulse),1+.12*pulse,[0,0,0],[1,.018,.018],out,.58);
          ring(xyz(f,4),21+3*pulse,pink,out,1.8);
          zone(xyz(f,2),r,pink,.41*out);
          break;
        }
        case 'mintMist':
          zone(xyz(f,2),r,mint,out*.67);
          for(let i=0;i<18;i++){
            const ang=i*2.4+u*1.7,rad=.81*r*Math.sqrt(i/18)*smooth(-.31,.45,u);
            const x=f.x+cos(ang)*rad,z=f.z+sin(ang)*rad;
            const y=f.y+17+sin(a+i)*12+u*25;
            // The mist itself is made of soft dots, see minty() in Scene.cjs.
            draw('leaf',[x,y+21,z],5.3,[ang,age*4+i,a],i%2?lime:mint,out,.22);
          }
          break;
        default: {
          // ClawPyro already draws the expanding front of a broken prop.
          // Its old horizontal dashed circle floats above the new crater.
          if(f.type==='spill')break;
          const tint=f.type==='life'?rose:mint;
          ring(xyz(f,2),max(2,r*(1-(1-u)**3)),tint,out,1.5);
          break;
        }
      }
    }
    // The browser paints the first four areas in its terrain shader. Unreal has no such paint, so
    // every circle follows the local elevations with instanced dashes, on land as well as on water.
    const paint=view.env.zones ||= {count:0,areas:new Float32Array(16),colors:new Float32Array(16)};
    paint.count=min(4,zones.length);
    const decks=s.level&&CT.Levels?.ferries?.(s.level,s.time);
    zones.forEach(([p,r,color,strength,tall=Infinity],i)=>{
      if(i<4){
        paint.areas.set([...p,r],i*4);
        paint.colors.set([...color,strength],i*4);
      }
      const band=min(tall,max(66,r)),open=[];
      let low=Infinity,high=-Infinity;
      for(let j=0;j<28;j++){
        const a=j*TAU/28-now*.18,x=p[0]+r*cos(a),z=p[2]+r*sin(a);
        const deck=decks?.find(d=>Math.abs(x-d.x)<=d.hx&&Math.abs(z-d.z)<=d.hz&&d.y>s.turn.waterLevel);
        const surface=deck?.y??footing(x,p[1],z,band);
        if(Math.abs(surface-p[1])>=tall)continue;
        const h=max(surface,s.turn.waterLevel)+max(2.4,r*.026);
        low=min(low,h);high=max(high,h);
        open.push([a,h]);
      }
      const wide=r>100;
      if(open.length===28&&high-low<1)draw(wide?'rim':'stroke',[p[0],high,p[2]],r,[0,now*.18,0],color,strength,.56);
      // A dash grows with its circle. Keep wide ones flat, and clear the view right before the lens.
      else for(const [a,h] of open){
        const near=V.len(V.sub([p[0]+r*cos(a),h,p[2]+r*sin(a)],eye));
        if(near>24)draw(wide?'sliver':'dash',[p[0],h,p[2]],[r,min(r,60),r],[0,-a,0],color,strength*smooth(24,96,near),.56);
      }
    });
    while(pool.length>count)view.root.remove(pool.pop());
  }

  // Let retreat movement or an explicit camera mode take over immediately.
  // Expire the focus if the actor hits a wall or the turn changes.
  const ranges={nova:292,royalClaw:338,hound:165,trojan:175,kamikaze:207,thunder:236,meteorStorm:348,pickleRain:322,bigPaw:284,mintMist:302,dot:320,wool:154,hoover:230,tsunami:640};
  function track(view,state,ui,dt){
    const d=view.director;
    // A pending marker is a preview. Once the first meteor has hit, the
    // director owns the whole spiral, including any farewell close-up.
    if(d.impact?.until>view.clock && (d.impact.spread || d.impact.portrait || d.impact.pinUntil>view.clock))return;
    const f=state.arena.effects.find(f=>Object.hasOwn(ranges,f.type) && !f.used && state.time>=f.start && !(f.type==='trojan'&&!f.walking));
    if(!f || ui.followRetreat || ui.targetMode || ui.aimMode || d.free)return;
    const c=state.cats.find(c=>c.id===state.turn.catId);
    if(!c || f.team!==c.team || state.turn.phase==='over')return;
    if(f.type==='bigPaw' && (f.used || f.pending || state.time<f.start))return;
    const yaw=['wool','hound','trojan','kamikaze'].includes(f.type)?Math.atan2(f.dz,f.dx):Math.atan2(f.z-c.z,f.x-c.x);
    if(f.type==='royalClaw'){
      // Keep the entire swipe in view, even when it travels towards the camera.
      d.impact={p:xyz(f,24),r:394,yaw:Math.atan2(f.dz,f.dx)+1.32,elevation:.84,until:view.clock+dt+.12};
    }else if(f.type==='tsunami'){
      // Ride along behind the crest, above the islands it runs around. It starts and ends far beyond the rim.
      const reach=max(0,f.r-190), way=CT.clamp(f.r*(2*(state.time-f.start)/3.8-1),-reach,reach);
      const x=f.x+f.dx*way, z=f.z+f.dz*way;
      // Rise before a cliff and sink slowly behind it. At the bare height of the ground the lens would leap at
      // every edge, and a hill behind the crest would get in between.
      const step=12, n=Math.ceil(reach/step);
      const id=[f.start,f.dx,f.r].join();
      if(d.ride?.id!==id) {
        const h=Array.from({length:2*n+1},(_,i)=>max(f.y+45,CT.Levels.surfaceAt(state,f.x+f.dx*(i-n)*step,f.z+f.dz*(i-n)*step)+24));
        for(let i=1;i<=2*n;i++)h[i]=max(h[i],h[i-1]-.5*step);
        for(let i=2*n;i>0;i--)h[i-1]=max(h[i-1],h[i]-.5*step);
        d.ride={id,h};
      }
      const at=way/step+n, low=Math.min(2*n,Math.floor(at)), y=CT.lerp(d.ride.h[low],d.ride.h[Math.min(2*n,low+1)],at-low);
      d.impact={p:[x,y,z],r:ranges[f.type],yaw:Math.atan2(f.dz,f.dx)+PI-.54,elevation:.72,until:view.clock+dt+.12};
    }else{
      // The lens looks at a point above the ground. The cats that are hit have to be in sight as well.
      const sees=[{p:xyz(f,6),r:0}];
      for(const k of state.cats)if(k.alive && V.len(V.sub(xyz(k),xyz(f)))<45)sees.push({p:xyz(k,5),r:9});
      d.impact={p:xyz(f,f.type==='bigPaw'?54:16),r:ranges[f.type],yaw:yaw+PI-.54,until:view.clock+dt+.12,sees};
    }
  }
  const update=CT.View.prototype.update;
  CT.View.prototype.update=function(dt,state,events=[],ui={}) {
    if(this.disposed)return;
    if(state.arena)track(this,state,ui,dt);
    update.call(this,dt,state,events,ui);
    if(this.ready){
      CT.worldLife?.(this,dt,events);
      CT.aftermath?.(this,dt,events);
      CT.signatures?.(this,dt,events);
    }
    if(state.arena)frame(this,state.arena,state.time);
  };
})(typeof window!=='undefined'?window:globalThis);

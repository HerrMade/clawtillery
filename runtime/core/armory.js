/* Clawtillery armory - step 5 weapon art.
 * Small animated attachments for the held weapon: pump sleeve and shell,
 * bolts, box magazine, scope cap, rear pressure valves, homing fins,
 * fire and ice valves, wind-up toys and moving pieces for the support gear.
 *
 * Presentation only. Nothing here writes to rig.item, the hand, the cloned
 * weapon root, muzzle tables, the yarn hook or any simulation state. Parts
 * are new child nodes of the weapon (or of its inner 'toy' / 'payload'
 * child), placed in that node's real model space. Every motion is bounded,
 * uses no RNG and no dt integration, and is driven by the arena clock, the
 * rig's event stamps and the turn's charge, plus a few small per-equip
 * latches (shot count, first/last stamp, latched charge, lock time).
 *
 * Integration:
 *   CT.dressWeapon(rig,id)          end of CatRig.equip(id) when rig.item exists
 *   CT.moveWeapon(rig,c,turn,dt)    in CatRig.pose, just after the item scale
 */
'use strict';
(function ({CT, CT3D}) {
  if (!CT || !CT3D) return;
  const {Node, MeshBuilder: Builder} = CT3D;
  const {sin, cos, PI, exp, max} = Math, TAU = 2*PI;
  const clamp = (x,a,b) => x<a ? a : x>b ? b : x;
  const smooth = (a,b,x) => { const u=clamp((x-a)/(b-a),0,1); return u*u*(3-2*u); };
  const lerp = (a,b,u) => a+(b-a)*u;
  // Rise over a..b, fall over c..d, zero outside.
  const pulse = (x,a,b,c,d) => smooth(a,b,x)*(1-smooth(c,d,x));
  // Damped wobble that starts at x=0. Zero before it starts and once settled.
  const wob = (x,f,k) => x>=0 && x<3 ? sin(x*f)*exp(-x*k) : 0;
  const mix = (o,a,b,u) => { o[0]=a[0]+(b[0]-a[0])*u; o[1]=a[1]+(b[1]-a[1])*u; o[2]=a[2]+(b[2]-a[2])*u; };
  const IDLE = 999;
  // Negative ages (clock rewind, stale stamps) read as idle.
  const since = (t,s) => { if (typeof s!=='number') return IDLE; const a=t-s; return a<0 ? IDLE : a; };

  const ink=[.153,.118,.212], brass=[1,.714,.184], brassLight=[1,.84,.42], navy=[.188,.259,.392],
    cream=[1,.945,.808], steel=[.51,.596,.706], wood=[.47,.23,.12], hull=[.78,.1,.13],
    hullDark=[.5,.06,.09], red=[1,.16,.22], berry=[.925,.22,.365], snow=[.97,.99,1],
    ice=[.62,.9,1], blue=[.35,.62,1], ember=[1,.42,.08], yellow=[1,.86,.3],
    valveRed=[.86,.12,.1], rose=[.99,.5,.58], white=[1,1,1], gold=[1,.72,.16], coral=[1,.19,.26];

  // One mesh per (view, weapon, part, tier). Registered in view.meshes at
  // build time so View.dispose() frees it even when no cat holds the item.
  const caches = new WeakMap();
  function meshFor(view,key,draw) {
    let map=caches.get(view);
    if (!map) { map=new Map(); caches.set(view,map); }
    let m=map.get(key);
    if (!m) {
      const b=new Builder(); draw(b);
      m=b.build(); map.set(key,m);
      if (view.meshes && view.meshes.add) view.meshes.add(m);
    }
    return m;
  }
  // `at` is in weapon model space (grip origin, +X towards the muzzle).
  function part(A,name,draw,at,o) {
    o=o||{};
    const n=new Node('armory '+name,meshFor(A.view,A.key+'/'+name+'/'+A.tier,b=>draw(b,A.hi)));
    n.pos=[at[0]-A.offset[0],at[1]-A.offset[1],at[2]-A.offset[2]];
    n.userData.rest=n.pos.slice();
    n.castShadow=false;
    n.emissive=o.glow!==undefined ? o.glow : A.glow;
    if (o.unlit) n.unlit=true;
    if (o.tint) n.tint=o.tint.slice();
    if (o.hidden) n.visible=false;
    A.host.add(n); A.parts.push(n);
    return n;
  }
  const place = (n,dx,dy,dz) => {
    const r=n.userData.rest; n.pos[0]=r[0]+dx; n.pos[1]=r[1]+dy; n.pos[2]=r[2]+dz;
  };

  // Families. `art` ones match art.js item() in grip space; `toy` ones match
  // toyart.js launcher() under the 'toy' child at [5,3,0]. Coordinates below
  // are always weapon model space. Budget: <=4 mesh nodes high, <=2 low.
  const F = {};

  // Double-barrel pump: a walnut sleeve rides over the baked teal fore-end
  // and racks into the receiver; the spent hull flips out of the top port.
  // Rack on draw, kick then full cycle after every shot.
  F.clawShotgun = {art:true,
    dress(A) {
      // Inlaid brass rails, a raised breech and a bead sight above the rib.
      // Keep these entirely on the receiver while the walnut pump slides.
      if(A.hi)part(A,'receiver',b=>{
        const blued=[.092,.133,.178], bronze=[.74,.44,.19], walnut=[.38,.14,.064];
        const stamp=(x,y,z,w,h,d,c,angle=0)=>b.box(w,h,d,c,{pos:[x,y,z],rot:[0,0,angle]});
        const round=(x,y,z,r,h,c)=>b.cylinder(r,r,h,c,{pos:[x,y,z],rot:[0,0,-PI/2],seg:16});
        stamp(3.38,6.06,0,12.85,.40,6.44,blued);
        stamp(2,6.33,0,10.52,.23,4.36,walnut);
        stamp(11.9,5.08,0,9.28,.39,.62,blued);
        stamp(16.45,5.53,0,.65,.92,.6,bronze);
        b.sphere(.29,red,{pos:[16.58,6,0],seg:7,ring:4});
        for(const z of [-1,1]){
          stamp(3.33,3.06,3.175*z,12.87,5.28,.115,walnut);
          stamp(3.32,3.06,3.241*z,11.67,4.32,.042,blued);
          for(const y of [.68,5.46])stamp(3.3,y,3.28*z,12.31,.21,.18,bronze);
          stamp(3.3,6.22,2.77*z,12.96,.21,.27,brass);
          stamp(-.7,6.81,1.66*z,.72,1.2,.53,blued);
          for(const x of [-1.53,8.35])for(const y of [1.71,4.41]){
            b.cylinder(.3,.27,.25,brassLight,{pos:[x,y,3.25*z],rot:[z*PI/2,0,0],seg:7});
            stamp(x,y,3.52*z,.39,.067,.039,ink,.68);
          }
          for(const x of [10.2,14.4,15.2])round(x,3,1.84*z,2.035,.33,bronze);
          round(18.86,3,1.84*z,2.16,.41,blued);
          round(19.25,3,1.84*z,1.84,.22,bronze);
          round(19.45,3,1.84*z,1.6,.1,[.045,.04,.055]);
        }
        for(let i=0;i<5;i++)stamp(2.16+i*.95,6.48,0,.47,.21,3.42,blued);
        // Hand-engraved cartouche: cream enamel oval tooled with twin ink
        // scrolls, a stamped serial row, rubbed-bright edges and chipped bluing.
        const worn=[.96,.9,.76], chip=[.66,.7,.74];
        for(const z of [-1,1]){
          b.sphere(1,cream,{pos:[4.3,3.06,3.27*z],scale:[2.1,1.12,.05],seg:14,ring:5});
          for(const k of [-1,1]){
            const path=[];
            for(let i=0;i<7;i++)path.push([2.7+i*.53,3.06+k*(.22+.32*sin(i*1.15)),3.33*z]);
            b.tube(path,.055,ink,{seg:3});
          }
          b.sphere(.2,brass,{pos:[4.3,3.06,3.33*z],scale:[1,1,.4],seg:6,ring:4});
          for(let i=0;i<6;i++)stamp(-1.9+i*.3,1.25,3.3*z,.13,.34,.03,ink);
          stamp(3.3,5.99,3.14*z,12.7,.07,.08,worn);
          stamp(3.3,.1,3.14*z,12.7,.07,.08,worn);
          stamp(-2.5,5.05,3.27*z,.55,.24,.03,chip,.4);
          stamp(8.9,1.05,3.27*z,.42,.2,.03,chip,-.7);
          stamp(7.6,5.3,3.27*z,.26,.16,.03,chip,1.1);
        }
      },[0,0,0]);
      A.pump=part(A,'pump',(b,hi)=>{
        b.box(6.6,2.25,7.32,wood);
        for (let i=0;i<5;i++) b.box(.34,2.33,7.4,ink,{pos:[-2.2+i*1.1,0,0]});
        b.box(6.7,.3,7.0,brass,{pos:[0,-1.05,0]});
        if (hi) {
          // Brass ferrules, a cord-wrapped grip band and a polished top edge.
          for (const x of [-3.2,3.2]) b.box(.28,2.4,7.5,brassLight,{pos:[x,.02,0]});
          for (let i=0;i<4;i++) b.box(.2,2.42,7.47,i%2?cream:berry,{pos:[-.55+i*.36,.02,0]});
          for (const z of [-1,1]) b.box(6.3,.08,.1,[.7,.42,.24],{pos:[0,1.12,3.62*z]});
        }
      },[11,.62,0]);
      if (A.hi) A.shell=part(A,'shell',b=>{
        b.cylinder(.9,.9,2.1,hull,{pos:[0,-.9,0],seg:10});
        b.cylinder(.9,.58,.32,hullDark,{pos:[0,1.2,0],seg:10});
        b.cylinder(1,1,.6,brass,{pos:[0,-1.45,0],seg:10});
      },[6,5.3,2.5],{hidden:true});
    },
    move(A,s) {
      const rack=pulse(s.e,.16,.25,.29,.38), cycle=pulse(s.f,.09,.17,.21,.3);
      const kick=pulse(s.f,0,.018,.03,.09);
      place(A.pump,-2.5*max(rack,cycle)+.32*kick,-.06*kick,0);
      A.pump.rot[0]=.04*wob(s.f,38,12);
      const sh=A.shell;
      if (sh) {
        const u=s.f-.15;
        sh.visible=u>=0 && u<.2;
        if (sh.visible) {
          place(sh,-20*u,46*u-260*u*u,32*u);
          sh.rot[0]=9*u; sh.rot[2]=PI/2+20*u;
        }
      }
    }};

  // Alley SMG: a chunky box magazine sleeve covers the baked mag (its top
  // hides inside the receiver, so it can drop 1.4 without revealing it).
  // Seats with a slap on draw, shivers per round, unlatches when dry.
  // Ambidextrous charging knobs snap back on every 0.125 s round.
  const MAG=.18, magDown=[sin(MAG),-cos(MAG)];
  F.alleySMG = {art:true,
    dress(A) {
      A.mag=part(A,'mag',(b,hi)=>{
        b.box(4.8,6.2,4.5,navy,{pos:[.05,-1.5,0]});
        b.box(5,1.35,4.7,brass,{pos:[.08,-5.075,0]});
        b.box(5.04,.22,4.74,ink,{pos:[.08,-4.4,0]});
        b.box(.9,3.3,4.56,ink,{pos:[.45,-2.3,0]});
        for (let i=0;i<3;i++) b.box(.56,.44,4.62,brassLight,{pos:[.45,-1.2-.75*i,0]});
        if (hi) {
          // Stamped cream data plate with punched rivets, a berry cloth pull
          // tab, rubbed-bright baseplate edges and chipped navy enamel.
          const chip=[.62,.68,.76], pale=[.42,.52,.7];
          for (const z of [-1,1]) {
            b.box(1.9,1.5,.06,cream,{pos:[-1.2,-2.65,2.27*z]});
            for (let i=0;i<3;i++) b.box(1.4-.3*i,.1,.04,ink,{pos:[-1.25-.15*i,-2.2-.35*i,2.31*z]});
            for (const x of [-2,-.4]) b.sphere(.12,brassLight,{pos:[x,-3.25,2.3*z],scale:[1,1,.5],seg:5,ring:3});
            b.box(.6,.3,.03,chip,{pos:[1.9,-3.8,2.26*z],rot:[0,0,.5]});
            b.box(.34,.2,.03,chip,{pos:[-2.05,-1.65,2.26*z],rot:[0,0,-.8]});
            b.box(4.7,.06,.06,pale,{pos:[.05,-4.62+.0,2.27*z]});
            b.box(5,.07,.07,brassLight,{pos:[.08,-5.73,2.36*z]});
          }
          b.box(.08,1.3,4.72,brassLight,{pos:[2.6,-5.075,0]});
          b.box(.08,1.3,4.72,brassLight,{pos:[-2.44,-5.075,0]});
          b.box(1.1,.7,.36,berry,{pos:[.1,-6.05,0]});
          b.box(.9,.16,.4,ink,{pos:[.1,-5.78,0]});
        }
      },[5.83,1.75,0]);
      A.mag.rot[2]=MAG;
      A.bolt=part(A,'bolt',(b,hi)=>{
        for (const s of [-1,1]) {
          b.box(2.4,.7,.14,ink,{pos:[-.35,0,s*2.72]});
          b.cylinder(.26,.26,.7,steel,{pos:[.55,0,s*2.74],rot:[s*PI/2,0,0],seg:hi?8:6});
          b.sphere(.5,brass,{pos:[.55,0,s*3.5],seg:hi?10:6,ring:hi?6:4});
          if (hi) {
            // Knurled collar and a bright crown on each charging knob.
            b.torus(.36,.09,ink,{pos:[.55,0,s*3.08],rot:[PI/2,0,0],seg:10,ring:3});
            b.sphere(.17,brassLight,{pos:[.55,.12,s*3.93],seg:5,ring:3});
            b.box(2.2,.08,.05,steel,{pos:[-.35,.36,s*2.8]});
          }
        }
      },[9.6,5.85,0]);
      if (A.hi) A.casing=part(A,'casing',b=>{
        b.cylinder(.38,.38,1,brassLight,{pos:[0,-.5,0],seg:8});
        b.cylinder(.42,.42,.16,brass,{pos:[0,-.56,0],seg:8});
      },[7.6,5.4,2.4],{hidden:true});
    },
    move(A,s) {
      const full=(CT.WEAPONS && CT.WEAPONS.alleySMG && CT.WEAPONS.alleySMG.shots)||10;
      // Two rounds can share one view update, so also judge by burst span.
      const dry=s.count>=full || (s.count>1 && s.span>=(full-1)*.125-.01);
      let drop=1.3*(1-smooth(.04,.16,s.e))+.12*pulse(s.f,0,.015,.02,.07);
      if (dry) drop=max(drop,1.3*smooth(.06,.16,s.f));
      drop=clamp(drop,0,1.4);
      place(A.mag,magDown[0]*drop,magDown[1]*drop,0);
      A.mag.rot[2]=MAG+clamp(.03*wob(s.e-.16,45,16)+.02*wob(s.f,70,22),-.03,.03);
      const back=max(pulse(s.e,.2,.26,.3,.38),pulse(s.f,0,.022,.04,.1),dry && s.f>.02 ? 1 : 0);
      place(A.bolt,-2.1*back,0,0);
      const cs=A.casing;
      if (cs) {
        const u=s.f-.012;
        cs.visible=u>=0 && u<.1;
        if (cs.visible) {
          place(cs,-9*u,60*u-480*u*u,40*u);
          cs.rot[0]=30*u; cs.rot[2]=PI/2+25*u;
        }
      }
    }};

  // Sniper: turned bolt handle (lift, pull, eject, push, lock) on draw and
  // after each shot; a hinged lens cap flips forward off the objective and
  // bounces with recoil. The baked scope is left alone.
  F.sniper = {toy:true,
    dress(A) {
      A.bolt=part(A,'bolt',(b,hi)=>{
        b.cylinder(.46,.46,.5,brass,{pos:[0,0,1.45],rot:[PI/2,0,0],seg:hi?8:5});
        b.tube([[0,0,1.7],[0,-.25,2.5],[-.15,-.75,3.05]],.24,steel,{seg:6});
        b.sphere(.6,ink,{pos:[-.15,-.85,3.3],seg:hi?10:6,ring:hi?6:4});
        if (hi) {
          // Brass collar where the handle meets the bolt body, a polished
          // crown on the knob and a turned steel root ring.
          b.cylinder(.32,.32,.22,brassLight,{pos:[0,-.12,2.2],rot:[PI/2,0,0],seg:8});
          b.sphere(.22,brassLight,{pos:[-.3,-.62,3.78],seg:5,ring:3});
          b.cylinder(.52,.52,.1,steel,{pos:[0,0,1.72],rot:[PI/2,0,0],seg:8});
        }
      },[.5,4.4,0]);
      A.cap=part(A,'cap',(b,hi)=>{
        const seg=hi?16:10;
        b.cylinder(.3,.3,1.6,ink,{pos:[0,0,-.8],rot:[PI/2,0,0],seg:8});
        b.box(.34,.5,.9,ink,{pos:[.2,-.25,0]});
        b.cylinder(2.35,2.35,.42,wood,{pos:[0,-2.3,0],rot:[0,0,-PI/2],seg});
        b.torus(2.35,.12,brass,{pos:[.21,-2.3,0],rot:[0,0,PI/2],seg,ring:4});
        b.sphere(1,rose,{pos:[.43,-2.3,0],scale:[.08,.72,.72],seg:10,ring:4});
        if (hi) {
          // Engraved ring and a crossed-paw stamp on the cap face, glass glint.
          b.torus(1.55,.06,ink,{pos:[.24,-2.3,0],rot:[0,0,PI/2],seg:16,ring:3});
          for (const a of [.6,-.6]) b.box(.06,3.5,.14,brassLight,{pos:[.24,-2.3,0],rot:[a,0,0]});
          b.sphere(.22,white,{pos:[.48,-1.95,.3],scale:[.3,1,.6],seg:5,ring:3});
        }
      },[10.75,9.25,0]);
      if (A.hi) A.casing=part(A,'casing',b=>{
        b.cylinder(.42,.42,1.9,brassLight,{pos:[0,-1.2,0],seg:8});
        b.cylinder(.42,.24,.45,brassLight,{pos:[0,.7,0],seg:8});
        b.cylinder(.46,.46,.14,brass,{pos:[0,-1.26,0],seg:8});
      },[2.6,5,1.5],{hidden:true});
    },
    move(A,s) {
      const a=s.f-.07, q=s.e-.22;
      const lift=max(pulse(a,0,.05,.2,.25),pulse(q,0,.06,.24,.3));
      const pull=max(pulse(a,.05,.11,.13,.2),pulse(q,.06,.13,.16,.24));
      A.bolt.rot[0]=-1.05*lift;
      place(A.bolt,-2.3*pull,0,0);
      const open=smooth(.1,.26,s.e);
      A.cap.rot[2]=clamp(1.6*open+.16*wob(s.e-.26,22,9)+.22*open*wob(s.f,26,8),0,1.85);
      const cs=A.casing;
      if (cs) {
        const u=s.f-.17;
        cs.visible=u>=0 && u<.17;
        if (cs.visible) {
          place(cs,-6*u,40*u-300*u*u,34*u);
          cs.rot[0]=18*u; cs.rot[2]=PI/2+14*u;
        }
      }
    }};

  // Yarn rocket: twin rear pressure valves (brass and berry) spin up on
  // draw, crank harder with charge, pop on launch. A twin-faced pressure
  // dial reads idle, climbs to the red with charge, drops on launch.
  F.yarnRocket = {art:true,
    dress(A) {
      const valve=col=>(b,hi)=>{
        b.cylinder(.3,.3,1.25,ink,{seg:8});
        b.cylinder(.42,.42,.32,brass,{pos:[0,1.12,0],seg:8});
        b.torus(.92,.17,col,{pos:[0,1.32,0],seg:hi?14:9,ring:hi?5:4});
        for (let i=0;i<2;i++) b.box(1.84,.15,.2,col,{pos:[0,1.32,0],rot:[0,i*PI/2,0]});
        b.sphere(.2,ink,{pos:[.92,1.5,0],seg:6,ring:4});
        if (hi) {
          // Knurled grip bumps round the handwheel rim and a polished hub cap.
          for (let i=0;i<8;i++) {
            const a=(i+.5)*TAU/8;
            b.sphere(.13,i%2?brassLight:ink,{pos:[1.05*cos(a),1.32,1.05*sin(a)],seg:4,ring:3});
          }
          b.cylinder(.3,.22,.14,brassLight,{pos:[0,1.5,0],seg:8});
        }
      };
      A.valveA=part(A,'valveA',valve(brass),[-2.2,6.15,1.5]);
      A.valveB=part(A,'valveB',valve(berry),[-2.2,6.15,-1.5]);
      if (A.hi) {
        A.dial=part(A,'dial',b=>{
          const zone=.37;
          for (const s of [-1,1]) {
            b.cylinder(1.25,1.25,.32,cream,{pos:[0,0,s*3.35],rot:[s*PI/2,0,0],seg:14});
            b.torus(1.25,.13,ink,{pos:[0,0,s*3.67],rot:[PI/2,0,0],seg:14,ring:4});
            b.box(.5,.18,.06,red,{pos:[.85*cos(zone),.85*sin(zone),s*3.69],rot:[0,0,zone+PI/2]});
            for (const phi of [1.2,0,-1.2])
              b.box(.08,.3,.06,ink,{pos:[-.95*sin(phi),.95*cos(phi),s*3.69],rot:[0,0,phi]});
            // Glass glint and a riveted bezel lug.
            b.sphere(.3,white,{pos:[-.45,.5,s*3.62],scale:[1,.55,.25],seg:6,ring:3});
            b.box(.7,.5,.28,brass,{pos:[0,-1.35,s*3.38]});
          }
          // The dial node never moves, so the tube's static dressing rides in
          // it (weapon x = local x - 1.2, tube axis at local y 0, r 3.45).
          const tube=(x,r,w,c,seg)=>b.torus(r,w,c,{pos:[x,0,0],rot:[0,0,PI/2],seg,ring:4});
          // Riveted brass breech band.
          tube(-1.65,3.5,.2,brass,22);
          for (let i=0;i<8;i++) {
            const a=(i+.5)*TAU/8;
            b.sphere(.15,brassLight,{pos:[-1.65,3.66*cos(a),3.66*sin(a)],seg:5,ring:3});
          }
          // Textile binding: wound berry/cream yarn wraps ahead of the ball,
          // tied off with a cross-lash.
          for (let i=0;i<3;i++) tube(11.4+i*.38,3.52,.19,i%2?cream:berry,20);
          for (const z of [-1,1])
            b.tube([[11.15,-1.2,3.48*z],[11.78,0,3.68*z],[12.4,1.2,3.48*z]],.13,berry,{seg:4});
          // Stamped cream maker's plate on each flank, ink-punched lettering.
          for (const z of [-1,1]) {
            b.box(1.25,1.1,.08,cream,{pos:[13.3,-1.95,3.0*z],rot:[z*.58,0,0]});
            for (let i=0;i<3;i++) b.box(.14,.4,.05,ink,{pos:[12.94+i*.36,-1.98,3.06*z],rot:[z*.58,0,0]});
          }
          // Rubbed-bright lip on the muzzle crown and the mouth flare.
          tube(19.3,4.5,.12,brassLight,24);
          // Recessed rifling and shadow inside the bell, all in the static dial mesh.
          b.cylinder(3.21,3.21,.08,[.053,.043,.082],{pos:[19.50,0,0],rot:[0,0,PI/2],seg:24});
          tube(19.55,3.11,.095,navy,24);
          tube(19.57,2.52,.055,[.14,.109,.19],20);
          for(let i=0;i<8;i++){
            const t=TAU*(i+.33)/8;
            b.box(.072,.35,.12,ink,{pos:[19.58,2.79*cos(t),2.79*sin(t)],rot:[t+.56,0,0]});
          }
          tube(14.25,3.52,.1,brassLight,20);
        },[-1.2,3,0]);
        A.needle=part(A,'needle',b=>{
          for (const s of [-1,1]) {
            b.box(.14,1,.07,red,{pos:[0,.42,s*3.72]});
            b.cylinder(.16,.16,.12,brass,{pos:[0,0,s*3.67],rot:[s*PI/2,0,0],seg:6});
          }
        },[-1.2,3,0]);
      }
    },
    move(A,s) {
      const draw=1-smooth(0,.45,s.e);
      const pop=.35*pulse(s.f,0,.02,.03,.16), shiver=.06*s.charge*sin(s.t*53);
      const turn=.8*s.t+7*s.spin+1.4*wob(s.f,16,6)+2.5*draw;
      A.valveA.rot[1]=turn; A.valveB.rot[1]=-1.15*turn;
      place(A.valveA,0,pop+shiver,0); place(A.valveB,0,pop-shiver,0);
      if (A.needle) {
        let p=lerp(.22+.04*sin(s.t*2.3),1,s.charge)*smooth(.05,.6,s.f)*smooth(.05,.4,s.e);
        p+=.035*s.charge*sin(s.t*61);
        A.needle.rot[2]=1.2-2.4*clamp(p,0,1);
      }
    }};

  // Laser-dot missile: cruciform homing canards deploy out of the tube on
  // draw, hunt while aiming, settle once a target is marked, strain under
  // charge and flick on launch. A lock reticle ring circles the nose.
  const FIN=[[-1.9,0],[1.5,0],[.8,1.9],[-.9,1.9]];
  F.laserMissile = {art:true,
    dress(A) {
      // Fin dressing in fin-local (x, span, face) coordinates, mapped by `to`:
      // bright leading edge, enamel chevron on both faces, root rivets and
      // chipped paint showing bare steel near the tip.
      const finTrim=(b,to)=>{
        const chip=[.72,.78,.86];
        b.tube([to(1.5,.05,0),to(1.15,.95,0),to(.8,1.88,0)],.1,brassLight,{seg:4});
        for (const f of [-1,1]) {
          const z=f*.24;
          b.tube([to(-1.3,.55,z),to(-.35,1.05,z),to(.55,.55,z)],.075,snow,{seg:3});
          b.tube([to(-1.05,.25,z),to(-.35,.6,z),to(.3,.25,z)],.06,ink,{seg:3});
          for (const x of [-1.3,-.2,.9]) b.sphere(.09,brassLight,{pos:to(x,.16,f*.22),seg:4,ring:3});
          b.sphere(.12,chip,{pos:to(-.5,1.72,f*.2),scale:[1.6,.7,.35],seg:5,ring:3});
        }
      };
      A.vfin=part(A,'vfin',(b,hi)=>{
        for (const s of [-1,1]) {
          b.extrude(FIN,.42,berry,{pos:[0,s*3.25,0],rot:[s>0?0:PI,0,0],sideCol:snow});
          b.box(1.75,.28,.5,ink,{pos:[-.05,s*5.12,0]});
          if (hi) finTrim(b,(x,y,z)=>[x,s*(3.25+y),s*z]);
        }
      },[11.6,3,0]);
      A.hfin=part(A,'hfin',(b,hi)=>{
        for (const s of [-1,1]) {
          b.extrude(FIN,.42,berry,{pos:[0,0,s*3.25],rot:[s*PI/2,0,0],sideCol:snow});
          b.box(1.75,.5,.28,ink,{pos:[-.05,0,s*5.12]});
          if (hi) finTrim(b,(x,y,z)=>[x,-s*z,s*(3.25+y)]);
        }
      },[11.6,3,0]);
      if (A.hi) A.reticle=part(A,'reticle',b=>{
        b.torus(4,.17,red,{rot:[0,0,PI/2],seg:28,ring:4});
        for (let i=0;i<4;i++) {
          const a=PI/4+i*PI/2;
          b.box(.22,.95,.22,red,{pos:[0,3.45*cos(a),3.45*sin(a)],rot:[a,0,0]});
        }
      },[16.2,3,0],{unlit:true,glow:.7});
    },
    move(A,s) {
      const deploy=smooth(.06,.3,s.e), hunt=1-.75*s.lock;
      const flick=.3*wob(s.f,28,8), strain=.05*s.charge*sin(s.t*41);
      A.vfin.rot[1]=clamp(hunt*(.2*sin(s.t*2.7+.4)+.08*sin(s.t*6.1))+strain+flick,-.42,.42);
      A.hfin.rot[2]=clamp(hunt*(.18*sin(s.t*2.1+1.9)+.07*sin(s.t*5.3))-strain-flick,-.42,.42);
      const fold=lerp(.3,1,deploy);
      A.vfin.scale[1]=fold; A.hfin.scale[2]=fold;
      const r=A.reticle;
      if (r) {
        const burst=s.f<.22;
        r.visible=deploy>.3 && (s.count===0 || burst);
        if (r.visible) {
          let k=lerp(lerp(1.12,.92,s.lock),.92,s.charge)*(1+.03*sin(s.t*5));
          if (burst) k*=1+2.2*s.f;
          r.scale[0]=r.scale[1]=r.scale[2]=k;
          r.rot[0]=1.3*s.t+s.lock*PI/4;
          r.emissive=.5+.4*max(s.lock,s.charge);
        }
      }
    }};

  // Flamethrower: a red five-spoke gas valve on the tank line, quarter
  // cranked on draw and spun hard while the jet runs; a pilot line under the
  // nozzle carries a flickering pilot light that lights on draw.
  F.flamethrower = {toy:true,
    dress(A) {
      A.wheel=part(A,'wheel',(b,hi)=>{
        b.cylinder(.32,.32,1.15,ink,{seg:8});
        b.cylinder(.44,.44,.3,brass,{pos:[0,1.15,0],seg:8});
        b.torus(1.25,.22,valveRed,{pos:[0,1.3,0],seg:hi?16:10,ring:hi?5:4});
        for (let i=0;i<5;i++) {
          const a=i*TAU/5;
          b.box(1.2,.16,.2,valveRed,{pos:[.62*cos(a),1.3,.62*sin(a)],rot:[0,-a,0]});
        }
        b.sphere(.22,brass,{pos:[1.25,1.52,0],seg:6,ring:4});
      },[5,5.05,0]);
      if (A.hi) {
        A.pilot=part(A,'pilot',b=>{
          b.tube([[13.4,1,0],[14.6,-.15,0],[16.2,-.45,0]],.26,brass,{seg:6});
          b.cylinder(.36,.3,.5,ink,{pos:[16.2,-.45,0],rot:[0,0,-PI/2],seg:8});
          // Hazard-banded nozzle, brass union nut and a riveted pipe clamp.
          b.cylinder(.39,.39,.12,yellow,{pos:[16.04,-.45,0],rot:[0,0,-PI/2],seg:8});
          b.cylinder(.35,.35,.1,brassLight,{pos:[16.43,-.45,0],rot:[0,0,-PI/2],seg:8});
          b.cylinder(.36,.36,.26,brass,{pos:[15.45,-.33,0],rot:[0,0,-PI/2-.19],seg:6});
          b.box(.5,.32,.82,steel,{pos:[13.75,.68,0],rot:[0,0,-.76]});
          for (const z of [-.33,.33]) b.sphere(.08,brassLight,{pos:[13.85,.84,z],seg:4,ring:3});
        },[0,0,0]);
        A.flame=part(A,'flame',b=>{
          b.sphere(.3,blue,{pos:[-.1,0,0],seg:8,ring:5});
          b.sphere(.42,yellow,{pos:[.2,0,0],scale:[1,.85,.85],seg:8,ring:5});
          b.cylinder(.44,0,1.1,ember,{pos:[.2,0,0],rot:[0,0,-PI/2],seg:8});
        },[16.75,-.45,0],{unlit:true,glow:.85});
      }
    },
    move(A,s) {
      const flaming=pulse(s.f,0,.05,.62,.84);
      // Three full turns per burst: a reset at the next burst is invisible.
      A.wheel.rot[1]=.9*s.t+4*s.spin+3*TAU*smooth(0,.84,s.f)+1.6*(1-smooth(0,.4,s.e));
      place(A.wheel,0,.05*flaming*sin(s.t*47),0);
      const fl=A.flame;
      if (fl) {
        const lit=smooth(.18,.32,s.e);
        fl.visible=lit>.02;
        if (fl.visible) {
          const k=lit*(1+.3*s.charge+.4*flaming);
          fl.scale[0]=k*(1+.22*sin(s.t*31)+.12*sin(s.t*53+1));
          fl.scale[1]=fl.scale[2]=k*(.92+.08*sin(s.t*43));
          fl.emissive=.75+.2*flaming;
        }
      }
    }};

  // Ice cannon: twin-faced snowflake cryo valve on the receiver (one node,
  // both faces share the Z axis) and a frost rotor ringing the barrel root.
  F.iceCannon = {toy:true,
    dress(A) {
      A.flake=part(A,'flake',(b,hi)=>{
        for (const s of [-1,1]) {
          const z=s*2.42;
          b.cylinder(.46,.46,.5,steel,{pos:[0,0,s*2],rot:[s*PI/2,0,0],seg:8});
          for (let i=0;i<6;i++) {
            const a=i*PI/3, c=cos(a), n=sin(a);
            b.box(1.6,.24,.2,ice,{pos:[.8*c,.8*n,z],rot:[0,0,a]});
            if (hi) for (const k of [-1,1]) {
              const d=a+k*.8;
              b.box(.55,.14,.16,snow,{pos:[c+.22*cos(d),n+.22*sin(d),z],rot:[0,0,d]});
            }
            b.sphere(.17,snow,{pos:[1.62*c,1.62*n,z],seg:6,ring:3});
          }
          // Frost-rimed hub boss with a bright centre bead.
          if (hi) {
            b.cylinder(.5,.36,.18,snow,{pos:[0,0,s*2.55],rot:[s*PI/2,0,0],seg:8});
            b.sphere(.17,white,{pos:[0,0,s*2.68],seg:5,ring:3});
          }
        }
      },[1,3,0]);
      if (A.hi) A.rotor=part(A,'rotor',b=>{
        b.torus(3.45,.26,ice,{rot:[0,0,PI/2],seg:24,ring:5});
        for (let i=0;i<6;i++) {
          const a=i*PI/3;
          b.sphere(1,snow,{pos:[0,3.95*cos(a),3.95*sin(a)],scale:[.28,.62,.28],rot:[a,0,0],seg:4,ring:2,flat:true});
        }
      },[8.6,3,0],{glow:.25});
    },
    move(A,s) {
      // Whole-turn kicks keep the six-fold valves seamless between shots.
      A.flake.rot[2]=-.7*s.t-5*s.spin-TAU*smooth(0,.6,s.f)+1.5*(1-smooth(0,.4,s.e));
      A.flake.emissive=A.glow+.35*s.charge+.3*pulse(s.f,0,.03,.15,.5);
      const r=A.rotor;
      if (r) {
        r.rot[0]=.5*s.t+3*s.spin+2*TAU*smooth(0,.8,s.f);
        r.scale[1]=r.scale[2]=1+.05*s.charge*sin(s.t*40)+.06*pulse(s.f,0,.03,.08,.3);
        r.emissive=.25+.4*s.charge;
      }
    }};

  // Any other 'power' item (throwables, crate specials): a halo ring that
  // tightens and heats from gold to coral with charge, plus counter-orbiting
  // sparks on high, then a release burst. Hidden while idle: zero draws.
  F.charged = {key:'charged',
    dress(A) {
      // Centre on the payload, nudged forward, away from paw and chest.
      const o=A.host===A.root ? [5,3,0] : A.offset, at=[o[0]+1.5,o[1],o[2]];
      A.halo=part(A,'halo',(b,hi)=>{
        b.torus(4.2,.2,white,{rot:[0,0,PI/2],seg:hi?32:18,ring:4});
        for (let i=0;i<6;i++) {
          const a=i*PI/3;
          b.sphere(.32,white,{pos:[0,4.2*cos(a),4.2*sin(a)],seg:6,ring:4});
        }
      },at,{unlit:true,glow:.4,tint:gold,hidden:true});
      if (A.hi) A.sparks=part(A,'sparks',b=>{
        for (let i=0;i<3;i++) {
          const a=i*TAU/3;
          b.sphere(1,white,{pos:[0,5*cos(a),5*sin(a)],scale:[.3,.72,.3],rot:[a,0,0],seg:4,ring:2,flat:true});
        }
      },at,{unlit:true,glow:.6,tint:gold,hidden:true});
    },
    move(A,s) {
      const burst=s.count>0 && s.f<.24, on=s.charge>0 || burst;
      const h=A.halo, sp=A.sparks;
      h.visible=on; if (sp) sp.visible=on;
      if (!on) return;
      const q=s.charge, out=burst ? smooth(0,.24,s.f) : 0;
      // Kept small: the cat's body sits on the -z side of the paw.
      const k=burst ? lerp(.8,1.3,out) : lerp(1,.8,q)+.03*q*sin(s.t*20);
      const heat=burst ? 1 : q, glow=burst ? 1-out : q;
      h.scale[1]=h.scale[2]=k; h.rot[0]=2*s.t;
      mix(h.tint,gold,coral,heat); h.emissive=.35+.55*glow;
      if (sp) {
        sp.scale[1]=sp.scale[2]=burst ? k*1.05 : lerp(1,.75,q);
        sp.rot[0]=-3.3*s.t;
        mix(sp.tint,gold,coral,heat); sp.emissive=.45+.5*glow;
      }
    }};

  // Mechanisms on less common equipment are keyed to the local payload,
  // so the hand still reaches exactly the same muzzle/throw anchor.
  function ornament(A,name,draw,x,y,z,o){
    return part(A,name,draw,[A.offset[0]+x,A.offset[1]+y,A.offset[2]+z],o);
  }
  F.hoover={toy:true,
    dress(A){
      A.roller=ornament(A,'brush',b=>{
        for(let i=0;i<5;i++){
          const a=i*TAU/5;
          b.box(.28,.28,7.7,i%2?steel:brass,{pos:[.77*cos(a),.77*sin(a),0],rot:[0,0,a]});
        }
      },10.8,0,0);
      if(A.hi)A.dust=ornament(A,'lint',b=>{
        for(let i=0;i<8;i++)b.sphere(.23,i%3?cream:rose,{pos:[i*.66,1.3*sin(i*2),3.7*cos(i)],seg:5,ring:3});
      },11,0,0,{glow:.17});
    },
    move(A,s){
      A.roller.rot[2]=s.t*13+2*s.spin;
      if(A.dust){const u=(s.t*2.7)%1;place(A.dust,4-7*u,.7*cos(s.t*17),0);A.dust.scale.fill(sin(PI*u));}
    }};
  F.blowDryer={
    dress(A){
      A.fan=ornament(A,'fan',b=>{
        for(let i=0;i<6;i++){
          const a=i*TAU/6;
          b.box(.32,.68,1.66,steel,{pos:[0,-1.34*sin(a),1.34*cos(a)],rot:[a,.26,0]});
        }
        b.cylinder(.59,.52,.33,brass,{pos:[0,0,0],rot:[0,0,-PI/2],seg:10});
      },14.98,5.7,0);
    },
    move(A,s){A.fan.rot[0]=s.t*13+14*smooth(0,.35,s.f)}};
  F.nova={toy:true,
    dress(A){
      A.orbit=ornament(A,'satellites',b=>{
        b.torus(7.5,.15,ice,{seg:A.hi?24:12,ring:4});
        for(let i=0;i<3;i++)b.sphere(i===0?.92:.64,i===0?coral:blue,{pos:[7.5*cos(i*TAU/3),0,7.5*sin(i*TAU/3)],seg:8,ring:4});
      },0,0,0,{glow:.58});
    },
    move(A,s){const o=A.orbit;o.rot=[.92,s.t*1.98+2*s.spin,.58*sin(2*s.t)];o.scale.fill(.98+.072*sin(s.t*6)+.25*s.charge)}};
  F.chainTuna={toy:true,
    dress(A){
      F.charged.dress(A);
      A.spark=ornament(A,'fuse',b=>{
        for(let i=0;i<6;i++){
          const a=i*TAU/6;
          b.box(.25,.97,.22,i%2?yellow:red,{pos:[-1.6*sin(a),1.6*cos(a),0],rot:[0,0,a]});
        }
      },-1,4,0,{glow:1,unlit:true});
    },
    move(A,s){F.charged.move(A,s);A.spark.rot[2]=s.t*4.4;A.spark.scale.fill(.8+sin(s.t*28)*.27+.54*s.charge)}};
  F.jetpack={
    dress(A){
      A.jets=ornament(A,'igniters',b=>{
        for(const x of [-3.65,3.65]){
          b.cylinder(.08,1.5,6.1,ice,{pos:[x,-6.1,0],seg:9});
          b.torus(2.16,.22,blue,{pos:[x,0,0],seg:14,ring:4});
        }
      },0,-4,0,{unlit:true,glow:1});
    },
    move(A,s){
      const flame=.28+1.17*s.burn+.38*pulse(s.f,0,.1,.33,.57);
      A.jets.scale[1]=flame*(1+.12*sin(29*s.t)+.065*cos(47*s.t));
    }};
  F.magnet={toy:true,
    dress(A){
      A.field=ornament(A,'iron filings',b=>{
        for(let i=0;i<16;i++){
          const a=i*PI/15;
          b.box(.51,.16,.17,i%3?steel:brassLight,{pos:[5*cos(a),2.28*sin(a),0],rot:[0,0,a+PI/2]});
        }
      },0,6.9,0,{glow:.43});
    },
    move(A,s){A.field.rot[0]=.33*sin(s.t*4);A.field.scale[1]=.81+.28*sin(s.t*8)}};
  F.royalClaw={toy:true,
    dress(A){
      A.rails=ornament(A,'gem settings',b=>{
        for(let j=-1;j<2;j++){
          b.torus(1.48,.21,brassLight,{pos:[0,0,j*4],seg:12,ring:4});
          b.box(3.21,.69,1.66,hullDark,{pos:[-3,-.88,j*4],rot:[0,0,.31]});
        }
      },0,4.35,0);
    },
    move(A,s){place(A.rails,-.57*pulse(s.f,0,.054,.12,.24),.32*s.charge,0)}};
  // Signal gear. Local coordinates in each model's own child frame.
  {
    const lit={glow:.55,unlit:true}, sea=[.23,1,.75], leaf=[.53,.85,.16];
    const bead=(b,p,r,c)=>b.sphere(r,c,{pos:p,seg:5,ring:3});
    const kick=s=>pulse(s.f,0,.03,.09,.38);
    F.deflector={toy:true,
      dress(A){
        // Two opposing chevrons slide over the rim and lock onto the centre.
        A.jaws=[-1,1].map(d=>ornament(A,'catch'+d,b=>{
          b.tube([[d*3.1,-3,0],[d*4.85,-1,0],[d*4.85,2.4,0],[d*3.4,3.8,0]],.43,navy,{seg:5});
          for(const j of [-1,1]) b.box(.73,1.52,.83,ice,{pos:[d*4.84,.6+j*1.08,0]});
          b.box(1.09,.58,1.06,brass,{pos:[d*4.85,.61,0]});
        },0,.35,2.88,{glow:.25}));
      },
      move(A,s){
        const open=(1+sin(s.t*3))*.41-kick(s)*1.3;
        for(let i=0;i<2;i++)place(A.jaws[i],(i?1:-1)*open,0,.22-open*.26);
      }};
    F.flap={toy:true,
      dress(A){
        A.door=ornament(A,'saloon flap',b=>{
          b.cylinder(.43,.43,6.1,brass,{pos:[-3.05,0,0],rot:[0,0,-PI/2],seg:6});
          b.extrude([[-2.2,0],[2.2,0],[2.6,-3.6],[1.56,-5.7],[-1.56,-5.7],[-2.6,-3.6]],.46,navy);
          for(const d of [-1,1])b.box(1.8,.51,.74,sea,{pos:[d*.68,-3,0],rot:[0,0,d*.63]});
          b.box(2.5,.51,.71,brass,{pos:[0,-5,0]});
        },0,3.24,1.09);
      },
      move(A,s){A.door.rot[0]=-.57-.51*sin(3.43*s.t)-1.04*kick(s)-wob(s.e,17,5)*.81}};
    F.dot={toy:true,
      dress(A){
        A.collar=ornament(A,'focuser',b=>{
          for(let i=0;i<6;i++){
            const t=TAU*i/6;
            b.box(2.1,.55,.69,i%2?steel:navy,{pos:[0,1.96*cos(t),1.96*sin(t)],rot:[t,0,0]});
          }
        },5.84,0,0);
        A.lens=ornament(A,'star caustic',b=>{
          for(let i=0;i<2;i++)b.box(.21,3.67,.2,snow,{rot:[i*PI/2,0,0]});
          b.cylinder(.47,0,2.3,red,{rot:[0,0,-PI/2],seg:6});
        },8.87,0,0,lit);
      },
      move(A,s){
        A.collar.rot[0]=.38*sin(s.t*3)+1.15*s.lock;place(A.collar,.33*cos(s.t*3)-kick(s),0,0);
        A.lens.rot[0]=s.t*1.5;A.lens.scale.fill(.44+.25*sin(s.t*5)+.57*s.lock+kick(s));
      }};
    F.life={toy:true,
      dress(A){
        A.pulse=ornament(A,'cardiogram',b=>b.tube([[-4.5,0,0],[-2,0,0],[-.87,2.12,0],[.32,-1.21,0],[1.37,.39,0],[2,0,0],[4.4,0,0]],.26,cream,{seg:5}),0,-1.28,1.86,lit);
        A.feathers=ornament(A,'halo feathers',b=>{
          for(let j of [-1,1]){
            b.sphere(.68,snow,{pos:[3.43*j,.36,0],scale:[.7,1.82,.7],seg:6,ring:4});
            bead(b,[3.07*j,1.31,1.72*j],.3,rose);
          }
        },0,6,0,lit);
      },
      move(A,s){
        const t=(s.t*1.02)%1, beat=pulse(t,.05,.12,.15,.28)+.64*pulse(t,.28,.35,.37,.56);
        A.pulse.scale[1]=.28+.86*beat+kick(s); A.pulse.scale[0]=.92+.11*beat;
        A.feathers.rot[1]=s.t*2.7;place(A.feathers,0,.62*beat+2*kick(s),0);
      }};
    F.thunder={toy:true,
      dress(A){
        A.coils=[-1,1].map(j=>ornament(A,'arc'+j,b=>{
          bead(b,[6.84*j,0,0],.85,brass);
          b.tube([[6.84*j,0,0],[5.3*j,1.25,1],[4.75*j,-.5,1.56],[3.32*j,.62,2],[1.13*j,0,2.3]],.22,ice,{seg:4});
          if(A.hi)b.tube([[4.75*j,-.5,1.56],[4*j,-1.35,2],[4.1*j,-2.62,2]],.13,blue,{seg:4});
        },0,0,0,lit));
      },
      move(A,s){
        const a=Math.floor(s.t*17);
        for(let i=0;i<2;i++){
          const n=A.coils[i];n.rot[2]=.44*sin(s.t*4)+.092*cos(a*7+i);
          n.scale[1]=(.92+.45*sin(a*12+i)+.64*kick(s));
        }
      }};
    F.fishStrike={
      dress(A){
        A.screw=ornament(A,'brass propeller',b=>{
          for(let j=0;j<3;j++){
            const t=j*TAU/3;
            b.box(.46,2.77,1.04,brassLight,{pos:[0,1.72*cos(t),1.72*sin(t)],rot:[t,.33*cos(t),.33*sin(t)]});
          }
          b.cylinder(.61,.61,2.8,navy,{pos:[-1,0,0],rot:[0,0,-PI/2],seg:6});
        },-9.16,0,0);
        A.blip=ornament(A,'wireless',b=>{
          for(const j of [-1,1]) b.tube([[j*1.48,-1.23,0],[j*2,0,0],[j*1.48,1.23,0]],.24,cream,{seg:4});
        },-5.25,6.3,0,lit);
      },
      move(A,s){
        A.screw.rot[0]=s.t*8+TAU*(s.lock+kick(s));
        A.blip.scale.fill(.77+((s.t*1.74)%1)*.86); A.blip.visible=s.t*1.74%1<.79;
      }};
    F.sunbeam={
      dress(A){
        A.rays=ornament(A,'sundial',b=>{
          for(let j=0;j<8;j++){
            const a=j*PI/4;
            b.cylinder(.57,.05,j%2?1.38:2.26,j%2?gold:brassLight,{pos:[6.5*cos(a),6.5*sin(a),0],rot:[0,0,a-PI/2],seg:4});
          }
        },10,6.42,0,{glow:.55});
        A.focus=ornament(A,'burning focus',b=>{
          for(const i of [-1,1])for(let j=0;j<2;j++)b.box(.34,3.54,.21,white,{pos:[0,0,i*1.52],rot:[0,0,j*PI/2]});
        },10,6.42,0,lit);
      },
      move(A,s){
        A.rays.rot[2]=s.t*.69+s.lock*.42;
        A.rays.scale.fill(1+.049*sin(s.t*3.4)+kick(s)*.27);
        const t=s.t*2.7,d=1-s.lock;
        place(A.focus,2.7*d*cos(t),1.38*d*sin(t),0);A.focus.rot[2]=-t;
        A.focus.scale[0]=A.focus.scale[1]=.9+.21*sin(2*t)+.64*s.lock;
      }};
    F.pickleRain={toy:true,
      dress(A){
        A.cloud=ornament(A,'squall',b=>{
          for(let j=-1;j<2;j++)b.sphere(j?1.38:1.75,j?ice:snow,{pos:[j*2,j?0:.45,0],scale:[1.17,.77,1],seg:6,ring:4});
        },0,9.82,0);
        A.shower=ornament(A,'gherkins',b=>{
          for(let i=0;i<4;i++)b.cylinder(.41,.21,1.56,i%2?leaf:sea,{pos:[(i%2?1:-1)*(3.48+i*.34),i*1.29,0],rot:[0,0,i%2?.28:-.24],seg:5});
        },0,4,.34,{glow:.3});
      },
      move(A,s){
        const t=s.t*1.34%1;
        place(A.cloud,sin(3*s.t)*1.13,cos(s.t*5)*.37-kick(s),0);
        place(A.shower,.41*sin(3*s.t),-t*8,0);
        A.shower.scale.fill(.04+.96*sin(t*PI));
      }};
    F.meteorStorm={toy:true,
      dress(A){
        A.moons=[-1,1].map(j=>ornament(A,'bolide'+j,b=>{
          b.sphere(1.09,j>0?ember:hull,{seg:5,ring:4,flat:true});
          bead(b,[.34,.42,.71],.49,brass);
          b.cylinder(.66,.04,3.21,ember,{rot:[0,0,PI],seg:5});
          if(A.hi)b.cylinder(.36,.03,2,brassLight,{pos:[.47,0,.33],rot:[0,0,PI-.22],seg:5});
        },0,0,0,{glow:.44}));
      },
      move(A,s){
        for(let i=0;i<2;i++){
          const a=3.4*s.t+PI*i, r=7.15+1.94*kick(s);
          place(A.moons[i],r*cos(a),r*sin(a)*.65,r*sin(a)*.75);
          A.moons[i].rot[2]=a;A.moons[i].rot[0]=.86;
        }
      }};
    F.tsunami={toy:true,
      dress(A){
        A.boat=ornament(A,'shipwreck',b=>{
          b.extrude([[-3,.2],[3,.2],[1.73,-1.1],[-1.85,-1.1]],1.54,hull);
          b.box(.28,3.91,.28,wood,{pos:[-.25,1.96,0]});
          b.extrude([[-.12,.54],[2.12,.54],[-.12,3.62]],.26,cream);
          b.extrude([[-.48,.65],[-.48,2.8],[-1.83,.65]],.26,brassLight);
        },.52,6.42,3.35);
        A.spray=ornament(A,'bow wave',b=>{
          for(let i=0;i<(A.hi?10:5);i++)bead(b,[i*.63,1.92*sin(i*.91),i%3],.66-i*.042,ice);
        },4,5.63,1.7,{glow:.36});
      },
      move(A,s){
        const a=s.t*3, t=s.t*1.21%1;
        place(A.boat,1.42*sin(a),1.07*sin(a)+1.2*kick(s),.52*cos(a));
        A.boat.rot[2]=.34+.48*cos(a)-1.9*kick(s);
        place(A.spray,2*t,2.3*sin(t*PI)-3*t,0);A.spray.scale.fill(.04+sin(PI*t));
      }};
  }
  // Throwables. Attach moving parts to the payload, leaving the grip and fuse intact.


  {
    const pzFrac=x=>x-Math.floor(x);
    // Bounded deterministic shiver in [-1,1].
    const pzJit=(t,k)=>.5*sin(t*k)+.3*sin(t*k*1.73+1.3)+.2*sin(t*k*2.91+2.1);
    // Builder rotation that points a +Y primitive along d.
    const pzAim=d=>{
      const l=Math.hypot(d[0],d[1],d[2])||1;
      return [Math.asin(clamp(d[2]/l,-1,1)),0,Math.atan2(-d[0]/l,d[1]/l)];
    };
    const pzHeld=A=>A.host!==A.root && A.host.name==='payload';
    const pzRot=(n,x,y,z)=>{ n.rot[0]=x; n.rot[1]=y; n.rot[2]=z; };
    const pzFur=[[.91,.65,.35],[.51,.29,.25],[1,.82,.51]], pzMane=[[1,.93,.8],[.34,.19,.14]], pzMint=[.22,.96,.68], pzLeaf=[.3,.74,.3],
      pzRoot=[.93,.85,.64], pzBronze=[.55,.32,.13], pzSilver=[.82,.9,.96], pzSea=[.24,.42,.62],
      pzTongue=[.86,.1,.24], pzRattle=[.93,.8,.52], pzRattle2=[.74,.55,.3], pzMilk=[1,.98,.93],
      pzBone=[1,.953,.773], pzMarrow=[.86,.25,.33], pzSmoke=[.5,.48,.54], pzLitter=[.74,.78,.56],
      pzStink=[.65,1,.08], pzScoop=[1,.42,.55];

    // Hairball: a living cowlick of curled strands rooted inside the ball. They
    // grow out on draw, swirl, heave on a hacking cough, stand on end with
    // charge, and shed loose tufts on the throw.
    const pzStrand=(a,e,r0,r1,curl,lift)=>{
      const ca=cos(a), sa=sin(a), ce=cos(e), se=sin(e);
      const at=(r,k,h)=>[ce*ca*r-sa*k-se*ca*h, se*r+ce*h, ce*sa*r+ca*k-se*sa*h];
      return [at(r0,0,0),at(lerp(r0,r1,.45),.15*curl,.2*lift),at(lerp(r0,r1,.78),.6*curl,.4*lift),
        at(r1,1.2*curl,.2*lift),at(r1-.4,1.7*curl,-.3*lift)];
    };
    F.hairball={
      dress(A){
        if(!pzHeld(A))return;
        const P={};
        // Azimuths skip the paw side (-x) and the fuse on top.
        // Long, thick and in cream/umber (not the baked palette) so they read on Low.
        P.mane=ornament(A,'mane',(b,hi)=>{
          const n=hi?9:6;
          for(let i=0;i<n;i++){
            const a=(-28+i*178/(n-1))*PI/180, e=(i%2?30:9)*PI/180;
            const p=pzStrand(a,e,3.1,8.6,(i%2?1:-1)*1.3,1.2);
            b.tube(p,[.69,.57,.42,.26,.08],pzMane[i%2],{seg:hi?5:4});
            if(hi){
              // A glossy highlight bead riding each curl and a pale combed
              // sheen streak along the outer strands.
              b.sphere(.2,pzMilk,{pos:p[2],seg:5,ring:3});
              if(i%2)b.tube([p[1],p[2],p[3]],[.16,.12,.05],pzRoot,{seg:3});
            }
          }
          if(hi){
            // Textile binding: a berry ribbon knotted round the root of the
            // central tuft, two flared loops and trailing tails.
            const p=pzStrand((-28+4*178/(n-1))*PI/180,9*PI/180,3.1,8.6,-1.3,1.2);
            const r=p[0], k=p[1], c=[(r[0]+k[0])/2,(r[1]+k[1])/2,(r[2]+k[2])/2];
            b.torus(.62,.2,berry,{pos:c,rot:[0,0,PI/2-.5],seg:10,ring:4});
            b.sphere(.34,berry,{pos:[c[0],c[1]+.55,c[2]],seg:6,ring:4});
            for(const d of [-1,1]){
              b.sphere(.5,rose,{pos:[c[0]+.2,c[1]+.6,c[2]+d*.72],scale:[.55,.85,1.15],seg:7,ring:4});
              b.tube([[c[0],c[1]+.45,c[2]+d*.15],[c[0]-.3,c[1]-.5,c[2]+d*.5],[c[0]-.1,c[1]-1.3,c[2]+d*.75]],[.16,.13,.06],berry,{seg:4});
            }
          }
        },0,0,0);
        if(A.hi)P.fuzz=ornament(A,'fuzz',b=>{
          for(let i=0;i<8;i++){
            const p=pzStrand((-40+i*24)*PI/180,(i%2?-6:-20)*PI/180,3.4,5.9,i%2?-.6:.6,.4);
            b.tube([p[0],p[1],p[2],p[3]],[.3,.22,.13,.04],pzFur[(i+2)%3],{seg:4});
          }
        },0,0,0);
        P.shed=ornament(A,'shed',(b,hi)=>{
          for(let i=0;i<3;i++){
            const a=i*2.1, x=1.6*cos(a), y=1.2*sin(a*1.3), z=1.3*sin(a);
            b.sphere(.7,pzFur[i],{pos:[x,y,z],scale:[1,.75,.9],seg:hi?6:5,ring:hi?4:3});
            b.tube([[x,y,z],[x+.9,y+.9,z+.3],[x+.4,y+1.4,z+.9],[x-.4,y+1.5,z+.7]],[.22,.17,.1,.03],pzFur[(i+1)%3],{seg:4});
          }
        },3.4,2.8,3.4,{hidden:true});
        A.pz=P;
      },
      move(A,s){
        const P=A.pz; if(!P)return;
        const t=s.t, q=s.charge, grow=lerp(.3,1,smooth(.04,.38,s.e));
        const ph=pzFrac(t/2.3), hack=pulse(ph,0,.04,.07,.14), puff=pulse(ph,.09,.15,.2,.42);
        const rel=pulse(s.f,0,.03,.1,.3);
        P.mane.scale.fill(clamp(grow*(1+.05*sin(t*3.1)-.14*hack+.16*puff+.24*q+.32*rel),.25,1.35));
        pzRot(P.mane,.05*sin(t*2.2)+.14*hack*sin(t*46)+.035*q*sin(t*47),
          .28*sin(t*1.3)+.08*sin(t*3.7)+.35*wob(s.f,12,5),.05*sin(t*1.7+1)+.03*q*sin(t*39));
        if(P.fuzz){
          P.fuzz.scale.fill(clamp(grow*(1+.07*sin(t*3.1+1.6)+.12*puff+.22*q+.3*rel),.25,1.45));
          pzRot(P.fuzz,0,-.24*sin(t*1.1+1)-.06*sin(t*4.3),.1*hack*sin(t*52));
        }
        const sh=P.shed, u=s.f;
        sh.visible=u<.34;
        if(sh.visible){
          place(sh,15*u,22*u-75*u*u,9*u);
          pzRot(sh,7*u,5*u,-9*u);
          sh.scale.fill(max(.01,smooth(0,.04,u)*(1-smooth(.18,.34,u))));
        }
      }};

    // Catnip cluster: a green coil spring germinates from the crown and carries a
    // mint seedling. It boings at idle, crouches loaded under charge and springs
    // on release. On high, rootlets wriggle under the bulb.
    const pzTop=4.85;
    const pzCoil=(turns,per,R,H)=>{
      const p=[[0,-.7,0],[R*.5,-.15,0]], n=turns*per;
      for(let i=0;i<=n;i++){ const a=i*TAU/per; p.push([R*cos(a),.1+(H-.3)*i/n,R*sin(a)]); }
      p.push([R*.4,H+.05,0],[0,H+.25,0]);
      return p;
    };
    F.catnipCluster={
      dress(A){
        if(!pzHeld(A))return;
        const P={};
        // Brass coil rooted in the crown dish in front of the baked sprig (z=1.5),
        // leaning forward and out, away from its leaves.
        P.spring=ornament(A,'spring',(b,hi)=>{
          b.tube(pzCoil(hi?5:4,hi?9:6,.85,4.6),hi?.2:.22,brassLight,{seg:hi?5:3});
          b.cylinder(.95,.8,.4,pzLeaf,{pos:[0,-.25,0],seg:hi?10:6});
        },.4,5.5,1.5);
        P.bud=ornament(A,'seedling',(b,hi)=>{
          const leaf=[[0,0],[.8,.5],[1.9,.62],[2.8,.25],[3.1,0],[2.8,-.22],[1.9,-.5],[.8,-.42]];
          b.cylinder(.22,.16,.7,pzLeaf,{seg:hi?6:4});
          for(const k of [-1,1])
            b.extrude(leaf,.16,k>0?pzMint:pzLeaf,{pos:[0,.55,0],rot:[.25*k,0,PI/2-k],sideCol:pzLeaf});
          b.sphere(.42,[.6,1,.55],{pos:[0,.95,0],scale:[1,1.25,1],seg:hi?7:5,ring:hi?4:3});
          if(hi)for(const k of [-1,1])
            b.extrude([[0,0],[-.35,.5],[0,1.1],[.35,.5]],.12,pzMint,{pos:[0,1.15,0],rot:[0,k*.6,k*.45]});
        },.4,5.5,1.5);
        if(A.hi)P.roots=ornament(A,'roots',b=>{
          for(let i=0;i<4;i++){
            const a=.4+i*TAU/4, c=cos(a), n=sin(a);
            b.tube([[.5*c,.2,.5*n],[1.3*c,-.9,1.3*n],[1.6*c-.5*n,-1.9,1.6*n+.5*c],[1.2*c-.9*n,-2.7,1.2*n+.9*c]],
              [.3,.21,.12,.04],pzRoot,{seg:4});
          }
        },0,-4.85,0);
        A.pz=P;
      },
      move(A,s){
        const P=A.pz; if(!P)return;
        const t=s.t, q=s.charge, g=smooth(.06,.5,s.e);
        const boing=.75*pulse(s.f,0,.025,.07,.3)+.22*wob(s.f,34,7)+.3*g*wob(s.e-.45,20,6);
        const sy=clamp(lerp(.12,1,g)*(1+.09*sin(t*4.4)+.04*sin(t*9.7))*lerp(1,.45,q)+boing+.025*q*sin(t*53),.1,1.9);
        const th=-.5+.12*sin(t*1.7)+.05*sin(t*4.1)-.22*pulse(s.f,0,.03,.1,.3), ph=.2+.1*sin(t*1.3+.5);
        const sp=P.spring;
        sp.scale[1]=sy; sp.scale[0]=sp.scale[2]=clamp(1+.3*(1-sy),.8,1.3);
        pzRot(sp,ph,0,th);
        // The seedling rides the spring's top end (Rz*Rx of local +Y).
        const h=pzTop*sy;
        place(P.bud,-h*cos(ph)*sin(th),h*cos(ph)*cos(th),h*sin(ph));
        pzRot(P.bud,ph+.18*sin(t*2.3),.5*sin(t*.9)+1.2*wob(s.f,18,4),th+.25*sin(t*2.6+.6));
        P.bud.scale.fill(max(.01,lerp(.15,1,smooth(.2,.6,s.e))*(1+.06*sin(t*2.1)+.2*q)));
        const r=P.roots;
        if(r){
          pzRot(r,.18*sin(t*2.6)+.08*q*sin(t*31),0,.14*sin(t*3.3+1));
          r.scale.fill(max(.01,lerp(.15,1,smooth(.15,.6,s.e))*(1+.2*q)*(1-.5*pulse(s.f,0,.05,.2,.34))));
        }
      }};

    // Saint bell: a bronze clapper flight with a tassel hangs from the baked
    // clapper ball and swings the peal. A clock hammer on the right ear cocks and
    // strikes the shoulder once per swing. On high the rim bead rings in the
    // bell's ovaling mode after each strike, and gold notes rise.
    F.saintBell={
      dress(A){
        if(!pzHeld(A))return;
        const P={};
        P.flight=ornament(A,'clapper',(b,hi)=>{
          b.cylinder(.26,.36,2.4,pzBronze,{pos:[0,-2.4,0],seg:hi?8:5});
          b.sphere(.72,pzBronze,{pos:[0,-2.95,0],scale:[1,1.25,1],seg:hi?10:6,ring:hi?6:4});
          b.cylinder(.4,0,.95,berry,{pos:[0,-3.55,0],rot:[PI,0,0],seg:hi?8:5});
          if(hi)b.torus(.5,.13,brass,{pos:[0,-2.15,0],seg:10,ring:4});
        },0,-4,0);
        P.hammer=ornament(A,'hammer',(b,hi)=>{
          const sg=hi?12:7;
          b.box(1.5,.62,.9,ink,{pos:[-.6,0,0]});
          b.cylinder(.3,.3,1.3,brass,{pos:[0,0,-.65],rot:[PI/2,0,0],seg:hi?8:6});
          b.tube([[0,0,0],[.45,-2.6,0],[.72,-4.7,0]],.2,wood,{seg:hi?5:4});
          b.cylinder(.62,.62,1.6,cream,{pos:[0,-5.05,0],rot:[0,0,-PI/2],seg:sg});
          b.cylinder(.5,.5,.22,berry,{pos:[-.22,-5.05,0],rot:[0,0,-PI/2],seg:sg});
          if(hi)b.cylinder(.66,.66,.18,brass,{pos:[.65,-5.05,0],rot:[0,0,-PI/2],seg:sg});
        },5.3,6.4,0);
        if(A.hi){
          P.lip=ornament(A,'lip',b=>{ b.torus(6.04,.18,brassLight,{seg:32,ring:4}); },0,-4.02,0,{glow:.12});
          P.notes=ornament(A,'notes',b=>{
            const note=(x,y,z,col)=>{
              b.sphere(.5,col,{pos:[x,y,z],scale:[1.25,.85,.45],rot:[0,0,.35],seg:8,ring:4});
              b.box(.15,2.1,.15,col,{pos:[x+.55,y+1.05,z]});
              b.extrude([[0,0],[.85,-.45],[.95,-1.05],[0,-.55]],.12,col,{pos:[x+.55,y+2.1,z]});
            };
            note(0,0,0,gold); note(1.7,1.6,.4,cream);
          },4.1,-2.6,4.6,{unlit:true,glow:.75});
        }
        A.pz=P;
      },
      move(A,s){
        const P=A.pz; if(!P)return;
        const t=s.t, q=s.charge, e=smooth(.05,.4,s.e);
        const phase=7.4*t+9*s.spin, sw=sin(phase), ring=pulse(s.f,0,.02,.1,.34);
        P.flight.rot[2]=clamp(lerp(.3,.62,q)*e*sw+.7*wob(s.f,19,5)+.55*wob(s.e,11,4),-.95,.95);
        P.flight.rot[0]=.12*e*sin(phase*.5+.7)+.15*wob(s.f,23,6);
        // -0.135 is the contact angle on the shoulder, so the hammer never sinks in.
        const lift=max(0,sw), hit=Math.pow(max(0,-sw),10);
        P.hammer.rot[2]=clamp(e*(.06+.22*lift-.195*hit)+.3*wob(s.f,26,6),-.135,.42);
        if(P.lip){
          const c=pzFrac((phase-1.5*PI)/TAU);
          const a=e*.03*(1+q)*exp(-4.5*c)+.05*ring, ov=a*sin(t*48);
          P.lip.scale[0]=1+ov; P.lip.scale[2]=1-ov; P.lip.emissive=.12+6*a;
        }
        const n=P.notes;
        if(n){
          const u=pzFrac(t*.55+.6*s.spin);
          n.visible=e>.2;
          place(n,1.2*u+.35*sin(t*2.1),5.5*u,.6*u);
          pzRot(n,0,.4*sin(t*1.1),.3*sin(t*2.4));
          n.scale.fill(max(.01,e*sin(PI*u)*(1+.5*ring+.25*q)));
        }
      }};

    // Sardine swarm: three sardines poke out of the tin lid on the camera side,
    // wriggle, gasp and take turns leaping. They panic under charge and all jump
    // on the throw. High gives each fish its own node and its own phase.
    const pzSardine=(b,hi,x0,y0,tilt)=>{
      const c=cos(tilt), sn=sin(tilt), at=(x,y,z)=>[x0+x*c-y*sn,y0+x*sn+y*c,z], r=[0,0,tilt];
      const m=b.mark();
      b.sphere(1,pzSilver,{pos:at(0,1,0),scale:[.8,2.1,.5],rot:r,seg:hi?8:6,ring:hi?5:4});
      b.paint(m,(p,n)=>n[0]*c+n[1]*sn>.3 ? pzSea : undefined);
      b.extrude([[0,0],[.95,.45],[0,1.25]],.12,gold,{pos:at(.62,.55,0),rot:r});
      b.extrude([[0,0],[-.7,-.9],[0,-.55],[.7,-.9]],.12,gold,{pos:at(0,-.95,0),rot:r});
      b.box(.5,.2,.34,ink,{pos:at(0,3.05,0),rot:r});
      for(const k of [-1,1]){
        if(hi)b.sphere(.24,snow,{pos:at(-.1,2.35,.38*k),scale:[1,1,.5],seg:5,ring:3});
        b.box(.22,.22,.1,ink,{pos:at(-.12,2.35,.48*k),rot:r});
      }
    };
    const pzRow=[-2.5,0,2.5], pzLean=[.28,0,-.28];
    F.sardineSwarm={
      dress(A){
        if(!pzHeld(A))return;
        const P={};
        // Row at z=3.3 clears the ring pull and the key tab on the lid (y 4.2).
        if(A.hi){
          P.fish=[];
          for(let i=0;i<3;i++)P.fish.push(ornament(A,'sardine',(b,hi)=>pzSardine(b,hi,0,0,0),pzRow[i],4.2,3.3));
        } else P.school=ornament(A,'school',(b,hi)=>{
          for(let i=0;i<3;i++)pzSardine(b,hi,pzRow[i],0,pzLean[i]);
        },0,4.2,3.3);
        A.pz=P;
      },
      move(A,s){
        const P=A.pz; if(!P)return;
        const t=s.t, q=s.charge;
        if(P.fish){
          for(let i=0;i<3;i++){
            const n=P.fish[i], ph=i*2.1;
            const pop=smooth(.08+.07*i,.32+.07*i,s.e);
            const leap=pulse(pzFrac(t/2.6+i*.37),0,.07,.11,.24);
            const rel=pulse(s.f,.02*i,.06+.02*i,.12+.02*i,.3);
            const jit=(.1+.3*q)*pzJit(t+ph,17+5*i);
            place(n,.12*q*pzJit(t+ph,23),lerp(-3.4,0,pop)+.22*sin(t*6+ph)+jit+1.4*leap+2.6*rel+.5*q,.08*pzJit(t+ph+4,19));
            pzRot(n,.12*sin(t*5+ph),.55*sin(t*10+ph)+.3*q*pzJit(t+ph,29)+1.5*wob(s.f,14,5),
              pzLean[i]+.18*sin(t*7.3+ph)+.1*jit+.35*rel*(i-1));
          }
        } else {
          const n=P.school, pop=smooth(.08,.4,s.e), leap=pulse(pzFrac(t/2.2),0,.07,.11,.24);
          const rel=pulse(s.f,0,.06,.12,.3), jit=(.12+.3*q)*pzJit(t,17);
          place(n,.1*q*pzJit(t,23),lerp(-3.4,0,pop)+.2*sin(t*6)+jit+1.2*leap+2.4*rel+.5*q,0);
          pzRot(n,.06*sin(t*5),.2*sin(t*9)+.12*q*pzJit(t,29),.08*sin(t*7.3)+.06*jit);
        }
      }};

    // Cucumber of dread, dressed as a snake: a forked tongue flicks from the
    // blossom tip and a rattle buzzes on the stem. On high, yellow slit eyes
    // under angry brows blink and dart, lock forward on charge and pop on throw.
    F.cucumber={
      dress(A){
        if(!pzHeld(A))return;
        const P={};
        P.tongue=ornament(A,'tongue',(b,hi)=>{
          b.tube([[-1.2,0,0],[1,0,0],[2.4,.05,0]],[.2,.18,.15],pzTongue,{seg:hi?6:4});
          for(const k of [-1,1])
            b.tube([[2.3,.05,0],[2.9,.05+.3*k,0],[3.4,.12+.55*k,0]],[.14,.09,.03],pzTongue,{seg:hi?5:3});
        },7.45,.93,0);
        P.rattle=ornament(A,'rattle',(b,hi)=>{
          const beads=[[.45,.62],[1.12,.5],[1.68,.36]];
          for(let i=0;i<3;i++){
            const r=beads[i][0];
            b.sphere(beads[i][1],i%2?pzRattle2:pzRattle,{pos:[-.28*r,.96*r,0],scale:[1,.66,1],rot:[0,0,.28],seg:hi?8:5,ring:hi?5:3});
          }
        },-8.24,2.85,0);
        if(A.hi){
          P.eyes=ornament(A,'eyes',b=>{
            for(const k of [-1,1]){
              b.sphere(1,yellow,{pos:[0,0,1.85*k],scale:[.62,.7,.42],seg:9,ring:5});
              b.box(1.2,.22,.35,[.07,.3,.15],{pos:[.05,.72,1.95*k],rot:[0,0,-.35]});
            }
          },5.4,1.55,0);
          P.pupils=ornament(A,'pupils',b=>{
            for(const k of [-1,1])b.box(.17,.7,.2,ink,{pos:[0,0,2.22*k]});
          },5.4,1.55,0);
        }
        A.pz=P;
      },
      move(A,s){
        const P=A.pz; if(!P)return;
        const t=s.t, q=s.charge, e=smooth(.15,.4,s.e);
        const ph=pzFrac(t/1.25+1.3*s.spin);
        let ext=pulse(ph,0,.04,.09,.14)+pulse(ph,.18,.22,.27,.33)+q*pulse(pzFrac(t*2.9),.1,.2,.3,.45);
        ext=max(clamp(ext,0,1)*e,pulse(s.f,0,.03,.24,.34));
        const tg=P.tongue;
        tg.scale[0]=lerp(.06,1,ext); tg.scale[1]=tg.scale[2]=lerp(.5,1,ext);
        pzRot(tg,.25*ext*sin(t*29),.2*ext*sin(t*31+1),.3+.14*ext*sin(t*27));
        const amt=clamp(.3+.7*pulse(pzFrac(t/1.8+.3),0,.06,.45,.6)+q,0,1.6)*smooth(.05,.35,s.e)+.9*pulse(s.f,0,.02,.2,.34);
        pzRot(P.rattle,.16*amt*sin(t*53+1),.1*amt*sin(t*37),.2*amt*sin(t*41));
        if(P.eyes){
          const g=lerp(.2,1,smooth(.1,.4,s.e)), wide=g*(1+.25*pulse(s.f,0,.03,.2,.34)+.1*q);
          const shut=1-.88*pulse(pzFrac(t/3.2+.2),0,.03,.06,.1);
          P.eyes.scale[0]=P.eyes.scale[2]=wide; P.eyes.scale[1]=wide*shut;
          P.pupils.scale[0]=wide*(1-.45*q); P.pupils.scale[2]=wide; P.pupils.scale[1]=wide*shut;
          place(P.pupils,lerp(.2*clamp(3*sin(t*.9+.4),-1,1),.24,q),.09*clamp(3*sin(t*.7+2),-1,1)*(1-q),0);
        }
      }};

    // Milk bomb: hissing white jets from a split seam on the shoulder surge and
    // flutter, and a red pressure-cooker jiggler on the lid rocks and spins. On
    // high a second leak hisses out of phase and a milk drip runs down the can.
    const pzJets=(b,hi,d,tan)=>{
      for(let k=-1;k<=1;k++){
        const dir=[d[0]+.35*k*tan[0],d[1]-.12*Math.abs(k),d[2]+.35*k*tan[2]];
        const l=Math.hypot(dir[0],dir[1],dir[2]), u=[dir[0]/l,dir[1]/l,dir[2]/l], len=k?2.7:3.7;
        b.cylinder(.1,k?.36:.5,len,pzMilk,{rot:pzAim(u),seg:hi?7:5});
        for(let j=0;j<(hi?2:1);j++){
          const r=len+.45+.8*j;
          b.sphere(j?.17:.26,pzMilk,{pos:[u[0]*r,u[1]*r-.15*j-.1,u[2]*r],seg:hi?5:4,ring:3});
        }
      }
    };
    F.milkBomb={
      dress(A){
        if(!pzHeld(A))return;
        const P={};
        P.jets=ornament(A,'jets',(b,hi)=>pzJets(b,hi,[.766,.55,.643],[-.643,0,.766]),4.42,3.4,3.71,{unlit:true,glow:.4});
        P.jig=ornament(A,'jiggler',(b,hi)=>{
          const sg=hi?10:6;
          b.cylinder(.3,.3,.6,steel,{seg:hi?8:5});
          b.cylinder(.95,.78,.72,valveRed,{pos:[0,.45,0],seg:sg});
          b.cylinder(.5,.42,.4,steel,{pos:[0,1.15,0],seg:sg});
          b.sphere(.36,brass,{pos:[0,1.75,0],seg:hi?8:5,ring:hi?5:3});
          // Off-axis rocker lever so the spin reads.
          b.box(1.1,.16,.2,ink,{pos:[.95,.9,0]});
          b.sphere(.24,brass,{pos:[1.55,.9,0],seg:hi?6:4,ring:3});
        },2.35,9.36,0);
        if(A.hi){
          P.jetsB=ornament(A,'jetsB',b=>pzJets(b,true,[.985,.38,.174],[-.174,0,.985]),6.04,1,1.06,{unlit:true,glow:.4});
          P.drip=ornament(A,'drip',b=>{
            b.sphere(.3,pzMilk,{scale:[1,1.45,1],seg:7,ring:4});
            b.box(.24,1.5,.08,pzMilk,{pos:[0,.95,0],rot:[0,.87,0]});
          },4.79,2.3,4.02,{glow:.25});
        }
        A.pz=P;
      },
      move(A,s){
        const P=A.pz; if(!P)return;
        const t=s.t, q=s.charge, e=smooth(.2,.55,s.e);
        const hiss=.82+.12*sin(t*63)+.08*sin(t*97+2)+.05*sin(t*151+1), burst=pulse(s.f,0,.02,.1,.34);
        const spurtA=pulse(pzFrac(t/1.9),0,.05,.22,.45), spurtB=pulse(pzFrac(t/1.9+.5),0,.05,.22,.45);
        P.jets.scale.fill(max(.01,e*(.5+.4*spurtA+.55*q)*hiss+1.1*burst));
        pzRot(P.jets,.05*sin(t*7),0,.04*sin(t*9+1));
        if(P.jetsB){
          P.jetsB.scale.fill(max(.01,e*(.4+.45*spurtB+.5*q)*(1.64-hiss)+.9*burst));
          pzRot(P.jetsB,.05*sin(t*8+2),0,.05*sin(t*6));
        }
        const j=smooth(.1,.45,s.e)*(.35+.25*(1+sin(t*1.25))+.9*q)+1.2*burst;
        pzRot(P.jig,.13*j*sin(t*19+1.2),1.7*t+3*s.spin,.16*j*sin(t*23));
        place(P.jig,0,.12*j*Math.abs(sin(t*23))+2*pulse(s.f,0,.04,.12,.32),0);
        const d=P.drip;
        if(d){
          const u=pzFrac(t*.42+.3);
          d.visible=e>.5;
          place(d,0,-8.6*u*u,0);
          d.scale.fill(max(.01,smooth(0,.12,u)*(1-smooth(.86,1,u))*(.7+.4*u)));
        }
      }};

    // Tuna TNT (placed, never charged): the lit fuse throws a tumbling 3D
    // sparkler of needle sparks with periodic crackle pops, and embers arc
    // onto the lid. On high it adds a counter-tumbling crackle and rising smoke.
    // It lights on draw and flares when placed.
    const pzBurst=(b,n,l0,l1,r,cols)=>{
      for(let i=0;i<n;i++){
        const y=1-2*(i+.5)/n, rr=Math.sqrt(max(0,1-y*y)), a=i*2.399, d=[rr*cos(a),y,rr*sin(a)];
        b.cylinder(r,0,l0+(l1-l0)*((i*5)%3)/2,cols[i%cols.length],{pos:[d[0]*.45,d[1]*.45,d[2]*.45],rot:pzAim(d),seg:4});
      }
    };
    F.tunaTnt={
      dress(A){
        if(!pzHeld(A))return;
        const P={};
        P.sparks=ornament(A,'sparks',(b,hi)=>pzBurst(b,hi?11:8,1.5,2.5,.13,[yellow,white,ember]),-2.6,8.5,0,{unlit:true,glow:1});
        P.embers=ornament(A,'embers',b=>{
          const o=[[0,0,0],[.5,-.3,.4],[-.4,-.5,.2],[.2,.4,-.4],[.7,.2,-.1]];
          for(let i=0;i<5;i++)b.box(.32,.32,.32,i%2?ember:yellow,{pos:o[i],rot:[i,i*.7,i*1.3]});
        },-2.6,8.5,0,{unlit:true,glow:.9});
        if(A.hi){
          P.crackle=ornament(A,'crackle',b=>pzBurst(b,7,.9,1.5,.09,[white,yellow]),-2.6,8.5,0,{unlit:true,glow:1});
          P.smoke=ornament(A,'smoke',b=>{
            b.sphere(.7,pzSmoke,{seg:7,ring:5});
            b.sphere(.95,pzSmoke,{pos:[.45,1.3,.2],seg:7,ring:5});
            b.sphere(1.2,[.6,.58,.64],{pos:[-.2,2.9,-.1],seg:7,ring:5});
          },-2.9,9.4,0);
        }
        A.pz=P;
      },
      move(A,s){
        const P=A.pz; if(!P)return;
        const t=s.t, e=smooth(.12,.28,s.e), flash=pulse(s.e,.12,.18,.24,.42), flare=pulse(s.f,0,.02,.1,.34);
        const pop=pulse(pzFrac(t/.45),0,.02,.05,.15);
        P.sparks.scale.fill(max(.01,e*(.72+.22*sin(t*37)*sin(t*13.3+1)+.14*sin(t*61)+.35*pop)+.6*flash+1.1*flare));
        pzRot(P.sparks,t*6.3+.6*sin(t*31),t*9.7,t*4.1+.5*sin(t*23+1));
        if(P.crackle){
          P.crackle.scale.fill(max(.01,e*(.65+.3*sin(t*29+2)*sin(t*17.1)+.5*pop)+.5*flash+.9*flare));
          pzRot(P.crackle,-t*8.1,t*5.3+1,-t*11.2);
        }
        const em=P.embers, u=pzFrac(t*1.6+.2);
        em.visible=e>.3;
        place(em,-.6*u,1.6*u-7.5*u*u,2.4*u);
        pzRot(em,t*9,t*7,t*5);
        em.scale.fill(max(.01,(1-u)*(1+flare)));
        const sm=P.smoke;
        if(sm){
          const v=pzFrac(t*.5+.1);
          sm.visible=e>.3;
          place(sm,-1.2*v+.3*sin(t*1.3),3.6*v,0);
          sm.rot[1]=.7*t;
          sm.scale.fill(max(.01,e*smooth(0,.12,v)*(1-smooth(.7,1,v))*(.4+.9*v)));
        }
      }};

    // Fishbone boomerang: an exposed vertebra rotor in front of the centre rib
    // ratchets round in fifth-turn clicks, winds faster under charge and whips
    // two turns on release. The skull's lower jaw chatters, showing teeth. On
    // high there is a rear rotor on a marrow axle and glinting eyes.
    F.fishbone={
      dress(A){
        if(!pzHeld(A))return;
        const P={};
        P.wheel=ornament(A,'vertebra',(b,hi)=>{
          const disc=z=>{
            b.torus(.85,.3,pzBone,{pos:[0,0,z],rot:[PI/2,0,0],seg:hi?10:8,ring:hi?4:3});
            b.cylinder(.48,.48,.5,pzMarrow,{pos:[0,0,z-.25],rot:[PI/2,0,0],seg:hi?8:6});
            for(let i=0;i<5;i++){
              const a=i*TAU/5+PI/2;
              b.cylinder(.3,.13,1.55,pzBone,{pos:[1.02*cos(a),1.02*sin(a),z],rot:[0,0,a-PI/2],seg:hi?5:4});
              if(hi)b.sphere(.3,cream,{pos:[2.65*cos(a),2.65*sin(a),z],seg:5,ring:3});
              else b.box(.5,.5,.5,cream,{pos:[2.62*cos(a),2.62*sin(a),z],rot:[0,0,a]});
            }
          };
          disc(1.15);
          if(hi){ disc(-1.15); b.cylinder(.28,.28,2.3,pzMarrow,{pos:[0,0,-1.15],rot:[PI/2,0,0],seg:6}); }
        },0,-1.7,0);
        // Hinge sits just under the skull's lower edge (slope 0.315).
        P.jaw=ornament(A,'jaw',(b,hi)=>{
          const al=.315, ca=cos(al), sa=sin(al), at=(u,v,z)=>[u*ca-v*sa,u*sa+v*ca,z];
          b.box(4.3,.5,1.5,pzBone,{pos:at(2.15,-.05,0),rot:[0,0,al]});
          for(const z of hi?[-.42,.42]:[0])for(let i=0;i<4;i++)
            b.cylinder(.2,0,.55,snow,{pos:at(.95+.9*i,.18,z),rot:[0,0,al],seg:4});
          b.sphere(.42,pzBone,{seg:hi?7:5,ring:hi?4:3});
          b.sphere(.36,pzBone,{pos:at(4.3,-.05,0),seg:hi?6:5,ring:3});
        },3.35,-.95,0);
        if(A.hi)P.glint=ornament(A,'glint',b=>{
          for(const k of [-1,1])for(let i=0;i<2;i++)b.box(.13,.95,.05,snow,{pos:[0,0,1.44*k],rot:[0,0,i*PI/2]});
        },5.65,3.07,0,{unlit:true,glow:.9});
        A.pz=P;
      },
      move(A,s){
        const P=A.pz; if(!P)return;
        const t=s.t, q=s.charge, e=smooth(.05,.35,s.e);
        // The rotor has five-fold symmetry, so the step, whip and draw turns are seamless.
        const c=t*1.5+6*s.spin, f=pzFrac(c), step=(Math.floor(c)+smooth(0,.3,f))*TAU/5;
        P.wheel.rot[2]=-step-.07*wob(f-.3,40,12)+.05*q*sin(t*45)-2*TAU*smooth(0,.34,s.f)+TAU*(1-smooth(0,.5,s.e));
        const ph=pzFrac(t/1.4);
        const chat=pulse(ph,0,.03,.06,.1)+pulse(ph,.13,.16,.19,.23)+pulse(ph,.26,.29,.32,.38);
        P.jaw.rot[2]=-e*clamp(.04+.4*chat+.22*q*Math.abs(sin(t*28))+.4*pulse(s.f,0,.03,.12,.3),0,.4);
        if(P.glint){
          P.glint.rot[2]=3*t;
          P.glint.scale.fill(max(.01,e*(.75+.25*sin(t*5))+.6*pulse(s.f,0,.03,.12,.3)+.3*q));
        }
      }};

    // Litter (toy): a slotted pink litter scoop hinged on the back rim lifts and
    // sifts its clumps, then flings up like a catapult arm on release. Wavy lime
    // stink lines rise off the front of the bucket. On high, sifted grains rain
    // through the slots and a fly buzzes a figure eight.
    F.litter={toy:true,
      dress(A){
        if(A.host.name!=='toy')return;
        const P={};
        P.scoop=ornament(A,'scoop',(b,hi)=>{
          b.cylinder(.34,.34,1.7,steel,{pos:[0,0,-.85],rot:[PI/2,0,0],seg:hi?8:6});
          b.tube([[0,0,0],[1.6,.95,0],[3.45,.75,0]],[.26,.24,.22],pzScoop,{seg:hi?6:4});
          b.box(2.8,.18,2.8,pzScoop,{pos:[4.75,.5,0]});
          for(const k of [-1,1])b.box(2.8,.6,.16,pzScoop,{pos:[4.75,.75,1.4*k]});
          b.box(.16,.6,2.8,pzScoop,{pos:[6.1,.75,0]});
          if(hi)for(let i=0;i<3;i++)b.box(.16,.04,2.2,ink,{pos:[4.05+.7*i,.6,0]});
          const lumps=[[4.3,.95,-.55,.55],[5.15,1,.5,.6],[4.85,1.35,0,.48]];
          for(let i=0;i<3;i++){
            const L=lumps[i];
            b.sphere(L[3],i%2?pzLitter:[.62,.66,.5],{pos:[L[0],L[1],L[2]],scale:[1,.8,1],seg:hi?7:5,ring:hi?4:3});
          }
        },-3.1,10.25,0);
        P.stink=ornament(A,'stink',(b,hi)=>{
          const n=hi?10:7;
          // Built along local +X and turned upright, so the tube frame never flips.
          for(let k=0;k<3;k++){
            const p=[], r=[];
            for(let i=0;i<n;i++){
              const y=4.6*i/(n-1);
              p.push([y,1.6-1.6*k-.5*sin(y*2.1+k*1.3),.3*k-.3]); r.push(lerp(.22,.06,i/(n-1)));
            }
            b.tube(p,r,k===1?pzMint:pzStink,{seg:hi?4:3,rot:[0,0,PI/2]});
          }
        },0,10.3,2.5,{unlit:true,glow:.55});
        if(A.hi){
          P.fly=ornament(A,'fly',b=>{
            b.sphere(.4,ink,{scale:[1.25,.8,.85],seg:7,ring:4});
            b.sphere(.26,[.5,.1,.15],{pos:[.5,.05,0],seg:5,ring:3});
            for(const k of [-1,1])b.box(.75,.04,.5,ice,{pos:[-.15,.38,.32*k],rot:[.45*k,0,.15]});
          },0,13,1.2);
          P.grains=ornament(A,'grains',b=>{
            for(let i=0;i<6;i++)b.box(.24,.24,.24,pzLitter,{pos:[(i%3-1)*.6,-.5*Math.floor(i/2),i%2?.5:-.5]});
          },-3.1,10.25,0,{hidden:true});
        }
        A.pz=P;
      },
      move(A,s){
        const P=A.pz; if(!P)return;
        const t=s.t, q=s.charge, e=smooth(.05,.4,s.e);
        const c=pzFrac(t/2.6), lift=smooth(.05,.25,c)*(1-smooth(.75,.95,c)), shake=pulse(c,.25,.3,.68,.75);
        const th=max(0,e*(.42*lift+.04*sin(t*2)+.04)+.12*q+.9*(1-e)+1.5*pulse(s.f,0,.05,.13,.34));
        pzRot(P.scoop,.2*shake*sin(t*26)+.05*q*sin(t*50),.12*shake*sin(t*19),th);
        const sk=P.stink, u=pzFrac(t*.45), k=smooth(0,.15,u)*(1-smooth(.7,1,u));
        const big=smooth(.1,.5,s.e)*(1+.35*q+.6*pulse(s.f,0,.03,.15,.34));
        place(sk,0,1.6*u,0);
        pzRot(sk,0,.3*sin(t*2.3),.08*sin(t*1.7));
        sk.scale[0]=sk.scale[2]=max(.01,k*big); sk.scale[1]=max(.01,lerp(.55,1.15,u)*k*big);
        const fl=P.fly;
        if(fl){
          const w=2.1, flee=pulse(s.f,0,.3,.9,1);
          fl.visible=e>.4;
          place(fl,4.2*sin(w*t),sin(2*w*t+1)+.25*sin(t*13)+6*flee,2.2*sin(2*w*t)+4*flee);
          pzRot(fl,.45*sin(t*83),Math.atan2(-4.4*w*cos(2*w*t),4.2*w*cos(w*t)),.2*sin(t*71));
        }
        const gr=P.grains;
        if(gr){
          gr.visible=shake>.15 && th>.15;
          if(gr.visible){
            const v=pzFrac(t*3.1);
            place(gr,4.75*cos(th)-.4*sin(th),4.75*sin(th)+.4*cos(th)-.2-2.3*v,0);
            gr.rot[1]=4*t;
            gr.scale.fill(max(.01,1-v));
          }
        }
      }};
  }
  // Animal and melee weapons. All poses are based on absolute animation time.


  {
    const poseMint=[.62,1,.86], poseOrange=[.96,.6,.26],
      posePlank=[.7,.42,.2], poseSeam=[.5,.28,.12], poseRubber=[.85,.2,.4];
    const poseDiag=Math.SQRT1_2;
    const poseFrac=x=>x-Math.floor(x);
    // Ratchet count: whole steps plus an eased fraction (continuous, monotone).
    const poseTick=(x,ease)=>{ const k=Math.floor(x); return k+smooth(0,ease,x-k); };
    // Phase lag of a spin whose rate ramps linearly 0..1 over e=a..b, so
    // rate*(t-lag) is an absolute angle with no jump and no integration.
    const poseLag=(e,a,b)=>{
      const L=b-a;
      if (e<=a) return e;
      if (e>=b) return a+L/2;
      const u=e-a; return a+u-u*u/(2*L);
    };
    const poseStar=(b,n,ro,ri,d,col,o)=>{
      const p=[];
      for (let i=0;i<2*n;i++) { const r=i%2?ri:ro, a=PI/2+i*PI/n; p.push([r*cos(a),r*sin(a)]); }
      b.extrude(p,d,col,o);
    };
    // Helix along -Y from the origin.
    const poseCoil=(b,r,len,turns,per,tr,col,o)=>{
      const n=Math.round(turns*per), p=[];
      for (let i=0;i<=n;i++) { const a=i*TAU/per; p.push([r*cos(a),-len*i/n,r*sin(a)]); }
      b.tube(p,tr,col,o);
    };
    // bigPaw toe i: [x, y, tilt] as in toyart shapes.bigPaw.
    const poseToe=i=>[i*3.04,5.1-1.42*Math.abs(i),i*.23];
    // Kamikaze smoke ring: puffs out of the open tail, drifts up and away from the cat.
    const poseRing=(n,u,k)=>{
      n.visible=k>.02 && u<.92;
      if (!n.visible) return;
      const fade=smooth(.55,.92,u), g=k*(.5+.9*u);
      place(n,-1.3*u,1.6*u,2.8*u);
      n.scale[0]=g*(1-fade)+.001; n.scale[1]=n.scale[2]=g*(1-.5*fade);
    };
    // mintMist puff: leaves the spout tip and drifts forward along +X.
    const posePuff=(n,v,k,up)=>{
      const w=clamp((v-.05)/.75,0,1), sc=k*(.35+1.5*w)*smooth(0,.06,w)*(1-smooth(.6,1,w));
      n.visible=sc>.02;
      if (!n.visible) return;
      place(n,4.2*w,(.9+up)*w*w,.35*w);
      n.scale[0]=n.scale[1]=n.scale[2]=sc;
      n.rot[0]=2.2*w;
    };

    // Kater-Ass (payload host, model space at scale .79): twin afterburners
    // spool on draw with a cough, blip the throttle at idle, roar at launch;
    // a tabby-striped rudder wags like a tail; on high, flaperons run a
    // pre-flight check and throw a cheeky wing-waggle now and then.
    F.tomcatAce={
      dress(A){
        A.burn=ornament(A,'afterburner',(b,hi)=>{
          for (const z of [-2.72,2.72]) {
            const m=b.mark();
            b.cylinder(1.18,0,3.4,ember,{pos:[0,0,z],rot:[0,0,PI/2],seg:hi?10:7});
            b.paint(m,p=>p[0]>-.3?yellow:undefined);
            if (hi) {
              b.cylinder(.42,0,5.2,snow,{pos:[-.1,0,z],rot:[0,0,PI/2],seg:6});
              b.torus(1.3,.15,blue,{pos:[-.15,0,z],rot:[0,0,PI/2],seg:12,ring:3});
            }
          }
        },-8.45,0,0,{unlit:true,glow:.9,hidden:true});
        // Hinge on the fin's trailing edge, tilted back to match it.
        A.rudder=ornament(A,'tail rudder',b=>{
          b.extrude([[0,0],[0,4.2],[-1.3,4.35],[-2.3,3.5],[-1.9,.15]],.62,poseOrange,{sideCol:ink});
          for (const y of [1.3,2.7]) b.box(1.75,.38,.68,ink,{pos:[-.98,y,0]});
        },-7.1,3.15,0);
        A.rudder.rot[2]=.16;
        if (A.hi) {
          // Hinge is local X, chord local +Z; rot[1] lays X along each trailing edge.
          const flap=b=>{
            b.box(4.6,.24,1.25,cream,{pos:[0,0,.62]});
            b.box(4.6,.28,.3,berry,{pos:[0,0,1.12]});
          };
          A.ailL=ornament(A,'flaperon',flap,-8.27,-1.2,9);
          A.ailL.rot[1]=-1.751;
          A.ailR=ornament(A,'flaperon',flap,-8.27,-1.2,-9);
          A.ailR.rot[1]=-1.391;
        }
      },
      move(A,s){
        const lit=smooth(.08,.24,s.e), cough=pulse(s.e,.08,.13,.18,.42);
        const rev=pulse(poseFrac(s.t*.23),.05,.12,.22,.4), blast=pulse(s.f,0,.05,.45,.9);
        const len=lit*(.42+.2*rev)+.6*cough+.9*blast, fl=A.burn;
        fl.visible=len>.02;
        if (fl.visible) {
          fl.scale[0]=len*(1+.16*sin(s.t*37)+.09*sin(s.t*61+1.3));
          fl.scale[1]=fl.scale[2]=(.72+.3*clamp(len,0,1))*(.94+.06*sin(s.t*43));
          fl.emissive=.75+.25*max(cough,blast);
        }
        const chk=pulse(s.e,.4,.5,1.5,1.65), ph=(s.e-.4)*5.6, kick=wob(s.f,18,6);
        A.rudder.rot[1]=clamp(.3*sin(s.t*3.1)+.12*sin(s.t*8.3+.7)+.5*chk*sin(ph*1.3+1)+.55*kick,-.8,.8);
        if (A.ailL && A.ailR) {
          const wave=pulse(poseFrac(s.t*.16+.4),0,.05,.2,.27);
          const roll=.5*chk*sin(ph)+.4*wave*sin(s.t*15)+.08*sin(s.t*1.9)-.3*kick;
          const flap=.32*chk*max(0,-cos(ph))+.45*blast;
          A.ailL.rot[0]=clamp(flap+roll,-.7,.7);
          A.ailR.rot[0]=clamp(flap-roll,-.7,.7);
        }
      }};

    // Hound (toy): a brass wind-up key on the outer flank is cranked on draw,
    // then ratchets back a notch at a time while the dog idles and spins
    // loose when it runs. The bomb fuse lights with a flare and fizzes; on
    // high a bone tag swings under the chin and fuse smoke curls away.
    F.hound={toy:true,
      dress(A){
        A.winder=ornament(A,'wind-up key',(b,hi)=>{
          b.cylinder(.32,.32,1.1,steel,{rot:[PI/2,0,0],seg:8});
          b.cylinder(.55,.55,.3,brass,{pos:[0,0,.05],rot:[PI/2,0,0],seg:hi?10:8});
          b.box(.75,.55,.45,brass,{pos:[0,0,1.25]});
          for (const k of [-1,1]) b.torus(.78,.26,brass,{pos:[k*1.15,0,1.25],rot:[PI/2,0,0],seg:hi?12:8,ring:hi?5:3});
        },-1.8,.4,3.05);
        A.fizz=ornament(A,'sparkler',(b,hi)=>{
          b.sphere(.55,white,{seg:hi?8:6,ring:hi?5:4});
          const n=hi?8:6;
          for (let i=0;i<n;i++) b.box(.16,i%2?1.5:2.3,.16,i%2?ember:yellow,{rot:[i*.7,0,i*TAU/n]});
        },-5.2,9.9,0,{unlit:true,glow:1,hidden:true});
        if (A.hi) {
          A.tag=ornament(A,'bone tag',b=>{
            b.torus(.32,.09,brass,{pos:[0,-.3,0],rot:[PI/2,0,0],seg:8,ring:3});
            b.box(.5,1.3,.22,gold,{pos:[0,-1.35,0]});
            for (const x of [-.28,.28]) for (const y of [-.7,-2])
              b.sphere(.3,gold,{pos:[x,y,0],scale:[1,1,.55],seg:7,ring:4});
          },5,-.3,0);
          A.smoke=ornament(A,'fuse smoke',b=>{
            b.sphere(.55,cream,{seg:6,ring:4});
            b.sphere(.4,cream,{pos:[.5,.6,.2],seg:6,ring:4});
            b.sphere(.32,cream,{pos:[-.35,1.1,-.1],seg:6,ring:4});
          },-5.3,10.6,0,{glow:.2,hidden:true});
        }
      },
      move(A,s){
        const tk=poseFrac(s.t*1.7);
        A.winder.rot[2]=TAU*2.5*smooth(.12,.95,s.e)-poseTick(s.t*1.7,.22)*PI/3-TAU*5*smooth(0,1.3,s.f);
        place(A.winder,0,0,.12*pulse(tk,0,.04,.1,.24));
        const lit=smooth(.18,.34,s.e), flare=pulse(s.e,.18,.24,.3,.6), hiss=pulse(s.f,0,.05,.5,1);
        const sp=A.fizz, k=lit*(.72+.2*sin(s.t*31)+.12*sin(s.t*53+2)+.25*s.charge)+.8*flare+.7*hiss;
        sp.visible=k>.03;
        if (sp.visible) { sp.scale[0]=sp.scale[1]=sp.scale[2]=k; sp.rot[0]=s.t*7; sp.rot[2]=-s.t*11; }
        if (A.tag) {
          // Positive swing only: the chest face sits right behind the pivot.
          A.tag.rot[2]=clamp(.2+.16*sin(s.t*5.2)+.4*wob(s.e-.1,9,3)+.5*wob(s.f,12,4),-.1,.6);
          A.tag.rot[0]=.18*sin(s.t*3.7+.5);
        }
        const sm=A.smoke;
        if (sm) {
          const u=poseFrac(s.t*.9);
          sm.visible=lit>.05;
          if (sm.visible) { place(sm,.6*u,3*u,1.2*u); sm.scale[0]=sm.scale[1]=sm.scale[2]=lit*(.5+1.1*u)*sin(PI*u); }
        }
      }};

    // Trojan (toy): a strapped plank hatch on the outer flank creaks ajar,
    // swings up so two glowing eyes can peek out, then bangs shut. Draw opens
    // it wide; charge props it open; release slams it. High adds spoked
    // brass hubs on both axles that rock the horse back and forth.
    F.trojan={toy:true,
      dress(A){
        A.hold=ornament(A,'hatch frame',(b,hi)=>{
          b.box(2.9,2.6,.12,ink,{pos:[0,0,.22]});
          for (const k of [-1,1]) {
            b.box(3.3,.24,.3,brass,{pos:[0,k*1.42,.24]});
            b.box(.24,3.08,.3,brass,{pos:[k*1.57,0,.24]});
          }
          for (const x of [-.55,.55]) {
            b.sphere(.36,yellow,{pos:[x,.3,.3],scale:[1,1.15,.25],seg:hi?10:7,ring:hi?6:4});
            b.box(.13,.5,.04,ink,{pos:[x,.3,.38]});
          }
        },-2.5,.38,3.1,{glow:.4});
        // Hinge on the top edge; negative rot[0] swings the bottom outward.
        A.door=ornament(A,'hatch door',(b,hi)=>{
          b.box(3.3,2.95,.22,posePlank,{pos:[0,-1.48,.11]});
          for (const y of [-.55,-2.35]) b.box(3.42,.3,.28,ink,{pos:[0,y,.12]});
          b.torus(.38,.09,brass,{pos:[1.05,-1.45,.3],rot:[PI/2,0,0],seg:hi?10:6,ring:3});
          if (hi) for (const x of [-.55,.55]) b.box(.06,2.9,.24,poseSeam,{pos:[x,-1.48,.12]});
        },-2.5,1.88,3.5);
        if (A.hi) {
          const hub=b=>{
            for (const k of [-1,1]) {
              b.sphere(.45,brass,{pos:[0,0,k*3.55],scale:[1,1,.5],seg:8,ring:4});
              for (let i=0;i<2;i++) b.box(2.7,.3,.14,gold,{pos:[0,0,k*3.58],rot:[0,0,i*PI/2]});
            }
          };
          A.axleF=ornament(A,'axle',hub,3,-5,0);
          A.axleR=ornament(A,'axle',hub,-4,-5,0);
        }
      },
      move(A,s){
        const u=poseFrac(s.t*.34+.35);
        const peek=pulse(u,.55,.62,.8,.87), rattle=pulse(u,.42,.45,.5,.53)*.05*(1+sin(s.t*47));
        const intro=pulse(s.e,.3,.45,.9,.98), shut=pulse(s.f,0,.04,1.1,1.6);
        const bang=.16*Math.abs(wob(s.e-.98,30,7))+.18*Math.abs(wob(s.f,34,6));
        const open=max(1.15*peek,1.9*intro,s.charge)*(1-shut)+rattle+.05+.03*sin(s.t*2.1)+bang;
        A.door.rot[0]=-clamp(open,0,2);
        A.hold.emissive=.32+.3*max(peek,intro);
        if (A.axleF && A.axleR) {
          const r=-(.55*sin(s.t*1.6)+1.5*TAU*smooth(0,1,s.e)+3*TAU*smooth(0,1.5,s.f));
          A.axleF.rot[2]=r; A.axleR.rot[2]=r;
        }
      }};

    // Big Paw (toy, upright, pads on +z): vertical stomp language. Steel
    // claws slide out of the toes as it kneads, snap out on draw, stay out
    // when a target is locked; the pogo spring under the palm squashes on
    // every knead and boings after the strike. High adds impact streaks.
    F.bigPaw={toy:true,
      dress(A){
        A.claws=ornament(A,'claws',(b,hi)=>{
          for (const i of [-1.5,-.5,.5,1.5]) {
            const t=poseToe(i), dx=sin(t[2]), dy=cos(t[2]), at=(d,z)=>[t[0]+dx*d,t[1]+dy*d,z];
            b.tube([at(1.2,.5),at(2.6,.75),at(3.45,1.25),at(3.7,1.95)],[.5,.38,.2,.04],steel,{seg:hi?6:5});
          }
        },0,0,0,{hidden:true});
        A.coil=ornament(A,'pogo spring',(b,hi)=>{
          poseCoil(b,2.05,1.9,hi?3:2.5,hi?12:8,.3,valveRed,{seg:hi?6:4});
          b.cylinder(2.5,2.3,.4,ink,{pos:[0,-2.15,0],seg:hi?14:10});
          if (hi) b.cylinder(1.6,1.6,.4,brass,{pos:[0,-.2,0],seg:10});
        },0,-5,0);
        if (A.hi) A.thump=ornament(A,'stomp streaks',b=>{
          for (let i=0;i<6;i++) {
            const a=i*TAU/6+.26;
            b.box(1.3,.16,.3,white,{pos:[3.2*cos(a),0,3.2*sin(a)],rot:[0,-a,0]});
          }
        },0,-7.15,0,{unlit:true,glow:.7,hidden:true});
      },
      move(A,s){
        const w=.5-.5*cos(s.t*4.4), snap=pulse(s.e,.2,.26,.55,.8), hit=pulse(s.f,0,.03,.5,.9);
        const ext=clamp(max(smooth(.25,.85,w),snap,.9*s.lock,s.charge,hit),0,1)*smooth(.1,.22,s.e);
        const c=A.claws;
        c.visible=ext>.04;
        if (c.visible) place(c,.08*hit*sin(s.t*60),-1.6*(1-ext),-.8*(1-ext));
        const boing=wob(s.f,26,5), knead=w*smooth(.3,.6,s.e);
        const sy=clamp(1-.36*knead-.2*s.charge-.25*hit+.3*boing,.5,1.12);
        A.coil.scale[1]=sy;
        A.coil.scale[0]=A.coil.scale[2]=1+.12*(1-sy);
        const T=A.thump;
        if (T) {
          const q=max(.6*smooth(.85,.99,knead),1.4*hit);
          T.visible=q>.03;
          if (T.visible) {
            place(T,0,2.15*(1-sy),0);
            T.scale[0]=T.scale[2]=.8+.6*q; T.scale[1]=q;
            T.rot[1]=.4*hit;
          }
        }
      }};

    // Paw Swipe (equipment host, points +X): lateral slap language. A
    // toothed cocking ratchet round the cuff clicks one tooth at a time,
    // winds a full turn on draw, dry-fires in a cheeky practice slap every
    // few seconds and unwinds on the real slap, which throws a white swoosh
    // fan round the fingertips. High adds the arm spring and a clicking pawl.
    F.pawSwipe={
      dress(A){
        A.cog=ornament(A,'cocking ratchet',(b,hi)=>{
          b.torus(4.25,.28,steel,{rot:[0,0,PI/2],seg:hi?24:16,ring:hi?5:3});
          for (let i=0;i<10;i++) {
            const a=i*TAU/10;
            b.box(.7,.75,.62,i%2?brass:brassLight,{pos:[0,4.72*cos(a),4.72*sin(a)],rot:[a,0,0]});
          }
        },2.3,0,0);
        A.swoosh=ornament(A,'slap swoosh',(b,hi)=>{
          for (const y of [-3,0,3]) {
            const p=[], R=11.6-Math.abs(y)*.35;
            for (let i=0;i<=5;i++) { const a=i*.17; p.push([R*cos(a),y*(1-i*.08),R*sin(a)]); }
            b.tube(p,[.55,.48,.38,.26,.14,.03],white,{seg:hi?5:4});
          }
        },2.2,0,0,{unlit:true,glow:.8,hidden:true});
        if (A.hi) {
          A.spring=ornament(A,'arm spring',b=>{
            poseCoil(b,4.05,2.35,3,10,.26,coral,{seg:5,rot:[0,0,-PI/2]});
          },.55,0,0);
          A.pawl=ornament(A,'pawl',b=>{
            b.box(1.6,.26,.4,ink,{pos:[.62,.51,0],rot:[0,0,.69]});
            b.cylinder(.3,.3,.7,brass,{pos:[0,0,-.35],rot:[PI/2,0,0],seg:8});
            b.box(.5,.55,.5,ink,{pos:[0,-.3,0]});
          },1.15,4.2,0);
        }
      },
      move(A,s){
        const step=TAU/10, tu=poseFrac(s.t*2.4), cock=smooth(.1,.9,s.e);
        const pu=poseFrac(s.t*.23+.1), prac=pulse(pu,0,.025,.08,.2)*cock;
        const hit=pulse(s.f,0,.03,.14,.32), rel=pulse(s.f,0,.03,.6,1.5);
        A.cog.rot[0]=poseTick(s.t*2.4,.16)*step+TAU*cock+TAU*smooth(.6,1.5,s.f)
          -2*TAU*smooth(0,.3,s.f)-2*step*smooth(0,.03,pu);
        const sw=max(hit,.55*prac), w=A.swoosh;
        w.visible=sw>.02;
        if (w.visible) {
          const lead=hit>=.55*prac ? smooth(0,.1,s.f) : smooth(0,.07,pu);
          w.rot[1]=-.7*(1-lead);
          w.scale[1]=sw; w.scale[0]=w.scale[2]=.55+.5*sw;
          w.emissive=.5+.5*sw;
        }
        if (A.spring) {
          const tension=cock*(1-rel)*(.9+.1*pulse(tu,0,.05,.1,.25));
          A.spring.scale[0]=clamp(1-.42*tension+.3*wob(s.f,28,5),.5,1.3);
        }
        if (A.pawl) A.pawl.rot[2]=.32*pulse(tu,0,.06,.1,.2)+.25*pulse(pu,0,.01,.03,.08)+.3*Math.abs(wob(s.f,40,9));
      }};

    // Wool (toy): two knitting needles stuck crosswise in the ball clack
    // tip to tip and stab in and out in counter-phase. On draw they plunge
    // in; on the throw they splay wide. High adds a jingle bell on the end
    // of the loose strand that swings in time with the stitches.
    F.wool={toy:true,
      dress(A){
        const needle=(shaft,knob)=>(b,hi)=>{
          b.cylinder(.15,.25,7.4,shaft,{seg:6});
          b.cylinder(.36,.36,.35,ink,{pos:[0,7.1,0],seg:6});
          b.sphere(.62,knob,{pos:[0,7.75,0],seg:hi?9:6,ring:hi?6:4});
        };
        A.needleA=ornament(A,'needle A',needle(brassLight,coral),-1.5,3,.7);
        A.needleB=ornament(A,'needle B',needle(steel,blue),1.5,3,-.7);
        A.needleA.rot[2]=-.4; A.needleB.rot[2]=.4;
        if (A.hi) A.bell=ornament(A,'jingle bell',b=>{
          b.torus(.3,.09,brass,{pos:[0,-.25,0],rot:[PI/2,0,0],seg:8,ring:3});
          b.sphere(.9,gold,{pos:[0,-1.35,0],seg:10,ring:7});
          b.box(1.2,.12,1.9,ink,{pos:[0,-1.75,0]});
        },-5.2,-4.4,4);
      },
      move(A,s){
        const c=.5+.5*sin(s.t*7.6), clack=c*c*(3-2*c), bob=sin(s.t*3.8);
        const drop=3.4*(1-smooth(.05,.3,s.e)), stab=wob(s.e-.3,26,8);
        const spl=pulse(s.f,0,.05,.35,.8)+.3*wob(s.f,14,5), amp=.17*(1+.4*s.charge);
        const na=A.needleA, nb=A.needleB;
        na.rot[2]=-.4+amp*clack-.5*spl; nb.rot[2]=.4-amp*clack+.5*spl;
        na.rot[0]=.1*bob+.12*stab; nb.rot[0]=-.1*sin(s.t*3.8+.9)-.12*stab;
        place(na,0,drop+.3*bob,0); place(nb,0,drop-.3*bob,0);
        if (A.bell) {
          A.bell.rot[2]=clamp(.3*sin(s.t*3.8)+.5*wob(s.e-.3,11,4)+.7*wob(s.f,10,3.5),-.9,.9);
          A.bell.rot[0]=.22*sin(s.t*2.9+.6);
        }
      }};

    // Slugger (toy, bat at 45 degrees): a striped weighted batting donut
    // clunks onto the barrel on draw, shuffles and spins with the batter's
    // waggle, rides up to the sweet spot with charge and slams the end on
    // the swing. A POW star bursts at the sweet spot (plus a gleam every few
    // seconds); high adds follow-through swoosh arcs.
    F.slugger={toy:true,
      dress(A){
        A.donut=ornament(A,'bat donut',(b,hi)=>{
          const t=new Builder();
          t.torus(3.52,.6,ink,{seg:hi?24:14,ring:hi?6:4});
          t.paint(0,p=>((Math.atan2(p[2],p[0])+PI)/TAU*8|0)%2 ? coral : undefined);
          b.merge(t,{rot:[0,0,-PI/2]});
        },2.9,3.9,0);
        A.donut.rot[2]=PI/4;
        A.pow=ornament(A,'pow star',b=>{
          poseStar(b,8,2.3,1.05,.3,yellow);
          poseStar(b,8,1.2,.55,.34,white,{rot:[0,0,PI/8]});
        },8.9,4.6,1.6,{unlit:true,glow:1,hidden:true});
        if (A.hi) A.whoosh=ornament(A,'follow-through',b=>{
          for (const r of [10.5,12.8,15]) {
            const p=[];
            for (let i=0;i<=5;i++) { const a=.72-i*.13; p.push([r*cos(a),r*sin(a),0]); }
            b.tube(p,[.5,.42,.33,.24,.14,.04],white,{seg:4});
          }
        },-5,-4,1.2,{unlit:true,glow:.8,hidden:true});
      },
      move(A,s){
        const q=s.charge, wag=.6+.45*sin(s.t*2.2)+.2*sin(s.t*5.3+1);
        const hit=pulse(s.f,0,.02,.2,.55), bounce=wob(s.f-.02,20,6), clunk=wob(s.e-.35,24,7);
        const k=clamp(lerp(lerp(wag,4,q),4.3,hit)+.35*clunk,0,4.3)*smooth(.05,.35,s.e);
        const d=A.donut;
        place(d,k*poseDiag,k*poseDiag,0);
        d.rot[0]=s.t*1.4+TAU*smooth(0,.7,s.f)+.5*q*sin(s.t*9);
        d.rot[1]=.06*bounce+.04*q*sin(s.t*23);
        const pw=pulse(s.f,0,.025,.16,.32), gl=pulse(poseFrac(s.t*.31+.2),0,.03,.06,.13);
        const full=q>.97 ? .5+.1*sin(s.t*20) : 0, ps=max(1.3*pw,.38*gl,full), st=A.pow;
        st.visible=ps>.02;
        if (st.visible) { st.scale[0]=st.scale[1]=st.scale[2]=ps; st.rot[2]=1.2*s.t+2*pw; }
        const wh=A.whoosh;
        if (wh) {
          const sw=pulse(s.f,0,.02,.12,.3);
          wh.visible=sw>.02;
          if (wh.visible) {
            wh.rot[2]=.3*(1-smooth(0,.12,s.f));
            wh.scale[0]=wh.scale[1]=.7+.3*sw; wh.scale[2]=.3+.7*sw;
          }
        }
      }};

    // Kamikaze (toy rocket): a three-blade nose prop sputters, spins up on
    // draw and whirls; red headband tails knotted on the ring flutter and
    // whip; on high the open tail coughs smoke rings out to the side.
    F.kamikaze={toy:true,
      dress(A){
        A.prop=ornament(A,'nose prop',(b,hi)=>{
          b.cylinder(1.05,0,1.5,red,{rot:[0,0,-PI/2],seg:hi?10:7});
          for (let i=0;i<3;i++) {
            const t=new Builder();
            t.box(.2,3.3,.9,wood,{pos:[.3,2.05,0],rot:[0,.42,0]});
            t.paint(0,p=>p[1]>3.1?yellow:undefined);
            b.merge(t,{rot:[i*TAU/3,0,0]});
          }
        },10,0,0);
        A.band=ornament(A,'headband tails',(b,hi)=>{
          b.sphere(.62,red,{scale:[1.1,.8,1],seg:hi?8:6,ring:hi?5:4});
          const tail=[[0,.28],[-1.6,.5],[-3.2,.12],[-4.9,.46],[-5.5,.15],[-5.2,-.15],
            [-5.6,-.5],[-4.6,-.45],[-3.1,-.42],[-1.5,-.22],[0,-.28]];
          b.extrude(tail,.12,red,{pos:[0,0,.32],rot:[0,.12,-.05],sideCol:hullDark});
          b.extrude(tail,.12,red,{pos:[0,0,-.32],rot:[0,-.12,.08],sideCol:hullDark});
        },-.3,4.15,0);
        if (A.hi) {
          const ring=b=>{ b.torus(1.5,.42,cream,{rot:[0,0,PI/2],seg:14,ring:5}); };
          A.puffA=ornament(A,'smoke ring',ring,-7.6,0,0,{glow:.25,hidden:true});
          A.puffB=ornament(A,'smoke ring',ring,-7.6,0,0,{glow:.25,hidden:true});
        }
      },
      move(A,s){
        A.prop.rot[0]=21*(s.t-poseLag(s.e,.15,.85))+.9*pulse(s.e,.1,.13,.16,.26)+TAU*3*smooth(0,1,s.f);
        const bd=A.band, whip=wob(s.e-.1,9,3), str=pulse(s.f,0,.05,.6,1);
        bd.rot[0]=.28*sin(s.t*8.3)+.1*sin(s.t*13.7)+.4*whip;
        bd.rot[2]=-.06+.1*sin(s.t*6.1)+.25*whip-.1*str;
        bd.scale[0]=1+.08*sin(s.t*11)+.25*str;
        bd.scale[1]=1+.25*sin(s.t*9.4+1);
        if (A.puffA && A.puffB) {
          const k=smooth(.15,.5,s.e)*.8+.6*pulse(s.e,.1,.14,.2,.4)+.8*pulse(s.f,0,.05,.4,.8);
          poseRing(A.puffA,poseFrac(s.t*.75),k);
          poseRing(A.puffB,poseFrac(s.t*.75+.5),k);
        }
      }};

    // Mint Mist (toy bottle): a brass atomiser on the cap with a rubber
    // squeeze bulb hanging on the outer side. The bulb squashes rhythmically
    // and each squeeze puffs a mint cloud from the spout; the throw is a
    // triple-size burst. High adds a lingering second puff and fresh glints.
    F.mintMist={toy:true,
      dress(A){
        A.atomizer=ornament(A,'atomiser',(b,hi)=>{
          b.box(.95,.95,.95,brass);
          b.cylinder(.3,.22,1.5,brassLight,{pos:[.4,0,0],rot:[0,0,-PI/2],seg:hi?8:6});
          if (hi) b.sphere(.3,ink,{pos:[1.95,0,0],seg:6,ring:4});
          b.tube([[.1,0,.5],[-.1,-.05,2.6],[-.7,-.65,4.4],[-1.5,-1.65,5.4],[-1.95,-2.05,5.85]],.24,poseRubber,{seg:hi?6:4});
          b.sphere(1.35,coral,{pos:[-2.1,-3.3,5.95],scale:[1,1.12,1],seg:hi?12:8,ring:hi?8:6});
          b.cylinder(.42,.32,.5,poseRubber,{pos:[-2,-2.15,5.88],seg:hi?8:6});
        },3.1,4.25,0);
        const cloud=(b,hi)=>{
          b.sphere(.7,poseMint,{seg:hi?7:6,ring:hi?5:4});
          b.sphere(.55,snow,{pos:[.6,.35,.3],seg:hi?7:6,ring:hi?5:4});
          b.sphere(.5,poseMint,{pos:[.4,-.35,-.35],seg:hi?7:6,ring:hi?5:4});
          if (hi) b.sphere(.45,snow,{pos:[1,.1,-.1],seg:7,ring:5});
        };
        A.mist=ornament(A,'mint puff',cloud,5.35,4.25,0,{unlit:true,glow:.55,hidden:true});
        if (A.hi) {
          A.mist2=ornament(A,'mint puff',cloud,5.35,4.25,0,{unlit:true,glow:.55,hidden:true});
          A.fresh=ornament(A,'fresh glints',b=>{
            poseStar(b,4,.95,.25,.12,white,{pos:[-3.4,1.2,.8]});
            poseStar(b,4,.75,.2,.12,poseMint,{pos:[3.2,1.9,-.6]});
            poseStar(b,4,.6,.17,.12,white,{pos:[.2,3,1.2],rot:[0,0,.4]});
          },0,7.2,0,{unlit:true,glow:.9,hidden:true});
        }
      },
      move(A,s){
        const v=poseFrac(s.t*.8), on=smooth(.3,.5,s.e), burst=pulse(s.f,0,.04,.15,.42);
        const p=max(pulse(v,0,.07,.14,.36)*on,burst), at=A.atomizer;
        at.scale[0]=1+.06*p; at.scale[1]=1-.18*p;
        at.rot[2]=.04*p;
        const m=A.mist;
        posePuff(m,v,on*(1+.4*s.charge),0);
        if (burst>.02) {
          const fw=smooth(0,.4,s.f);
          m.visible=true;
          place(m,5.5*fw,.8*fw,0);
          m.scale[0]=m.scale[1]=m.scale[2]=.6+2.4*burst;
          m.rot[0]=3*fw;
        }
        if (A.mist2) posePuff(A.mist2,poseFrac(v-.22),.6*on,1);
        const fr=A.fresh;
        if (fr) {
          const tw=max(pulse(poseFrac(s.t*.55),0,.08,.18,.4),p)*on;
          fr.visible=tw>.03;
          if (fr.visible) { fr.scale[0]=fr.scale[1]=fr.scale[2]=.3+.8*tw; fr.rot[2]=.15*sin(s.t*1.3); }
        }
      }};
  }
  // Utility gear. Reels, hinges, springs and releases are independent of charge.

  {
    const pzFloor=Math.floor, pzAbs=Math.abs, pzMin=Math.min;
    const pzFrac=x=>x-pzFloor(x);
    const pzFired=s=>s.count>0 ? 1 : 0;
    // CCW star outline in XY: n tips, outer R, inner r.
    const pzStar=(n,R,r)=>{
      const p=[];
      for (let i=0;i<2*n;i++) { const a=PI/2+i*PI/n, q=i%2 ? r : R; p.push([q*cos(a),q*sin(a)]); }
      return p;
    };
    const pzWire=[.8,.82,.86], pzCheese=[1,.8,.24], pzRind=[.9,.6,.12],
      pzCard=[.71,.4,.215], pzCardSkin=[.91,.67,.37], pzCardTape=[1,.89,.6], pzFoldTooth=[1,.79,.49],
      pzCardBrown=[.52,.25,.13], pzCardTan=[.87,.55,.27], pzCardInner=[.66,.42,.2], pzTape=[1,.76,.3],
      pzSignal=[.43,1,1], pzLilac=[.75,.55,1], pzDream=[.6,1,.95], pzPlum=[.42,.3,.8],
      pzLevel=[.62,1,.45], pzDirt=[.45,.27,.13], pzDirtDark=[.3,.17,.09], pzEye=[.75,1,.3],
      pzMilk=[1,.94,.79], pzPink=[1,.19,.39], pzSky=[.18,.71,.99], pzRocket=[.93,.24,.2],
      pzFlameCore=[1,.95,.55], pzSteelDark=[.31,.37,.47];

    // ---------------------------------------------------------------- mouseTrap
    // Clockwork steel mouse on a snap board (payload host, offset [5,2,0]).
    // A wire snap bail on a hinge pin is cocked on draw, twitches every ~1.8 s
    // as if something nibbles, and slams across on release with a bounce.
    // A wind-up key on both flanks ticks round; it unwinds on release.
    // lo: bail 64 + key 136 = 200 tris. hi: bail 284 + key 136 + bait 80 + snap 60.
    const PZ_KEY=[[-.3,0],[-1,-1.3],[-.6,-1.9],[0,-1.5],[.6,-1.9],[1,-1.3],[.3,0],[1,1.3],[.6,1.9],[0,1.5],[-.6,1.9],[-1,1.3]];
    // Forward lurch then a small settle, once per cycle; zero at the seam.
    const pzNibble=t=>{ const w=wob(pzFrac(t*.55)/.55,26,7); return w>0 ? w : .3*w; };
    F.mouseTrap={
      dress(A) {
        A.bail=ornament(A,'bail',(b,hi)=>{
          b.tube([[0,0,-3.6],[6.9,0,-3.6],[7.4,0,-3.1],[7.4,0,3.1],[6.9,0,3.6],[0,0,3.6]],.22,pzWire,{seg:hi?6:4});
          b.cylinder(.34,.34,8,steel,{pos:[0,0,-4],rot:[PI/2,0,0],seg:hi?8:6});
          if (hi) for (const k of [-1,1]) {
            const coil=[];
            for (let i=0;i<=12;i++) coil.push([.55*cos(i*1.05),.55*sin(i*1.05),k*(2.25+i*.09)]);
            b.tube(coil,.12,brass,{seg:4});
          }
        },-.4,-1.05,0);
        A.key=ornament(A,'windkey',b=>{
          for (const k of [-1,1]) {
            b.cylinder(.17,.17,1.15,brass,{pos:[0,0,k*2.15],rot:[k*PI/2,0,0],seg:6});
            b.extrude(PZ_KEY,.3,brassLight,{pos:[0,0,k*3.32],scale:[.8,.8,1],sideCol:brass});
          }
        },.55,2.3,0);
        if (A.hi) {
          A.bait=ornament(A,'bait',b=>{
            b.box(2.3,.16,2.7,brass,{pos:[1.15,.08,0]});
            b.extrude([[0,0],[1.7,0],[0,1.05]],1.5,pzCheese,{pos:[.45,.16,0],sideCol:pzRind});
            for (const k of [-1,1]) b.sphere(.2,pzRind,{pos:[.75,.5,k*.72],scale:[1,1,.4],seg:5,ring:3});
          },4.1,-1.25,0);
          A.snap=ornament(A,'snap',b=>{
            b.extrude(pzStar(8,1.7,.6),.24,yellow,{sideCol:white});
          },7.25,-.45,0,{unlit:true,glow:1,hidden:true});
        }
      },
      move(A,s) {
        const fired=pzFired(s), set=smooth(.08,.34,s.e), nib=pzNibble(s.t)*set;
        const snapped=fired*smooth(0,.045,s.f)*(1-smooth(.8,1.1,s.f));
        // Cocked at 1.9 rad (raised back, clear of ears and tail); sprung at .07.
        let a=lerp(.07,1.9,set)-.32*nib+.025*set*sin(s.t*47)+.12*wob(s.e-.34,30,9);
        a=lerp(clamp(a,.07,2.05),.07+.32*pzAbs(wob(s.f-.045,34,11)),snapped);
        A.bail.rot[2]=a;
        const tick=s.t*2.2;
        A.key.rot[2]=-(pzFloor(tick)+smooth(0,.3,pzFrac(tick)))*PI/4+.12*nib
          +3*TAU*(1-smooth(0,.45,s.e))+4*TAU*fired*smooth(0,.3,s.f);
        if (A.bait) A.bait.rot[2]=.14*nib+.5*fired*pulse(s.f,.02,.05,.25,.45)+.1*wob(s.e-.3,25,8);
        const st=A.snap;
        if (st) {
          const u=s.f-.04;
          st.visible=fired>0 && u>=0 && u<.22;
          if (st.visible) {
            const k=.5+5.5*u;
            st.scale[0]=st.scale[1]=st.scale[2]=k;
            st.rot[2]=2.5*u;
            st.alpha=1-smooth(.1,.22,u);
          }
        }
      }};

    // ----------------------------------------------------------------- roboVac
    // Held model is the detonator remote (root, art space). A telescoping whip
    // springs out of the antenna ball on draw and sways; signal arcs ping off
    // the tip and burst on release. Hi: side-brush spinners on both faces.
    // lo: whip 92 + ping 108 = 200. hi: whip 116 + ping 108 + brush 184.
    const PZ_LEAN=-.403; // the baked antenna leans this far towards +x
    F.roboVac={art:true,
      dress(A) {
        A.whip=ornament(A,'whip',(b,hi)=>{
          b.cylinder(.32,.26,.55,ink,{pos:[0,.82,0],seg:hi?8:6});
          b.tube([[0,1.3,0],[0,3.5,0],[0,5.7,0]],[.17,.13,.09],steel,{seg:hi?6:4});
          b.sphere(.34,pzSignal,{pos:[0,5.85,0],seg:hi?8:6,ring:4});
        },3.88,10.43,0,{glow:.3});
        A.whip.rot[2]=PZ_LEAN;
        A.ping=ornament(A,'signal',b=>{
          for (let i=0;i<3;i++) {
            const r=1.8+.95*i, path=[];
            for (let j=0;j<=6;j++) { const a=1.17-.8+j*.8/3; path.push([r*cos(a),r*sin(a),0]); }
            b.tube(path,.13+.03*i,i%2 ? rose : pzSignal,{seg:3});
          }
        },3.88,10.43,0,{unlit:true,glow:.9});
        if (A.hi) A.brush=ornament(A,'brush',b=>{
          for (const k of [-1,1]) {
            b.cylinder(.42,.42,.5,ink,{pos:[0,0,k*1.72],rot:[k*PI/2,0,0],seg:8});
            for (let i=0;i<3;i++) {
              const a=i*TAU/3;
              b.box(.75,.17,.12,i ? rose : brass,{pos:[.45*cos(a),.45*sin(a),k*2.2],rot:[0,0,a]});
              b.extrude([[0,0],[.45,-.26],[.45,.26]],.1,cream,{pos:[.78*cos(a),.78*sin(a),k*2.2],rot:[0,0,a-.5]});
            }
          }
        },1.3,-2.3,0);
      },
      move(A,s) {
        const out=smooth(.05,.3,s.e), fired=pzFired(s);
        const w=A.whip;
        w.rot[2]=PZ_LEAN+.2*sin(s.t*3.1)+.09*sin(s.t*7.3+1)+.35*wob(s.e-.3,22,6)+.55*wob(s.f,26,6);
        w.rot[0]=.12*sin(s.t*2.3+.7)+.2*wob(s.f,19,6);
        w.scale[1]=max(.05,lerp(.15,1,out)+.12*wob(s.e-.3,30,8));
        const p=A.ping, burst=fired>0 && s.f<.34;
        p.visible=out>.3;
        if (p.visible) {
          const u=pzFrac(s.t*1.25);
          const k=burst ? .7+2.8*smooth(0,.34,s.f) : .55+.9*u;
          p.scale[0]=p.scale[1]=p.scale[2]=k;
          p.alpha=burst ? 1-smooth(.12,.34,s.f) : smooth(0,.12,u)*(1-smooth(.55,1,u));
          p.emissive=burst ? 1 : .85;
        }
        if (A.brush) A.brush.rot[2]=-(5*s.t+3*TAU*(1-smooth(0,.4,s.e))+6*TAU*fired*smooth(0,.3,s.f));
      }};

    // ---------------------------------------------------------------- teleport
    // Cat-eared sleep portal ('equipment' host, offset [0,1.2,0]; ring centre
    // [4,3,0] in the XY plane). A counter-rotating dream vortex on both faces
    // irises in on draw, tightens on a marked target and collapses on release.
    // Zzz glyphs drift off the top (they fade once a target is marked).
    // Hi: a swaying nightcap on the right ear and a release flash.
    // lo: vortex 216 + zzz 108 = 324. hi: vortex 288 + zzz 108 + cap 188 + flash 60.
    const PZ_Z=[[0,1.25],[1.1,1.25],[0,.35],[0,0],[1.6,0],[1.6,.35],[.5,.35],[1.6,1.25],[1.6,1.6],[0,1.6]];
    F.teleport={
      dress(A) {
        A.vortex=ornament(A,'vortex',(b,hi)=>{
          for (const k of [-1,1]) for (let i=0;i<3;i++) {
            const path=[];
            for (let j=0;j<=6;j++) { const r=.55+.56*j, a=i*TAU/3-.62*j; path.push([r*cos(a),r*sin(a),k*.78]); }
            b.tube(path,[.1,.17,.23,.26,.23,.17,.1],i ? pzDream : snow,{seg:hi?4:3});
          }
        },4,3,0,{glow:.55});
        A.zzz=ornament(A,'zzz',b=>{
          const at=[[0,0,.62],[-1.1,1.7,.85],[-2.5,3.7,1.1]];
          for (let i=0;i<3;i++) {
            const q=at[i];
            b.extrude(PZ_Z,.42,i===1 ? snow : pzLilac,{pos:[q[0]-.8*q[2],q[1]-.8*q[2],0],scale:[q[2],q[2],1],sideCol:pzPlum});
          }
        },4.4,12,0,{glow:.45});
        if (A.hi) {
          A.cap=ornament(A,'nightcap',b=>{
            b.torus(1.42,.34,snow,{seg:10,ring:4});
            b.cylinder(1.45,.3,3.1,pzPlum,{seg:9});
            b.tube([[0,3,0],[.8,3.7,0],[1.7,3.4,0],[2.15,2.5,0]],[.32,.26,.2,.16],pzPlum,{seg:4});
            b.sphere(.62,snow,{pos:[2.2,2.1,0],seg:6,ring:4});
          },9.88,10.77,0);
          A.cap.rot[2]=-.4636;
          A.flash=ornament(A,'flash',b=>{
            b.extrude(pzStar(8,3.9,1.1),.2,white,{sideCol:pzDream});
          },4,3,0,{unlit:true,glow:1,hidden:true});
        }
      },
      move(A,s) {
        const fired=pzFired(s), open=smooth(.05,.35,s.e), lock=s.lock;
        const blink=fired*pulse(s.f,0,.09,.13,.3);
        const v=A.vortex;
        v.rot[2]=-2.2*s.t-1.5*TAU*(1-open)-4*TAU*fired*smooth(0,.3,s.f);
        const k=open*(1-.92*blink)*(1+.12*lock+.05*sin(s.t*4)+.04*lock*sin(s.t*11));
        v.scale[0]=v.scale[1]=max(k,.01); v.scale[2]=1;
        v.visible=k>.02;
        v.emissive=.55+.3*lock+.4*blink;
        const z=A.zzz, u=pzFrac(s.t*.45), puff=fired*smooth(0,.25,s.f);
        place(z,-.8*u-1.5*puff,2.2*u+2*puff,0);
        const kz=(.7+.5*u)*(1+puff)*smooth(.15,.4,s.e);
        z.scale[0]=z.scale[1]=z.scale[2]=max(kz,.01);
        z.rot[2]=.15*sin(s.t*2.1);
        z.alpha=smooth(0,.15,u)*(1-smooth(.7,1,u))*(1-puff)*(1-.6*lock);
        z.visible=z.alpha>.02 && kz>.02;
        const c=A.cap;
        if (c) {
          c.rot[2]=-.4636+.1*sin(s.t*2.3)+.22*wob(s.e-.2,16,5)+.3*wob(s.f,20,5);
          c.rot[0]=.08*sin(s.t*1.7+.5);
          c.scale[1]=1+.05*sin(s.t*1.4);
        }
        const fl=A.flash;
        if (fl) {
          fl.visible=fired>0 && s.f<.3;
          if (fl.visible) {
            const kk=.15+1.1*smooth(0,.3,s.f);
            fl.scale[0]=fl.scale[1]=kk; fl.scale[2]=1;
            fl.rot[2]=-4*s.f;
            fl.alpha=1-smooth(.12,.3,s.f);
          }
        }
      }};

    // --------------------------------------------------------------- yarnSwing
    // Yarn ball (root, centre [2,2,0], r 5.83). A brass reel on the ball axis:
    // spoked flange, hub and crank on +z, flush hub cap on -z (cat side). It
    // cranks with a hand-turned hitch, winds on draw, pays out on release.
    // A loose yarn end dangles under the front and swings like a pendulum.
    // The line and the 'claw knot' hook are left completely alone.
    // Hi: lint motes shed off the top, puffing out on release.
    // lo: reel 236 + loose end 76 = 312. hi: reel 344 + loose end 96 + fluff 150.
    F.yarnSwing={art:true,
      dress(A) {
        A.reel=ornament(A,'reel',(b,hi)=>{
          const sg=hi ? 10 : 8;
          b.cylinder(.85,.85,.95,brass,{pos:[0,0,5.5],rot:[PI/2,0,0],seg:sg});
          b.torus(2.9,.2,brassLight,{pos:[0,0,6.2],rot:[PI/2,0,0],seg:hi?16:10,ring:3});
          for (let i=0;i<3;i++) { const a=i*TAU/3; b.box(2.2,.26,.2,brass,{pos:[1.75*cos(a),1.75*sin(a),6.2],rot:[0,0,a]}); }
          b.box(3.9,.5,.36,ink,{pos:[1.75,0,6.6]});
          b.cylinder(.4,.32,1.3,wood,{pos:[3.6,0,6.6],rot:[PI/2,0,0],seg:sg-1});
          if (hi) b.sphere(.46,berry,{pos:[3.6,0,8],seg:6,ring:4});
          b.cylinder(.8,.8,.55,brass,{pos:[0,0,-5.45],rot:[-PI/2,0,0],seg:sg});
          for (let i=0;i<3;i++) { const a=PI/3+i*TAU/3; b.box(1.9,.24,.16,brassLight,{pos:[1.1*cos(a),1.1*sin(a),-5.95],rot:[0,0,a]}); }
        },2,2,0);
        A.tail=ornament(A,'loose end',(b,hi)=>{
          b.tube([[0,0,0],[-.25,-1.2,.25],[-.05,-2.3,.35],[.35,-3.1,.15],[.2,-3.7,0]],[.44,.4,.36,.32,.3],berry,{seg:hi?6:5});
          for (let i=-1;i<=1;i++) b.box(.16,.75,.16,rose,{pos:[.2+.22*i,-4.05,.1*i],rot:[0,0,.35*i]});
        },3.6,-3.35,1.4);
        if (A.hi) A.fluff=ornament(A,'fluff',b=>{
          const at=[[0,0,0],[1.1,.7,.8],[-.9,1.3,-.6],[.4,2.1,1.2],[-.3,2.8,-.2]];
          for (let i=0;i<at.length;i++) b.sphere(.3-.03*i,i%2 ? rose : cream,{pos:at[i],seg:5,ring:3});
        },1.2,8.2,0,{glow:.2});
      },
      move(A,s) {
        const fired=pzFired(s), w=1.6*s.t;
        A.reel.rot[2]=-(w+.45*sin(w))-TAU*(1-smooth(0,.4,s.e))+5*TAU*fired*smooth(0,.35,s.f);
        const tl=A.tail;
        tl.rot[2]=.3*sin(s.t*2.6)+.18*sin(w)+.45*wob(s.e-.08,11,4)+.5*wob(s.f,13,4);
        tl.rot[0]=.22*sin(s.t*1.9+1);
        const fz=A.fluff;
        if (fz) {
          if (fired>0 && s.f<.3) {
            const q=s.f/.3;
            place(fz,3*q,2*q,0); fz.scale.fill(1+2.5*q); fz.alpha=1-q;
          } else {
            const u=pzFrac(s.t*.55);
            place(fz,-.6*u,3*u,0); fz.scale.fill(.6+.6*u);
            fz.alpha=smooth(0,.2,u)*(1-smooth(.6,1,u));
          }
          fz.rot[1]=1.3*s.t;
          fz.visible=fz.alpha>.02 && s.e>.2;
        }
      }};

    // ------------------------------------------------------------------- plank
    // Folded cardboard (root; folds at x 0/5.91/11.82, +/-.35 rad zigzag).
    // A fourth fold hinged on the front end flexes like an accordion, unfolds
    // from under the stack on draw, straightens when a target is marked and
    // snaps flat on build. A packing-tape roll rolls on the front fold and
    // zips on release. Hi: spirit level on the middle fold, bubble wanders
    // and settles once the target is marked.
    // lo: fold 60 + tape 120 = 180. hi: fold 180 + tape 224 + level 196 + bubble 56.
    const PZ_SLOPE1=-.35, PZ_SLOPE2=.35;
    F.plank={art:true,
      dress(A) {
        A.fold=ornament(A,'fold',(b,hi)=>{
          b.box(5.6,1.51,9.96,pzCard,{pos:[2.8,0,0]});
          for (const k of [-1,1]) {
            b.box(5.7,.29,10.22,pzCardSkin,{pos:[2.85,k*.85,0]});
            b.box(5.7,.12,2.86,pzCardTape,{pos:[2.85,k*1.03,1]});
            if (hi) for (let i=-2;i<=2;i++) b.box(.51,1.55,.23,pzFoldTooth,{pos:[2.8+i*1.05,0,k*5.02],rot:[0,0,i%2?.49:-.49]});
          }
        },14.81,2.59,0);
        A.roll=ornament(A,'tape',(b,hi)=>{
          b.torus(1.25,.5,pzTape,{rot:[PI/2,0,0],scale:[1,2.5,1],seg:hi?14:10,ring:hi?6:4});
          b.cylinder(.78,.78,2.3,pzCardSkin,{pos:[0,0,-1.15],rot:[PI/2,0,0],seg:hi?10:8,caps:false});
          b.box(1.9,.07,2.4,[1,.85,.5],{pos:[.95,-1.76,0]});
          b.box(.22,.12,2.55,pzCardBrown,{pos:[0,1.76,0]});
        },10.88,4.08,0);
        if (A.hi) {
          A.level=ornament(A,'level',b=>{
            const along=[0,0,-PI/2];
            b.box(3.9,.45,1.2,brass,{pos:[0,.22,0]});
            b.capsule(.5,3.4,pzLevel,{pos:[0,.95,0],rot:[0,0,PI/2],seg:8,ring:6});
            for (const x of [-1.85,1.55]) b.cylinder(.56,.56,.3,brass,{pos:[x,.95,0],rot:along,seg:8});
            for (const x of [-.55,.55]) b.box(.08,1.08,1.08,ink,{pos:[x,.95,0]});
          },6.28,2.52,0,{glow:.15});
          A.level.rot[2]=PZ_SLOPE1;
          A.bubble=ornament(A,'bubble',b=>{
            b.sphere(.36,white,{scale:[1.6,.75,.85],seg:7,ring:4});
          },6.75,3.81,0,{glow:.35});
          A.bubble.rot[2]=PZ_SLOPE1;
        }
      },
      move(A,s) {
        const fired=pzFired(s), lock=s.lock;
        const breathe=.5+.5*sin(s.t*2.2);
        let a=-.3-.75*breathe+.12*sin(s.t*5.3);
        a=lerp(a,PZ_SLOPE2+.06*sin(s.t*9),lock);
        a=lerp(-2.6,a,smooth(.05,.4,s.e));
        a=lerp(a,PZ_SLOPE2,fired*smooth(0,.06,s.f));
        A.fold.rot[2]=a+.3*wob(s.f-.06,30,9)+.18*wob(s.e-.4,20,7);
        // The roll rides the front fold's slope; rolling turns it, plus a
        // slow unspooling spin.
        const d=.7*sin(s.t*1.3)*(1-lock)+.9*wob(s.f,12,5);
        place(A.roll,cos(PZ_SLOPE2)*d,sin(PZ_SLOPE2)*d,0);
        A.roll.rot[2]=-d/1.75-.6*s.t-2*TAU*(1-smooth(0,.5,s.e))-3*TAU*fired*smooth(0,.3,s.f);
        const bb=A.bubble;
        if (bb) {
          const q=clamp((.95*sin(s.t*1.7)+.35*sin(s.t*4.1))*(1-.85*lock)+1.1*wob(s.f,20,7),-1.25,1.25);
          place(bb,cos(PZ_SLOPE1)*q,sin(PZ_SLOPE1)*q,0);
        }
      }};

    // -------------------------------------------------------------- scratchDig
    // Twin digging gauntlets (root, z = +/-3.23). A hinged steel spade with
    // three teeth under each paw scrapes in alternation: lazy pawing at idle,
    // frantic scrabbling for the whole 2.6 s dig (the item stays held).
    // Hi: dirt clods flicked back between the spades on every stroke.
    // lo: 2 x spade 76 (one shared mesh) = 152. hi: + dirt 144.
    const PZ_SPADE=[[0,-.2],[5,-.25],[6.1,-.9],[6.7,-1.6],[7.2,-1.5],[6.6,-.5],[5.2,.1],[0,.2]];
    const pzScrape=p=>pulse(p,0,.22,.4,.95);
    F.scratchDig={art:true,
      dress(A) {
        const spade=(b,hi)=>{
          b.cylinder(.42,.42,2.7,steel,{pos:[0,0,-1.35],rot:[PI/2,0,0],seg:hi?8:6});
          b.extrude(PZ_SPADE,2.3,steel,{sideCol:pzSteelDark});
          for (let i=-1;i<=1;i++) b.extrude([[0,0],[.2,-.9],[.55,0]],.42,cream,{pos:[6.55,-1.45,i*.8],rot:[0,0,-.35]});
        };
        A.spadeA=ornament(A,'spade',spade,2.4,-3.6,3.23);
        A.spadeB=ornament(A,'spade',spade,2.4,-3.6,-3.23);
        if (A.hi) A.dirt=ornament(A,'dirt',b=>{
          const at=[[0,0,0],[.9,.5,1.6],[-.7,.9,-1.4],[1.6,1.2,-.5],[-1.3,.2,.8],[.3,1.6,.2]];
          for (let i=0;i<at.length;i++) b.sphere(.42-.04*i,i%2 ? pzDirtDark : pzDirt,{pos:at[i],seg:4,ring:3,flat:true});
        },9,-4.6,0,{hidden:true});
      },
      move(A,s) {
        const fired=pzFired(s);
        const dig=fired*pulse(s.f,0,.08,2.55,2.8);
        const wake=smooth(.05,.3,s.e);
        const idleP=s.t*.7, digP=s.f*4.2;
        for (let i=0;i<2;i++) {
          const n=i ? A.spadeB : A.spadeA, off=i*.5;
          const lazy=-.05-.34*pzScrape(pzFrac(idleP+off))*wake+.25*(1-wake);
          const hard=-.05-.46*pzScrape(pzFrac(digP+off))+.04*sin(s.f*60+i*2);
          n.rot[2]=lerp(lazy,hard,dig);
        }
        const dt=A.dirt;
        if (dt) {
          const u=pzFrac(2*(dig>.5 ? digP : idleP)), amp=lerp(.45,1.2,dig)*wake;
          dt.visible=amp>.05 && u<.9;
          if (dt.visible) {
            place(dt,-10*u*amp,(5*u-7*u*u)*amp,0);
            dt.scale.fill(lerp(.6,1.2,dig)*(1-.5*u));
            dt.rot[2]=4*u; dt.rot[0]=3*u;
          }
        }
      }};

    // ----------------------------------------------------------------- hideBox
    // Cardboard hide box ('toy' host; box +/-5 x, lid top y 4.47, tape strip
    // x +/-1.3). Two top flaps hinged at the x ends sit on the lid beside the
    // tape. They pop on draw, and a restless cat lifts and rattles them in
    // turn; on release they burst open and slam shut. Hi: glowing eyes peer
    // out of the dark gap under the left flap; packing peanuts burst on release.
    // lo: 2 flaps x 36 = 72. hi: 2 x 72 + eyes 268 + peanuts 240.
    F.hideBox={toy:true,
      dress(A) {
        const flap=k=>(b,hi)=>{
          b.box(3.8,.2,9.3,pzCardBrown,{pos:[k*1.9,.1,0]});
          b.box(3.7,.06,9.1,pzCardInner,{pos:[k*1.9,-.02,0]});
          b.box(.5,.24,9.32,pzCardTan,{pos:[k*3.55,.1,0]});
          if (hi) for (let i=0;i<3;i++) b.box(.12,.04,8.6,pzCardTan,{pos:[k*(.8+i*.9),.22,0]});
        };
        A.flapL=ornament(A,'flapL',flap(1),-5.18,4.5,0);
        A.flapR=ornament(A,'flapR',flap(-1),5.18,4.5,0);
        if (A.hi) {
          A.eyes=ornament(A,'eyes',b=>{
            b.box(3.1,.55,8.7,ink,{pos:[0,-.25,0]});
            for (const k of [-1,1]) for (const x of [-.6,.6]) {
              b.sphere(.42,pzEye,{pos:[x,.15,k*3.9],scale:[1,.78,.55],seg:7,ring:4});
              b.box(.13,.56,.1,ink,{pos:[x,.15,k*4.13]});
            }
          },-3.2,3.95,0,{glow:.5,hidden:true});
          A.peanuts=ornament(A,'peanuts',b=>{
            const at=[[0,0,0,.3],[1.6,.6,1.2,1.4],[-1.5,.3,-1,2.2],[.7,1.1,-1.8,.9],[-.9,1.3,1.6,2.8],[1.9,1.6,-.4,.5]];
            for (const p of at) b.capsule(.36,1.4,p[3]>1.5 ? pzMilk : cream,{pos:[p[0],p[1],p[2]],rot:[p[3],0,p[3]*.7],seg:5,ring:4});
          },0,4.6,0,{hidden:true});
        }
      },
      move(A,s) {
        const fired=pzFired(s), t=s.t;
        const pop=pulse(s.e,.04,.14,.3,.5);
        const cyc=pzFrac(t/2.6);
        const peekL=pulse(cyc,.08,.2,.42,.55), peekR=pulse(cyc,.6,.68,.78,.88);
        const shake=.06*sin(t*23)*peekL;
        const burst=fired*pulse(s.f,0,.04,.1,.22), settle=.22*pzAbs(wob(s.f-.22,30,10));
        const aL=max(1.5*pop+.95*peekL+shake+.03*sin(t*13),2.3*burst)+settle;
        const aR=max(1.5*pop+.55*peekR-.5*shake+.03*sin(t*11+1),2.3*burst)+settle;
        A.flapL.rot[2]=max(aL,0); A.flapR.rot[2]=-max(aR,0);
        const ey=A.eyes;
        if (ey) {
          const rise=clamp(aL/.95,0,1)*(1-burst);
          ey.visible=rise>.05;
          place(ey,.35*sin(t*1.9),rise,0);
          ey.scale[1]=pzFrac(t*.37)<.05 ? .15 : 1;
        }
        const pn=A.peanuts;
        if (pn) {
          const u=s.f;
          pn.visible=fired>0 && u<.34;
          if (pn.visible) {
            place(pn,0,26*u-55*u*u,0);
            pn.scale.fill(.5+2.2*smooth(0,.2,u));
            pn.rot[1]=6*u; pn.rot[2]=3*u;
          }
        }
      }};

    // --------------------------------------------------------------- parachute
    // Toy canopy ('toy' host; dome top y 8.4, rim r ~8.3 at y 2, pack at
    // [0,-6,0]). A spring-loaded pilot chute (gored, so its spin reads) boings
    // on its coil, springs out on draw and launches on release. Four flyaway
    // streamer lines orbit the rim as the canopy turns. Hi: ripcord D-ring
    // dangles from the pack and is yanked on release; updraft streaks rise.
    // lo: pilot 232 + streamers 128 = 360. hi: pilot 268 + streamers 128 + ripcord 108 + updraft 72.
    F.parachute={toy:true,
      dress(A) {
        A.pilot=ornament(A,'pilot',(b,hi)=>{
          const coil=[];
          for (let i=0;i<=18;i++) coil.push([.55*cos(i*1.05),i*.15,.55*sin(i*1.05)]);
          b.tube(coil,.12,steel,{seg:hi?4:3});
          const m=b.mark();
          b.sphere(1.9,pzPink,{pos:[0,3.1,0],scale:[1,.55,1],seg:10,ring:5});
          b.paint(m,p=>pzFloor((Math.atan2(p[2],p[0])+PI)/(PI/4))%2 ? pzMilk : undefined);
          for (let i=0;i<4;i++) {
            const a=PI/4+i*PI/2;
            b.tube([[1.75*cos(a),2.95,1.75*sin(a)],[0,2.75,0]],.05,ink,{seg:3});
          }
        },0,8.2,0);
        A.streamers=ornament(A,'flyaway',b=>{
          const cols=[gold,pzPink,pzMilk,pzSky];
          for (let i=0;i<4;i++) {
            const a=PI/4+i*PI/2, c=cos(a), n=sin(a);
            const at=(r,y,w)=>[r*c-w*n,y,r*n+w*c];
            b.tube([at(8.4,2,0),at(9.4,.6,.5),at(10,-.9,-.4),at(10.8,-2.3,.4),at(11.2,-3.6,0)],.13,cols[i],{seg:3});
            b.extrude([[0,0],[0,-.9],[1.1,-.35]],.1,cols[i],{pos:at(11.2,-3.6,0),rot:[0,-a,0]});
          }
        },0,0,0);
        if (A.hi) {
          A.ripcord=ornament(A,'ripcord',b=>{
            b.box(1.1,.6,.3,steel,{pos:[0,0,.05]});
            b.tube([[0,-.2,.15],[.35,-.9,.3],[.45,-1.6,.35]],.11,steel,{seg:4});
            b.torus(.55,.15,red,{pos:[.45,-2.15,.35],rot:[PI/2,0,0],seg:10,ring:4});
          },.6,-5,1.6);
          A.wind=ornament(A,'updraft',b=>{
            const at=[[-10.6,1.5],[10.9,-1],[2.5,9.6],[-3,-9.8]];
            for (const p of at) {
              const x=p[0], z=p[1], d=x<0 ? -1 : 1;
              b.tube([[x,-3,z],[x+.3*d,-1,z],[x+.2*d,1,z],[x-.3*d,3,z]],[.04,.12,.12,.04],white,{seg:3});
            }
          },0,-1,0,{unlit:true,glow:.8,hidden:true});
        }
      },
      move(A,s) {
        const fired=pzFired(s), t=s.t, out=smooth(.06,.3,s.e);
        const pop=fired*pulse(s.f,0,.06,.22,.36);
        const pl=A.pilot;
        pl.scale[1]=max(.08,lerp(.08,1+.34*sin(t*3.4),out)+.45*wob(s.e-.3,18,5)+1.1*pop);
        pl.scale[0]=pl.scale[2]=1-.08*sin(t*3.4)*out;
        pl.rot[0]=.14*sin(t*2.3+1)+.3*wob(s.f,16,5);
        pl.rot[1]=.8*t;
        pl.rot[2]=.2*sin(t*1.7);
        const st=A.streamers, grow=lerp(.4,1,out);
        st.rot[1]=.55*t+.6*wob(s.f,8,3);
        st.rot[0]=.05*sin(t*2.9); st.rot[2]=.05*sin(t*2.3+1);
        st.scale[0]=st.scale[2]=grow*(1+.15*pop);
        st.scale[1]=grow*(1+.12*sin(t*5.3)+.3*pop);
        const rc=A.ripcord;
        if (rc) {
          const yank=fired*smooth(0,.12,s.f);
          place(rc,2.6*yank,-1.2*yank,2.2*yank);
          rc.rot[2]=.25*sin(t*2.2)+1.5*yank;
          rc.rot[0]=.18*sin(t*1.6+.4)-.6*yank;
        }
        const wd=A.wind;
        if (wd) {
          const u=pzFrac(t*.9);
          wd.visible=out>.5;
          place(wd,0,7*u+5*pop,0);
          wd.alpha=.8*smooth(0,.2,u)*(1-smooth(.6,1,u));
          wd.scale[1]=1+.6*pop;
        }
      }};

    // ----------------------------------------------------------------- zoomies
    // Lightning bolt ('toy' host; bolt x -5..5, y -8..7, z +/-1.45; baked
    // speed lines below y 3.45). A strapped rocket can rides the bolt's back
    // with an open bell nozzle and a spark-plug igniter. Its exhaust idles as
    // a pilot flame that the igniter whumps every ~1.1 s, lights on draw and
    // goes full afterburner (with can recoil) on release. Hi: speed dashes
    // stream back; igniter sparks crackle on each whump.
    // lo: booster 154 + exhaust 104 = 258. hi: booster 196 + exhaust 136 + dash 48 + spark 44.
    F.zoomies={toy:true,
      dress(A) {
        A.can=ornament(A,'booster',(b,hi)=>{
          const sg=hi ? 12 : 9, along=[0,0,-PI/2];
          b.cylinder(.95,.95,3.9,pzRocket,{pos:[-1.95,0,0],rot:along,seg:sg});
          b.cylinder(1.3,.75,1.3,ink,{pos:[-3.25,0,0],rot:along,seg:sg,caps:false});
          for (const x of [-1.3,.9]) b.cylinder(1.03,1.03,.32,gold,{pos:[x,0,0],rot:along,seg:sg});
          b.box(.28,.75,.28,steel,{pos:[-2.6,1.15,0]});
          for (const k of [-1,1]) b.extrude([[0,0],[1.3,0],[0,1.1]],.18,gold,{pos:[-1.9,k*.85,0],rot:[k>0?0:PI,0,0]});
        },-3.45,5.5,0);
        A.flame=ornament(A,'exhaust',(b,hi)=>{
          const back=[0,0,PI/2], sg=hi ? 10 : 8;
          b.cylinder(1.05,0,3.4,ember,{rot:back,seg:sg});
          b.cylinder(.62,0,2.1,pzFlameCore,{pos:[-.1,0,0],rot:back,seg:sg});
          b.sphere(.75,blue,{pos:[.1,0,0],scale:[.45,1,1],seg:7,ring:4});
        },-6.6,5.5,0,{unlit:true,glow:.9});
        if (A.hi) {
          A.dash=ornament(A,'dash',b=>{
            const at=[[0,1.85,1.75],[-.9,-.5,-1.75],[-.4,-2.9,1.75],[-1.6,5.9,-1.75]];
            for (const p of at) b.box(3.2,.2,.2,white,{pos:p});
          },-5,0,0,{unlit:true,glow:.85,hidden:true});
          A.spark=ornament(A,'igniter',b=>{
            b.extrude(pzStar(5,.95,.32),.12,yellow,{sideCol:white});
          },-6.05,7.1,0,{unlit:true,glow:1,hidden:true});
        }
      },
      move(A,s) {
        const fired=pzFired(s), t=s.t;
        const lit=smooth(.12,.22,s.e), light=pulse(s.e,.12,.16,.22,.34);
        const puff=pulse(pzFrac(t*.9),0,.05,.18,.42);
        const blast=fired*pulse(s.f,0,.03,.28,.4);
        const rumble=(.06*sin(t*57)+.04*sin(t*83))*(.4+puff+blast);
        const dx=-.55*fired*pulse(s.f,0,.02,.05,.2)-.08*puff;
        place(A.can,dx,rumble,0);
        A.can.rot[2]=.05*wob(s.e-.15,30,8)+.06*wob(s.f,35,9);
        const fl=A.flame;
        const k=lit*(.42+.6*puff+1.2*blast)+.45*light;
        place(fl,dx,rumble,0);
        fl.visible=k>.02;
        if (fl.visible) {
          fl.scale[0]=k*(1+.25*sin(t*31)+.12*sin(t*53+1));
          fl.scale[1]=fl.scale[2]=(.55+.45*pzMin(k,1))*(.92+.1*sin(t*43));
          fl.emissive=.75+.25*max(puff,blast);
        }
        const da=A.dash;
        if (da) {
          const u=pzFrac(t*1.6);
          da.visible=lit>.5;
          place(da,-6*u-4*blast,0,0);
          da.scale[0]=.5+.9*u+blast;
          da.alpha=smooth(0,.15,u)*(1-smooth(.5,1,u));
        }
        const sp=A.spark;
        if (sp) {
          const on=puff>.25 || light>.2 || blast>.2;
          sp.visible=on && pzFrac(t*13)<.55;
          if (sp.visible) { sp.rot[2]=pzFloor(t*13)*1.7; sp.scale.fill(.7+.6*pzFrac(t*7.7)); }
        }
      }};
  }
  const INNER=['toy','equipment','payload'];
  const STAMPS=['fire','shot'];

  function dressWeapon(rig,id) {
    const item=rig && rig.item, view=rig && rig.view;
    if (!item || !view || view.disposed || typeof id!=='string' || item.userData.armory) return;
    let A=null;
    try {
      const root=item.children[0];
      if (!root) return;
      const fam=id!=='charged' && Object.prototype.hasOwnProperty.call(F,id) ? F[id] : null;
      if (!fam) return;
      let host=root;
      for (const ch of root.children) if (INNER.includes(ch.name)) { host=ch; break; }
      // Geometry is keyed to known art; anything else is a clean no-op.
      if (fam.art && (host!==root || !root.mesh)) return;
      if (fam.toy && host.name!=='toy') return;
      const hi=view.quality!=='low';
      A={id,key:fam.key||id,fam,view,item,root,host,
        offset:host===root ? [0,0,0] : host.pos.slice(),
        glow:host.emissive||0,hi,tier:hi?'hi':'lo',parts:[],
        born:view.clock,first:undefined,last:undefined,count:0,base:0,power:0,lockAt:undefined,failed:false,
        s:{t:0,e:IDLE,f:IDLE,count:0,charge:0,spin:0,lock:0}};
      fam.dress(A);
      item.userData.armory=A;
    } catch (err) {
      if (A) for (const n of A.parts) A.host.remove(n);
      item.userData.armory=undefined;
    }
  }

  function moveWeapon(rig,c,turn,dt) {
    const item=rig && rig.item, A=item && item.userData.armory;
    if (!A || A.failed || A.item!==item || rig.equipped!==A.id || A.view.disposed) return;
    try {
      const t=A.view.clock, T=rig.timers||{}, s=A.s;
      // Count shot-like stamps since the draw; 'fire' and 'shot' from one
      // trigger share a timestamp and count once.
      for (const k of STAMPS) {
        const v=T[k];
        if (typeof v==='number' && v>=A.born-.05 && v<=t && (A.last===undefined || v>A.last)) {
          if (A.first===undefined) A.first=v;
          A.last=v; A.count++;
        }
      }
      const active=!!(turn && c && c.id===turn.catId);
      const charge=active && turn.charging && turn.weapon===A.id ? clamp(+turn.power||0,0,1) : 0;
      // Latch the charge reached so spinners never jump back on release.
      if (charge>0) A.power=charge;
      else if (A.power) { A.base+=A.power; A.power=0; }
      const target=active && turn.target ? 1 : 0;
      if (target) { if (A.lockAt===undefined || A.lockAt>t) A.lockAt=t; }
      else A.lockAt=undefined;
      s.t=t; s.e=since(t,T.equip); s.f=since(t,A.last); s.count=A.count;
      s.span=A.first===undefined ? 0 : A.last-A.first;
      s.charge=charge; s.spin=A.base+A.power;
      if(A.id==='jetpack')s.burn=rig.jetHeat||0;
      s.lock=target ? smooth(0,.25,t-A.lockAt) : 0;
      A.fam.move(A,s);
    } catch (err) {
      A.failed=true;
      for (const n of A.parts) n.visible=false;
    }
  }

  CT.dressWeapon=dressWeapon;
  CT.moveWeapon=moveWeapon;
})(typeof window !== 'undefined' ? window : globalThis);

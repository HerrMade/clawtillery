/* Clawtillery • procedural character, prop and environment library. */
'use strict';
(function (global) {
  const { MeshBuilder: Builder, Node, V3 } = global.CT3D;
  const WEAPONS = ['yarnRocket','laserMissile','tomcatAce','fishbone','hairball','catnipCluster','saintBell','sardineSwarm','milkBomb','clawShotgun','alleySMG','pawSwipe','blowDryer',
    'mouseTrap','tunaTnt','roboVac','fishStrike','sunbeam','teleport','jetpack','plank','scratchDig','skip'];
  const PROJECTILES = ['yarnRocket','hairball','catnipCluster','catnipBomblet','laserMissile','fish','mouseTrap','tunaTnt','milkBomb','fishbone','roboVac','sunbeam','tomcatAce','saintBell','sardineSwarm','sprat'];
  const PI = Math.PI, TAU = 2*PI, {sin, cos} = Math;
  const colors = new Map(), models = new Map();
  function c(hex) {
    if (typeof hex !== 'string') return hex;
    if (!colors.has(hex)) {
      // 'roof:ad5358' also names a material for the Ultra backdrop, see runtime/Facades.cjs.
      const cut=hex.indexOf(':')+1,color=hex.slice(cut).match(/../g).map(v=>parseInt(v,16)/255);
      if(cut)color.kind=hex.slice(0,cut-1);
      colors.set(hex,color);
    }
    return colors.get(hex);
  }
  const cream='fff1ce', ink='271e36', rose='fc8093', gold='ffb62f', snow='fffaf2',
    berry='ec385d', teal='19b9ac', navy='304264', ice='a8ebfa', steel='8298b4';
  function cached(key, make) {
    if (!models.has(key)) models.set(key,make());
    return models.get(key).clone();
  }
  function part(name, pos, draw, glow=0) {
    const b = new Builder();
    if (draw) draw(b);
    const n = new Node(name,b.triCount ? b.build() : null);
    if(n.mesh && (b.masks||b.arch)){
      const weights=new Uint8Array(n.mesh.count*4);
      if(b.masks)weights.set(b.masks);
      // The eyebrow hairs and sculpted brow ride together without an extra joint.
      for(const [a,d] of b.arch||[])for(let j=a;j<d;j++)weights[j*4+2]=255;
      n.mesh.masks=weights;
    }
    n.pos=pos; n.emissive=glow;
    return n;
  }
  const box=(b,p,w,h,d,col,rz=0)=>b.box(w,h,d,c(col),{pos:p,rot:[0,0,rz]});
  const poly=(b,p,points,d,col,rz=0)=>b.extrude(points,d,c(col),{pos:p,rot:[0,0,rz]});
  const cyl=(b,p,r,R,h,col,seg=10,rz=0)=>b.cylinder(r,R,h,c(col),{pos:p,seg,rot:[0,0,rz]});
  const tube=(b,path,r,col,seg=5)=>b.tube(path,r,c(col),{seg});
  const hoop=(b,p,R,r,col,rot=[0,0,0],seg=12)=>b.torus(R,r,c(col),{pos:p,rot,seg,ring:5});
  // Indexed latitude samples, expanded without zero-area polar faces.
  function oval(b,[x,y,z],[w,h,d],col,seg=8,rings=4,flat=false) {
    if(!flat&&CT.craft&&CT.craft.oval(b,[x,y,z],[w,h,d],c(col),seg,rings))return;
    const rgb=c(col);
    let last;
    for(let j=0;j<=rings;j++) {
      const row=[], a=PI*j/rings, t=sin(a), v=-cos(a);
      for(let i=0;i<seg;i++) {
        const u=t*cos(TAU*i/seg), q=t*sin(TAU*i/seg);
        row.push([[x+w*u,y+h*v,z+d*q],V3.norm([u/w,v/h,q/d])]);
      }
      if(last) {
        const face=(A,B,C)=>flat ? b.tri(A[0],B[0],C[0],rgb) : b.tri(A[0],B[0],C[0],rgb,A[1],B[1],C[1]);
        for(let i=0;i<seg;i++) {
          const k=(i+1)%seg;
          if(j>1) face(last[i],row[i],last[k]);
          if(j<rings) face(last[k],row[i],row[k]);
        }
      }
      last=row;
    }
  }
  // Hills and treetops of the backdrop. Ultra models them, every other grade keeps the facets.
  const hill=(b,p,size,col,seg,rings,o)=>CT.craft?CT.craft.hill(b,p,size,c(col),o):oval(b,p,size,col,seg,rings,true);
  const treetop=(b,p,size,col,seg,rings)=>CT.craft?CT.craft.treetop(b,p,size,c(col)):oval(b,p,size,col,seg,rings,true);
  // An oval badge in a local XY plane.
  function disc(b,[x,y,z],w,h,col,seg=12) {
    const p=a=>[x+w*cos(a),y+h*sin(a),z];
    for(let i=0;i<seg;i++) b.tri([x,y,z],p(TAU*i/seg),p(TAU*(i+1)/seg),c(col));
  }
  const coats={
    tabby:   ['b5a5a0','56445a','ffefd9','486278'],
    tuxedo:  ['302b42','17172e','fff5e3','29213c'],
    ginger:  ['ff9939','bb4621','ffebbb','c95725'],
    calico:  ['fff0d6','34304a','fff4dd','f27b2f'],
    black:   ['38324d','211e38','63546b','302741'],
    siamese: ['f2d5a5','56394a','fce5bf','533647']
  };
  const STYLES=Object.keys(coats);
  // Ultra detail lives in the existing joint meshes. Smooth locks start
  // under the coat, flatten out against it and curl into a tapered point.
  const blend=(a,b,t)=>V3.lerp(c(a),c(b),t);
  function lock(b,start,end,normal,width,lift,color,accent=snow) {
    const {add,sub,cross,norm,scale,lerp}=V3;
    const axis=norm(sub(end,start)), side=norm(cross(axis,normal)), up=norm(cross(side,axis));
    const surface=norm(normal);
    const tip=add(lerp(start,end,.88),scale(up,-.16));
    const rootColor=blend(color,ink,.05), tipColor=blend(color,accent,.115);
    // Blend shading normals into the underlying coat, especially at the
    // root. This keeps tufts silky instead of lighting as separate cones.
    const ring=(t,r,bow)=>{
      const center=add(lerp(start,tip,t),scale(up,bow*lift));
      return Array.from({length:5},(_,i)=>{
        const a=i*TAU/5;
        const n=norm(add(scale(side,cos(a)),scale(up,1.3*sin(a))));
        const p=add(center,add(scale(side,r*width*cos(a)),scale(up,.32*r*width*sin(a))));
        return {p,n:norm(lerp(n,surface,.6)),col:lerp(rootColor,tipColor,t)};
      });
    };
    const roots=ring(.04,.64,0), middle=ring(.52,.81,.62), ends=ring(.82,.43,.37);
    const bridge=(l,r,m,n)=>{
      b.tri(l.p,m.p,r.p,[l.col,m.col,r.col],l.n,m.n,r.n);
      b.tri(m.p,n.p,r.p,[m.col,n.col,r.col],m.n,n.n,r.n);
    };
    for(let i=0;i<5;i++) {
      const k=(i+1)%5;
      bridge(roots[i],roots[k],middle[i],middle[k]);
      bridge(middle[i],middle[k],ends[i],ends[k]);
      b.tri(ends[i].p,tip,ends[k].p,[ends[i].col,tipColor,ends[k].col],ends[i].n,surface,ends[k].n);
    }
  }
  function coatTufts(b,head,base,dark,bib,striped,sample) {
    const light=blend(base,bib,.24);
    const wisp=(start,end,normal,width,lift,color)=>{
      const atRoot=sample(start);
      lock(b,start,end,normal,width,lift,atRoot ? blend(color,atRoot,.84) : color);
    };
    if(head) {
      // Swept cheek ruffs. Extend behind the ears so the curls read
      // in the follow camera, including on the dark coat variants.
      for(const s of [-1,1]) {
        for(let i=0;i<4;i++) {
          const y=6-i*1.36, length=i===1?10.14:9.55-i*.23;
          wisp([2.7,y,6.69*s],[-.65-i*.24,y-.96-i*.24,length*s],
            [0,.45,s],1.22,.55,i===3?bib:i===2?light:base);
          wisp([.3,y,6.57*s],[-3.57-i*.32,y-1.42,(7.86-i*.29)*s],
            [-.6,.33,s],1.15,.42,i===3?bib:i%2?light:base);
        }
        // Fur across the nape, just beneath the ear.
        for(let i=0;i<3;i++) {
          const z=(1.74+1.53*i)*s;
          wisp([-3.27+.54*i,7.9,z],[-6.41+.65*i,4.24-i*.52,z+1.21*s],
            [-1,.21,.23*s],1.06,.53,striped&&i===1?dark:i===0?light:base);
        }
        // Pale brow and a little flyaway either side of the crown.
        wisp([6.91,8.48,3.8*s],[4.36,9.97,6.35*s],[.76,.83,.5*s],.58,.22,light);
        wisp([1.33,10.43,2.1*s],[-2.63,12.21,3.6*s],[-.4,1,.4*s],.99,.53,base);
      }
      wisp([3.47,11.2,.1],[-.9,13.68,-1.7],[0,1,0],1.54,.87,light);
      wisp([2.58,11.25,.84],[-1.71,12.91,1.15],[0,1,0],1.43,.57,base);
    } else {
      for(const s of [-1,1]) {
        // Layered rear haunches, with the longer locks at the outside.
        for(let j=0;j<4;j++) {
          const a=.46+j*.42, y=cos(a), z=s*sin(a);
          wisp([-5,5.48*y,5.7*z],[-10.83,5.1*y-1.1,5.05*z],[-.68,y,z],1.35,.73,j%2?base:light);
          wisp([-8.26,3.79*y,3.6*z],[-11.9,3.52*y-.54,3.48*z],[-.8,y,z],1.01,.53,j===3?light:base);
        }
        for(let i=0;i<3;i++) {
          const x=3.1-i*3.1;
          wisp([x,-2.61,5.84*s],[x-3.7,-4.99,(6.13-i*.29)*s],[0,-.55,s],1.12,.33,i<2?bib:base);
        }
      }
      // A low crest tapering down to the tail.
      for(let i=0;i<7;i++){
        const x=1.9-1.53*i,z=.7*sin(i*3.5);
        const y=7.45*Math.sqrt(1-(x/11.3)**2);
        wisp([x,y-.78,z],[x-2.79,y+1.07-.31*i,z+.63*cos(i*4)],[0,1,0],1.24,.75,striped&&i%2?dark:base);
      }
    }
  }

  // A cupped pinna with a rolled rim. Front and back share one contour.
  function pinna(b,s,outer,bib,torn,bare,breed,ultra){
    const R=ultra?14:3, seg=ultra?14:4;
    const inner=blend(bare?'d78880':'dd837f',outer,.14);
    // Ear height, outward flare, fullness and roundness mark the breed in silhouette.
    const [top,flare,span,round]=[[6.2,3.14,3.53,.1],[6.79,3.21,3.87,.15],
      [6.9,3.81,3.42,.02],[5.49,2.88,3.55,.61],[5.98,3.54,3.71,.42],
      [6.54,2.64,3.19,.12],[5.69,2.61,3.77,.57],[7.54,4.27,4.19,.13]][breed];
    const edge=blend(outer,ink,.32);
    const p=(u,v,back)=>{
      const h=top*v-.61;
      const width=span*(1-(.86-round*.72)*v)*Math.sqrt(1-.964*v*v);
      let z=.34+v*flare+u*width;
      const q=1-u*u;
      if(u>.84&&torn)z-=.72*Math.exp(-245*(v-.58)**2);
      const fold=Math.exp(-((u+.42)**2)*25)*sin(v*PI);
      const x=(1-v)*(1.36-2*u)-.25*v+(back?-3.12:.04-1.87*v)*q*(1.04-v)+.72*sin(v*PI)+(back?0:.46*fold);
      return [x,h+.33*u*u*(1-v),s*z];
    };
    for(const back of [false,true]){
      const row=(i,j)=>{
        const u=2*i/seg-1,v=j/R;
        const t=p(u,v,back),du=V3.sub(p(u+.005,v,back),p(u-.005,v,back)),
          dv=V3.sub(p(u,v+.002,back),p(u,v-.002,back));
        const normal=V3.norm(V3.cross(dv,du));if((s<0)!==back)for(let k=0;k<3;k++)normal[k]*=-1;
        const inside=Math.min(1,Math.max(0,Math.min((.86-Math.abs(u))*5,(.88-v)*8,(v-.04)*10)));
        const col=blend(outer,edge,v*v*.9);
        const velvet=blend(inner,'602d44',.65*(1-v)*(.96-.45*u*u));
        return {t,normal,col:back?col:blend(col,blend(velvet,'ffac90',.42*Math.exp(-((u+.42)**2)*24)*sin(v*PI)),inside)};
      };
      const tri=(a,d,e)=>{
        if((s<0)!==back)[d,e]=[e,d];
        b.tri(a.t,d.t,e.t,[a.col,d.col,e.col],a.normal,d.normal,e.normal);
      };
      let last;
      for(let j=0;j<=R;j++){
        const a=Array.from({length:seg+1},(_,i)=>row(i,j));
        if(last)for(let i=0;i<seg;i++){
          tri(last[i],a[i],last[i+1]);tri(last[i+1],a[i],a[i+1]);
        }
        last=a;
      }
    }
    if(ultra){
      for(const u of [-1,1]){
        const curve=Array.from({length:R+1},(_,i)=>p(u,i/R,false));
        tube(b,curve,curve.map((_,j)=>.28-.15*j/R),blend(outer,bib,.21),7);
      }
      if(!bare)for(let i=0;i<7;i++){
        const u=-.68+.21*i;
        const a=p(u,.21,false),d=p(u+.09,.44+.12*sin(2.42*i),false);
        a[0]+=.09;d[0]+=.49;
        lock(b,a,d,[1,.2,s*.13],.19,.13,blend(outer,bib,.64));
      }
      if(torn){
        const q=p(1,.58,false);
        tube(b,[[q[0],q[1]-.34,q[2]+s*.43],q,[q[0],q[1]+.45,q[2]+s*.36]],[.05,.145,.05],'a56261');
      }
    }
    if(breed===1)for(let j=-1;j<=1;j++)lock(b,p(j*.4,.85,false),
      [-1+j*.41,8.69-Math.abs(j)*.81,s*(4.27+j*.32)],[1,.17,s*.34],.38,.26,edge);
    if(!torn && (breed===4||breed===0||breed===1)){
      const q=p(1,.35,false);b.torus(.57,.14,c('d99539'),{pos:q,rot:[0,0,PI/2],seg:ultra?18:6,ring:ultra?7:3});
    }
  }
  function pawDetail(b,front,base,sock) {
    const boot=blend(sock,base,.12);
    for(let i=-1;i<=1;i++) {
      oval(b,[2.49-.27*Math.abs(i),-6.46,1.55*i],[1.72,1.71,1.38],boot,9,5);
      oval(b,[2.42-.26*Math.abs(i),-8.01,i*1.44],[.67,.27,.54],'ed8492',7,3);
    }
    for(const s of [-1,1]) {
      tube(b,[[3.41,-5.51,.85*s],[3.86,-6.41,.84*s],[3.47,-7.42,.84*s]],[.05,.11,.041],blend(sock,ink,.42));
      lock(b,[-1.25,-2.18,s*1.53],[-3.31,-4.51,s*2.15],[-1,0,s],.87,.34,base);
    }
    if(!front) {
      lock(b,[-2.35,.09,0],[-4.18,-3.33,-.9],[-1,0,0],1.11,.31,base);
      lock(b,[-2.45,-1.11,.4],[-3.88,-4.53,.81],[-1,0,0],.95,.36,base);
    }
  }
  // Limbs and eyes retain the original blink, gaze and costume joints.
  // The cornea recedes at both corners into the sculpted orbital rim.
  function alleyEye(b,iris,s,ultra,openness){
    const steps=ultra?56:12, radius=2.34;
    const ring=(r,depth,kind)=>Array.from({length:steps},(_,i)=>{
      const a=i*TAU/steps,u=cos(a),v=sin(a),h=v>0?1.78+.48*openness:1.66+.21*openness;
      const x=u*r,y=(h*v*(1-.16*u*u)-s*u*(.242-.16*openness))*r;
      const p=[radius*x,y,depth-.16*x*x],n=V3.norm([x*.49,y*.38,1]);
      let col;
      if(kind===1)col=c('211721');
      else if(kind===2)col=blend('463335','211721',v*.34+.45);
      else {
        const glow=.5-.5*v,stroke=.5+.3*cos(19*a+.16*r)+.2*sin(31*a);
        col=blend(iris,'211a35',Math.min(.86,.035+.50*(1-glow)+.195*stroke));
        if(glow>.53)col=blend(col,'ffc953',(.13+.28*stroke)*(glow-.53));
        if(kind===3)col=blend(col,'171226',.49);
      }
      return {p,n,col};
    });
    const face=(a,d,e)=>b.tri(a.p,d.p,e.p,[a.col,d.col,e.col],a.n,d.n,e.n);
    const center={p:[0,0,.63],n:[0,0,1],col:c(iris)};
    let prev=null;
    const rows=ultra?[[.41,.591,0],[.69,.485,0],[.806,.412,0],[.907,.34,3],[.959,.305,1],[1.014,.18,1],[1.052,-.08,2],[1.048,-.82,2]]
      :[[.75,.46,0],[.89,.32,1],[1,.12,1],[1.03,-.83,2]];
    for(const row of rows){
      const edge=ring(...row);
      for(let i=0;i<steps;i++){
        const j=(i+1)%steps;
        if(!prev)face(center,edge[i],edge[j]);
        else{face(prev[i],edge[i],edge[j]);face(prev[i],edge[j],prev[j]);}
      }
      prev=edge;
    }
  }
  function slitPupil(b,s,ultra){
    const start=b.mark();
    oval(b,[0,0,0],[.845,1.187,.266],'110d1f',ultra?32:8,ultra?14:4);
    for(let i=start;i<b.v.length;i+=9)b.v[i]*=1-.24*Math.pow(Math.abs(b.v[i+1]),1.5);
    if(ultra){
      oval(b,[.025,.45,.191],[.61,.39,.078],'29213a',18,7);
      disc(b,[-.256,.363,.274],.179,.158,'fff5d5',18);
      disc(b,[.031,.484,.277],.069,.061,snow,10);
      disc(b,[.41,-.49,.222],.092,.056,'9caec9',10);
    }else disc(b,[-.19,.28,.25],.2,.17,snow,6);
  }
  const eyeSocket=s=>({pos:[8.84,6.19,4.14*s],rot:[0,s>0?1.064:PI-1.064,0]});
  // Separate curved lids cover the cornea in profile, even during a held blink.
  // Local coordinates match alleyEye. Both edges share their resting arc.
  function velvetLid(b,s,k,base,dark) {
    const bands=26, underside=blend(dark,ink,.72), fleece=blend(blend(base,cream,.21),dark,k===1?.12:.04);
    let prev;
    for(let i=0;i<=bands;i++){
      const u=i*2/bands-1, t=1-u*u, rim=-.205*s*u-.155*t;
      const p=[-1.03,-.97,-.80,-.48,.06].map((h,j)=>{
        const lift=[0,.069,.235,.47,.74][j], arch=[.84,.87,.81,.55,.09][j];
        const xyz=[2.5*u,rim+k*(lift+.96*(h+1)*t),arch*t-.78*u*u-.62*lift*lift];
        return {xyz,n:V3.norm([u*.72,k*lift,1]),color:[underside,blend(fleece,ink,.61),fleece,blend(fleece,base,.62),c(base)][j]};
      });
      const tri=(a,d,e)=>b.tri(a.xyz,d.xyz,e.xyz,[a.color,d.color,e.color],a.n,d.n,e.n);
      if(prev)for(let j=0;j<4;j++){
        const l=k>0?prev:p,r=k>0?p:prev;
        tri(l[j],r[j],l[j+1]);tri(r[j],r[j+1],l[j+1]);
      }
      prev=p;
    }
  }
  function brow(b,s,base,dark,cut,ultra,openness){
    const brow=new Builder(),lift=(s<0?.21:0)+openness*.28;
    const point=(u,y,z)=>[s*u,y+lift,z];
    const lower=[[-2.63,1.48,-.58],[-1.85,1.91,-.025],[-.7,2.01,.31],[.36,1.82,.47],[1.56,1.42,.51],[2.25,1.19,.25]];
    const mesh=lower.map(([x,y,z],i)=>{
      const w=[0,.39,.52,.57,.47,.06][i];
      return [point(x,y,z),point(x,y+.21*w,z+.11),point(x-.04,y+.76*w,z-.09),point(x-.1,y+1.05*w,z-.7)];
    });
    const cols=[blend(dark,ink,.59),blend(dark,base,.21),blend(base,dark,.39)];
    for(let i=1;i<mesh.length;i++)for(let j=0;j<3;j++){
      const a=mesh[i-1],d=mesh[i];
      if(s>0)brow.quad(a[j],d[j],d[j+1],a[j+1],cols[j]);
      else brow.quad(a[j],a[j+1],d[j+1],d[j],cols[j]);
    }
    if(ultra){
      for(let j=0;j<4;j++)lock(brow,point(1.61-j*.65,1.56+.134*j,.38),
        point(-.18-j*.7,2.26+.034*j,.07-j*.088),[0,.12,1],.15,.095,blend(base,dark,j%2?.63:.54));
      if(cut)tube(brow,[point(-.82,2.02,.37),point(-.51,2.28,.41),point(-.24,2.49,.17)],[.09,.12,.028],blend(base,'f6cf9e',.68),4);
    }
    const start=b.v.length/9;
    b.merge(brow,eyeSocket(s));
    (b.arch??=[]).push([start,b.v.length/9]);
  }
  function nose(b,ultra,dark){
    const tip=dark?'75454b':'c97674',n=ultra?34:8;
    const start=b.mark();
    oval(b,[10.82,4.67,0],[.74,.64,1.12],tip,n,ultra?10:4);
    for(let i=start;i<b.v.length;i+=9){
      const h=b.v[i+1]-4.67,z=b.v[i+2];
      b.v[i+2]*=.88+.545*h;
      b.v[i]-=.056*Math.exp(-32*z*z)*(.64-h);
      b.v[i+1]-=.083*Math.exp(-7*z*z);
      const tint=blend('3a2431',tip,Math.max(.15,Math.min(1,.7+h*.63)));
      for(let k=0;k<3;k++)b.v[i+6+k]=tint[k];
    }
    if(ultra){
      for(const s of [-1,1]){
        tube(b,[[11.415,4.62,.31*s],[11.438,4.73,.53*s],[11.24,4.79,.815*s]],[.05,.117,.04],'341d2a',7);
        tube(b,[[11.36,4.96,.21*s],[11.29,5.03,.39*s],[11.19,5.07,.61*s]],[.014,.055,.021],blend(tip,'ffe2b5',.5),6);
      }
    }
  }
  function oldScars(b,s,base,dark,variant) {
    // Strips over the cheekbone and nape. Paired light/dark lips read
    // against tuxedo black as well as against snow and calico patches.
    const light=blend(base,'ffd9ae',.84), shadow=blend(dark,'4b2432',.74);
    const slash=(from,to,width,rear=false)=>{
      let last;
      for(let i=0;i<=5;i++){
        const t=i/5,w=width*(.13+.87*sin(PI*t));
        const y=from[0]+(to[0]-from[0])*t;
        const z=from[1]+(to[1]-from[1])*t+.085*sin(t*9);
        const row=[-w,0,w].map((dz,j)=>{
          const r=Math.sqrt(Math.max(.01,1-((y-5)/7.35)**2-((z+dz)/8.35)**2));
          return [2.4+(rear?-1:1)*(7.75*r+(j===1?.37:.25)),y,(z+dz)*s];
        });
        if(last)for(let k=0;k<2;k++){
          const a=last[k],d=last[k+1],e=row[k+1],f=row[k],col=k?shadow:light;
          if((s>0)!==rear)b.quad(a,d,e,f,col);else b.quad(a,f,e,d,col);
        }
        last=row;
      }
    };
    // The front cheek patterns follow the new skin directly.
    slash([10.16,1.51],[5.3,4.79],.56,true);
    slash([9.11,1.1],[6.22,3.09],.34,true);
  }
  function scarfDetail(b) {
    // A broad kerchief spreads behind the neck. Each row has a raised
    // folded hem. Greyscale thread is tinted along with the team cloth.
    const cloth=(u,v)=>{
      const w=4.98*(1-v)+.51, x=-4.05-v*7.68, z=u*w;
      const h=7.49*Math.sqrt(Math.max(.01,1-((x+6.75)/11.3)**2-(z/7.8)**2));
      return [x,h-1.11+.17*cos(u*PI*3)-.45*u*u,z];
    };
    for(let i=0;i<10;i++)for(let j=0;j<7;j++) {
      const u=i*.2-1,v=j/7;
      b.quad(cloth(u,v),cloth(u,v+1/7),cloth(u+.2,v+1/7),cloth(u+.2,v),c(j===6||!i||i===9?'b4abc5':snow));
    }
    for(const s of [-1,1]) {
      const edge=Array.from({length:8},(_,j)=>cloth(s,j/7));
      tube(b,edge,.24,snow,6);
      // Turn the two scarf ends outwards so the wind catches the tips.
      // One edge has been mended, the other has frayed into loose points.
      const ribbon=[[-3,1,7.15*s],[-6.3,1.87,7.96*s],[-9.32,1.04,8.52*s],[-12.02,1.34,8.06*s],[-13.16,1.86,8.68*s]];
      const high=([x,y,z])=>[x,y+1.26,z],low=([x,y,z])=>[x,y-1.2,z];
      for(let j=1;j<ribbon.length;j++) {
        const a=ribbon[j-1],d=ribbon[j];
        const thread=c(j===3?'9d959e':snow);
        if(s>0)b.quad(low(a),high(a),high(d),low(d),thread);
        else b.quad(low(a),low(d),high(d),high(a),thread);
      }
      tube(b,ribbon.map(high),.17,'e6d9cd',5);
      tube(b,ribbon.map(low),.19,'655d6b',5);
      const end=ribbon[4];
      for(let i=0;i<4;i++){
        const point=(k,len)=>[end[0]-len,end[1]-1.2+k*.615+len*.14,end[2]-s*len*.06];
        const len=i===2?2.45:.61+.27*i+.19*s;
        b.tri(point(i,0),point(i+1,0),point(i+.32,len),c(i%2?'e6daca':'99919d'));
        tube(b,[point(i,.03),point(i+.32,len)],[.083,.022],'ddccbb',4);
      }
      for(let j=0;j<4;j++) {
        const center=V3.lerp(ribbon[2],ribbon[3],.19+.19*j);
        tube(b,[V3.add(center,[-.11,.41,s*.12]),V3.add(center,[.19,-.36,s*.14])],.091,'fff6d8',5);
      }
    }
  }
  function brooch(b) {
    // Embossed paw on a gold enamel badge, readable from the chase view.
    const place=[-3.1,18.43,0];
    cyl(b,[-3.1,17.1,0],2.08,2.06,1.36,'a75b2f',18);
    hoop(b,place,1.98,.31,'ffd862',[0,0,0],18);
    cyl(b,place,1.84,1.84,.12,navy,18);
    oval(b,[-3.48,18.61,0],[.75,.26,.88],cream,10,5);
    for(let i=-1;i<=1;i++) oval(b,[-2.15-.36*Math.abs(i),18.62,i*.85],[.47,.24,.38],gold,8,4);
    for(const s of [-1,1]) {
      const z=7.58*s;
      hoop(b,[3.93,9.43,z],1.53,.17,'ffda66',[0,0,0],14);
      tube(b,[[3.91,8.72,8.34*s],[3.91,9.26,8.55*s],[3.91,9.42,8.55*s]],.13,ink);
      oval(b,[4.52,10.05,8.21*s],[.25,.25,.17],cream,7,4);
    }
  }
  // Saved breed indices are stable. Dimensions stay entirely in the visual
  // rig so a big ruff never extends the hit capsule or changes the shot.
  const breeds=[
    {name:'Hauskatze'},
    {name:'Maine Coon',coat:'ginger',eye:3,build:[1.06,1.04,1.09],head:[1.03,1.04,1.03],ear:[1,1.12,.91],brush:1.39},
    {name:'Siamkatze',coat:'siamese',eye:4,build:[1,1.075,.84],head:[1.035,1,.95],ear:[1,1.28,1.43],brush:.57},
    {name:'Perser',coat:'snow',eye:2,build:[.96,.89,1.14],head:[.84,1.04,1.04],ear:[.84,.61,.8],brush:1.29},
    {name:'Bengal',coat:'leopard',eye:3,build:[1.055,.99,.97],head:[1,.95,1],ear:[.9,.87,1],brush:.92},
    {name:'Japan-Bobtail',coat:'calico',eye:2,build:[.95,1.02,.97],head:[1,1,1],ear:[1,1.19,.88]},
    {name:'Britisch Kurzhaar',coat:'blue',eye:2,build:[.98,.97,1.16],head:[.92,1.03,1.04],ear:[.9,.78,.9],brush:1.08},
    {name:'Sphynx',coat:'peach',eye:1,build:[.97,1.03,.86],head:[.94,.97,.99],ear:[1.25,1.49,1.55],brush:.45}
  ];
  // Eyelid and brow share one expression, even with a custom iris.
  const expression=[.13,-.09,.12,-.32,.08,.54,.42,.29];
  const signature={
    leopard:['df9139','512424','ffe8ad','8f421b'],
    blue:['777f9e','35354d','a4aec5','555875'],
    peach:['d49280','995567','efb49c','bb7264']
  };
  // Cycles-baked undercoat. Each lock shares the parent joint's draw call
  // and samples the actual coat pattern once at its root.
  const grooms=new Map();
  function dressCoat(b,key,base,sample){
    const src=window.CT_RUFF?.[key];
    if(!src || !window.atob)return;
    let locks=grooms.get(key);
    if(!locks){
      const bytes=Uint8Array.from(window.atob(src),c=>c.charCodeAt(0));
      const data=new DataView(bytes.buffer);
      locks=[];
      for(let i=0;i<bytes.length;i+=10){
        const p=[0,2,4].map(j=>data.getInt16(i+j,true)/1024);
        const n=[6,7,8].map(j=>data.getInt8(i+j)/125);
        locks.push([p,n,bytes[i+9]/216]);
      }
      grooms.set(key,locks);
    }
    const order=[0,3,1,1,3,4,1,4,2,2,4,5,3,6,4,4,6,5];
    for(let i=0;i<locks.length;i+=7){
      const tint=sample(locks[i+1][0])||base;
      for(const j of order){
        const [p,n,a]=locks[i+j];
        b.vert(p,n,[tint[0]*a,tint[1]*a,tint[2]*a]);
      }
    }
  }
  // A single extra joint, also for the fully dressed 28-part rig.
  // Local +X faces the camera. The two lobes attach under the whisker pads.
  function attachJaw(mouth){
    const fur=mouth.userData.chin||cream;
    const jaw=cached('jaw:'+fur,()=>part('open mouth',[.52,-.2,0],b=>{
      const gum='401525',deep='1f1021';
      // Cross sections follow the smile. The bottom lip curls back underneath
      // the hollow and joins the fur, even in a three-quarter view.
      const surface=(u,t,offset=0)=>{
        const z=2.06*u,side=Math.abs(u),h=Math.pow(Math.max(.001,1-u*u),.69);
        return [.05-.22*u*u+.055*t-.065*sin(t*PI)+offset,
          .16-.28*sin(side*PI)-t*2.33*h,z];
      };
      function strip(n,r,a,d,col){
        for(let i=0;i<n;i++){
          const u=r*(2*i/n-1),v=r*(2*(i+1)/n-1);
          b.quad(a(u),a(v),d(v),d(u),c(col));
        }
      }
      const curve=(t,x)=>u=>surface(u,t,x);
      // Recess the throat behind the fangs, tapering to zero at the corners.
      const recess=u=>surface(u,.445,-.315*(1-u*u));
      strip(16,1,curve(0,0),recess,deep);
      strip(16,1,recess,curve(.68,-.08),gum);
      strip(16,1,curve(.68,-.08),curve(1,0),gum);
      strip(16,1,curve(.92,.018),curve(1.05,.05),'281826');
      strip(16,1,curve(1.05,.05),curve(1.105,-.18),fur);
      strip(16,1,curve(1.105,-.18),curve(1.085,-1.03),fur);
      strip(16,1,curve(1.085,-1.03),curve(.72,-2.62),fur);
      // The tongue is inset, with a dip along the centre and a thin catchlight.
      // A convex tongue with recessed centre, a rose edge and a shaded underside.
      const tip=u=>.599+.317*Math.pow(u/.72,4)+.065*Math.exp(-42*u*u);
      const tongue=(v,offset)=>u=>surface(u,tip(u)*(1-v)+v*.942,
        .03+.12*sin(v*PI)*(1-(u/.72)**2)-.027*Math.exp(-56*u*u)+offset);
      const rose=['923446','ca5268','ed7181','e66476','d5546d','bd425a','aa364b','7f263b'];
      for(let j=0;j<8;j++)strip(18,.72,tongue(j/8,0),tongue((j+1)/8,0),rose[j]);
      // Curved canines with rounded bases and dark roots recessed under the lip.
      for(const s of [-1,1]){
        const rows=[[.025,.138,0,'bd9582'],[.084,.126,.026,'fff4d8'],[.19,.092,.057,'fff7db'],
          [.29,.055,.067,'fff4d4'],[.338,.009,.057,'ffe5b6']];
        let last;
        for(const [t,r,x,hue] of rows){
          const rim=Array.from({length:10},(_,i)=>{
            const a=i*TAU/10,u=s*(.592-.116*t)+r*cos(a);
            return surface(u,t,x+.044+.95*r*sin(a));
          });
          if(last)for(let i=0;i<10;i++){
            const j=(i+1)%10;
            b.quad(last[i],rim[i],rim[j],last[j],c(hue));
          }
          last=rim;
        }
      }
    }));
    jaw.visible=false;
    jaw.userData.expression=mouth.userData.expression;
    mouth.add(jaw);
    return jaw;
  }

  // Shared articulation for the stage, portrait and match. Only the lower
  // face drops. Its pivot also recedes as it opens to keep the profile feline.
  function poseMouth(mouth,jaw,open,voice,smile=0,tilt=0){
    const clamp=x=>Math.min(1,Math.max(0,x));
    const a=clamp(open),wide=clamp(voice?.wide||0),round=clamp(voice?.round||0),
      press=clamp(voice?.press||0),corner=clamp(smile)*(1-.74*round)*(1-.63*press);
    const face=mouth.userData.expression;
    if(face){
      const lips=face.lips,brows=face.brows;
      lips[0]=a; lips[1]=clamp(round); lips[2]=clamp(wide+.58*corner); lips[3]=clamp(press);
      const accent=clamp(voice?.accent||0), lift=.37*accent+.12*a+.09*corner;
      const aside=.48*tilt+.12*corner;
      brows[0]=lift+aside; brows[1]=lift-aside;
      brows[2]=Math.min(1,corner+.17*wide); brows[3]=Math.max(-1,Math.min(1,tilt));
    }
    // Consonant pressure draws the lower lip in. Rounding also suppresses
    // the held grin so an O stays readable during victory gestures.
    mouth.scale[0]=1+.18*round-.042*press;
    mouth.scale[1]=1-.15*press;
    mouth.scale[2]=1+.178*wide-.324*round+.12*corner-.055*press;
    mouth.rot[0]=tilt*(1-a)*.105;
    jaw.visible=a>.038;
    jaw.scale[0]=1;
    jaw.scale[1]=.055+.98*a;
    jaw.scale[2]=.91+.09*a+.075*wide-.058*round;
    jaw.rot[2]=-.275*a;
    jaw.pos[0]=.52+.063*round-.025*press;
    jaw.pos[1]=-.2-.055*(1-a);
  }

  function catModel(style,v,pattern=0,ultra=false,breed=0,dressed=false) {
    const [base,dark,bib,tip]=style==='snow'?['fffefa','858da7','fff3df','c9cee2']:style==='ghost'?['bcf7ff','629dcf','edffff','87cbfa']:signature[style]||coats[style];
    const coon=breed===1,persian=breed===3,bengal=breed===4,british=breed===6,bare=breed===7;
    const fluffy=coon||persian,brush=breeds[breed].brush||1;
    const striped=pattern===1 || (!pattern && (style==='ginger'||style==='tabby'));
    const iris=style==='siamese'?'65d9ff':['62efd0','ffc245','94e46b','72dfff'][v];
    function coatTint(head) {
      return ([x,y,z])=>{
        const f=head?x-2.4:x, h=head?y-5:y;
        if(pattern===2) {
          const side=z<0?-1:1;
          if((f+3*side)**2+(h-3)**2+(.53*Math.abs(z)-3)**2<11 ||
            (f-3*side)**2+(h-1)**2+(.5*Math.abs(z)-4)**2<7 ||
            (!head && (f+6)**2+(h-1)**2<8)) return c(dark);
        }
        if(pattern===3) {
          if(head && f>1 && Math.abs(z)<2.06-.18*h) return c(snow);
          if(!head && Math.abs(z)<1.76 && h>0) return c(snow);
          if(h>0) return c(dark);
        }
        if(!pattern && bengal && h> -3){
          // Stagger the rosettes across the flank and break up the forehead.
          if(head && f>2 && h>2 && cos(z*2.15+.22*h)>.25)return c(dark);
          if(!head || f<=2){
            const u=f+.34*h, w=h+.28*Math.abs(z);
            const d=Math.hypot((u+2.35*Math.floor((w+2)/4)+48)%4.7-2.35,((w+18)%4-2)*1.23);
            if(d<1.46)return c(d<.72?tip:dark);
          }
        }
        if(!pattern && style==='calico') {
          if((f+3)**2+(h-3)**2+0.48*(z-4)**2<45) return c(dark);
          if((f-3)**2+(h-3)**2+0.65*(z+4)**2<48 || (!head && f<-5)) return c(tip);
        }
        if(!pattern && style==='siamese' && head && (f>4 || f>1 && h<2)) return c(dark);
        if(!pattern && style==='black') return h>4?c(dark):undefined;
        if(head ? h < -2.6+Math.max(0,f-2)*0.63 : h < -3.4+Math.max(0,f)*0.95) return c(bib);
        if(striped && h>0 && cos(f*1.25+h*0.35+v*0.4)>.42) return c(dark);
      };
    }
    const variant=(STYLES.indexOf(style)+pattern)&3, scarSide=(variant&1)?-1:1;
    const root=new Node('cat');
    const body=part('body',[-3.4,9.3,0],b=>{
      const sample=coatTint(false);
      if(window.catSculpt)window.catSculpt(b,'chest',ultra,c(base),sample,!bare&&!dressed&&style!=='ghost'?(fluffy?2:1):0);
      else {
        oval(b,[0,0,0],[11.3,7.45,7.25],base,ultra?36:16,ultra?18:8);
        b.paint(0,sample);
      }
      if(ultra&&!bare&&!dressed&&!window.catSculpt)coatTufts(b,false,base,dark,bib,striped,sample);
      if(ultra&&!bare&&!dressed&&!window.catSculpt&&style!=='ghost')dressCoat(b,fluffy?'lynxbody':'sleekbody',c(base),sample);
      if(fluffy&&!dressed)for(const s of [-1,1]){
        // A layered shoulder mantle reads even behind the over-the-back camera.
        for(let j=0;j<7;j++){
          const a=j*.45-.83, y=6.9*sin(a), z=s*6.92*cos(a);
          lock(b,[4,y*.72,z*.72],[-4.3,y*1.35-1.6,z*1.49],[0,sin(a),s*cos(a)],2.48,1.4,j<2?bib:base);
        }
      }
      // Tapered saddle marks wrap around the haunches.
      if(striped) for(const s of [-1,1]) for(let i=0;i<3;i++) {
        const x=-7+i*3.35;
        const surface=(dx,y)=>[x+dx,y,s*(.14+7.25*Math.sqrt(Math.max(0,1-((x+dx)/11.3)**2-(y/7.45)**2)))];
        const a=surface(-.8,4.3), d=surface(1.25,4.3), l=surface(-.45,2), r=surface(1,2);
        b.quad(a,l,r,d,c(dark)); b.tri(l,surface(.7,-1+i*.7),r,c(dark));
      }
    });
    const head=part('head',[4,12,0],b=>{
      const sample=coatTint(true);
      const sculpt=!!window.catSculpt;
      const muzzle=style==='black'?'64536c':bib;
      if(sculpt)window.catSculpt(b,'face'+breed,ultra,c(base),p=>{
        const [x,y,z]=p,w=Math.abs(z);
        let coat=sample(p)||c(base);
        if(x>6.8 && y<5.53){
          const lobe=((w-1.42)/2.69)**2+((y-3.1)/2.18)**2;
          const chin=(w/(fluffy?3.9:3.05))**2+((y-1.37)/1.86)**2;
          const f=Math.min(1,Math.max(0,(1.13-Math.min(chin,lobe))*3.9));
          if(f>0)coat=blend(coat,blend(muzzle,cream,style==='black'?.1:.27),f);
          // Whisker bed: stipple the sculpt itself so the pores follow speech.
          const pad=Math.max(0,1-lobe);
          if(pad>0&&x>9.6){
            const freckles=Math.max(0,cos((w-2.08)*8.55+.83*sin(y*5))*cos((y-3.45)*7.21+.53*w));
            coat=blend(coat,dark,Math.min(.60,freckles**4*pad*.87));
          }
        }
        if(x>5.3 && w>1.3){
          const eye=((y-6.18-.135*(w-4.1))/1.85)**2+((w-4.1)/2.98)**2;
          const shadow=Math.min(.27,Math.max(0,1.24-eye)*.265);
          if(shadow)coat=blend(coat,dark,shadow);
        }
        if(!bare&&x>4.3&&y>5.3&&y<10.5){
          const arch=(w-3.84)**2*.14+(y-8.34-.075*w)**2;
          const ridge=Math.max(0,1-arch*.57);
          const glow=Math.max(0,1-((w-1.63)**2*.9+(y-6.57)**2*.28));
          coat=blend(coat,blend(muzzle,cream,.32),.235*ridge+.144*glow);
        }
        if(x>4.22 && y<5.73 && w>4.72 && !bare){
          const cheek=y+.43*(w-5);
          const bars=Math.max(0,1-Math.abs(cheek-4.98)*2.12,1-Math.abs(cheek-3.91)*2.78);
          if(bars>0)coat=blend(coat,dark,bars*(striped||bengal?.84:.35));
        }
        if(x>6.7 && y>7.6 && w<3.32 && (striped||bengal)){
          const arch=Math.abs(w-1.1-.39*(y-8.2));
          if(arch<.6||w<.39)coat=blend(coat,dark,.78);
        }
        return coat;
      },!bare&&style!=='ghost'?(fluffy?2:1):0);
      else {
        oval(b,[2.4,5,0],[7.75,7.35,8.35],base,ultra?40:20,ultra?20:10);
        b.paint(0,sample);
      }
      if(ultra&&!bare&&!sculpt)coatTufts(b,true,base,dark,bib,striped,sample);
      if(ultra&&!bare&&!sculpt&&style!=='ghost')dressCoat(b,fluffy?'lynxhead':'sleekhead',c(base),sample);
      if(bare){
        for(let j=0;j<2;j++){
          const h=8.71+.72*j;
          const wrinkle=Array.from({length:11},(_,k)=>{
            const z=(k-5)*.81,y=h+.31*cos(z*.8);
            return [2.4+7.75*Math.sqrt(1-((y-5)/7.35)**2-(z/8.35)**2),y,z];
          });
          tube(b,wrinkle,.053,blend(base,dark,.4));
        }
      }
      if(ultra&&style!=='ghost')for(const s of [-1,1]){
        // Supraorbital whiskers: two fine brow hairs sweeping up and back,
        // which carry the expression in close-ups. Roots sit on the skull.
        const hair=style==='black'||style==='tuxedo'||bare?blend(bib,base,.3):blend(dark,ink,.4);
        for(let k=0;k<2;k++){
          const y=8.15+.45*k, z=s*(3.3+.75*k);
          const x=2.4+7.55*Math.sqrt(Math.max(0,1-((y-5)/7.35)**2-(z/8.35)**2));
          tube(b,[[x,y,z],[x-.55,y+1.25-.3*k,z+s*1.2],[x-2.1,y+2.2-.4*k,z+s*2.1],[x-4.1,y+2.35-.5*k,z+s*2.5]],
            [.085,.06,.032,.012],hair,4);
        }
      }
      if(style!=='ghost'){
        for(const s of [-1,1])brow(b,s,base,dark,s===scarSide,ultra,expression[breed]);
        oldScars(b,scarSide,base,dark,variant);
      }
      if(striped&&!sculpt) {
        // A crown of three tapered markings, following the skull.
        const surface=(h,z)=>[2.4+7.86*Math.sqrt(1-(h/7.35)**2-(z/8.35)**2),h+5,z];
        for(let j=-1;j<=1;j++) {
          const z=j*2.15;
          const l=surface(4.6,z-.58), r=surface(4.6,z+.58);
          b.tri(l,r,surface(j?3.15:2.08,z*.85),c(dark));
          const a=surface(5.38,z-.73), d=surface(5.38,z+.73);
          b.quad(l,r,d,a,c(dark));
          b.quad(a,d,surface(6.03,z+.8),surface(6.03,z-.8),c(dark));
        }
      }
      for(const s of [-1,1]) {
        if(fluffy||british){
          if(!sculpt)oval(b,[3.6,3.33,6.1*s],persian?[4.65,4.14,3.3]:[4.18,3.56,2.85],base,ultra?18:10,ultra?10:6);
          if(fluffy&&!sculpt)for(let j=0;j<6;j++){
            const a=j*.455-.45, r=persian?10.15:11.44;
            lock(b,[5,4.41-4*sin(a),s*(5.17+1.6*cos(a))],
              [1.32,3.62-7.5*sin(a),s*(3.46+(r-3.1)*cos(a))],
              [.88,-.28*sin(a),s*.39*cos(a)],1.74,1.39,j>=3?bib:base);
          }
        }
        if(!sculpt)oval(b,[8.6,3.55,s*1.63],[2.43,2.1,2.4],muzzle,ultra?14:9,ultra?8:5);
        if(ultra){
          const freckle=blend(muzzle,dark,.55);
          for(const [x,y,z] of [[10.85,3.86,2.41],[10.61,3.53,2.94],[10.75,3.14,2.66]])
            oval(b,[x,y,z*s],[.111,.076,.081],freckle,7,4);
          if(!bare&&!sculpt)for(let k=0;k<8;k++){
            const t=k/7,h=5.28-3.28*t;
            lock(b,[6.08,h,6.52*s],[3.57-t,h-.5-.89*t,(8.74+.63*sin(PI*t))*s],
              [.71,.28,s*.8],.44,.36,k%3?base:blend(base,muzzle,.35));
          }
        }
        // Cheek tufts below the eye line.
        if(!ultra&&!bare)for(let j=0;j<2;j++) {
          const y=2.7-j*1.42;
          b.tri([3,y+1.6,s*7.7],[.1,y-.2,s*(8.9-j*.42)],[3.6,y-1,s*6.92],c(j?bib:base));
        }
      }
      nose(b,ultra,style==='ginger'||style==='tabby'||style==='snow');
    });
    const mouth=cached('mouth',()=>part('mouth',[10.76,3.32,0],b=>{
      tube(b,[[.28,.94,0],[.44,.36,0],[.57,-.06,0]],[.082,.071,.091],'482639',6);
      for(const s of [-1,1]){
        const curve=Array.from({length:6},(_,i)=>{
          const u=i/5;
          return [.61-.22*u*u,-.05-.28*sin(u*PI),s*2.06*u];
        });
        tube(b,curve,[.118,.124,.125,.104,.082,.035],'311b26',6);
      }
    }));
    mouth.userData.chin=style==='black'?'64536c':bib;
    // Hinged at the muzzle, independent of the jaw and eyelids.
    const whiskers=new Node('whiskers');
    whiskers.pos=[9.9,3.35,0];
    whiskers.add(part('fans',[0,0,0],b=>{
      const hair=style==='black'||style==='tuxedo'||style==='siamese'?cream:blend(dark,ink,.46);
      if(!ultra){
        for(const s of [-1,1]) for(let k=0;k<3;k++)
          tube(b,[[0,-k*.47,s*3],[-.7,.18-k*.78,s*5.8],[-2.4-k*.4,.35-k*1.52,s*8.95]],
            [.118,.096,.025],hair,4);
        return;
      }
      // Close-up fans: four graded, fine-tipped vibrissae per side that arc
      // forward from the pad and droop under their own weight. Lengths
      // alternate so the silhouette never reads as a comb.
      const tipCol=blend(hair,cream,.71);
      for(const s of [-1,1]) for(let k=0;k<5;k++){
        const len=[.91,1.08,.86,1.05,.72][k], y=.49-k*.246+.066*sin(k*7.9+s);
        const path=Array.from({length:11},(_,i)=>{
          const u=i*.1;
          return [.75+.89*u-4.02*u*u*len,y+u*(2.83-k*.85)-u*u*(1.62+.23*k),
            s*(2.25+.06*k+u*len*7.75)];
        });
        tube(b,path,path.map((_,i)=>.008+.045*(1-i*.1)),k%2?tipCol:blend(hair,tipCol,.37),4);
      }
    }));
    const hidden=n=>{ n.visible=false; return n; };
    const halo=hidden(cached('halo',()=>part('halo',[2,18.3,0],b=>{
      b.torus(6,.65,c('ffce43'),{ring:3,seg:16});
    },.72)));
    const tear=hidden(cached('tear',()=>part('tear',[8.35,3.16,6.35],b=>{
      oval(b,[0,0,0],[.9,1.18,.92],'49c8ff',6,3);
      cyl(b,[0,.15,0],.78,.02,2.1,ice,6);
      disc(b,[.2,.18,.88],.24,.32,snow,5);
    },.24)));
    head.add(mouth,whiskers,halo,tear);
    // Stagger the tips around the spine so the hackles read from above too.
    body.add(hidden(part('furPuff',[0,0,0],b=>{
      // Beside single hairs those few large tips look like cardboard. Ultra gets slim tufts over the same area.
      if(ultra) {
        for(let i=0;i<21;i++) for(let j=-10;j<=10;j++) {
          const mix=Math.sin(i*12.99+j*78.23)*43758.55, stray=mix-Math.floor(mix);
          const x=-8.4+i*.62+.4*stray, a=.14*j+.07*(i%2)+.06*stray, r=7.4*Math.sqrt(1-(x/11.3)**2);
          const point=(dx,da,len)=>[x+dx,len*cos(a+da),len*sin(a+da)];
          const tip=point(-2-1.2*stray,.12*(stray-.5),r+.9+1.7*stray);
          const l=point(-.2,-.04,r-.6),m=point(.3,0,r-.35),q=point(-.2,.04,r-.6);
          const tone=c(striped && i%7<2 ? dark : base);
          b.tri(l,tip,m,tone); b.tri(m,tip,q,tone); b.tri(l,q,tip,tone);
        }
        return;
      }
      for(let i=0;i<6;i++) for(let j=-2;j<=2;j++) {
        const x=-8+i*2.38,a=.69*j+.09*(i%2),r=7.4*Math.sqrt(1-(x/11.3)**2);
        const point=(dx,da,len)=>[x+dx,len*cos(a+da),len*sin(a+da)];
        const tip=point(-2.8,.07,r+2.6+(i+j+2)%3*.64);
        const l=point(-1.6,-.46,r-.85),m=point(2.4,.02,r-.12),q=point(-1.6,.46,r-.85);
        b.tri(l,tip,m,c(i%3||!striped?base:dark)); b.tri(m,tip,q,c(base)); b.tri(l,q,tip,c(base));
      }
    })));

    for(const s of [1,-1]) {
      const side=s>0?'L':'R';
      const ear=part('ear'+side,[1.15,9.5,4.2*s],b=>{
        const outer=style==='calico'?(s>0?dark:tip):style==='siamese'?dark:base;
        const torn=style!=='ghost'&&!bare&&!british&&!persian&&s===scarSide;
        pinna(b,s,outer,bib,torn,bare,breed,ultra);
      });
      const eye=catEye(side,iris,ultra,breed);
      eye.rot[1]=eyeSocket(s).rot[1];
      const pupil=cached((ultra?'ultraPupil':'pupil')+side,()=>part('pupil'+side,[s*.482,-.068,.572],b=>{
        slitPupil(b,s,ultra);
      }));
      const cross=hidden(cached('cross'+side,()=>part('xEye'+side,eye.pos.slice(),b=>{
        // Eyes squeezed shut, > <. A dark X with a light rim turned into a military cross once she tumbled.
        for(const layer of [0,1]) for(const sign of [-1,1]) {
          const a=Math.atan2(-s*4.2,sign*1.9), w=layer?.56:.86, h=layer?2.62:2.92;
          const corner=(x,y)=>[s*.1+x*cos(a)-y*sin(a),sign*.95+x*sin(a)+y*cos(a),.58+layer*.14];
          b.quad(corner(-w,-h),corner(w,-h),corner(w,h),corner(-w,h),c(layer?ink:cream));
        }
      })));
      cross.rot[1]=eye.rot[1];
      eye.add(pupil); head.add(ear,eye,cross);
      if(ultra&&style!=='ghost')for(const k of [1,-1]){
        const lid=part((k>0?'lidTop':'lidBase')+side,eye.pos.slice(),b=>velvetLid(b,s,k,base,dark));
        lid.rot[1]=eye.rot[1];lid.pos[1]+=k*1.86;lid.scale[2]=.34;head.add(lid);
      }
    }
    const scarf=cached(ultra?'ultraScarf':'scarf',()=>part('scarf',[3.35,11.67,0],b=>{
      b.torus(5.92,1.85,c(snow),{scale:[1,1.17,1.04],rot:[0,0,-.36],seg:ultra?24:12,ring:ultra?10:5});
      b.paint(0,([x,y,z])=>blend('544d59',snow,.47+.41*sin(1.81*y+.71*x+.14*z)));
      if(ultra)scarfDetail(b);
      for(const s of [-1,1]) {
        oval(b,[-3,.93,s*6.75],[2.5,2.27,1.41],'d6c6bd',7,4);
        if(!ultra)poly(b,[-3,1,s*7.12],[[0,1.5],[-5,2.5],[-11,1.4],[-8.9,.61],[-10.14,.36],
          [-8.71,-.35],[-10.1,-2.36],[-4,-1.1],[0,-1.5]],.94,snow,.13);
        poly(b,[-3,.4,s*7.32],[[0,1],[-3,-.2],[-5,-4.7],[-2.8,-4.2],[-1.85,-5.45],[1,-.8]],.76,'aaa2a5');
        poly(b,[.2,-1,s*7.2],[[-3,1],[3,1],[1,-4.6]],.65,snow);
        // Diagonal repair stitches cross a rough patch. Keep the material
        // in the scarf mesh so fabric and thread both inherit team tint.
        const stitch=(x,y)=>[x,y,s*7.79];
        b.quad(stitch(-5.71,-.97),stitch(-4.42,-.49),stitch(-3.74,-2.36),stitch(-5.21,-2.76),c('4d4750'));
        for(let i=0;i<3;i++){
          const x=-5.66+.43*i;
          b.quad([x,-1.89,s*7.85],[x+.22,-1.91,s*7.85],[x+.57,-1.17,s*7.85],[x+.38,-1.14,s*7.85],c('fff8dc'));
        }
      }
    },.095));
    const bell=cached(ultra?'ultraBell':'bell',()=>part('bell',[0,0,0],b=>{
      if(ultra)brooch(b);
      for(const s of [-1,1]) {
        oval(b,[3.93,9.47,s*7.59],[1.55,1.55,.91],gold,ultra?14:8,ultra?7:4);
        disc(b,[3.93,9.12,s*8.52],.4,.51,ink,7);
      }
    }));
    root.add(body,head,scarf,bell);
    const legMeshes=[];
    for(const front of [true,false]) for(const s of [1,-1]) {
      const idx=+front;
      if(!legMeshes[idx]) legMeshes[idx]=part('leg',[0,0,0],b=>{
        const sock=style==='siamese'?dark:style==='black'||(v===1&&striped)?base:bib;
        if(window.catSculpt){
          window.catSculpt(b,front?'paw0':'paw1',ultra,c(style==='siamese'?tip:base),
            ([x,y,z])=>y< -4.78+.22*x+.13*cos(z*3)?c(sock):null,bare?0:fluffy?2:1);
          if(ultra)for(const d of [-1,1])tube(b,[[3.48,-6.11,d*.81],[3.74,-6.81,d*.81],[3.5,-7.39,d*.81]],
            [.023,.068,.018],blend(sock,ink,.53),4);
        }else{
          oval(b,[0,-2.04,0],[front?2.85:3.52,4.92,2.78],style==='siamese'?tip:base,ultra?13:8,ultra?7:4);
          oval(b,[.62,-6.15,0],[3.3,2.15,2.9],sock,ultra?13:8,ultra?7:4);
          if(ultra&&!bare)pawDetail(b,front,base,sock);
        }
        const beans=new Builder();
        for(const dz of [-1,1]) disc(beans,[1.87,dz*.79,0],.52,.46,rose,6);
        b.merge(beans,{pos:[0,-7.88,0],rot:[PI/2,0,0]});
        oval(b,[.57,-7.99,0],[1.29,.31,1.21],rose,5,3);
      }).mesh;
      const leg=new Node('leg'+(front?'F':'B')+(s>0?'L':'R'),legMeshes[idx]);
      leg.pos=[front?6.18:-9.03,8.3,s*4.19]; root.add(leg);
    }
    // Root-relative so a walking cycle never changes the aim angle.
    root.add(part('hand',[9.1,4.45,5.85]));
    if(breed===5){
      // Short pompom pivots at the same hip as the long articulated tails.
      root.add(part('tail',[-12.4,10.85,0],b=>{
        oval(b,[-2.8,1,0],[4.54,4.03,4.18],tip,14,9);
        for(let j=0;j<12;j++){
          const a=j*TAU/12;
          lock(b,[-2,1+3*sin(a),3*cos(a)],[-7.6,1+4*sin(a),4*cos(a)],
            [0,sin(a),cos(a)],1.28,1,j%3?tip:base);
        }
      }));
      return root;
    }
    let parent=root;
    const joints=[[-12.4,10.85,0],[-5.25,2.42,.3],[-2.55,5.34,.2],[.44,5.29,0],[3.65,2.68,-.22]];
    for(let i=0;i<4;i++) {
      const end=joints[i+1];
      const n=part(i?'tail'+i:'tail',joints[i],b=>{
        const color=bengal?(i%2?dark:base):i===3?(striped||style==='tuxedo'?bib:tip):style==='siamese'?dark:i%2?tip:base;

        // Match surface tangents at each pivot. A short overlap keeps
        // the articulated joints closed when the tail waves.
        const angles=[2.92,2.43,1.79,1.06,.27];
        const radii=ultra?[2.1,2.73,3.06,2.89,2.22]:[2.1,2.48,2.76,2.74,2.1];
        const sides=ultra?16:9;
        const ring=(t,k)=>{
          const a=angles[i]+(angles[i+1]-angles[i])*t, u=k*TAU/sides;
          const radius=brush*(radii[i]+(radii[i+1]-radii[i])*t-(t<0?.29:0));
          const n=[-sin(a)*cos(u),cos(a)*cos(u),sin(u)];
          const bend=.48*t*(1-t)*4;
          const p=[t*end[0]-sin(a)*bend,t*end[1]+cos(a)*bend,t*end[2]];
          return [V3.add(p,V3.scale(n,radius)),n];
        };
        const rows=ultra?[-.12,.19,.3,.53,.74,.87,1.055]:[-.12,.5,1.055];
        for(let k=0;k<sides;k++) {
          const next=(k+1)%sides;
          for(let j=1;j<rows.length;j++) {
            const A=ring(rows[j-1],k), B=ring(rows[j-1],next);
            const C=ring(rows[j],k), D=ring(rows[j],next);
            const line=ultra && (j===2 || (j===5 && i===2));
            const band=line?blend(color,striped?dark:bib,.48):c(color);
            b.tri(A[0],B[0],C[0],band,A[1],B[1],C[1]);
            b.tri(B[0],D[0],C[0],band,B[1],D[1],C[1]);
          }
          if(ultra && !bare && (fluffy || (k+2*i)%2===0)) {
            const [root,norm]=ring(.18,k);
            const [top,radial]=ring(.89,k+.17*sin(i+k));
            lock(b,V3.sub(root,V3.scale(norm,.57)),V3.add(top,V3.scale(radial,(fluffy?1.27:.66)+.24*cos(i*7+k*4))),norm,
              .88,.44,blend(color,bib,.088));
          }
        }
        if(i===3) oval(b,end,[2.23*brush,2.2*brush,2.18*brush],color,ultra?14:9,ultra?7:5);
      });
      parent.add(n); parent=n;
    }
    return root;
  }
  const LOOKS={
    breed:breeds.map(b=>b.name),
    fur:['Original','Tabby','Tuxedo','Ginger','Calico','Black','Siamese','Snow'],
    pattern:['Natural','Stripes','Spots','Blaze'],
    eyes:['Natural','Mint','Amber','Lime','Sky','Violet'],
    body:['Classic','Plush','Lanky','Pocket'],
    hat:['None','Beret','Crown','Beanie','Top hat','Pirate','Chef','Sprout','Night key','Express','Stockpot','Showtime'],
    glasses:['None','Round','Shades','Hearts'],
    outfit:['Team scarf','Varsity','Raincoat','Admiral','Starlight'],
    voice:['Classic','Squeaky','Gravel','Royal'],
    personality:['Curious','Chill','Nervous','Bold']
  };
  const irises=['','62efd0','ffc245','94e46b','72dfff','d09aff'];
  function catEye(side,iris,ultra=false,breed=0) {
    const s=side==='L'?1:-1;
    return cached((ultra?'ultraEye':'eye')+side+iris+breed,()=>part('eye'+side,eyeSocket(s).pos,b=>{
      alleyEye(b,iris,s,ultra,expression[breed]);
    }));
  }
  function hatModel(b,id) {
    const plum='47244e', cherry='d7294d', jade='30e3bb';
    switch(id) {
      case 8: { // Rika's midnight cap with a brass skeleton key
        oval(b,[2,11.8,0],[5.7,3.8,5.25],plum,14,6);
        hoop(b,[2,12.12,0],5.26,.83,'684385');
        oval(b,[5.7,12.72,2.4],[2.5,2.1,2.9],plum,9,4);
        b.torus(1.09,.34,c(gold),{pos:[7.95,13.2,3],rot:[0,0,PI/2],seg:10,ring:4});
        box(b,[7.95,13.2,.18],.65,.53,4.2,gold);
        for(let i=0;i<2;i++)box(b,[7.95,12.76,-1.7+i],.61,1.08,.46,gold);
        break;
      }
      case 9: { // Zip's courier visor with folded wings
        oval(b,[2,11.67,0],[5.98,3.83,5.42],cherry,14,6);
        oval(b,[6.68,11.34,0],[4.3,.54,4.69],ink,14,4);
        oval(b,[6.72,11.61,0],[4.44,.44,4.76],'ff923d',14,4);
        for(const s of [-1,1]){
          poly(b,[2,13,s*4.68],[[-6,4],[-1,3],[2,1],[2,0],[0,-1],[-4,.2],[-2,1],[-5,2],[-3,2.3]],.69,cream);
          oval(b,[2,13,s*5.13],[1.22,1.19,.47],gold,8,4);
        }
        box(b,[7.85,13,0],.45,1.6,2.6,cream);
        for(const s of [-1,1])tube(b,[[8.12,13.75,1.24*s],[8.12,12.9,0]],.12,cherry,4);
        break;
      }
      case 10: { // Brösel wears the copper stockpot upside down
        cyl(b,[2,11.08,0],5.2,4.72,4.63,'bb562d',14);
        hoop(b,[2,11.57,0],5.12,.52,'ffbb64');
        hoop(b,[2,15.54,0],4.64,.26,'ffd887');
        cyl(b,[2,15.59,0],1.26,1.5,1.17,ink,10);
        for(const s of [-1,1]){
          tube(b,[[1,13.89,s*4.7],[.55,14.4,s*6.6],[3.8,14.4,s*6.6],[3.3,13.89,s*4.7]],.47,navy,6);
          oval(b,[6.84,14,s*1.25],[.52,.47,.47],gold,6,3);
        }
        break;
      }
      case 11: { // Vesper's velvet pillbox with a peacock plume
        cyl(b,[2.1,11,0],4.89,5,3.67,'075665',14);
        hoop(b,[2.1,11.68,0],4.92,.56,jade);
        oval(b,[2.1,14.63,0],[5.01,.92,5.05],'16969a',12,4);
        for(let i=0;i<2;i++){
          const z=2.9+i*.54;
          tube(b,[[6,12.6,z],[5,15,z+1],[2,16.75+i,z+2],[-1,17.1+i*2,z+2.7]], [.4,1.15,1.63,.09],i?jade:berry,6);
        }
        oval(b,[6.42,13.12,2.54],[.73,1.34,1.23],gold,8,4);
        oval(b,[6.91,13.12,2.54],[.45,.94,.85],berry,8,4);
        break;
      }
      case 1: // tilted beret with a brass pin
        cyl(b,[2,11.21,0],4.6,4.7,1.3,plum,14);
        oval(b,[1.95,12.76,.86],[5.66,1.83,5.24],cherry,16,6);
        oval(b,[2,14.54,.9],[.51,.62,.48],plum);
        oval(b,[6.25,12.93,3.55],[.52,.83,.68],gold);
        break;
      case 2: // circlet with points and alternating gems
        cyl(b,[2.28,10.94,0],4.16,4.58,2.8,gold,16);
        hoop(b,[2.28,11.7,0],4.35,.49,'ffe992');
        for(let i=0;i<8;i++){
          const a=i*PI/4, p=(v,y,r)=>[2.28+r*cos(v),y,r*sin(v)];
          const top=p(a,i%2?16.1:17.65,4.95);
          b.tri(p(a-.42,13.4,4.48),top,p(a+.42,13.4,4.48),c(i%2?gold:'ffd454'));
          oval(b,top,[.53,.55,.53],'fff0a0',6,3);
          oval(b,p(a,13.08,4.45),[.55,.76,.55],i%2?jade:berry,6,3);
        }
        break;
      case 3:
        oval(b,[2.24,11.65,0],[5.64,4.55,5.3],'11879e',14,6);
        hoop(b,[2.24,12.23,0],5.14,1.08,teal);
        hoop(b,[2.24,13.8,0],4.7,.32,ice);
        oval(b,[2.24,16.9,0],[1.98,1.84,1.95],cream,9,4);
        for(let i=0;i<10;i++){
          const a=i*TAU/10;
          oval(b,[2.24+cos(a)*1.61,17.1+.44*cos(3*a),1.6*sin(a)],[.82,.9,.82],snow,5,3);
        }
        break;
      case 4:
        cyl(b,[2.1,11.46,0],6.02,6.12,.84,ink,18);
        cyl(b,[2.1,11.89,0],4.18,4.86,6.42,plum,16);
        cyl(b,[2.1,12.47,0],4.38,4.52,1.65,berry,16);
        hoop(b,[2.1,18.3,0],4.78,.26,navy);
        box(b,[6.58,13.3,0],.47,1.47,1.66,gold);
        break;
      case 5: {
        oval(b,[2.1,11.79,0],[5.2,3.6,4.9],ink);
        const brim=[[-8,2],[-7.6,0],[-4,-1.3],[4,-1.3],[7.6,0],[8,2],[5.2,1.3],[2,4.91],[0,5.44],[-2,4.91],[-5.2,1.3]];
        b.extrude(brim,1.1,c(ink),{pos:[6.5,12,0],rot:[0,PI/2,0]});
        tube(b,brim.slice(5).concat([brim[0]]).map(([z,y])=>[6.72,y+12,-z]),.38,gold);
        oval(b,[7.1,14.35,0],[.52,1.26,1.46],snow);
        for(const s of [-1,1]){
          oval(b,[7.42,14.48,s*.57],[.21,.42,.34],ink);
          tube(b,[[7.1,13,s*1.72],[7.1,12,-s*1.72]],.22,snow);
        }
        break;
      }
      case 6:
        cyl(b,[2,10.74,0],4.36,4.51,4.25,'ffe3b8',14);
        for(let i=0;i<7;i++){
          const a=TAU*i/7;
          oval(b,[2+3.44*cos(a),15.64+.53*cos(3*a),3.44*sin(a)],[2.59,2.6,2.45],snow,9,5);
        }
        oval(b,[2,16.51,0],[3.77,3.14,3.77],snow,9,5);
        hoop(b,[2,12.14,0],4.43,.41,cherry);
        break;
      case 7:
        tube(b,[[2,11.12,0],[1.51,13.72,.1],[2,16.75,0]],.36,'438a44');
        for(const s of [-1,1]){
          const leaf=new Builder();
          oval(leaf,[0,0,0],[1.92,.76,3.27],s>0?'9adb46':'58b84d',10,5);
          tube(leaf,[[0,.44,2.68],[0,.8,0],[0,.44,-2.68]],.12,'ceec78');
          b.merge(leaf,{pos:[1.95,16.54,2.55*s],rot:[-s*.52,0,0]});
        }
        break;
    }
  }
  // Fastenings live in the existing joint meshes, so the full outfit, jaw
  // and blinking eyes fit one palette. Only the close mesh needs the trim.
  function millinery(b,id) {
    const rosette=(x,y,z,gem)=>{
      oval(b,[x,y,z],[.32,.93,.9],'925919',9,4);
      oval(b,[x+.22,y,z],[.32,.69,.66],gold,9,4);
      oval(b,[x+.47,y,z],[.18,.43,.42],gem,8,4,true);
    };
    const seam=(x,y,r,d,col)=>{
      for(let j=0;j<20;j++){
        const a=TAU*j/20;
        tube(b,[[x+r*cos(a),y,r*sin(a)],[x+r*cos(a+.12),y+d,r*sin(a+.12)]],.063,col,3);
      }
    };
    if(id===1){
      seam(2,11.67,4.74,.07,'f0b467');
      rosette(7.23,12.76,1.56,'008a91');
      tube(b,[[7.15,12.6,1.4],[6.8,11.46,2],[6.4,11.03,2.4]],.17,'f5cb5d');
    }else if(id===2){
      oval(b,[2.28,13.31,0],[4.12,2.37,4.08],'861638',16,6);
      hoop(b,[2.28,13.32,0],4.5,.18,'ffdf7b');
      for(let i=0;i<8;i++){
        const a=(i+.5)*PI/4;
        oval(b,[2.28+4.57*cos(a),12.65,4.57*sin(a)],[.32,.32,.32],cream,6,3);
      }
    }else if(id===3){
      for(let i=0;i<24;i++){
        const a=i*TAU/24,r=(h,t)=>[2.24+h*cos(a+t),t*5+12.02,h*sin(a+t)];
        tube(b,[r(6.13,-.12),r(6.24,.04),r(5.96,.21)],.092,'71ddcf',4);
        if(i%2===0)tube(b,[r(5.12,.34),r(3.92,.68),r(1.48,.84)],.085,'5fe1d7',4);
      }
      box(b,[8.46,12.27,0],.25,1.35,2.32,'984833');
      for(let i=0;i<3;i++)box(b,[8.61,12.32,(i-1)*.52],.13,.77,.24,'f1bc64',.21);
    }else if(id===4){
      hoop(b,[2.1,14.12,0],4.5,.14,'ffca54',undefined,20);
      hoop(b,[2.1,11.95,0],5.98,.14,'a573bf',undefined,20);
      for(let i=0;i<9;i++){
        const a=i*.202+.16;
        oval(b,[2.1+4.55*cos(a),13.3-1.11*sin(i*.393),4.55*sin(a)],[.18,.18,.18],gold,5,3);
      }
      rosette(6.74,13.34,0,'56dafa');
    }else if(id===5){
      const path=[[4,12.9,4.2],[3,15.2,5.4],[1.5,17.4,7],[-2,18.64,8.33],[-5,18.4,9]];
      for(let j=0;j<4;j++){
        const p=path[j],q=path[j+1],w=[.42,1.15,1.22,.74,.03];
        for(const s of [-1,1])b.quad(p,q,[q[0],q[1]+s*w[j+1],q[2]-.16],[p[0],p[1]+s*w[j],p[2]-.19],c(s===1?'f75953':'c9234a'));
      }
      tube(b,path,.12,'ffc969');
      for(const s of [-1,1])tube(b,[[7.13,11.4,0],[7.13,11.72,s*4.1],[7.13,13.12,s*7.58]],.14,'e9ac54');
    }else if(id===6){
      seam(2,12.89,4.51,.02,'ce4150');
      for(let j=0;j<14;j++){
        const a=j*TAU/14;
        tube(b,[[2+4.47*cos(a),13.13,4.47*sin(a)],[2+4.66*cos(a),15.85,4.66*sin(a)]],.13,cream);
      }
      rosette(6.55,12.57,0,'b93332');
    }else if(id===7){
      for(const s of [-1,1]){
        for(let i=0;i<3;i++)for(const u of [-1,1]){
          let y=16.95+i*.48,z=1.1+i*.84;
          tube(b,[[2,y,z*s],[2+.96*u,y+.18,(z+.5)*s],[2+1.29*u,y+.21,(z+.69)*s]],.075,'ddf080',4);
        }
        oval(b,[2.15,17.83,s*3.59],[.41,.4,.4],'9ee6e3',7,4);
      }
    }
  }
  function frames(b,id,hi) {
    const rim=[null,'6d3727',ink,'f82b77'][id];
    tube(b,[[11.55,6.53,3.54],[11.87,6.93,0],[11.55,6.53,-3.54]],.32,rim);
    for(const s of [-1,1]) {
      const lens=new Builder();
      if(id===1) {
        hoop(lens,[0,0,0],3.02,.37,rim,[PI/2,0,0],16);
        hoop(lens,[0,0,.24],3.01,.14,gold,[PI/2,0,0],16);
        tube(lens,[[-1.95,1.65,.21],[-1.53,2.04,.21],[-1.1,2.33,.21]],.14,snow);
      } else {
        const profile=id===2 ? [[-3.52,2.49],[3.52,2.49],[3.1,-.38],[2,-2.15],[.19,-2.88],[-1.87,-2.35],[-2.9,-1.12]]
          : [[0,-3.3],[3.31,.1],[3.51,1.82],[2.73,2.76],[1.4,2.96],[0,1.81],[-1.4,2.96],[-2.73,2.76],[-3.51,1.82],[-3.31,.1]];
        poly(lens,[0,0,0],profile,.57,rim);
        poly(lens,[0,0,.36],profile.map(p=>p.map(x=>x*.81)),.23,id===2?'273454':'8d2a73');
        poly(lens,[0,0,.52],[[-1.8,1.61],[-.99,1.61],[-1.82,.45],[-2.12,.85]],.07,snow);
        poly(lens,[0,0,.52],[[-.68,1.61],[-.33,1.61],[-1.56,-.1],[-1.72,.16]],.07,id===2?ice:'ffc4d2');
      }
      if(hi){
        const edge=id===1?2.99:3.26;
        for(const side of [-1,1]){
          box(lens,[side*edge,1.08,.32],.47,.86,.37,id===3?'ffbbae':gold);
          oval(lens,[side*edge,1.07,.59],[.13,.13,.11],ink,6,3);
        }
        tube(b,[[7.1,6.83,s*7.98],[6.53,7.18,s*8.15],[5.3,7.24,s*8.39]],.14,'ffc979');
        if(id===1)tube(lens,[[1.83,-2.16,.19],[2.23,-1.69,.2],[2.58,-1.07,.21]],.104,ice);
      }
      b.merge(lens,{pos:[9.84,6.18,5.03*s],scale:[.85,.85,.85],rot:[0,s>0?1.064:PI-1.064,0]});
      tube(b,[[7,6.74,7.88*s],[4,6.66,8.35*s],[1,6.57,8.33*s]],.34,rim);
    }
  }
  function jacket(id,hi) {
    const fabric=[null,'237d9d','ffc225',navy,'542b87'][id];
    const trim=[null,cream,'f78216',gold,'cf9eff'][id];
    return cached('jacket'+id+(hi?'H':''),()=>part('jacket',[0,0,0],b=>{
      // Wrap the back and flanks, leaving the feet, tail and scarf free.
      const surface=(x,a,offset=0)=>{
        const r=Math.sqrt(1-(x/11.9)**2);
        return [x,(7.98+offset)*r*cos(a),(7.81+offset)*r*sin(a)];
      };
      for(let j=0;j<14;j++) {
        const a=(j-7)*.32;
        const xs=[-8.3,-7.55,-6.99,-6.32,-3,1,4.81,5.56];
        for(let i=1;i<xs.length;i++) {
          const x=xs[i-1], X=xs[i];
          b.quad(surface(x,a),surface(x,a+.32),surface(X,a+.32),surface(X,a),c([1,3,7].includes(i)?trim:fabric));
        }
      }
      for(const s of [-1,1]) {
        if(id===2) {
          oval(b,[-1.42,.4,s*7.7],[3.52,2.07,.59],'ff962d');
          tube(b,[[-4,1.14,s*8],[-1.6,.96,s*8.46],[1.1,1.17,s*8.15]],.25,cream);
        } else if(id===3) {
          for(let i=0;i<3;i++)oval(b,[3.32-i*2.9,-1.33,s*7.45],[.68,.7,.54],gold);
          tube(b,[[2.6,.1,s*7.55],[1,3.53,s*7.0],[-1.3,4,s*6.86]],.56,berry);
        } else {
          const star=Array.from({length:10},(_,i)=>{
            const a=PI/2+i*PI/5, r=i%2?1.38:2.99;
            return [r*cos(a),r*sin(a)];
          });
          poly(b,[-1,-.11,s*7.83],star,.54,id===1?cream:gold);
        }
      }
      if(hi){
        const thread=id===3?'ffd16a':'f4e3ba';
        for(const x of [-8.23,-6.29,4.8,5.53]){
          const path=Array.from({length:29},(_,i)=>surface(x,(i-14)*.16,.13));
          tube(b,path,x===-8.23?.17:.11,x===-6.29?fabric:trim,5);
        }
        for(const sign of [-1,1]){
          for(let j=0;j<12;j++){
            const a=j*.175*sign;
            tube(b,[surface(-7.14,a,.14),surface(-7.14,a+.089*sign,.14)],.072,thread,3);
          }
          if(id===3){
            for(let j=0;j<4;j++)tube(b,[surface(3.31-j*.48,sign*.91,.38),surface(3.31-j*.48,sign*1.41,.51)],.15,gold,5);
            tube(b,[surface(3.41,sign*1.03,.47),surface(1.41,sign*1.52,.38),surface(-2.01,sign*1.01,.31)],.13,'ffe280',5);
          }
          if(id===2)for(let j=0;j<3;j++)oval(b,[1.78,-1.1+j*1.27,sign*7.73],[.22,.21,.23],navy,7,3);
          if(id===1)for(let j=0;j<2;j++)tube(b,[surface(-4.3,sign*(.47+j*.2),.19),surface(-1.3,sign*(.47+j*.2),.22),surface(3.32,sign*(.47+j*.2),.14)],.18,cream,4);
          if(id===4)for(let j=0;j<5;j++)oval(b,surface(-4.32+j*1.75,sign*(1.07+.15*sin(j)),.36),[.26,.21,.26],j%2?gold:ice,6,3);
        }
      }
      if(id===4) for(let j=0;j<11;j++) {
        const p=surface(-6+j*.86,.81*sin(j*4),.15);
        oval(b,p,[.41,.4,.4],j%3?snow:gold,5,3);
      }
    }));
  }
  // Browsing breed/coat combinations in the wardrobe must not pin every
  // dense mesh for the entire session. Live rigs retain their own meshes.
  const catCache=new Map();
  function createCat({seed=0,style,teamColor,look,ultra=false}={}) {
    const k=seed>>>0;
    const pick=key=>{
      const v=look?.[key];
      return Number.isInteger(v) && v>0 && v<LOOKS[key].length ? v : 0;
    };
    const breed=pick('breed'), profile=breeds[breed];
    if(pick('fur')) style=LOOKS.fur[look.fur].toLowerCase();
    else if(profile.coat) style=profile.coat;
    else if(look?.breed===0&&!style)style='tabby';
    else if(!STYLES.includes(style)) style=STYLES[k%STYLES.length];
    const v=(k^(k>>>2))&3, pattern=pick('pattern');
    // Share dense coats across seeds. Eye colours are independent and
    // use their own cached blink meshes.
    const dressed=!!pick('outfit');
    // Preserve the phase and socks of a striped cat when the LOD changes.
    // The high rig replaces its irises below, so plain coats can still share.
    const striped=pattern===1||(!pattern&&(style==='ginger'||style==='tabby'));
    const variant=ultra&&!striped?0:v;
    const key=Number(!!window.catSculpt)+':'+breed+':'+style+':'+pattern+':'+(ultra?'high':'low')+variant+(dressed?':vest':'');
    const rig=catCache.get(key)||catModel(style,variant,pattern,ultra,breed,dressed);
    catCache.delete(key);
    catCache.set(key,rig);
    if(catCache.size>32)catCache.delete(catCache.keys().next().value);
    const n=rig.clone();
    // Per performance, never on a shared mesh or the cached prototype.
    const face=n.userData.expression={lips:new Float32Array(4),brows:new Float32Array(4)};
    n.traverse(part=>{
      const id=part.name;
      if(id==='mouth'||id==='head')part.userData.expression=face;
      part.userData.finish=/^(eye|pupil)[LR]$/.test(id)?2:id==='scarf'?3:id==='bell'?4:
        breed!==7&&/^(body|head|ear[LR]|tail[0-9]?|leg[FB][LR])$/.test(id)?1:0;
    });
    n.find('scarf').tint=(teamColor||c(berry)).slice();
    const eyes=pick('eyes')||profile.eye,hat=pick('hat'),glasses=pick('glasses'),outfit=pick('outfit');
    // Record the resolved portrait on this clone, never on a shared mesh or in the simulation.
    const shade=LOOKS.fur.findIndex(k=>k.toLowerCase()===style);
    n.userData.portrait={breed,fur:Math.max(0,shade),eyes:eyes||(style==='siamese'?4:v+1),hat};
    if(eyes||ultra) {
      const iris=irises[eyes] || (style==='siamese'?'65d9ff':irises[v+1]);
      for(const side of ['L','R']) n.find('eye'+side).mesh=catEye(side,iris,ultra,breed).mesh;
    }
    // Keep accessories in two slots so even a fully dressed rig with a jaw
    // fits in the renderer's 28-joint batch.
    if(hat||glasses) n.find('head').add(cached('facewear:'+hat+glasses+(ultra?'H':''),()=>part('facewear',[0,0,0],b=>{
      if(hat){hatModel(b,hat);if(ultra)millinery(b,hat)}
      if(glasses)frames(b,glasses,ultra);
    })));
    if(hat||glasses)n.find('facewear').userData.finish=6;
    if(outfit){
      const j=jacket(outfit,ultra);
      j.userData.finish=7;
      n.find('body').add(j);
    }
    const build=pick('body');
    n.scale=[[1,1,1],[1.05,.95,1.19],[.94,1.12,.93],[.86,.84,.86]][build];
    if(build===3)n.find('head').scale=[1.06,1.07,1.07];
    if(breed){
      const head=n.find('head');
      n.scale=n.scale.map((s,i)=>s*profile.build[i]);
      head.scale=head.scale.map((s,i)=>s*profile.head[i]);
      for(const side of ['L','R'])head.find('ear'+side).scale=profile.ear.slice();
    }
    return n;
  }

  function createGhost(teamColor) {
    const n=cached('ghost',()=>{
      const ghost=new Node('ghost');
      const face=catModel('ghost',0).find('head');
      face.pos=[0,12,0];
      face.find('halo').visible=true;face.find('halo').rot[2]=-.17;
      // Peaceful closed lids keep their shape at a grazing camera angle.
      for(const side of ['L','R']) {
        const eye=face.find('eye'+side);
        const lid=part('eye'+side,eye.pos.slice(),b=>{
          tube(b,[[-2,-.25,.25],[-1.2,.6,.54],[0,.91,.65],[1.2,.6,.54],[2,-.25,.25]],.31,navy);
        });
        lid.rot=eye.rot.slice();face.remove(eye);face.add(lid);
      }
      const wisp=part('wisp',[0,0,0],b=>{
        tube(b,[[-15,5,0],[-12,2,0],[-7,3,0],[-4,7,0],[-3,12,0],[-1,16,0]],[.05,1.8,3,5.6,6.5,4.1],'a4f6ff',12);
        for(const s of [-1,1])oval(b,[3.5,9,s*4.4],[2.5,3.1,2.15],'dcffff');
      },.31);
      wisp.alpha=.59;
      const ribbon=part('scarf',[0,11.3,0],b=>{
        hoop(b,[0,0,0],5.65,1.2,snow);
        for(const s of [-1,1])poly(b,[-1,0,s*5.52],[[0,1],[-9,2],[-7,0],[-9,-2],[0,-1]],.88,snow);
      },.24);
      ghost.add(wisp,face,ribbon);
      ghost.traverse(m=>{m.castShadow=false;});
      // Keep the face depth-tested. The translucent wisp supplies the fade
      // without blending the back of the skull over the muzzle and lids.
      face.emissive=.25;
      for(const side of ['L','R'])face.find('ear'+side).emissive=.3;
      return ghost;
    });
    n.find('scarf').tint=(teamColor||c(berry)).slice();
    return n;
  }

  // Pocket props. Shared thrown items use the same local mesh in the paw and in flight.
  const fin=[[-2,0],[1,2.4],[2,2.2],[1,0],[2,-2.2],[1,-2.4]];
  const flash=[[-.5,1],[-3.4,-.7],[-.65,-.55],[-1,-4.4],[3.3,.77],[.7,.58],[2,4.4],[-1.2,3.8]];
  function fishBadge(b,p,col,scale=1) {
    b.extrude([[-1.4,0],[-2.8,1.35],[-2.8,-1.35],[-1.4,-.25],[0,-1.42],[1.8,-1.12],[3,0],[1.8,1.12],[0,1.42]],.23,c(col),{pos:p,scale});
  }
  function fuse(b,g,x,y) {
    cyl(b,[x,y-.45,0],1.22,1,1.25,navy,8);
    tube(b,[[x,y+.6,0],[x-.4,y+2,0],[x-2,y+2.7,0],[x-2.6,y+3.6,0]],.38,ink);
    for(let i=0;i<4;i++) box(g,[x-2.6,y+3.65,0],.46,i%2?3:4,.53,gold,PI*i/4);
    oval(g,[x-2.6,y+3.65,0],[.81,.81,.81],cream,6,3);
  }
  function yarn(b,x,y,r) {
    oval(b,[x,y,0],[r,r,r],berry,10,6);
    for(const s of [-1,1]) for(let i=-1;i<=1;i++) {
      const path=[];
      for(let j=-3;j<=3;j++) {
        const a=j*.42, h=i*.39, k=Math.sqrt(1-h*h), t=sin(a)*k;
        path.push([x+r*(t*.8-h*.6),y+r*(h*.8+t*.6),s*r*k*cos(a)]);
      }
      tube(b,path,r*.072,'ff97ac',4);
    }
  }
  function claw(b,x,y) {
    // A curled silver claw with a brass ferrule and a pink binding.
    const path=[[0,0],[.4,2.1],[2,3.8],[4.4,3.9],[6,2.3],[6.1,.4],[5,-1.4],[3.1,-2.1]];
    tube(b,path.map(([u,v])=>[x+u,y+v,0]),[1.23,1.3,1.31,1.28,1.19,1,.69,.07],ice,6);
    cyl(b,[x,y-1.42,0],1.66,1.7,1.92,gold,7);
    for(let i=0;i<2;i++)cyl(b,[x,y-2.57+i*.65,0],1.46,1.49,.62,i?rose:berry,6);
  }
  const createYarnHook=()=>cached('yarn hook',()=>part('claw knot',[0,0,0],b=>claw(b,0,2.4),.16));
  function sprig(b,p,r) {
    for(let j=-1;j<=1;j++) b.extrude([[0,0],[-.47,.62],[-.41,1.13],[0,1.72],[.41,1.13],[.47,.62]],.36,
      c(j===0?'a8ed47':'48c171'),{pos:p,scale:r,rot:[.32*j,.18,j*.93]});
  }
  function tin(b,p,r,h,col) {
    const [x,y,z]=p;
    cyl(b,p,r,r,h,col,10);
    for(const dy of [-.24,h-.42]) cyl(b,[x,y+dy,z],r+.28,r+.28,.62,ice,10);
  }
  function item(id,flight) {
    const b=new Builder(), g=new Builder();
    const barrel=(x,y,r,R,len,color)=>cyl(b,[x,y,0],r,R,len,color,10,-PI/2);
    const grip=()=>box(b,[0,.6,0],3.72,6.6,3.17,ink,-.22);
    switch(id) {
      case 'tomcatAce': {
        // Enamel cat-shaped interceptor, swept wings and twin hot exhausts.
        barrel(-6,0,3.8,4.35,11,navy);
        barrel(2,0,4.52,4.52,1.3,gold);
        oval(b,[5,0,0],[4.3,4.4,4.5],'e77236',8,5);
        oval(b,[7.1,1.05,0],[2.5,2.1,4.32],'1c3147',8,4);
        for(const s of [-1,1]){
          poly(b,[4,3.2,s*2.35],[[-2,0],[1.6,.12],[-.65,4.56]],1.92,'f69842');
          box(g,[8.76,1.66,s*2.24],.53,.61,2.1,'9ffff4',.16);
          b.extrude([[-6,0],[3,0],[-5,11],[-8,11]],.73,c(teal),{pos:[-1,-1.2,s*2],rot:[s*PI/2,0,0]});
          box(b,[-7.17,-1,12.3*s],3.7,1.1,1.25,gold);
          barrel(-7.3,0,2,2,2,ink);
          cyl(b,[-8.37,0,2.72*s],1.61,1.91,5.6,'b44938',7,-PI/2);
          cyl(g,[-8.47,0,2.72*s],1.27,1.27,.28,'ffbd38',7,-PI/2);
          box(b,[.2,-3.17,s*2.3],4,1.53,1.64,cream);
        }
        box(b,[9.32,-.68,0],.47,1.07,1.56,rose);
        poly(b,[-3,3,0],[[-4,0],[3,0],[-2,4.4],[-4.7,4.4]],1.04,'e55037');
        break;
      }
      case 'saintBell': {
        b.lathe([[0,-4.1],[5.98,-4.1],[6,-3.24],[4.75,-1.82],[4.3,2.12],[3.57,3.56],[2,4.65],[0,4.76]],c(gold),{seg:12});
        for(const s of [-1,1]){
          poly(b,[s*2.58,3,0],[[-1.88,0],[1.88,0],[s*1.56,4.2]],2.1,gold);
          box(b,[0,-.54,s*4.8],7.85,3.77,.5,navy);
          fishBadge(b,[0,-.54,s*5.12],cream,.96);
        }
        oval(b,[0,-4,0],[1.64,1.97,1.64],'a33039',7,4);
        g.torus(5.2,.51,c('fff4ad'),{pos:[0,8.35,0],seg:14,ring:4});
        break;
      }
      case 'sardineSwarm': {
        tin(b,[0,-4,0],5.63,8,'e64135');
        for(const s of [-1,1]){
          box(b,[0,0,s*5.42],8,5.82,.38,'174b65');
          fishBadge(b,[0,0,s*5.74],gold,1.26);
          box(b,[0,-2.61,s*5.79],7.7,.45,.28,cream);
        }
        b.torus(1.86,.52,c(ice),{pos:[-.88,4.7,0],seg:8,ring:4});
        cyl(b,[1.44,4,0],1.24,1.24,.92,navy,7);
        break;
      }
      case 'sprat':
        oval(b,[.2,0,0],[4.4,2.04,1.69],teal,8,4);
        poly(b,[-3.4,0,0],[[0,0],[-3.1,-2.53],[-3.1,2.53]],1.14,gold);
        for(const s of [-1,1]){
          box(b,[2.48,.5,1.35*s],1.08,1.02,.52,ink);
          box(b,[-.5,0,1.57*s],1.48,3.02,.4,'f54432',-.19);
        }
        break;
      case 'yarnSwing':
        yarn(b,2,2,5.83);
        tube(b,[[5.9,1,2],[8,-.4,1],[10,.25,.3],[10.5,2.32,0]],.57,berry,4);
        break;
      case 'yarnRocket':
        if(flight) {
          barrel(-6,0,2.55,1.47,4,navy);
          poly(b,[-5,0,0],fin,1,gold,PI);
          tube(b,[[-3,0,1],[-4,-3,1],[-7,-4,1],[-9,-2.7,1]],.33,rose);
          yarn(b,1.75,0,4.69);
        } else {
          grip(); barrel(-5,3,3.45,3.45,20,navy);
          barrel(-6,3,4.44,4.12,2.45,gold); barrel(13,3,3.45,4.5,3.8,teal);
          barrel(16.55,3,4.64,4.64,1.52,gold); barrel(18,3,3.42,3.42,.25,ink);
          yarn(b,5.4,3.1,4.45);
        }
        break;
      case 'fishbone': {
        // Swept spine, forked fin and a hollow-eyed skull.
        const bone='fff3c5';
        tube(b,[[-6,1.3,0],[-1,-1.7,0],[1,-1.7,0],[5,1.39,0]],.79,bone,7);
        poly(b,[-5.48,1.1,0],[[-2.62,-1.5],[1,-.65],[.67,.66],[-.31,3.55],[-1.28,1]],1.47,gold);
        for(let j=-2;j<=2;j++){
          const a=j*.34,x=j*1.68,y=-1.85+Math.abs(j)*.83;
          box(b,[x,y,0],.9,5.55-Math.abs(j)*.53,1.17,bone,a);
          for(const s of [-1,1])oval(b,[x-s*sin(a)*(2.6-Math.abs(j)*.25),y+s*cos(a)*(2.6-Math.abs(j)*.25),0],[.64,.64,.65],bone,5,3);
        }
        poly(b,[5,1.88,0],[[-2.33,-2.14],[1.72,-1.87],[3,.12],[.75,2.38],[-1.63,2.77]],2.63,bone,.25);
        for(const s of [-1,1]) {
          disc(b,[5.37,2.72,s*1.34],1.02,1.04,ink);
          disc(b,[5.65,3.07,s*1.37],.31,.31,snow,6);
        }
        break;
      }
      case 'cucumber': {
        const path=[[-7.6,1.4,0],[-6.9,.87,0],[-4,.12,0],[0,-.55,0],[4,-.23,0],[6,.41,0],[7.25,.84,0],[7.7,.99,0]];
        tube(b,path,[.12,1.83,2.33,2.65,2.48,2.14,1.48,.08],'299445',10);
        b.paint(0,([,y],[,v,z])=>c(v<-.42?'76cd36':v>.48?'127344':Math.abs(z)>.94?'57bb30':'339e40'));
        for(const s of [-1,1]) {
          for(let j=0;j<7;j++){
            const x=j*1.8-5.3,y=.038*x*x-.37+(j%2?.74:-.65);
            oval(b,[x,y,s*(2.5-x*x*.017)],[.31,.29,.26],j%2?'b1ec49':'196438',5,3);
          }
          tube(b,[[-5,1.42,s*1.73],[-1,1.03,s*1.97],[3,1.04,s*1.93],[5,1.34,s*1.73]],.14,'aff259',4);
        }
        tube(b,[[-7,1.4,0],[-8,2,0],[-8.26,2.9,0]],[.68,.46,.31],'81bd35');
        break;
      }
      case 'blowDryer':
        box(b,[.2,.3,0],3.94,8,3.58,'28c9bd',-.22);
        box(b,[2.32,.62,0],1.1,2.6,2.28,berry,-.22);
        oval(b,[.28,5.7,0],[6.8,5.72,5.57],'23bab6',12,6);
        barrel(-6.34,5.7,3.5,4.87,2.35,cream);barrel(-6.5,5.7,2.89,2.89,.32,navy);
        for(let j=-2;j<=2;j++)box(b,[-6.56,5.7+j,0],.37,.36,5.66-j*j*.45,steel);
        barrel(4,5.7,4.31,2.55,9.5,teal);barrel(12.6,5.7,2.72,3.24,2.1,cream);
        barrel(14.55,5.7,2.55,2.55,.29,ink);
        for(const s of [-1,1]){
          disc(b,[0,5.7,s*5.61],3.16,3.16,cream);
          b.extrude(flash,.21,c(berry),{pos:[0,5.7,s*5.79],scale:.61});
        }
        break;
      case 'roboVac':
        if(flight) {
          b.lathe([[0,-2.4],[7.5,-2.4],[8.93,-1.31],[8.93,1.3],[7.88,2.28],[0,2.28]],c(navy),{seg:12});
          cyl(b,[0,1.41,0],8.74,7.53,1.69,'47cfd1',12);
          cyl(b,[0,-1.3,0],9,9,.56,gold,12);
          box(b,[8.48,.19,0],1.12,2.45,7.36,ink);
          for(const s of [-1,1]) {
            box(g,[9.1,.37,s*1.96],.36,1.36,.74,'6dffff');
            // Bow, tied on the lid.
            b.extrude([[0,0],[3.14,-2.2],[3.14,2.2]],.69,c(berry),{pos:[-.88,3.36,0],rot:[PI/2,s*PI/2,0]});
          }
          oval(b,[-.88,3.71,0],[1.22,.84,1.18],rose,6,3);
        } else {
          box(b,[1,1.3,0],6.1,9.42,3.35,navy,.14);
          box(b,[.92,1.3,0],5.33,8.71,3.56,teal,.14);
          tube(b,[[1.81,5.58,0],[3.88,10.43,0]],.35,ink);
          oval(g,[3.88,10.43,0],[1,1,1],rose);
          for(const s of [-1,1]) {
            oval(b,[.61,3.07,s*1.81],[1.85,1.82,.81],berry);
            for(const x of [0,2.44])box(b,[x,-.74,s*1.81],1.58,1.19,.47,cream,.14);
          }
        }
        break;
      case 'sunbeam':
        if(flight) {
          // Downward-facing lens with rays that read from above and below.
          hoop(b,[0,0,0],9.19,1.27,'ff901c',[0,0,0],16);
          oval(g,[0,0,0],[8.61,3.87,8.61],'ffe554',12,6);
          for(let j=0;j<12;j++) {
            const a=j*PI/6;
            const p=(r,t,y)=>[cos(a+t)*r,y,sin(a+t)*r];
            for(const s of [-1,1]) {
              b.tri(p(9,-.22,0),p(j%2?13:15,0,0),p(9,0,s*1.82),c(gold));
              b.tri(p(9,0,s*1.82),p(j%2?13:15,0,0),p(9,.22,0),c('ffdc39'));
            }
          }
        } else {
          box(b,[2,1.24,0],10,2.85,2.83,navy,.59);
          box(b,[5,3.19,0],2.65,3.35,3.42,gold,.59);
          hoop(b,[10,6.42,0],5.73,1.13,gold,[PI/2,0,0],18);
          oval(b,[10,6.42,0],[5.16,5.16,1.12],'6fdcfc',12,6);
          tube(g,[[6.62,6.68,1],[7.42,8.53,1],[9.41,9.89,1]],.46,snow);
        }
        break;
      case 'plank':
        for(let j=0;j<3;j++){
          const x=j*5.91,a=j%2?-.35:.35;
          const fold=new Builder();
          box(fold,[0,0,0],6.36,1.51,9.96,'b66537');
          for(const s of [-1,1]){
            box(fold,[0,s*.85,0],6.45,.29,10.22,'e9ac5e');
            box(fold,[0,s*1.03,1],6.45,.12,2.86,'ffe398');
            for(let i=-2;i<=2;i++)box(fold,[i*1.21,0,s*5.02],.51,1.55,.23,'ffca7c',i%2?.49:-.49);
          }
          b.merge(fold,{pos:[x,1.5,0],rot:[0,0,a]});
        }
        break;
      case 'scratchDig':
        for(const s of [-1,1]){
          const z=s*3.23;
          cyl(b,[-1.7,1,z],3.33,3.33,3.51,'633c9c',8,-PI/2);
          cyl(b,[1.32,1,z],3.48,3.48,1.42,gold,8,-PI/2);
          oval(b,[5.31,1,z],[4.58,4.65,3.18],'9b64de',9,4);
          for(let j=-1;j<=1;j++){
            const x=8.13-j*j,y=1+j*2.87;
            oval(b,[x,y,z],[2.5,1.86,2.47],'633c9c',6,3);
            poly(b,[x,y,z],[[.73,1.38],[5.33,.75],[8.18,-1.17],[4.66,-.76],[.43,-1.15]],2.03,cream);
          }
          disc(b,[5,1,z+s*3.26],1.61,1.88,rose);
        }
        break;
      case 'hairball':
        oval(b,[0,0,0],[5.16,4.85,4.94],'a86843',10,6,true);
        for(let i=0;i<13;i++) {
          const a=i*2.4, y=i/6.5-.94, r=Math.sqrt(1-y*y), p=[r*cos(a)*4.37,y*4.12,r*sin(a)*4.37];
          cyl(b,p,1.6,.15,2.25,i%3?'e8a65a':'824a3f',4,a);
        }
        for(const z of [-1,1]) for(let i=-1;i<=1;i++)
          tube(b,[[-2.8,i*1.63+.8,z*3.4],[0,i*1.63-.3,z*4.97],[2.5,i*1.63+.65,z*3.84]],.34,'ffd283',4);
        fuse(b,g,1,4.25); break;
      case 'catnipCluster':
        b.lathe([[0,-5],[3.63,-4.81],[5,-2],[4.4,1],[2,3.9],[3.4,5.75],[0,5.3]],c('239962'),{seg:10,flat:true});
        cyl(b,[0,3.05,0],2.96,2.55,1.07,gold);
        sprig(b,[0,4.61,0],2.37);
        for(const s of [-1,1]) {
          disc(b,[0,-1,s*5.02],2.85,2.88,cream);
          sprig(b,[0,-2.44,s*5.29],1.74);
        }
        break;
      case 'catnipBomblet':
        oval(b,[-.56,0,0],[1.99,1.57,1.52],'58bd4b',7,4,true);
        sprig(b,[.2,-.44,0],1.47); break;
      case 'alleySMG':
        grip();
        box(b,[-3,3.8,0],5.5,2.4,2.25,navy);
        box(b,[-5.8,3.1,0],1.6,5.3,3.4,ink,-.09);
        box(b,[4,3.4,0],13,5.8,5.3,teal);
        box(b,[3.5,6.6,0],11.5,.9,3.7,ink);
        box(b,[1.7,7.44,0],3.2,1.35,2.24,gold);
        box(b,[6.3,-.8,0],3.6,5.3,3.5,navy,.18);
        box(b,[6.8,-3.15,0],4.3,1.1,4.1,gold,.18);
        cyl(b,[10,3.9,0],1.72,1.72,7.6,ink,10,-PI/2);
        cyl(b,[15,3.9,0],1.94,1.94,2.2,gold,10,-PI/2);
        cyl(b,[17.2,3.9,0],1.26,1.26,.3,ink,10,-PI/2);
        for(const s of [-1,1])for(let i=0;i<3;i++)
          box(b,[3.7+i*2,3.8,s*2.7],.86,3,.34,cream,-.28);
        break;
      case 'clawShotgun':
        grip(); box(b,[3.28,3,0],13,5.92,6.26,'ff7332');
        box(b,[-3,3.34,0],3,6.72,6.66,navy,-.14);
        for(const s of [-1,1]) {
          cyl(b,[8,3,s*1.84],1.92,1.92,11,navy,9,-PI/2);
          cyl(b,[16.24,3,s*1.84],2.12,2.12,2.82,gold,9,-PI/2);
          cyl(b,[19,3,s*1.84],1.53,1.53,.32,ink,9,-PI/2);
          for(let i=0;i<3;i++) poly(b,[.68+i*2.5,3,s*3.19],[[-.94,-2],[-.57,.14],[.95,2.13],[.76,.14]],.36,cream);
        }
        box(b,[11,.7,0],6.3,1.8,6.93,teal); break;
      case 'laserMissile':
        if(flight) {
          barrel(-6,0,2.2,2.47,9.3,snow); barrel(-5,0,2.51,2.51,1.63,navy);
          for(let i=0;i<4;i++) b.extrude([[-7,-.3],[-7,4.73],[-5,4.12],[-1,1.65],[-1,0]],.8,c(berry),{rot:[i*PI/2,0,0]});
          barrel(3,0,2.57,2.15,1.63,navy);
          cyl(g,[4.41,0,0],2.2,.43,3.72,'ff193e',10,-PI/2);
        } else {
          grip(); barrel(-4,3,3.1,3.1,14,snow); barrel(8,3,3.45,3.45,7,navy);
          barrel(-4.6,3,3.15,3.15,2,berry); barrel(14,3,3.36,2,3.81,steel);
          box(b,[2.8,6.16,0],6.6,2.4,2.68,ink);
          for(const s of [-1,1]) box(g,[3,3,s*3.06],7,.9,.45,berry);
          oval(g,[17.6,3,0],[2.06,2.04,2.04],'ff1948');
        }
        break;
      case 'fishStrike': case 'fish': {
        const cold=id==='fish', color=cold?'61ccec':'37ccbb';
        oval(b,[1,0,0],[6.58,3.6,2.83],color,10,6,cold);
        b.paint(0,([,y])=>y<-.55?c(cream):undefined);
        poly(b,[-5.37,0,0],[[-3.3,3.74],[1.87,.74],[1.87,-.74],[-3.3,-3.74],[-2.46,0]],1.72,cold?ice:gold);
        poly(b,[0,2,0],[[-2,0],[-3,3],[.21,2.67],[2,0]],1.5,navy);
        for(const s of [-1,1]) {
          oval(b,[4.52,.62,s*2.23],[.87,.87,.49],ink,7,3);
          disc(b,[4.79,.94,s*2.73],.27,.28,snow,6);
          poly(b,[.35,0,s*2.84],[[-2.65,1],[.4,0],[-1.64,-1.46]],.73,cold?ice:gold);
        }
        if(!cold) {
          tube(b,[[-3,2,0],[-5.25,6.3,0]],.42,ink);
          oval(g,[-5.25,6.3,0],[1.21,1.21,1.21],berry);
          box(g,[2,3.42,0],2.08,1.24,2.2,gold);
        }
        break;
      }
      case 'mouseTrap': {
        box(b,[0,-2.45,0],13,1.54,8.2,'c97546');
        box(b,[0,-1.56,0],12.6,.57,7.93,gold);
        const coil=[];
        for(let i=0;i<=19;i++) coil.push([1.45*cos(i),-1.6+i*.16,1.45*sin(i)]);
        tube(b,coil,.31,navy,4);
        oval(b,[.52,2.2,0],[4.44,2.53,2.49],steel,9,5);
        for(const s of [-1,1]) {
          oval(b,[-.92,4.17,s*1.55],[1.49,1.7,.91],rose,7,4);
          oval(b,[2.42,2.89,s*2.13],[.52,.57,.45],ink,6,3);
        }
        oval(g,[4.86,2.1,0],[.82,.8,.82],berry,6,4);
        tube(b,[[-3,2,0],[-5.4,2.52,0],[-6.58,4.3,0],[-5,5.24,0]],.34,rose);
        break;
      }
      case 'tunaTnt':
        tin(b,[0,-4,0],5.9,6.43,berry);
        for(const s of [-1,1]) fishBadge(b,[0,-.8,6*s],cream,1.42);
        for(let i=-1;i<2;i++) cyl(b,[i*2.88,2.24,0],1.32,1.32,2.85-Math.abs(i),i?gold:berry,8);
        fuse(b,g,0,4.85); break;
      case 'pawSwipe':
        barrel(-2,0,3.75,3.75,5,navy); barrel(1.7,0,3.95,3.95,1.24,gold);
        oval(b,[6,0,0],[5.48,5.39,4.23],berry,10,5);
        for(let j=-1;j<=1;j++) oval(b,[11.6-Math.abs(j)*1.3,3.43*j,0],[2.74,2.67,3.3],berry,8,4);
        oval(b,[5,-4,2],[3,2.5,2.62],'b42653');
        for(const s of [-1,1]) {
          disc(b,[6,0,s*4.26],2,2.44,'ffb3ae');
          for(let i=-1;i<=1;i++) oval(b,[10-i*i,2.66*i,s*3.16],[1.16,1.08,.61],'ffb3ae',6,3);
        }
        break;
      case 'milkBomb':
        b.lathe([[0,-9],[5,-9],[6,-8],[6,2.7],[5.46,4.31],[2.8,6.25],[2.8,8],[0,8]],c(snow),{seg:9});
        cyl(b,[0,-6,0],6.13,6.13,7.43,'368add',9);
        cyl(b,[0,7.42,0],3.44,3.44,1.96,berry,12);
        tube(b,[[-4,4.77,0],[-7.87,4.56,0],[-8.37,3,0],[-8.34,-.53,0],[-5,-2.4,0]],1.05,snow,7);
        for(const s of [-1,1]) {
          poly(b,[0,-1.51,s*6.19],[[0,2.66],[-2.1,-.38],[-2,-1.89],[-1,-2.87],[1,-2.87],[2,-1.89],[2.1,-.38]],.29,cream);
        }
        fuse(b,g,0,9); break;
      case 'teleport':
        hoop(b,[4,3,0],6.49,1.71,'7342c6',[PI/2,0,0],18);
        hoop(g,[4,3,0],5.12,.64,'51ffed',[PI/2,0,0],16);
        for(const s of [-1,1]) {
          poly(b,[4+4.4*s,8.2,0],[[-2.8,-.4],[s*2.2,4],[2.8,-.4]],2.42,'bd67fb');
          box(g,[4+6.6*s,3,0],1.51,3.16,3.75,ice);
        }
        const path=[];
        for(let i=0;i<23;i++) path.push([4+i*.19*cos(.44*i),3+i*.19*sin(.44*i),0]);
        tube(g,path,.45,'fe91eb',4); break;
      case 'jetpack':
        for(const x of [-3.65,3.65]) {
          tin(b,[x,-2,0],3.13,8.65,teal);
          oval(b,[x,6.6,0],[2.86,1.95,2.86],gold,8,4);
          cyl(b,[x,-4,0],2.96,1.63,2.05,navy,8);
          cyl(g,[x,-9.4,0],.1,2.12,5.53,'ff8534',7);
          for(const s of [-1,1]) fishBadge(b,[x,2.5,s*3.19],cream,.87);
        }
        box(b,[0,2,0],3,4,5,navy); break;
    }
    const root=new Node((flight?'proj:':'weapon:')+id,b.triCount?b.build():null);
    if(id==='yarnSwing'){
      const hook=createYarnHook(); hook.pos=[10.5,2.3,0];root.add(hook);
    }
    if(flight&&id==='roboVac') {
      for(const s of [-1,1])root.add(part(s>0?'wheelL':'wheelR',[0,-2.2,8.12*s],m=>{
        m.cylinder(2.19,2.19,2.16,c(ink),{pos:[0,0,-1.08],seg:8,rot:[PI/2,0,0]});
        box(m,[0,0,s*1.13],3.52,.68,.22,ice);
        box(m,[1.34,0,s*1.27],.84,1.05,.14,gold);
      }));
      root.add(part('brush',[7.04,-3.56,0],m=>{
        for(let i=0;i<3;i++)m.box(7.7,.98,1.24,c(i?rose:gold),{rot:[0,i*PI/3,0]});
      }));
    }
    if(flight&&id==='sunbeam')root.emissive=.41;
    if(g.triCount) {
      const light=new Node('spark',g.build()); light.emissive=.69; root.add(light);
    }
    return root;
  }
  const createProjectile=id=>cached('p:'+id,()=>item(id,true));
  function createWeapon(id) {
    if((PROJECTILES.includes(id)||id==='cucumber')&&id!=='yarnRocket'&&id!=='laserMissile'&&id!=='roboVac'&&id!=='sunbeam') {
      const n=createProjectile(id);
      n.name='payload'; n.pos=id==='milkBomb'?[9,5,0]:id==='tomcatAce'?[7,3,0]:[5,2,0];
      if(id==='tomcatAce')n.scale.fill(.79);
      return new Node('weapon:'+id).add(n);
    }
    return cached('w:'+id,()=>{
      const model=item(id,false);
      // Keep the grip at the paw and clear the floor at neutral aim.
      const lift={pawSwipe:2.6,teleport:1.2,jetpack:5.5}[id];
      if(!lift)return model;
      const root=new Node(model.name);
      model.name='equipment'; model.pos[1]=lift;
      return root.add(model);
    });
  }

  // "Glückskatzen-Kiste": a waving lucky cat as a crate. Ears, face and paw set its outline apart from every
  // other box, so it reads without its colours as well.
  function luckyCrate(chute) {
    const root=part('crate:lucky',[0,0,0],b=>{
      box(b,[0,9.9,0],18.8,18.2,18.8,snow);
      for(const y of [1.32,18.5]) box(b,[0,y,0],20.6,2.64,20.6,y<9?'e0457b':gold);
      for(const x of [-9.1,9.1])for(const z of [-9.1,9.1]) box(b,[x,10,z],2.5,16,2.5,gold);
      for(const s of [-1,1]) {
        // Ears stand across the box, so both faces and the camera from above see two of them.
        poly(b,[s*6.1,19.6,0],[[-3.9,0],[3.9,0],[s*1.7,9.4]],6.4,snow);
        for(const z of [-1,1]) poly(b,[s*6.1,20.3,z*3.3],[[-2.3,0],[2.3,0],[s*1.1,5.7]],.6,'ff7fa8');
        const z=s*9.75;
        for(const x of [-4.1,4.1]) {
          tube(b,[[x-1.9,11,z],[x-1.1,12.4,z],[x,12.9,z],[x+1.1,12.4,z],[x+1.9,11,z]],.52,ink,5);
          disc(b,[x+(x<0?-1.8:1.8),8.7,z],1,1,rose);
          for(const y of [-.6,.9]) tube(b,[[x<0?-6:6,9.2+y*.6,z+.1*s],[x<0?-8.6:8.6,9.2+y*1.5,z+.1*s]],.2,ink,4);
          box(b,[x+(x<0?-1.8:1.8),8.5,z],1.9,1.1,.5,'ff9fc0');
        }
        poly(b,[0,9.7,z],[[-1.1,.8],[1.1,.8],[0,-.7]],.8,'e0457b');
        tube(b,[[-2.1,8.2,z],[-1,7.4,z],[0,8.7,z],[1,7.4,z],[2.1,8.2,z]],.36,ink,5);
        box(b,[0,4.2,z],15.6,1.9,1,'e0457b');
        oval(b,[0,3.9,s*10.5],[1.7,1.7,1.3],gold,10,6);
        box(b,[0,3.3,s*11.75],1.7,.5,.4,ink);
      }
    });
    const paw=part('wave',[11.2,11,0],b=>{
      tube(b,[[0,0,0],[2.6,3.4,0],[2.9,8.6,0]],2,snow,8);
      oval(b,[2.8,10.2,0],[2.9,2.8,2.8],snow,10,6);
      for(const z of [-1,1])disc(b,[2.8,10.2,z*2.9],1.2,1.1,'ff7fa8');
      hoop(b,[2.8,6.6,0],2.2,.55,'e0457b',[PI/2,0,0],10);
    });
    return root.add(paw).add(chute);
  }
  function createCrate(kind) {
    return cached('crate:'+kind,()=>{
      const med=kind==='health', kit=kind==='utility';
      const rare=kind==='epic', royal=kind==='gold',trap=kind==='fake',lucky=kind==='lucky';
      const color=lucky?'ff7fa8':med?'15955d':kit?'2771dc':rare?'8035da':royal?'f69e18':'d82e41';
      const trim=lucky?snow:med?snow:kit?'73dfff':rare?'e0a6ff':royal?'ffeb76':'ffbbb0';
      const root=lucky?null:part('crate:'+kind,[0,0,0],b=>{
        box(b,[0,9.8,0],18.8,18.3,18.8,color);
        for(const y of [1.32,18.38]) box(b,[0,y,0],20.6,2.64,20.6,med?'064e40':royal?'93440f':navy);
        for(const x of [-7.65,7.65]) {
          box(b,[x,10,0],2.42,19.94,20.8,trim);
          for(const y of [2.26,17.74]) box(b,[x,y,0],1.22,1.22,21.14,ink);
        }
        for(const s of [-1,1]) {
          const p=[0,10,s*9.68];
          if(med) {
            box(b,p,10.43,3.55,1,snow); box(b,p,3.55,10.43,1.1,snow);
          } else if(royal) {
            poly(b,p,[[-5,4],[-2,1],[0,5],[2,1],[5,4],[4,-3],[-4,-3]],1.3,navy);
            box(b,[0,5.1,s*9.85],8,1,1.3,cream);
          } else if(rare){
            poly(b,p,[[0,6],[5,0],[0,-6],[-5,0]],1.2,trim);
            poly(b,[0,10,s*10.4],[[0,3],[2,0],[0,-3],[-2,0]],.5,navy);
          } else if(kit) {
            box(b,p,8.9,8.9,.8,navy,.785);
            poly(b,[0,10,s*10.24],flash,.42,trim);
          } else {
            for(let i=-1;i<=1;i++) poly(b,[i*3.13,10,s*9.88],[[-1.51,-5.64],[-.98,.6],[1.55,5.64],[1.37,.15]],.87,cream);
          }
        }
        if(trap){
          tube(b,[[4,19,2],[5,24,2],[9,25,2]],.84,navy,5);
          box(b,[9,25,2],2.65,2.65,2.65,'ff9832',.6);
        }
        if(kit) {
          box(b,[0,21,0],9,1.57,2.46,navy);
          for(const x of [-4,4]) box(b,[x,20,0],1.72,3,2.46,navy);
        }
      });
      const chute=part('parachute',[0,19,0],b=>{
        const p=(i,j)=>{
          const a=i*TAU/24, t=j*PI/8, r=18*sin(t);
          return [r*cos(a),20+12*cos(t)-(j===4&&i%2?1.8:0),r*sin(a)];
        };
        for(let i=0;i<24;i++) for(let j=0;j<4;j++) b.quad(p(i,j),p(i+1,j),p(i+1,j+1),p(i,j+1),c(i%4<2?trim:color));
        for(const s of [-1,1]) {
          for(const t of [-1,1]) tube(b,[[s*8,0,t*8],[s*12.7,18.3,t*12.7]],.29,cream,4);
          poly(b,[9*s,29,0],[[-4,-3],[4,-3],[s*3,6]],3.35,color);
          poly(b,[9*s,29,1.74],[[-2,-1],[2,-1],[s*2.37,4]],.37,rose);
        }
      });
      return lucky?luckyCrate(chute):root.add(chute);
    });
  }
  function createGrave(teamColor) {
    const n=cached('grave',()=>{
      const stone=part('grave',[0,0,0],b=>{
        box(b,[0,1.27,0],16,2.54,8,navy);
        poly(b,[0,2,0],[[-6,0],[-7,12],[-6.23,16],[-2.8,13.43],[2.8,13.43],[6.23,16],[7,12],[6,0]],4.86,steel);
        for(const s of [-1,1]) {
          const z=s*2.57;
          box(b,[0,9,z],9,1,.48,navy,.25);
          poly(b,[3.64,9.92,z],[[-1.22,2.75],[2.04,0],[-1.22,-2.75]],.62,navy,.25);
          for(let i=-1;i<=1;i++) box(b,[i*1.72,9+i*.42,z],.74,4.2,.52,navy,-.46);
          for(const a of [-1,1]) box(b,[-4.12,8,z],.9,4.23,.54,navy,a*.73);
        }
      });
      return stone.add(part('ribbon',[0,3.18,0],b=>box(b,[0,0,0],13.72,1.97,5.57,snow),.15));
    });
    n.find('ribbon').tint=(teamColor||c(berry)).slice();
    return n;
  }
  function createTargetMarker() {
    return cached('marker',()=>{
      const n=part('target',[0,0,0],b=>{
        hoop(b,[0,0,0],13,.92,'ff4059',[PI/2,0,0],24);
        for(let j=0;j<4;j++) box(b,[13*cos(j*PI/2),13*sin(j*PI/2),0],9,2,2,cream,j*PI/2);
        disc(b,[0,0,0],2.25,2.25,berry);
      },.84);
      n.castShadow=false; return n;
    });
  }

  // Material bands use vertical depth. Horizontal courses wrap around corners
  // using both plan coordinates, even on a face parallel to the X axis.
  function terrain(kind,palette) {
    const lut=palette.map(hex=>Array.from({length:48},(_,i)=>c(hex).map(v=>Math.min(1,v*(.40+i*.016)))));
    return function terrainColor(x,y,z,depth,ny,isWall) {
      const X=x|0,Y=y|0,Z=z|0,row=Y>>5;
      let h=(X>>3)*73856093 ^ (Y>>3)*19349663 ^ (Z>>3)*83492791;
      h^=h>>>13; h=(h*1597337)|0; h^=h>>>16;
      const grain=(h>>>5)&7, d=depth+(h&3);
      const wave=((X+Z*2)&127), bend=(wave<64?wave:128-wave)>>2;
      let shade=33+grain, k=0;
      if(!isWall && d<15) {
        if(kind===0) {
          const patch=((X+(Z>>1)+bend)>>6)^((Z-(X>>2))>>6);
          k=(patch&3)===0?7:0;
          shade+=((X+Z+bend)>>5)&3;
        } else if(kind===1) {
          k=((X+4)&63)<9||((Z+4)&63)<9?1:((X^Z)&64)?7:0;
        } else if(kind===2) {
          const seam=((Z+4)&31)<9||((X+4+((Z>>5)&1)*32)&63)<9;
          k=seam?1:((X+((Z>>5)&1)*32)>>6^Z>>5)&1?7:0;
        } else {
          k=(h&31)===0?1:0;
          shade+=((X+Z*3+bend)&63)<13?4:0;
        }
      } else {
        const u=X+Z+row*32, joint=((Y+4)&31)<9;
        if(kind===0) {
          const stratum=(Y+bend+(grain>>1))&63;
          k=d<10?1:d<26?2:d<52?3:stratum<11?4:5;
          if((h&63)<3&&d>21)k=6;
        } else if(kind===1) {
          k=d<10?1:d<26?2:joint||((u+row*51+4)&127)<9?3:
            ((Y+(u>>4))&15)<3?4:5+((row^(u>>7))&1);
        } else if(kind===2) {
          k=d<16?2:joint||((u+4)&63)<9?3:4+(((u>>6)*7+row*17)&3)%3;
        } else {
          const seam=(Y+bend+grain)&63;
          k=d<16?2:d<37?3:d<63?4:seam<10?5:seam<31?6:7;
        }
        shade-=depth>150?10:depth>72?6:3;
        // A newly cut vertical lip has almost no column depth. Shade it
        // immediately, with a second step for the underside of an overhang.
        if(isWall)shade-=(depth<13?10:3)+(ny<-.12?8:ny<.27?3:0);
      }
      const q=lut[k][shade];
      return [q[0],q[1],q[2]];
    };
  }

  // Local +Z points into the arena. Rotate each elevation about its corner.
  // This keeps the same clearance for rectangular maps and avoids baking
  // transforms into thousands of vertices. Each layer is a single draw.
  function backdrop(draw) {
    return (rng,world,hour)=>{
      const root=new Node('backdrop'), {width,depth,height:H,waterLevel:L}=world;
      root.castShadow=false;
      const range=(a,b)=>a+(b-a)*rng(),pick=a=>a[(rng()*a.length)|0];
      for(let side=0;side<4;side++) {
        const W=side%2?depth:width;
        const edge=new Node(['north','west','south','east'][side]);
        edge.pos=[[0,0,0],[0,0,depth],[width,0,depth],[width,0,0]][side];
        edge.rot[1]=side*PI/2;edge.castShadow=false;root.add(edge);
        function layer(name,fn,glow=0,unlit=false) {
          const n=part(name,[0,0,0],fn,glow);
          n.castShadow=false; n.unlit=unlit;
          if(n.mesh)edge.add(n);
        }
        function across(step,margin,fn) {
          const count=Math.floor((W/2+margin)/step);
          for(let i=-count;i<=count;i++)fn(W/2+i*step,i);
        }
        draw({layer,W,H,L,range,pick,across,side,place:world.id,hour});
      }
      return root;
    };
  }
  function clouds(b,across,range,H,col,flatness=1) {
    across(1050,1820,(x,i)=>{
      const y=range(670,H+505),z=range(-2350,-1550);
      for(let j=-2;j<=2;j++) oval(b,[x+j*112,y+range(-20,25),z+range(-40,40)],
        [range(122,190),flatness*(125-36*Math.abs(j)),112],col,8,4,true);
    });
  }
  function cottage(b,x,y,z,w,h,wall,roof) {
    wall='plaster:'+wall;roof='roof:'+roof;
    if(CT.craft)box(b,[x,y-58,z],w*1.03,120,w*.69,'block:8d7f70');
    box(b,[x,y+h/2,z],w,h,w*.66,wall);
    poly(b,[x,y+h,z],[[-w*.59,0],[0,w*.44],[w*.59,0]],w*.78,roof);
    box(b,[x+w*.31,y+h+w*.24,z],w*.116,w*.34,w*.14,'brick:9a5a4a');
    const front=z+w*.334;
    for(const s of [-1,1]) {
      box(b,[x+w*.29*s,y+h*.63,front],w*.23,h*.33,8,cream);
      box(b,[x+w*.29*s,y+h*.63,front+4],w*.182,h*.26,5,'glass:4687a0');
      box(b,[x+w*.29*s,y+h*.63,front+7],w*.018,h*.26,3,cream);
    }
    box(b,[x,y+h*.28,front],w*.186,h*.56,8,roof);
    disc(b,[x,y+h+w*.135,z+w*.4],w*.066,w*.066,cream);
  }
  const backyard=backdrop(({layer,W,H,L,range,pick,across,side})=>{
    layer('cirrus',b=>clouds(b,across,range,H,'fff9df'),.23);
    layer('hills & homes',b=>{
      across(580,1870,(x,i)=>{
        const y=range(140,310);
        hill(b,[x,y-205,-2190],[730,375,695],pick(['75ba9c','8ac684','5ca994']),12,6);
        cottage(b,x,y+78,-1790,range(318,461),range(214,336),pick(['fee3aa','ffbb9b','bce1de']),pick(['ad5358','56628b','438893']));
      });
    });
    layer('orchard',b=>{
      across(294,1030,(x,i)=>{
        const z=range(-1340,-889),h=range(291,540)+((i+side)%5===0?215:0);
        cyl(b,[x,L-46,z],56,22,h,'955438',7);
        for(let j=-1;j<2;j++) {
          const y=h+L-(j?113:4);
          treetop(b,[x+j*108,y,z+range(-48,44)],[162,range(142,207),157],pick(['74b55b','319779','9ac849','4cb772']),9,5);
        }
        if(i%2)for(let k=0;k<6;k++)oval(b,[x+range(-168,168),h+L+range(-175,28),z+147],[20,23,20],k%2?berry:gold,6,3);
      });
    });
    layer('pickets & shore',b=>{
      // Mitred turf border with a warm earthen lip above the water.
      for(const [a,d,y,col] of [[326,363,L+24,'d3844e'],[363,2660,L+40,'78bf45']]) {
        const p=(u,t)=>[W*u+(2*u-1)*t,y,-t];
        b.quad(p(0,a),p(1,a),p(1,d),p(0,d),c(col));
        b.quad(p(0,a),p(1,a),[W+a,L-50,-a],[-a,L-50,-a],c(col));
      }
      for(const y of [106,240]) box(b,[W/2,L+y,-703],W+1400,36,25,'a75e3f');
      across(77,685,(x,i)=>{
        const h=range(218,264);
        poly(b,[x,L+39,-682],[[-36,0],[36,0],[36,h],[0,h+33],[-36,h]],21,pick(['e8985c','f4b475','cf834e','efac6e']));
        disc(b,[x,L+240,-670],5,5,'754852',7);
      });
      across(159,525,(x,i)=>{
        treetop(b,[x,L+63,-555],[137,range(79,142),94],i%2?'489663':'7aba3c',8,4);
        for(let j=0;j<3;j++)oval(b,[x+j*44-51,L+range(90,143),-478],[14,14,13],pick([cream,gold,rose]),5,3);
      });
    });
    layer('lily beds',b=>{
      for(const end of [-1,1]) {
        const x=W/2+end*(W/2-172);
        for(let i=0;i<5;i++){
          const a=x+end*i*78,z=-346-(i%2)*18,r=range(28,45);
          oval(b,[a,L+24,z-5],[r,range(25,49),r],pick(['89716b','ac8770','716371']),7,4,true);
        }
        // Split pads and radial petals at the pond corners.
        for(let i=0;i<6;i++) {
          const a=x+(i%3)*78*end,z=-294+Math.floor(i/3)*59+range(-4,4),r=range(25,33);
          const pt=j=>[a+r*cos(j*.48+i),L+6,z+r*sin(j*.48+i)];
          for(let j=0;j<12;j++)b.tri([a,L+7,z],pt(j),pt(j+1),c(i%2?'418c54':'8aca42'));
          if(i!==1&&i!==5)continue;
          for(let j=0;j<8;j++){
            const t=j*PI/4;
            oval(b,[a+12*cos(t),L+14,z+12*sin(t)],[9,9+j%2*4,9],i===1?rose:cream,6,3);
          }
          oval(b,[a,L+22,z],[10,10,10],gold);
        }
      }
    });
    layer('potting shed & patio',b=>{
      if(!side) {
        const x=W/2-469;
        cottage(b,x,L+43,-488,370,319,'36a49b','a44249');
        const f=-358;
        box(b,[x,L+153,f],119,222,21,'85544b');
        for(const s of [-1,1]) box(b,[x,L+156,f+13],15,222,9,cream,.47*s);
        box(b,[x,L+266,f+11],142,16,12,cream);
      }
      if(side!==1) {
        const a=W/2+[376,0,-254,82][side], patio=new Builder();
        cyl(patio,[a,36,-249],10,10,349,cream);
        cyl(patio,[a,62,-245],24,17,113,'b9663c');
        if(CT.craft)CT.craft.parasol(patio,[a,466,-315],196,78,0,[c([berry,teal,teal,'8864d8'][side]),c('ffe1a0')]);
        else for(let j=0;j<14;j++) {
          const pt=(t,r,y)=>[a+cos(t*TAU/14)*r,y,-315+sin(t*TAU/14)*r*.69];
          const shade=c(j%2?[berry,teal,teal,'8864d8'][side]:'ffe1a0');
          patio.tri([a,466,-315],pt(j,203,384),pt(j+1,203,384),shade);
          patio.tri(pt(j,203,384),pt(j+.5,202,352),pt(j+1,203,384),shade);
        }
        tube(patio,[[a,350,-249],[a,465,-315]],9,cream);
        cyl(patio,[a,172,-247],128,128,19,'board:fdad59',14);
        for(const s of [-1,1]) {
          const k=a+175*s;
          for(const t of [-1,1]) box(patio,[k+t*28,85,-214],12,78,14,cream,t*.12);
          box(patio,[k,130,-214],93,19,80,'board:59d7cb');
          box(patio,[k+42*s,193,-213],17,145,78,'board:59d7cb',-.18*s);
        }
        b.merge(patio,{pos:[0,L,-215]});
      }
      if(side%2) return;
      // Scalloped party bunting stretches over the lawn.
      across(576,200,(x,i)=>{
        const path=[];
        for(let j=0;j<=12;j++) {
          const u=j/12, y=575-116*4*u*(1-u);
          path.push([x+(u-.5)*576,y,-533]);
          if(j<12) poly(b,[x+(u-.5)*576,y-2,-531],[[-18,0],[18,0],[0,-51]],3,'cloth:'+[berry,gold,'57cbdf',cream][j%4],(u-.5)*1.3);
        }
        tube(b,path,3,navy);
        cyl(b,[x-288,6,-533],8,6,574,cream,6);
        if(x+576>W+200)cyl(b,[x+288,6,-533],8,6,574,cream,6);
      });
    });
  });

  const kitchen=backdrop(({layer,W,H,L,range,pick,across,side,hour})=>{
    const mid=W/2, tall=H+650, windowSide=side===0;
    layer('breakfast light',b=>{
      box(b,[mid,tall/2,-1140],W+2316,tall,42,'f5ba78');
      if(!windowSide)return;
      // The random numbers stay in step.
      if(CT.craft){for(let j=0;j<7;j++)range(98,239);CT.craft.outlook(b,[mid,752,-1066],1070,806,hour);return;}
      const [sky,orb,hills,puffs]={sunset:['ee8a66','ffd98a','7c6a5c','ffc3a0'],night:['25224f','f3efd6','2f3f5c','4b4775']}[hour]||['59baf2','fff3ae','7fc687',cream];
      box(b,[mid,752,-1088],1070,806,34,sky);
      disc(b,[mid+260,876,-1055],115,115,orb,28);
      for(let j=-3;j<=3;j++) oval(b,[mid+j*142,457,-1049],[169,range(98,239),35],hills,9,4,true);
      for(let j=0;j<4;j++)oval(b,[mid-330+58*j,922+29*(j%2),-1052],[103,58,14],puffs);
    },.24);
    layer('pantry',b=>{
      if(windowSide) {
        for(const i of [-1,0,1]) {
          box(b,[mid+i*530,752,-995],36,826,87,cream);
          box(b,[mid,752+i*394,-990],1104,39,89,cream);
        }
        box(b,[mid,339,-931],1200,48,211,'fffcdf');
        if(CT.craft)CT.craft.awning(b,[mid,1178,-944],1111,36,30,122,[c('d9604c'),c(cream)],11);
        else for(let j=-5;j<=5;j++) {
          const col=j%2?'fd7761':cream;
          box(b,[mid+j*101,1116,-929],101,119,51,col);
          oval(b,[mid+j*101,1067,-929],[50.6,58,27],col,10,4);
        }
      }
      across(365,900,(x,i)=>{
        if(Math.abs(i)<2 && side!==3)return;
        box(b,[x,831,-983],362,603,256,'267f81');
        box(b,[x,831,-847],326,565,32,'66c6ac');
        box(b,[x,831,-824],268,487,15,'47ac9b');
        cyl(b,[x+(i%2?-1:1)*101,628,-798],16,16,129,'steel:'+gold);
        box(b,[x,1147,-984],365,45,300,cream);
      });
      across(114,1040,(x,i)=>{
        for(let j=0;j<5;j++) {
          if(windowSide && Math.abs(i)<5 && j>=3) continue;
          box(b,[x,j*108+37,-1096],110,104,23,(i+j)%3?'fcd69c':'ffebbc');
        }
      });
      if(side===2){
        disc(b,[mid,838,-907],222,222,'c45244',40);
        disc(b,[mid,838,-903],191,191,cream,40);
        for(let j=0;j<12;j++)disc(b,[mid+161*cos(j*PI/6),838+161*sin(j*PI/6),-899],12,12,teal);
        box(b,[mid+46,888,-884],17,154,12,navy,-.75);
        box(b,[mid-40,860,-881],19,95,12,navy,1.08);
        disc(b,[mid,838,-870],21,21,berry);
      }
    });
    layer('counter & appliances',b=>{
      // Mitred worktop corners, with an open bay for each appliance.
      const appliance=side===1||side===3;
      for(const s of [-1,1]) {
        const u=appliance?278:0, v=mid+369, x=mid+s*(u+v)/2;
        box(b,[x,89,-735],v-u,252,754,'c87851');
        box(b,[x,233,-735],v-u,49,783,'ffdfaa');
        for(let j=u+91;j<v;j+=184) {
          const a=mid+s*j;
          box(b,[a,132,-347],173,154,26,j%3?'e26a4c':'f38950');
          box(b,[a,170,-326],76,14,24,'steel:'+cream);
        }
      }
      if(side===1) {
        const x=mid;
        if(CT.craft)CT.craft.pillow(b,[x,541,-730],[555,1069,662],46,c('8f2f40'),{seg:32,ring:18});
        else box(b,[x,541,-730],555,1069,662,'ae384c');
        for(const [y,h] of [[370,634],[887,367]]) {
          if(CT.craft)CT.craft.pillow(b,[x,y,-401],[546,h,90],34,c('cf4a45'),{seg:32,ring:18});
          else box(b,[x,y,-401],546,h,90,'fa665c');
          box(b,[x+185,y+20,-328],34,174,55,'steel:'+cream);
        }
        for(let i=0;i<5;i++) {
          const y=347+i*139,a=range(-.28,.28),dx=range(-173,45);
          box(b,[x+dx,y,-345],114,116,12,pick([cream,'ffe35f','94ebdc']),a);
          oval(b,[x+dx,y+37,-326],[16,16,9],navy);
        }
      }
      if(side===3) {
        box(b,[mid,182,-736],554,370,767,'gloss:'+navy);
        box(b,[mid,186,-343],486,193,35,'steel:'+steel);
        box(b,[mid,181,-317],444,149,25,'gloss:'+ink);
        for(let j=-2;j<=2;j++) {
          oval(b,[mid+j*100,319,-327],[29,29,21],'gloss:'+cream);
          box(b,[mid+j*100,330,-304],8,18,6,berry,j*.51);
        }
        box(b,[mid,243,-285],479,23,37,'steel:'+cream);
        box(b,[mid,376,-736],555,23,768,'steel:'+steel);
        for(const s of [-1,1])for(const z of [-566,-874]) {
          cyl(b,[mid+s*132,386,z],104,104,13,ink,12);
          hoop(b,[mid+s*132,401,z],77,8,berry);
        }
        box(b,[mid,646,-817],642,69,498,'gloss:266572');
        box(b,[mid,868,-958],264,411,273,'steel:'+steel);
      }
    });
    layer('pendant lights',b=>{
      for(const s of [-1,1]) {
        const x=mid+s*(mid+74);
        cyl(b,[x,884,-474],8,8,tall-884,ink,7);
        cyl(b,[x,831,-474],38,33,81,'steel:'+gold);
        cyl(b,[x,758,-474],135,52,119,'gloss:'+(side%2?teal:berry),14);
        hoop(b,[x,759,-474],134,8,'gloss:'+cream);
        oval(b,[x,746,-474],[64,53,64],'fff0ad',10,5);
      }
    },.23);
    layer('mixing bowls & tools',b=>{
      const utensils=new Builder();
      function setting(b,x) {
        const a=x+93;
        b.lathe([[12,171],[91,171],[147,213],[193,295],[190,306],[165,297],[50,201]],c('gloss:239da3'),{pos:[a,0,-353],seg:16});
        hoop(b,[a,299,-353],185,11,'gloss:'+cream,[0,0,0],16);
        for(let j=0;j<9;j++) {
          const t=j*2.4, r=j<6?112:57, p=[a+cos(t)*r,j<6?308:392,-354+sin(t)*r*.85];
          oval(b,p,[61,61,57],'gloss:'+[berry,gold,'94cb3a'][j%3],10,6);
          cyl(b,[p[0],p[1]+52,p[2]],6,4,36,ink,6,.22);
          oval(b,[p[0]+19,p[1]+76,p[2]],[26,9,12],'4b934b');
        }
        const u=x+491;
        cyl(b,[u,168,-390],85,106,237,'gloss:ea6954',14);
        hoop(b,[u,404,-390],105,10,'gloss:'+cream);
        for(let j=-1;j<=1;j++) {
          const p=[u+j*127,693+j*57,-390];
          tube(b,[[u+j*27,320,-390],p],14,'b97842',8);
          if(j) oval(b,p,[58,99,21],j>0?'efb355':'steel:'+steel,10,6);
          else {
            box(b,p,95,170,23,navy);
            for(let k=-1;k<=1;k++) box(b,[u+k*24,713,-377],11,104,6,steel);
          }
        }
        for(let j=0;j<2;j++) {
          const h=213-j*59, v=x-315+j*151;
          cyl(b,[v,169,-339],69,69,h,j?'gloss:d48447':'gloss:f0af58',12);
          cyl(b,[v,164+h,-339],75,75,31,'steel:'+(j?teal:berry),12);
          box(b,[v,168+h*.54,-271],90,74,7,cream);
          fishBadge(b,[v,168+h*.54,-265],j?teal:berry,12);
        }
      }
      if(side===2){
        // A striped cocoa mug and a stack of chocolate chip biscuits.
        const x=mid-271,z=-663;
        cyl(b,[x,257,z],138,163,269,'gloss:'+teal,20);
        for(let i=0;i<3;i++)cyl(b,[x,295+i*79,z],143+i*7.5,145+i*7.5,21,'gloss:'+cream,20);
        hoop(b,[x,525,z],158,12,'gloss:'+cream,[0,0,0],20);
        cyl(b,[x,524,z],148,148,5,'gloss:733d36',20);
        hoop(b,[x-152,404,z],85,23,'gloss:'+teal,[PI/2,0,0]);
        for(let i=0;i<4;i++)cyl(b,[x+70*cos(i*2),524,z+70*sin(i*2)],29,29,25,cream,8);
        const u=mid+219;
        cyl(b,[u,257,z],168,232,41,'gloss:'+cream,18);hoop(b,[u,299,z],211,10,'gloss:'+berry,[0,0,0],20);
        for(let j=0;j<4;j++) {
          const a=u+range(-35,35),y=296+39*j;
          // Baked rounds with a cracked top instead of plain discs.
          if(CT.craft)CT.craft.turned(b,[a,y,z],[[112,0],[127,5],[134,16],[131,28],[116,37],[70,41],[0,42]],c(j%2?'b87a45':'d29a5c'),{seg:40,kind:4,
            flute:t=>1+.018*sin(5*t+j)+.012*sin(11*t+2*j),paint:(q,t,v)=>q.map(k=>k*(v<.3?.72:.92+.12*sin(7*t+9*v+j)))});
          else cyl(b,[a,y,z],132,127,39,j%2?'c97937':'ed9b47',14);
          for(let i=0;i<11;i++) {
            const r=i<8?106:57,t=i*2.39;
            oval(b,[a+r*cos(t),y+38,z+r*sin(t)],[16,12,17],'643342',6,3,true);
          }
        }
        return;
      }
      setting(utensils,windowSide?mid-83:mid-896);
      b.merge(utensils,{pos:[0,87,-264]});
      if(side===1) {
        const right=new Builder();setting(right,mid+798);
        b.merge(right,{pos:[0,87,-303]});
      }
    });
  });

  function glint(b,x,y,z,r,col) {
    for(const s of [-1,1]) {
      b.tri([x-r*.24,y,z],[x+r*.24,y,z],[x,y+s*r,z],c(col));
      b.tri([x,y-r*.22,z],[x,y+r*.22,z],[x+s*r*.82,y,z],c(col));
    }
  }
  const rooftops=backdrop(({layer,W,H,L,range,pick,across,side})=>{
    const mid=W/2,moon=[mid+459,H+398,-2040];
    layer('constellations',b=>{
      for(let j=0;j<185;j++) {
        const x=range(-2270,W+2270), y=range(524,H+655);
        if(j%8) disc(b,[x,y,-2300],5.2,5.2,'bfe5ff',5);
        else glint(b,x,y,-2295,range(9,22),'f3f5ff');
      }
      // On Ultra one modelled moon hangs over the town.
      if(side||CT.craft)return;
      disc(b,moon,142,142,'fffad4',48);
      for(const [x,y,r] of [[-54,52,22],[-86,16,12],[44,-63,29],[69,-19,10]]) disc(b,[moon[0]+x,moon[1]+y,-2038],r,r,'aea8a0');
    },.59,true);
    if(!side&&!CT.craft)layer('moon haze',b=>{
      disc(b,[moon[0],moon[1],-2044],174,174,'6673b3',48);
      disc(b,[moon[0],moon[1],-2047],205,205,'485094',48);
    },0,true);
    const lights=new Builder();
    for(let row=0;row<3;row++) {
      const step=[231,277,366][row];
      layer(['skyline','apartment blocks','chimney pots'][row],b=>{
        across(step,[1900,1110,416][row],(x,i)=>{
          if(!side && row>0 && Math.abs(x-mid)<835)return;
          const w=step*range(.77,1.04), z=[-1925,-1050,-395][row]+range(-40,33);
          const h=range([328,241,129][row],[827,554,301][row]);
          const facade=(row?'brick:':'plaster:')+pick([['525587','625e8f','344c81'],['303667','393568','2b4171'],['252545','34305c','442e53']][row]);
          box(b,[x,h/2-50,z-79],w,h+100,158,facade);
          box(b,[x,h,z-77],w+14,21,181,row===2?'636595':'444874');
          if((i+side)%3===0) {
            box(b,[x,h+42,z-61],w*.51,79,98,facade);
            cyl(b,[x,h+74,z-61],6,2,134,steel,6);
            oval(lights,[x,h+209,z-61],[6,7,6],berry,6,3);
          }
          for(let a=-w*.35;a<w*.41;a+=row===2?65:52) for(let y=h-51;y>15;y-=76) {
            const on=range(0,1)<.47;
            const col=on?pick(['ffb458','ffe797','75cdea','ffa299']):'glass:191f42';
            const dx=row===2?17:10;
            const pane=(l,r)=> (on?lights:b).quad([l,y-17,z+1],[r,y-17,z+1],[r,y+16,z+1],[l,y+16,z+1],c(col));
            if(row===2) {pane(x+a-dx,x+a-2);pane(x+a+2,x+a+dx);}
            else pane(x+a-dx,x+a+dx);
          }
          // A second bank of windows on the returns gives the skyline depth.
          for(const s of [-1,1]) for(let y=h-51;y>15;y-=76) {
            const X=x+s*(w/2+1),on=range(0,1)<.38;
            for(const q of [-119,-61]) (on?lights:b).quad([X,y-16,z+q],[X,y+16,z+q],[X,y+16,z+q+23],[X,y-16,z+q+23],c(on?'ffb456':'glass:242141'));
          }
          if(row!==2)return;
          if(side===2&&i===0) {
            // Neon fishmonger sign and its roof supports.
            for(const s of [-1,1])box(b,[x+s*111,h+117,z-73],13,228,15,steel);
            box(b,[x,h+211,z-54],375,195,36,'metal:222247');
            for(const s of [-1,1]) {
              box(lights,[x,h+211+s*90,z-31],369,7,6,rose);
              box(lights,[x+s*181,h+211,z-31],7,181,6,rose);
            }
            fishBadge(lights,[x,h+211,z-19],teal,53);
            disc(b,[x+85,h+228,z-9],13,13,ink);
            return;
          }
          const cx=x+w*.27;
          box(b,[cx,h+53,z-49],68,104,75,'brick:8e505b');
          for(let j=0;j<3;j++) box(b,[cx,h+27+j*26,z-11],67,4,4,'563955');
          box(b,[cx,h+108,z-49],85,18,89,'b97568');
          for(const s of [-1,1]) cyl(b,[cx+s*19,h+111,z-49],14,17,45,'af6364',8);
          if(i%2) {
            const a=x-67;
            cyl(b,[a,h,z-45],4,3,200,'steel:'+steel,6);
            for(let j=0;j<4;j++) box(b,[a,h+189-j*24,z-45],126-j*17,5,6,steel,.14);
          } else {
            const a=x-63;
            for(const s of [-1,1]) box(b,[a+s*35,h+43,z-49],7,90,7,steel);
            cyl(b,[a,h+66,z-49],52,52,103,'board:5d4966');
            cyl(b,[a,h+169,z-49],64,4,46,'367294');
            for(const dy of [82,146]) hoop(b,[a,h+dy,z-49],52,4,steel);
          }
        });
      });
    }
    if(!side)layer('suspension bridge',b=>{
      const z=-1190,span=1100;
      box(b,[mid,264,z],3300,55,181,'metal:783b67');
      for(const end of [-1,1])box(b,[mid+end*1623,130,z],102,330,197,'76405f');
      for(const s of [-1,1]){
        const x=mid+s*span/2;
        for(const t of [-1,1]){
          box(b,[x,369,z+t*75],81,834,61,'metal:b34c69');
          box(b,[x,784,z+t*75],103,26,82,'metal:ff916c');
          oval(lights,[x,812,z+t*75],[14,20,14],berry);
        }
        for(const y of [81,481,672])box(b,[x,y,z],76,55,206,'metal:96446d');
      }
      for(const t of [-1,1])for(let i=-1;i<=1;i++) {
        const path=[];
        for(let j=0;j<=22;j++) {
          const u=j/22, x=mid+(i+u-.5)*span, v=z+t*75;
          const inward=i<0?u:1-u;
          const y=i===0?759-375*4*u*(1-u):293+466*inward*inward;
          path.push([x,y,v]);
          if(j) {
            cyl(b,[x,284,v],3.7,3.7,y-284,steel,4);
            oval(lights,[x,y+3,v],[9,9,9],gold,5,3);
          }
        }
        tube(b,path,9,'fa8c82');
      }
    });
    layer('lamplight',b=>b.merge(lights),.57,true);
    if(side%2)layer('fairy lights',b=>{
      across(670,230,(x,i)=>{
        const path=[];
        for(let j=0;j<=16;j++) {
          const u=j/16, y=459-134*4*u*(1-u), a=x+670*(u-.5);
          path.push([a,y,-250]);
          if(j<16) {
            box(b,[a,y-8,-250],6,17,6,navy);
            oval(b,[a,y-21,-250],[7,10,7],[gold,rose,ice][j%3],6,3);
          }
        }
        tube(b,path,2.4,ink,4);
        cyl(b,[x-335,-37,-250],7,5,512,ink,6);
        if(x+670>W+230)cyl(b,[x+335,-37,-250],7,5,512,ink,6);
      });
    },.48);
  });
  const harbor=backdrop(({layer,W,H,L,range,pick,across,side,place})=>{
    const mid=W/2, level=L;
    if(!side)layer('last light',b=>{
      if(CT.craft){
        // Far out at sea, so the water covers its lower edge. The random numbers stay in step.
        for(let j=0;j<14;j++)range(0,1);
        return CT.craft.sun(b,[mid+(place==='tavern'?4500:1450),690,-15000],1050);
      }
      disc(b,[mid+335,595,-2310],208,208,'ffdc7f',52);
      for(let j=0;j<7;j++) oval(b,[mid+range(80,540),436+23*j,-2260],[range(64,239),6,10],'ffa376',8,3);
    },.33,true);
    layer('peach clouds',b=>clouds(b,across,range,H,'ffbf9d',.29),.18);
    layer('headlands & palms',b=>{
      across(643,2000,(x,i)=>{
        const h=range(145,423);
        hill(b,[x,L-71,-2380],[range(441,789),h,454],pick(['986388','ac7194','825e87']),10,5,{rough:.42});
      });
      across(1110,1210,(x,i)=>{
        if((i+side)%3===0)return;
        const z=range(-1720,-1400);
        hill(b,[x,L-50,z],[417,153,296],'a45753',12,5,{rough:.3});
        hill(b,[x,L-5,z],[403,133,273],'f4ae59',12,5,{rough:.3});
        for(let j=-1;j<=1;j++){
          const a=x+j*135,y=L+range(284,427),u=a+j*74;
          // Skip after the draw above, so boats and islands keep their RNG stream.
          if(place==='tavern')continue;
          if(CT.flora){CT.flora.palm(b,[a,L+52,z],y+70-L-52,i*2.1+j);continue;}
          tube(b,[[a,L+52,z],[a+j*49,y-143,z],[u,y,z]],[32,19,12],'985048',7);
          for(let k=0;k<8;k++){
            const angle=k*PI/4+j, r=k%2?175:138;
            const p=(d,w,h)=>[u+d*cos(angle)+w*sin(angle),y+h,z+d*sin(angle)-w*cos(angle)];
            const color=c(k%2?'398e74':'84b750');
            for(const s of [-1,1]){
              const edge=p(.55*r,42*s,24);
              b.tri(p(0,0,0),p(.55*r,0,62),edge,color);
              b.tri(edge,p(.55*r,0,62),p(r,0,k%2?-26:-78),color);
            }
          }
        }
      });
      // Low glints leave the animated water to the view.
      for(let j=0;j<165;j++){
        const x=range(-740,W+740),z=range(-2180,-302),w=range(13,91);
        b.quad([x-w,L+3,z],[x,L+3,z-6],[x+w,L+3,z],[x,L+3,z+6],c(!side&&Math.abs(x-mid-260)<270?'ffbe73':'73c8c9'));
      }
    });
    layer('sailboats',b=>{
      across(739,638,(x,i)=>{
        const boat=new Builder(), z=range(-1175,-738), h=range(248,455), a=0;
        if(CT.craft){
          CT.craft.sloop(boat,level,h,c(i%2?'2c4368':'a8434a'),c(i%2?'d98a5c':'d9e0dc'),c(berry));
          b.merge(boat,{pos:[x+range(-92,92),0,z],rot:[0,range(-.63,.63),0]});
          return;
        }
        poly(boat,[a,level,0],[[-206,72],[194,72],[148,-6],[-130,-6]],114,i%2?navy:'ad444c');
        box(boat,[a-5,level+65,0],392,15,122,cream);
        box(boat,[a,level+99,0],133,51,94,'eda552');
        cyl(boat,[a,level+77,0],6,5,h,navy);
        poly(boat,[a,level+142,0],[[12,0],[158,0],[12,h-72]],6,cream);
        poly(boat,[a,level+142,0],[[-12,0],[-152,0],[-12,h-114]],7,i%2?'f68258':'4ebfbe');
        poly(boat,[a,level+h+74,0],[[0,0],[73,-14],[0,-35]],5,berry);
        for(let j=-2;j<3;j++) disc(boat,[a+j*48,level+34,58],11,11,gold,9);
        b.merge(boat,{pos:[x+range(-92,92),0,z],rot:[0,range(-.63,.63),0]});
      });
    });
    const tower=mid-501;
    if(!side)layer('beacon',b=>{
      hill(b,[tower,level-32,-520],[237,135,151],'68526b',10,5,{rough:.3});
      for(let j=0;j<5;j++) cyl(b,[tower,level+48+88*j,-521],103-10*j,93-10*j,88,'plaster:'+(j%2?'da4943':cream),14);
      cyl(b,[tower,level+487,-521],83,83,21,navy,14);
      for(const s of [-1,1]) {
        box(b,[tower+46*s,level+548,-521],9,93,13,'steel:'+navy);
        box(b,[tower,level+548,-521+46*s],9,93,13,'steel:'+navy);
      }
      cyl(b,[tower,level+589,-521],87,11,63,'gloss:c84543',14);
      cyl(b,[tower,level+648,-521],7,6,44,navy,8);
      for(let i=0;i<3;i++) box(b,[tower,level+109+i*159,-418-i*19],23,49,12,navy);
    });
    if(!side)layer('lantern',b=>cyl(b,[tower,level+505,-521],46,46,87,'ffbc44',12),.76);
    layer('wharf',b=>{
      const wharf=new Builder();
      for(let i=-3;i<=3;i++) {
        const x=mid+i*189;
        for(const z of [-356,-211]) {
          cyl(wharf,[x,-68,z],26,25,level+172,'8d5041',8);
          cyl(wharf,[x,level+67,z],29,29,25,'edb968',8);
        }
        for(let j=-2;j<=2;j++){
          box(wharf,[x+37.8*j,level+39,-289],36,23,147,(i+j)%2?'bd6b40':'d9864d');
          for(const s of [-1,1])cyl(wharf,[x+37.8*j,level+50,-289+55*s],3.7,3.7,2,navy,5);
        }
        if(i===-2||i===3) {
          const ring=new Builder();
          for(let j=0;j<24;j++){
            const p=t=>[39*cos(t*PI/12),39*sin(t*PI/12),0];
            tube(ring,[p(j),p(j+1)],11,'gloss:'+(j%6<3?cream:berry),7);
          }
          wharf.merge(ring,{pos:[x,level+46,-195]});
        }
        if(i%5===2) for(const [dx,dy] of [[-65,0],[65,0],[0,121]]) {
          const a=x+dx, y=level+112+dy;
          box(wharf,[a,y,-289],121,121,99,'b86832');
          for(const s of [-1,1]) {
            box(wharf,[a+s*53,y,-232],14,123,12,'f1a344');
            box(wharf,[a,y+s*54,-232],110,14,12,'f1a344');
          }
          box(wharf,[a,y,-231],15,135,13,'f1a344',-.785);
        }
        if(i%4===0) for(let j=0;j<=8;j++) {
          const path=[];
          for(let k=0;k<=8;k++) {
            const u=k/8;
            path.push([x+u*189,level+98-68*4*u*(1-u)-j*12,-184]);
          }
          tube(wharf,path,1.71,'f2b575',3);
          const [a,y,z]=path[j];
          tube(wharf,[[a,y+j*12,z],[a,y+j*12-96,z]],1.71,'f2b575',3);
        }
      }
      b.merge(wharf,{pos:[side%2?-420:420,0,-109]});
    });
    layer('gulls',b=>{
      across(367,720,(x,i)=>{
        const y=range(519,1055), z=range(-1190,-619);
        for(const s of [-1,1]) poly(b,[x,y,z],[[0,-7],[s*14,12],[s*39,16],[s*21,5],[0,-14]],5,i%2?cream:ink);
      });
    });
  });

  // Small, interchangeable surface silhouettes. Placement and mesh choice use
  // only the game's RNG. A dense sample list cannot exceed the triangle cap.
  const props=[
    {
      grass:b=>{
        for(let i=-2;i<=2;i++) cyl(b,[i*2,0,i%2],1.9,.05,14-2*Math.abs(i),i%2?'77c532':'acd94a',4,-i*.34);
      },
      daisy:b=>{
        cyl(b,[0,0,0],.85,.76,15,'458633',5);
        sprig(b,[0,1,0],4);
        for(let j=0;j<7;j++) oval(b,[4*cos(j*TAU/7),15+4*sin(j*TAU/7),0],[2.45,2.4,1.56],cream,5,3);
        oval(b,[0,15,1],[2.83,2.83,2.3],gold);
      },
      toadstool:b=>{
        for(const [x,h] of [[-4,9],[5,5]]) {
          cyl(b,[x,0,0],3,2,h,cream,7);
          oval(b,[x,h,0],[h*.83,h*.6,h*.79],berry,8,4);
          for(let j=-1;j<2;j++) oval(b,[x+j*h*.4,h*1.35,h*(j?.45:.64)],[1.38,1.4,1.37],snow,5,3);
        }
      }
    },
    {
      crumbs:b=>{
        for(let i=-1;i<2;i++) oval(b,[i*6,2.5,i*2],[3.3,3+i,3],i?'d7812e':'fdc25d',6,3,true);
      },
      fork:b=>{
        box(b,[0,7,0],2.42,14,2.4,steel);
        box(b,[0,14,0],8,3,2.45,ice);
        for(let x=-3;x<=3;x+=3) box(b,[x,18,0],1.38,8,1.87,ice);
      },
      macaron:b=>{
        oval(b,[0,3,0],[8,3,7],'ef648c');
        cyl(b,[0,4,0],7.66,7.66,2.3,cream);
        oval(b,[0,7,0],[8,3,7],'ff90a4');
        oval(b,[0,10,0],[1.5,1.23,1.6],berry,6,3);
      }
    },
    {
      shingles:b=>{
        for(let i=0;i<3;i++) box(b,[0,1.35+2.48*i,0],17-i*2.7,2.7,12,['415073','77638c','7086ac'][i],i*.084);
      },
      aerial:b=>{
        cyl(b,[0,0,0],4,3,4,steel,7); cyl(b,[0,2,0],.87,.72,20,steel,6);
        for(let i=0;i<3;i++) box(b,[0,20-i*4,0],18-3*i,1,1,steel,.23);
        oval(b,[0,22,0],[1.55,1.52,1.55],berry,6,3);
      },
      vent:b=>{
        cyl(b,[0,0,0],6,6,11,steel,8);
        for(let i=0;i<3;i++) cyl(b,[0,6+3*i,0],6.45,6.45,1.15,navy,8);
        cyl(b,[0,13,0],8,2,4,'95c0ce',8);
      }
    },
    {
      starfish:b=>{
        const pts=[];
        for(let j=0;j<10;j++) {const r=j%2?4:10;pts.push([r*sin(j*PI/5),r*cos(j*PI/5)]);}
        poly(b,[0,8,0],pts,3,'ff6947');disc(b,[0,8,1.62],2,2,gold);
      },
      hawser:b=>{
        for(let j=0;j<3;j++) hoop(b,[0,1.6+j*3,0],7,1.58,'fabc66',[0,0,0],9);
      },
      shell:b=>{
        for(let j=-2;j<3;j++) cyl(b,[0,1,0],1.2,2.5,11-Math.abs(j),j%2?'ffae89':cream,6,j*.44);
      }
    }
  ];
  // surfacePoints also returns the seabed. The two-argument API has no
  // level parameter, so use the starting water heights from game/levels.js.
  const shorelines={backyard:40,kitchen:50,rooftops:30,harbor:60};
  function scatter(i,rng,points,waterLevel) {
    const pool=props[i], names=Object.keys(pool), result=[];
    const choices=names.map(name=>cached('prop:'+name,()=>part(name,[0,0,0],pool[name],name==='aerial'?.22:0)));
    const cheapest=Math.min(...choices.map(n=>n.mesh.count/3));
    // The terrain sends Z-major rows, sometimes with multiple floors. Shuffle
    // eligible samples without mutating the view's array or favouring row zero.
    const samples=points.filter(p=>p.y>waterLevel && p.ny>=.72 && rng()<.105);
    let budget=40000;
    while(samples.length && result.length<400 && budget>=cheapest) {
      const j=Math.floor(rng()*samples.length),p=samples[j];
      samples[j]=samples[samples.length-1];samples.pop();
      const model=choices[Math.floor(rng()*choices.length)];
      const cost=model.mesh.count/3;
      if(cost>budget) continue;
      budget-=cost;
      const node=model.clone();
      const size=.68+rng()*.32;node.scale=[size,size,size];
      // Pitch about local X, then yaw into the surface normal. On level
      // ground give every silhouette an independent heading.
      const slope=Math.hypot(p.nx,p.nz), sign=rng()<.5?1:-1;
      const rotY=slope<.04?rng()*TAU:Math.atan2(sign*p.nx,sign*p.nz);
      if(slope>=.04)node.rot[0]=sign*Math.atan2(slope,p.ny);
      result.push({node,x:p.x,y:p.y,z:p.z,rotY});
    }
    return result;
  }
  function theme(id,i,name,draw,materials,sky,dir,lighting,fog,water,dust) {
    return {
      name, buildBackdrop:draw, terrainColor:terrain(i,materials),
      decorate:(rng,points)=>scatter(i,rng,points,shorelines[id]),
      env:{skyTop:c(sky[0]),skyBottom:c(sky[1]),skySunColor:c(sky[2]),sunDir:V3.norm(dir),
        sunColor:c(lighting[0]),ambientTop:c(lighting[1]),ambientBottom:c(lighting[2]),
        fogColor:c(fog[0]),fogNear:fog[1],fogFar:fog[2]},
      water:{color:c(water[0]),alpha:water[1]},particles:{dust:c(dust),debris:c(materials[4])}
    };
  }
  const themes={
    backyard:theme('backyard',0,'Clover Yard',backyard,
      ['88c43e','4c983d','ca9145','a96541','7e443a','99513c','edb879','6cb542'],
      ['41bdf6','fff0c1','fff3bb'],[-.52,.62,.58],['ffe3a3','829eb7','875765'],['ffebbf',540,3640],['26abc7',.81],'ffd68c'),
    kitchen:theme('kitchen',1,'Biscuit Kitchen',kitchen,
      ['fff0c2','69bdad','d68246','965232','c16d39','e69551','f9aa58','ffcf91'],
      ['ffa967','fff0c5','ffdc87'],[.46,.69,.59],['f6cb98','978d91','874f55'],['ffcb9c',610,3480],['ffefd8',.94],'ffdfa4'),
    rooftops:theme('rooftops',2,'Midnight Heights',rooftops,
      ['89a8dd','495984','323657','47324e','ad5162','c86864','9b4859','698bc7'],
      ['141446','f08288','8795ed'],[-.56,.63,.54],['b5d4ff','818fc8','964971'],['9d639c',610,4150],['29376f',.87],'bbb3f4'),
    harbor:theme('harbor',3,'Mackerel Bay',harbor,
      ['ffda84','d5924a','f5ad60','cb7249','9f5143','623949','ac6152','ba6b52'],
      ['6698c2','ffe0bb','ffe9ac'],[.63,.49,.59],['ffcf95','99a9b7','796077'],['c1d8dd',330,3220],['107f9e',.9],'ffd295')
  };

  // Shared close-up detail. Roots extend into the mesh so a tilted blade
  // still meets a smoothed voxel surface. No collision or spawn data.
  function groundDetail(theme,variant) {
    return cached('detail:'+theme+variant,()=>part('detail',[0,0,0],b=>{
      if(theme==='kitchen'){
        if(variant===0){
          for(let i=0;i<5;i++){
            const x=4*cos(i*2.4),z=3*sin(i*2.4);
            b.box(3.3,1.3,1.4,c([berry,cream,teal,gold,'b57447'][i]),{pos:[x,.6,z],rot:[0,i*1.35,.14]});
          }
        }else{
          for(const [x,z,r] of [[-2,1,1.7],[1,0,2.4],[4,-1,1.1]])
            oval(b,[x,r*.5,z],[r,r,r*.79],x===1?'ad5b2b':'ed9e48',5,3,true);
        }
      }else if(theme==='rooftops' && !variant){
        // Folded newsprint, with a coloured masthead and two columns.
        const corner=(x,z)=>[x,.56+Math.abs(x)*.25,z];
        for(const s of [-1,1]){
          b.quad(corner(0,-3),corner(0,3),corner(5*s,3),corner(5*s,-3),c('e2d7c6'));
          for(let i=0;i<4;i++)box(b,[s*2.5,1.34,-2+i*1.24],3.7,.14,i?.36:.87,i?navy:berry,s*.245);
        }
      }else if(theme==='harbor' && !variant){
        for(let i=0;i<4;i++)oval(b,[3.5*cos(i*2.4),.6,2.4*sin(i*2.4)],[1.9,1.24,1.63],
          [cream,'c27768','706999','edb287'][i],5,3,true);
      }else{
        const grass=theme==='backyard', beach=theme==='harbor';
        const colors=grass?['417d32','81ba30','bfdf44']:beach?['236963','45a583','a2cb7c']:['982f48','ec733d','ffca53'];
        const count=grass||beach?7:3;
        for(let i=0;i<count;i++){
          const a=i*2.4, h=grass||beach?4+(i*7%5):1.6;
          const pt=(r,y,w)=>[r*cos(a)-w*sin(a),y,r*sin(a)+w*cos(a)];
          const root=pt(.65,-1.2,0), tip=pt(4+i%3,h,0), ridge=pt(2,h*.67,0);
          for(const s of [-1,1]){
            const edge=pt(2.2,h*.43,s*(grass?.96:1.6));
            b.tri(root,ridge,edge,c(colors[0]));
            b.tri(edge,ridge,tip,c(colors[s>0?1:2]));
          }
        }
        if(grass && variant){
          cyl(b,[0,0,0],.46,.36,9,'4b9136',4);
          for(let i=0;i<5;i++){
            const a=i*TAU/5;
            oval(b,[2.24*cos(a),9.56,2.24*sin(a)],[1.55,1.1,1.55],variant===1?cream:rose,5,2);
          }
          oval(b,[0,10,0],[1.48,1.34,1.48],gold,6,3);
        }
      }
    }));
  }

  // Sticker silhouettes on transparent 64-unit artboards, with a dark keyline.
  function drawWeaponIcon(id,ctx,size) {
    const outline='#231e3a', white='#fff6dc', pink='#ff4879', orange='#ff922c',
      yellow='#ffda44', blue='#3fa5fb', cyan='#55edd7', mint='#89ef62', metal='#8498c0';
    ctx.save(); ctx.scale(size/64,size/64);ctx.lineJoin='round';ctx.lineCap='round';
    function finish(fill,stroke=outline,w=3) {
      if(fill){ctx.fillStyle=fill;ctx.fill();}
      if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=w;ctx.stroke();}
    }
    function ellipse(x,y,a,b,fill,stroke=outline,w=3) {
      ctx.beginPath();ctx.ellipse(x,y,a,b,0,0,TAU);finish(fill,stroke,w);
    }
    function shape(points,fill,stroke=outline,w=3) {
      ctx.beginPath();
      for(let i=0;i<points.length;i+=2) i?ctx.lineTo(points[i],points[i+1]):ctx.moveTo(points[i],points[i+1]);
      if(fill)ctx.closePath();finish(fill,stroke,w);
    }
    const line=(points,col,w)=>shape(points,null,col,w);
    const dot=(x,y,r,col)=>ellipse(x,y,r,r,col,null);
    function spark(x,y) {
      line([x-9,y+10,x-9,y+5,x-3,y+4,x,y],outline,4);
      shape([x-2,y-2,x,y-7,x+2,y-2,x+7,y,x+2,y+2,x,y+7,x-2,y+2,x-7,y],yellow,outline,1.8);
    }
    function fish(x,y,s,color) {
      ctx.save(); ctx.translate(x,y);ctx.scale(s,s);
      shape([-8,0,-12,-6,-16,-7,-15,0,-16,7,-11,6],yellow,outline,2);
      ellipse(1,0,11,7,color,outline,2);
      line([-4,-3,-1,0,-4,3],outline,1.5);dot(6,-1,1.8,outline);
      ctx.restore();
    }
    const tilt=a=>{ctx.translate(32,32);ctx.rotate(a);ctx.translate(-32,-32);};
    switch(id) {
      case 'yarnSwing': {
        const tail=[25,47,31,53,40,55,47,51,48,44,42,37,40,27];
        line(tail,outline,7);line(tail,pink,3.4);
        shape([36,26,34,19,37,11,45,6,54,8,60,15,59,23,54,29,48,29,52,22,51,17,47,15,43,18,44,25],metal);
        line([37,19,40,12,46,10,53,12],white,2.7);
        shape([33,25,45,22,47,29,36,32],yellow,outline,2.6);
        ellipse(21,36,17,17,pink);
        for(let i=0;i<3;i++)line([7+i*3,31+i*6,16+i*4,25+i*6,24+i*5,23+i*6],'#a12257',2.45);
        line([12,45,19,44,28,40,35,33],white,2.3);
        line([21,50,29,46,35,40],'#ffb1b8',2.8);
        line([12,29,17,25,21,24],'#ffccd1',2.4);
        break;
      }
      case 'tomcatAce':
        tilt(-.48);
        shape([39,28,21,5,12,5,19,32,12,59,21,59,39,36],cyan);
        shape([17,27,3,20,7,31,2,43,18,37],orange);
        shape([12,23,39,22,44,40,12,40],metal);
        shape([29,36,29,15,40,20,55,14,57,34,51,43,36,43],orange);
        shape([30,25,55,23,55,32,50,35,34,34],outline);
        line([37,28,42,29,48,27,52,27],cyan,2.5);
        dot(44,37,2,pink);break;
      case 'saintBell':
        ellipse(31,9,18,6,yellow);ellipse(31,9,10,2,white,null);
        ellipse(32,50,7,8,pink);
        shape([9,47,16,37,19,13,28,20,36,20,46,13,48,37,55,47,52,51,12,51],yellow);
        line([15,44,49,44],orange,4);fish(33,32,.81,white);
        line([6,26,10,31,6,36],white,2.7);line([56,25,52,30,57,35],white,2.7);break;
      case 'sardineSwarm':
        tilt(-.29);
        shape([10,22,53,22,53,50,44,55,20,55,10,50],pink);
        ellipse(31.5,22,21.5,7,metal);
        line([20,20,31,24,44,21],white,2.6);
        fish(35,40,1.19,yellow);fish(44,10,.65,cyan);fish(19,11,.58,white);break;
      case 'yarnRocket':
        tilt(-.63);
        shape([20,24,7,17,9,30,4,36,9,37,8,47,24,39],orange);
        line([27,38,19,49,10,49,6,54],outline,4);
        ellipse(36,31,20,20,pink);
        for(let i=0;i<3;i++) line([18+i*3,26+i*7,33+i*4,20+i*7,44+i*4,19+i*7],'#9c255e',2.45);
        line([26,44,38,40,47,32,51,25],white,2.4);
        line([23,23,30,18,37,17],'#ffb1b8',3);break;
      case 'hairball':
        shape([12,32,9,22,18,23,23,15,30,21,38,18,41,23,50,24,49,33,56,40,49,43,50,52,40,51,33,59,25,54,15,56,14,49,6,45,11,38,6,32], '#bd6c39');
        line([17,31,23,27,32,32,40,29],'#ffd180',4);
        line([19,41,29,46,41,39,45,41],'#733951',4); spark(47,10);break;
      case 'catnipCluster': case 'catnipBomblet':
        shape([23,24,13,35,10,48,18,56,44,56,54,48,51,34,41,23,46,15,17,14], '#20b570');
        shape([30,23,15,19,8,8,23,10,28,14,32,4,38,11,39,15,54,8,50,19,38,25],mint);
        line([21,24,42,24],outline,7);line([21,24,42,24],yellow,3);
        shape([31,50,20,44,18,36,27,38,32,30,36,38,46,36,43,44],white,null);break;
      case 'alleySMG':
        tilt(-.38);
        shape([5,21,24,24,25,32,5,34],metal);
        shape([17,31,26,32,22,47,14,47],metal);
        shape([29,31,39,30,44,48,34,50],metal);
        line([35,46,41,45],yellow,4);
        shape([37,22,58,22,58,31,37,31],metal);
        line([54,22,54,31],yellow,4);
        shape([13,19,44,19,44,35,13,35],mint);
        line([18,16,30,16],outline,6);
        for(let x=23;x<40;x+=6)line([x,30,x+2,24],outline,3);
        break;
      case 'clawShotgun': case 'laserMissile':
        tilt(-.49);
        shape([10,31,24,33,22,53,10,53],metal);
        if(id==='clawShotgun') {
          shape([28,21,57,21,57,36,27,36],metal);
          shape([49,19,57,19,57,38,49,38],yellow);
          shape([5,19,38,19,39,38,5,39],orange);
          for(let x=11;x<31;x+=8) line([x,33,x+5,24],white,3);
          line([37,41,47,41],outline,6);
        } else {
          shape([7,20,42,20,50,25,50,34,39,39,7,39],white);
          shape([33,20,43,20,43,39,33,39],metal);
          ellipse(51,29,7,7,'#ff214f');dot(53,27,2,white);
          line([17,16,30,16],outline,6);line([14,30,27,30],pink,5);
        }
        break;
      case 'fishStrike':
        tilt(-.34); fish(35,34,1.72,cyan);
        line([23,26,18,15],outline,4);ellipse(17,14,5,5,pink);
        line([33,11,38,14,41,19],blue,3);
        line([41,6,46,10,50,17],blue,3);break;
      case 'mouseTrap':
        shape([6,42,22,33,58,39,57,50,39,57,7,52],orange);
        line([25,45,39,42,24,39,40,36,29,34],outline,3);
        line([22,32,10,29,6,20,12,17],pink,4);
        ellipse(32,26,18,12,metal);
        ellipse(23,16,9,10,'#ffa6b7');
        dot(39,23,3,outline);ellipse(51,28,5,4,pink);
        break;
      case 'tunaTnt':
        shape([8,26,56,26,56,49,48,55,17,55,8,49],pink);
        ellipse(32,26,24,7,metal);
        for(let i=0;i<3;i++) shape([17+i*10,26,16+i*10,13-i*2,24+i*10,12-i*2,25+i*10,27],i===1?orange:pink,outline,2);
        spark(48,10);fish(34,43,1.04,white);break;
      case 'pawSwipe':
        tilt(-.38);
        shape([16,43,47,42,47,56,15,56],blue);
        ellipse(31,35,20,15,pink);
        for(let i=0;i<3;i++) ellipse(16+i*15,18+(i-1)**2*6,8.5,11,pink);
        ellipse(50,34,8,10,pink);ellipse(31,36,10,7,'#ffbfa8',null);
        for(let i=0;i<3;i++) dot(17+i*14,18+(i-1)**2*6,4,'#ffbfa8');
        break;
      case 'milkBomb':
        tilt(.16);ellipse(16,31,10,12,null,outline,8);ellipse(16,31,10,12,null,white,3);
        shape([25,14,41,14,42,21,51,29,51,53,47,57,20,57,16,53,16,30,25,21],white);
        shape([16,32,51,32,51,50,16,50],blue);
        shape([23,10,43,10,43,17,23,17],pink);spark(47,10);
        shape([33,34,39,42,38,46,33,48,28,46,27,42],white,null);break;
      case 'teleport':
        shape([9,25,10,6,27,15,37,15,54,6,55,25],'#c381fe');
        ellipse(32,34,24,23,'#9b54fc');ellipse(32,34,18,17,outline,cyan,4);
        line([31,34,35,32,39,35,37,41,30,44,23,40,22,31,27,25,36,24],pink,3.8);
        break;
      case 'jetpack':
        tilt(.24);
        for(const x of [19,44]) {
          shape([x-8,39,x,59,x+9,39],orange);
          shape([x-4,41,x,52,x+4,41],yellow,null);
          ellipse(x,16,10,10,yellow);
          shape([x-11,14,x+11,14,x+11,41,x-11,41],cyan);
          line([x-10,36,x+10,36],outline,4);fish(x+1,25,.6,white);
        }
        break;
      case 'fishbone':
        tilt(-.31);
        shape([20,34,10,19,6,26,10,32,5,39,9,44],yellow);
        for(const [color,width] of [[outline,9],[white,4]]) {
          line([13,32,29,39,46,29],color,width);
          for(let j=-1;j<=1;j++)line([29+j*5,26-Math.abs(j)*2,29+j*11,49-Math.abs(j)*5],color,width);
        }
        shape([39,22,47,15,59,24,57,32,43,37],white);
        dot(48,24,4,outline);dot(49,23,1.3,white);break;
      case 'cucumber':
        line([16,43,25,40,37,33,45,24,49,16],outline,24);
        line([16,43,25,40,37,33,45,24,49,16],'#208b51',18);
        line([13,40,23,37,34,30,42,21,45,14],mint,8);
        for(const [x,y] of [[19,42],[28,36],[40,31],[45,22],[51,17]])dot(x,y,2,'#d7f477');
        line([12,48,8,52,9,57],outline,6);line([12,48,8,52,9,57],mint,2);break;
      case 'blowDryer':
        shape([18,30,33,32,28,57,16,56],cyan);
        shape([24,12,53,18,53,33,24,41],cyan);
        shape([48,15,57,13,57,36,48,34],white);
        ellipse(22,26,17,17,cyan);dot(22,26,12,white);
        shape([22,16,15,27,21,27,20,36,30,23,24,23,26,16],pink,null);
        line([30,42,29,47],outline,4);break;
      case 'roboVac':
        for(const x of [18,46])ellipse(x,48,7,6,outline);
        shape([6,29,58,29,58,41,52,48,41,51,23,51,12,48,6,41],metal);
        ellipse(32,29,26,15,cyan);
        shape([32,23,18,14,17,30,32,25,45,30,46,14],pink);ellipse(32,23,5,5,orange);
        line([19,39,26,41,38,41,45,39],outline,10);
        for(const x of [26,38])line([x,39,x,42],cyan,3);
        break;
      case 'sunbeam':
        for(let j=0;j<8;j++){
          const a=j*PI/4;
          line([37+21*Math.cos(a),27+21*Math.sin(a),37+24*Math.cos(a),27+24*Math.sin(a)],orange,4);
        }
        line([10,55,30,35],outline,13);line([10,55,30,35],pink,7);
        ellipse(37,27,17,17,yellow);ellipse(37,27,12,12,cyan,outline,2);
        line([30,27,32,23,36,21],white,4);break;
      case 'plank':
        shape([5,32,18,24,29,27,42,18,57,19,57,37,42,37,29,47,18,43,5,51],'#bb6138');
        shape([5,32,18,24,29,27,42,18,57,19,57,32,42,32,29,42,18,38,5,46],'#f4af52');
        line([8,37,18,31,29,34,42,25,54,25],white,5);
        for(const [x,y] of [[18,24],[29,27],[42,18]])line([x,y,x,y+14],outline,2);
        break;
      case 'scratchDig':
        tilt(-.22);
        shape([11,37,16,25,48,25,54,37,50,53,15,53],'#a266ec');
        for(const x of [17,32,47]){
          ellipse(x,31,8,9,'#7444bc');
          shape([x-6,29,x-6,19,x-1,12,x+8,7,x+5,17,x+5,29],white);
        }
        shape([12,44,52,44,52,55,12,55],yellow);dot(31,49,3,pink);break;
      case 'skip':
        shape([8,36,9,22,22,29,33,29,46,22,48,38,54,43,48,53,32,57,16,54,7,48],orange);
        line([14,40,18,43,22,40],outline,3);line([32,40,36,43,40,40],outline,3);
        dot(27,45,2.5,outline);
        for(const [x,y,a] of [[23,14,8],[40,6,13]]) {
          const path=[x,y,x+a,y,x,y+a,x+a,y+a];
          line(path,outline,6);line(path,cyan,2.5);
        }
        break;
    }
    ctx.restore();
  }
  global.Art={version:'2.0',attachJaw,poseMouth,createGhost,STYLES,LOOKS,WEAPONS,PROJECTILES,createCat,createWeapon,createProjectile,
    createCrate,createGrave,createTargetMarker,themes,drawWeaponIcon,groundDetail,createYarnHook};
})(window);

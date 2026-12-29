'use strict';
// Signs, awnings, ships, machines, cakes and the sea floor of the Ultra backdrop. The core asks for a piece
// by name through CT.craft and keeps its own light shape in every other grade. Like everything in
// Facades.cjs these pieces only decorate: no random stream, no collision, nothing on the board.
const {V3,MeshBuilder}=CT3D;
const {sin,cos,abs,min,max,floor,sqrt,hypot,PI}=Math,TAU=2*PI;
module.exports=({KINDS,clad,dice,noise,cloud,ridge,smooth,blend,lit,clamp})=>{
const hex=text=>text.match(/../g).map(v=>parseInt(v,16)/255);
const add=V3.add,sub=V3.sub,scale=V3.scale,unit=V3.norm;
const mix=(a,b,t)=>a+(b-a)*t;
const mixed=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const NONE=[[0,0],[0,0],[0,0]];

// Grid of nu by nv fields. at(u,v) gives {p, c, m}: place, colour and the spot on the wall picture in units.
// away(p,u,v) points to the outside. The material shows both sides, so cloth and leaves need no second layer.
function skin(b,nu,nv,at,{kind=0,away,round=false}={}) {
  const grid=Array.from({length:nu+1},(_,i)=>Array.from({length:nv+1},(_,j)=>at(i/nu,j/nv)));
  const get=(i,j)=>grid[round?(i+nu)%nu:i<0?0:i>nu?nu:i][j<0?0:j>nv?nv:j].p;
  const normal=grid.map((row,i)=>row.map((q,j)=>{
    let n=V3.cross(sub(get(i+1,j),get(i-1,j)),sub(get(i,j+1),get(i,j-1)));
    // At a tip the ring shrinks to a point. Its neighbours know the direction. The last row repeats the first.
    if(V3.len(n)<1e-7) {
      const k=j?j-1:j+1;
      n=round?sub(q.p,[0,0,0].map((_,a)=>grid.reduce((s,r,m)=>m<nu?s+r[k].p[a]:s,0)/nu)):V3.cross(sub(get(i+1,k),get(i-1,k)),sub(get(i,k+1),get(i,k-1)));
    }
    n=V3.len(n)<1e-9?[0,1,0]:unit(n);
    return away&&V3.dot(n,away(q.p,i/nu,j/nv))<0?scale(n,-1):n;
  }));
  for(const row of grid)for(const q of row){q.c=q.c.map(v=>min(v,1));q.m||=NONE[0];}
  const side=(A,B,C,k,l,m)=>{
    if(V3.len(V3.cross(sub(B.p,A.p),sub(C.p,A.p)))>=1e-7)clad(b,[A.p,B.p,C.p],[k,l,m],null,kind,[A.m,B.m,C.m],[A.c,B.c,C.c]);
  };
  for(let i=0;i<nu;i++)for(let j=0;j<nv;j++) {
    const A=grid[i][j],B=grid[i+1][j],C=grid[i+1][j+1],D=grid[i][j+1],k=normal[i][j],l=normal[i+1][j],m=normal[i+1][j+1],n=normal[i][j+1];
    side(A,B,C,k,l,m);side(A,C,D,k,m,n);
  }
}
const tone=(c,x,y=0,z=0,much=.1)=>lit(c,1+much*(2*dice(x,y,z)-1));

// Body of rotation around an upright axis at [x,y,z]. profile lists [radius, height] from below.
function turned(b,[x,y,z],profile,colour,{kind=0,seg=20,flute=()=>1,paint=c=>c}={}) {
  const rows=profile.length-1;
  let far=0;const run=profile.map(([r,h],i)=>i?far+=hypot(r-profile[i-1][0],h-profile[i-1][1]):0);
  const wide=max(...profile.map(p=>p[0])),turn=max(1,Math.round(TAU*wide/128))*128;
  skin(b,seg,rows,(u,v)=>{
    const k=Math.round(v*rows),[r,h]=profile[k],a=u*TAU,R=r*flute(a,v);
    return {p:[x+R*cos(a),y+h,z+R*sin(a)],c:paint(colour,a,v),m:[u*turn,run[k]]};
  },{kind,round:true,away:([X,,Z],u,v)=>{
    const k=Math.round(v*rows),p=profile[max(0,k-1)],q=profile[min(rows,k+1)],dh=q[1]-p[1],dr=q[0]-p[0],a=u*TAU;
    return [cos(a)*dh,-dr,sin(a)*dh];
  }});
}
// Tapering tube through a list of points, with a rounded end.
function limb(b,path,radii,colour,{kind=0,seg=8,shade=()=>1,end=true}={}) {
  const last=path.length-1,ring=path.map((p,i)=>{
    const t=unit(sub(path[min(last,i+1)],path[max(0,i-1)])),q=abs(t[1])>.9?[1,0,0]:[0,1,0],n=unit(V3.cross(q,t));
    return {p,t,n,s:V3.cross(t,n),r:Array.isArray(radii)?radii[i]:radii};
  });
  if(end){const e=ring[last];ring.push({...e,p:add(e.p,scale(e.t,e.r*.7)),r:e.r*.7},{...e,p:add(e.p,scale(e.t,e.r)),r:.001});}
  // The frame must not jump where the direction turns upright.
  for(let i=1;i<ring.length;i++){const a=ring[i-1].n,t=ring[i].t,n=unit(sub(a,scale(t,V3.dot(a,t))));ring[i].n=n;ring[i].s=V3.cross(t,n);}
  let far=0;const run=ring.map((q,i)=>i?far+=V3.len(sub(q.p,ring[i-1].p)):0),rows=ring.length-1;
  skin(b,seg,rows,(u,v)=>{
    const k=Math.round(v*rows),q=ring[k],a=u*TAU;
    return {p:add(q.p,add(scale(q.n,cos(a)*q.r),scale(q.s,sin(a)*q.r))),c:lit(colour,shade(v,a)),m:[u*TAU*q.r,run[k]]};
  },{kind,round:true,away:(p,u,v)=>sub(p,ring[Math.round(v*rows)].p)});
}
// Box with generous round corners, for vehicles and appliances.
function pillow(b,[x,y,z],[w,h,d],r,colour,{kind='gloss',seg=16,ring=10,yaw=0}={}) {
  const half=[w/2,h/2,d/2],R=min(r,...half),C=cos(yaw),S=sin(yaw);
  skin(b,seg,ring,(u,v)=>{
    const a=(u+.5/seg)*TAU,q=(v-.5)*PI,n=[cos(q)*cos(a),sin(q),cos(q)*sin(a)];
    const p=n.map((k,i)=>(k<0?-1:1)*(half[i]-R)+k*R);
    // The poles close the flat top and bottom.
    if(v===0||v===1){p[0]=0;p[2]=0;}
    return {p:[x+p[0]*C+p[2]*S,y+p[1],z-p[0]*S+p[2]*C],c:colour,m:[p[0]+p[2],p[1]]};
  },{kind:KINDS[kind]||0,round:true,away:p=>sub(p,[x,y,z])});
}
// Woven or painted band hanging between two points.
const rope=(b,from,to,sag,r,colour,n=8)=>limb(b,Array.from({length:n+1},(_,k)=>{
  const t=k/n;return add(mixed(from,to,t),[0,-4*sag*t*(1-t),0]);}),r,colour,{seg:5,end:false});

const pieces={
  skin,turned,limb,pillow,rope,
  // Raised letters with round ends, in place of flat strokes. The strokes come from the core.
  letters(b,strokes,text,[x,y,z],width,colour) {
    const s=width/(text.length*6-2),r=.41*s,lift=.55*r;
    for(let i=0;i<text.length;i++)for(const path of (strokes[text[i]]||'').split(' ')) {
      const at=j=>[x-width*.5+s*(6*i+Number(path[j])),y+(3-Number(path[j+1]))*s];
      for(let j=2;j<path.length;j+=2) {
        const A=at(j-2),B=at(j),l=hypot(B[0]-A[0],B[1]-A[1]),d=[(B[0]-A[0])/l,(B[1]-A[1])/l],rows=[-1,-.55,0,1,1.55,2];
        skin(b,4,5,(u,v)=>{
          const k=rows[Math.round(v*5)],q=clamp(k,0,1),over=k<0?k:k>1?k-1:0,w=sqrt(max(0,1-over*over)),a=(u-.5)*PI;
          const e=r*sin(a)*w,o=r*over;
          return {p:[A[0]+d[0]*(l*q+o)-d[1]*e,A[1]+d[1]*(l*q+o)+d[0]*e,z+lift*cos(a)*w],c:colour};
        },{away:()=>[0,0,1]});
      }
    }
  },
  // Striped canopy on a front bar with a scalloped valance. pos is the middle of its upper back edge.
  awning(b,[x,y,z],width,depth,fall,hang,colours,stripes=9) {
    const w=width/stripes,rows=9,steps=4,frame=hex('4a4f59');
    for(let k=0;k<stripes;k++) {
      const colour=tone(colours[k%colours.length],x+k,y,z,.06);
      skin(b,steps,rows,(u,v)=>{
        const j=Math.round(v*rows),q=2*u-1,X=x+width*(-.5+(k+u)/stripes),bay=1-q*q;
        let p,far;
        if(j<=5) {
          const t=j/5;
          p=[X,y-fall*t-4.2*sin(PI*t)-(1.2+w*.045)*bay*t,z+depth*t];far=hypot(depth,fall)*t;
        } else {
          const t=(j-5)/4,long=hang*(.62+.38*sqrt(bay)),wave=1.8*sin((k+u)*2.6+x)*t;
          p=[X,y-fall-(1.2+w*.045)*bay-long*t,z+depth+2.4*sin(PI*min(1,t*1.4))+wave];far=hypot(depth,fall)+long*t;
        }
        const shade=(j===5?1.06:1)*(j>5?.92-.10*(j-5)/4:1);
        return {p,c:lit(colour,shade),m:[X-x+width/2,far]};
      },{kind:KINDS.cloth,away:()=>[0,.8,.6]});
    }
    limb(b,[[x-width/2-3,y-fall-3,z+depth-3],[x+width/2+3,y-fall-3,z+depth-3]],3,frame,{kind:KINDS.steel,seg:6});
    for(const s of [-1,1])limb(b,[[x+s*(width/2-4),y-fall-3,z+depth-3],[x+s*(width/2-4),y-fall-hang*1.5,z+depth*.46]],2.4,frame,{kind:KINDS.steel,seg:5});
  },
  // Flag or pennant that leaves the mast at its upper corner. long<0 flies to the left.
  flag(b,[x,y,z],long,tall,colour,notch=0) {
    skin(b,10,4,(u,v)=>{
      const wave=sin(u*7+y)*u,end=1-notch*u*(1-abs(2*v-1));
      return {p:[x+long*u*end,y-tall*v*(1-.18*u)-tall*.10*u-abs(long)*.05*wave,z+abs(long)*.10*wave],c:lit(colour,1+.12*wave),m:[tall*v,abs(long)*u]};
    },{kind:KINDS.cloth,away:()=>[0,0,1]});
  },
  // Planked hull. Bow towards +x. [x,y,z] is the middle on the waterline; deck gives the height of the rail.
  hull(b,[x,y,z],{long,beam,deck,keel=.45,colour,trim,sheer=.34,stern=.62}) {
    const L=long/2,edge=u=>{const f=abs(u);return u>0?(1-f**2.7)**.72:stern+(1-stern)*(1-f**2.2);};
    const rail=u=>deck*(1+sheer*(u>0?1.25:.8)*u*u),low=-deck*keel;
    const rows=9,cols=22,part=[.0,.16,.34,.52,.66,.72,.78,.92,1,1];
    const body=side=>skin(b,cols,rows,(q,v)=>{
      const u=2*q-1,j=Math.round(v*rows),t=part[j],top=rail(u),H=low*(1-.5*max(0,u)**6)+(top-low*(1-.5*max(0,u)**6))*t;
      // Full above the water, narrow at the keel. The stem leans forward.
      const full=t**.42*(1-.10*t*t),out=(t>.65&&t<.74?1.045:1)*(j===9?.94:1),Z=max(.012,edge(u))*beam/2*full*out;
      const X=L*u*(1+(u>0?.13*t*u*u-.06*(1-t)*u*u:-.03*(1-t)));
      const base=j===5||j===6?trim:t<.3?lit(colour,.55):t>.9?blend(colour,trim,.5):colour;
      return {p:[x+X,y+H,z+side*Z],c:lit(base,.92+.16*noise(X*.03,H*.2,3)),m:[t*deck*1.5+(j>8?6:0),X+L]};
    },{kind:KINDS.board,away:()=>[0,.12,side]});
    body(1);body(-1);
    // Deck and transom.
    skin(b,cols,2,(q,v)=>{
      const u=2*q-1,Z=max(.01,edge(u))*beam/2*.80*(2*v-1);
      return {p:[x+L*u*(1+(u>0?.10*u*u:0)),y+rail(u)*.84,z+Z],c:lit(hex('b08a5c'),.95),m:[Z+beam,L*u+L]};
    },{kind:KINDS.board,away:()=>[0,1,0]});
    skin(b,6,rows,(q,v)=>{
      const j=Math.round(v*rows),t=part[j],Z=edge(-1)*beam/2*t**.42*(1-.10*t*t);
      return {p:[x-L*(1-.03*(1-t))-1.5*cos((q-.5)*PI),y+low+(rail(-1)-low)*t,z+Z*(2*q-1)],c:lit(colour,.85),m:[t*deck*1.5,Z*(2*q-1)+beam]};
    },{kind:KINDS.board,away:()=>[-1,0,0]});
    return {rail,edge:u=>edge(u)*beam/2,L};
  },
  // Square sail with a full belly between two yards. columns alternate the colours.
  sail(b,[x,y,z],top,bottom,drop,belly,colours,columns=6) {
    for(let k=0;k<columns;k++)skin(b,2,8,(u,v)=>{
      const q=2*(k+u)/columns-1,w=top+(bottom-top)*v,arch=sin(PI*(.12+.80*v))*(1-.75*q*q);
      return {p:[x+w*q*(1-.05*sin(PI*v)),y-drop*v+drop*.10*v*v*(1-q*q),z+belly*arch],c:lit(colours[k%colours.length],(.90+.14*arch)*(1-.12*(v<.07||v>.95))),m:[(k+u)*2*top/columns,drop*v]};
    },{kind:KINDS.cloth,away:()=>[0,.1,1]});
  },
  // Two-masted ship with planked hull, shrouds, yards and full sails.
  ship(b,glow,[x,y,z],{colour,trim,sails,flag,lamp}) {
    const {hull,sail,flag:fly}=pieces,rig=hex('2a2630'),wood=hex('734332');
    const h=hull(b,[x,y,z],{long:350,beam:112,deck:74,colour,trim});
    // Stern castle with lit windows and a lantern.
    pillow(b,[x-132,y+104,z],[82,44,78],6,colour,{kind:'board',seg:16,ring:8});
    b.box(92,6,88,trim,{pos:[x-132,y+128,z]});
    for(let k=-1;k<=1;k++){b.box(20,24,5,trim,{pos:[x-132+k*25,y+104,z+40]});glow.box(14,17,5,lamp,{pos:[x-132+k*25,y+104,z+42]});}
    limb(b,[[x-172,y+126,z],[x-180,y+152,z]],2.6,rig,{seg:6});
    turned(glow,[x-181,y+152,z],[[4,0],[8,3],[9,14],[5,19]],lamp,{seg:8});
    turned(b,[x-181,y+171,z],[[10,0],[2,9],[0,11]],trim,{seg:8,kind:KINDS.steel});
    // Gun ports along the side, or cabin windows on a pub.
    for(let k=-1;k<=3;k++) {
      const X=x-34+k*38,u=(X-x)/h.L,Z=z+h.edge(u)*.93+1;
      b.box(19,17,5,trim,{pos:[X,y+34,Z]});
      if(flag.pub)glow.box(13,11,5,lamp,{pos:[X,y+34,Z+2]});
      else {b.box(13,11,5,rig,{pos:[X,y+34,Z+1.5]});limb(b,[[X,y+33,Z],[X,y+34,Z+13]],[4,3.4],rig,{seg:7,kind:KINDS.steel});}
    }
    // Railing.
    for(let k=0;k<=16;k++) {
      const u=-.42+k/16*1.32,X=x+h.L*u*(1+(u>0?.13*u*u:0)),Z=h.edge(min(u,.97))*.92;
      b.box(3,15,3,trim,{pos:[X,y+h.rail(u)+6,z+Z]});
    }
    limb(b,Array.from({length:12},(_,k)=>{const u=-.42+k/11*1.32;return [x+h.L*u*(1+(u>0?.13*u*u:0)),y+h.rail(u)+14,z+h.edge(min(u,.97))*.92];}),2.2,trim,{seg:5});
    const nose=[x+292,y+158,z];
    limb(b,[[x+168,y+92,z],nose],[6,3],wood,{seg:7,kind:KINDS.board});
    const tops=[];
    for(let j=0;j<2;j++) {
      const X=x-62+j*104,T=y+408-j*62;tops.push([X,T,z]);
      limb(b,[[X,y+48,z],[X,y+230,z],[X,T+22,z]],[8,6.4,3],wood,{seg:9,kind:KINDS.board});
      turned(b,[X,T-26,z],[[7,0],[14,3],[15,13],[13,13],[12,4],[0,4]],trim,{seg:10,kind:KINDS.board});
      for(let l=0;l<2;l++) {
        const Y=T-40-l*128,w=[52,66][l];
        limb(b,[[X-w-13,Y,z+7],[X,Y+2,z+9],[X+w+13,Y,z+7]],[2,4.2,2],wood,{seg:7,kind:KINDS.board});
        sail(b,[X,Y-3,z+10],w,w+13,l?112:108,30,sails,8);
        for(const s of [-1,1])rope(b,[X+s*(w+10),Y,z+7],[X,Y+38,z],0,.9,rig,2);
      }
      // Shrouds with ratlines on the side towards the board.
      const foot=[-30,-10,10,30].map(d=>[X+d,y+h.rail((X+d-x)/h.L),z+h.edge((X+d-x)/h.L)*.92]),head=[X,T-30,z+4];
      for(const f of foot)rope(b,f,head,0,1.1,rig,1);
      for(let k=1;k<8;k++){const t=k/9;rope(b,mixed(foot[0],head,t),mixed(foot[3],head,t),0,.7,rig,1);}
      fly(b,[X-2,T+22,z],-76,30,flag.colour,flag.notch);
    }
    rope(b,tops[1],nose,6,1.2,rig,5);rope(b,tops[0],tops[1],5,1.2,rig,4);rope(b,tops[0],[x-172,y+112,z],6,1.2,rig,5);
    // Jib between the front mast and the bowsprit.
    const A=add(tops[1],[4,-40,0]),B=add(nose,[-12,6,0]),C=[x+76,y+122,z+10];
    skin(b,8,6,(u,v)=>{const q=mixed(mixed(A,B,u),C,v);return {p:add(q,[0,0,46*u*(1-u)*(1-v)*1.6+18*v*(1-v)]),c:lit(sails[1],.96),m:[200*u*(1-v),190*v]};},{kind:KINDS.cloth,away:()=>[0,0,1]});
  },
  // Sailing dinghy of the harbour. y is the waterline.
  sloop(b,y,tall,colour,canvas,pennant) {
    const {hull,flag}=pieces,wood=hex('774435'),h=hull(b,[0,y,0],{long:380,beam:124,deck:66,colour,trim:hex('e6cc98'),stern:.70,sheer:.22});
    pillow(b,[-42,y+82,0],[128,46,72],12,hex('eda552'),{kind:'gloss'});
    b.box(134,6,80,hex('e6cc98'),{pos:[-42,y+106,0]});
    for(let k=-1;k<=1;k++)b.box(24,17,5,Object.assign(hex('4687a0'),{kind:'glass'}),{pos:[-42+k*38,y+84,35]});
    const T=y+77+tall;
    limb(b,[[14,y+50,0],[14,T,0]],[6.5,3.4],wood,{seg:8,kind:KINDS.board});
    limb(b,[[14,y+140,0],[-154,y+134,14]],[4.6,3.4],wood,{seg:7,kind:KINDS.board});
    // Main sail and jib, both full of wind.
    const tri=(A,B,C,belly,colour,seams)=>skin(b,9,8,(u,v)=>{
      const q=mixed(mixed(A,B,u),C,v),e=u*(1-u)*4*(1-v)**.8*sin(PI*(.12+.8*v));
      return {p:add(q,[0,0,belly*e]),c:lit(colour,(.92+.12*e)*(seams&&Math.round(v*8)%3===0?.9:1)),m:[V3.len(sub(A,B))*u*(1-v),V3.len(sub(C,A))*v]};
    },{kind:KINDS.cloth,away:()=>[0,0,1]});
    tri([9,y+146,2],[-148,y+140,14],[9,T-20,2],26,canvas,true);
    tri([22,y+142,2],[180,y+92,4],[16,T-72,2],22,hex('efe4c8'),true);
    const rig=hex('2a2630');
    rope(b,[14,T-6,0],[188,y+86,0],0,1.1,rig,1);rope(b,[14,T-6,0],[-186,y+80,0],0,1.1,rig,1);
    for(const d of [-34,44])rope(b,[14,T-40,0],[d,y+66,h.edge(d/190)*.9],0,1,rig,1);
    flag(b,[14,T,0],66,26,pennant,.4);
    for(let k=-2;k<3;k++)turned(b,[k*48,y+20,h.edge(k*48/190)+4],[[0,-9],[7,-7],[9,0],[7,7],[0,9]],hex('dfe3de'),{seg:8,kind:KINDS.gloss});
  },
  // Fishing launch, or the small pirate cutter. Its origin lies on the water.
  launch(b,pirate) {
    const {hull,sail,flag}=pieces,main=hex(pirate?'774435':'bb344d'),cream=hex('e9d8b5'),h=hull(b,[4,14,0],{long:226,beam:86,deck:42,colour:main,trim:hex('e6a23e'),stern:.74,sheer:.30});
    if(pirate) {
      limb(b,[[0,44,0],[0,238,0]],[5,3],hex('734332'),{seg:8,kind:KINDS.board});
      limb(b,[[-78,206,5],[66,206,5]],3,hex('734332'),{seg:6,kind:KINDS.board});
      sail(b,[-6,203,7],66,74,122,24,[hex('262a35')],6);
      flag(b,[2,238,0],68,26,hex('bb344d'),.4);
    } else {
      pillow(b,[-17,84,0],[100,52,62],8,cream);
      pillow(b,[-17,116,0],[122,11,74],5,hex('399792'));
      for(let j=-1;j<=1;j++)b.box(24,22,5,Object.assign(hex('2d4858'),{kind:'glass'}),{pos:[-18+j*30,92,31]});
      turned(b,[-42,120,0],[[14,0],[14,26],[15.5,27],[15.5,38],[13,38],[12,30],[0,30]],main,{seg:14,kind:KINDS.gloss});
      turned(b,[-42,158,0],[[16.4,0],[16.8,2],[16.4,10],[13,10],[12,4],[0,4]],hex('212531'),{seg:14});
      limb(b,[[40,48,0],[40,142,0]],[3,2],hex('9aa4a8'),{seg:6,kind:KINDS.steel});
      rope(b,[40,140,0],[118,72,0],0,1,hex('2a2630'),1);
      // Life ring on the cabin.
      const c=[25,84,34];
      limb(b,Array.from({length:17},(_,k)=>add(c,[11*cos(k*TAU/16),11*sin(k*TAU/16),0])),3.6,hex('d9563f'),{seg:6,end:false});
    }
    for(let j=-3;j<=3;j++) {
      const X=4+j*27;
      limb(b,Array.from({length:9},(_,k)=>[X+7*cos(k*TAU/8),36+7*sin(k*TAU/8),h.edge((X-4)/113)+3]),2.6,hex('23272f'),{seg:5,end:false});
    }
  },
  // Lattice girder with four chords between two points. w and d are its outer size.
  truss(b,from,to,w,d,colour,bays) {
    const long=V3.len(sub(to,from)),t=unit(sub(to,from)),n=unit(V3.cross(abs(t[2])>.9?[0,1,0]:[0,0,1],t)),s=V3.cross(t,n);
    const N=bays||max(3,Math.round(long/(1.1*max(w,d)))),r=max(1.5,min(w,d)*.075);
    const at=(k,a,c)=>add(add(from,scale(t,long*k/N)),add(scale(n,a*w/2),scale(s,c*d/2)));
    for(const a of [-1,1])for(const c of [-1,1])limb(b,[at(0,a,c),at(N,a,c)],r*1.35,colour,{kind:KINDS.steel,seg:6});
    for(let k=0;k<=N;k++) {
      for(const a of [-1,1])limb(b,[at(k,a,-1),at(k,a,1)],r*.8,colour,{seg:5,end:false});
      for(const c of [-1,1])limb(b,[at(k,-1,c),at(k,1,c)],r*.8,colour,{seg:5,end:false});
      if(k<N)for(const c of [-1,1]){const q=k%2?1:-1;limb(b,[at(k,-q,c),at(k+1,q,c)],r*.8,colour,{seg:5,end:false});}
    }
  },
  // Spoked wheel in the picture plane, with tyre and hub.
  wheel(b,[x,y,z],R,wide,tyre,metal,spokes=8) {
    limb(b,Array.from({length:21},(_,k)=>[x+R*cos(k*TAU/20),y+R*sin(k*TAU/20),z]),wide,tyre,{seg:7,end:false});
    limb(b,Array.from({length:21},(_,k)=>[x+R*.84*cos(k*TAU/20),y+R*.84*sin(k*TAU/20),z]),wide*.45,metal,{seg:5,end:false,kind:KINDS.steel});
    for(let k=0;k<spokes;k++){const a=k*TAU/spokes;limb(b,[[x,y,z],[x+R*.85*cos(a),y+R*.85*sin(a),z]],wide*.32,metal,{seg:5,end:false,kind:KINDS.steel});}
    limb(b,[[x,y,z-wide],[x,y,z+wide*1.1]],R*.17,metal,{seg:9,kind:KINDS.steel});
  },
  // Railway carriage, 144 long. lead adds the lamps and the buffer beam.
  carriage(b,x,colour,roof,stripe,lead) {
    pillow(b,[x,48,0],[143,72,64],13,colour);
    pillow(b,[x,85,0],[139,14,60],7,roof,{seg:16,ring:8});
    for(let k=-1;k<=1;k++)pillow(b,[x+k*42,93,0],[24,7,22],3,lit(roof,.8),{seg:12,ring:6});
    b.box(132,14,46,hex('23272f'),{pos:[x,12,0]});
    for(const s of [-1,1]) {
      limb(b,[[x-66,29,s*32.4],[x+66,29,s*32.4]],1.8,stripe,{seg:5});
      for(let k=0;k<4;k++) {
        const X=x+(k-1.5)*31;
        b.box(24,25,2,lit(colour,.55),{pos:[X,57,s*32]});
        b.box(20,21,2,Object.assign(hex(k===2?'7fb2bf':'ffe3a4'),{kind:k===2?'glass':'gloss'}),{pos:[X,57,s*33]});
      }
      for(const q of [-1,1])for(const d of [-13,13])pieces.wheel(b,[x+q*42+d,9,s*30],10.5,2.6,hex('23272f'),hex('9aa4a8'),6);
      limb(b,[[x-66,16,s*24],[x-76,16,s*24]],[3,4],hex('4a4f59'),{seg:6});
    }
    if(!lead)return;
    pillow(b,[x+72,52,0],[8,34,46],3,Object.assign(hex('7fb2bf'),{}),{kind:'glass',seg:12,ring:6});
    b.box(8,12,62,hex('b5574a'),{pos:[x+72,20,0]});
    for(const s of [-1,1])turned(b,[x+75,33,s*21],[[0,-6],[5,-4],[6,0],[5,4],[0,6]],hex('fff0c4'),{seg:8,kind:KINDS.gloss});
  },
  // Balloon envelope with bulging gores, load ropes and a wicker basket.
  balloon(b,colours) {
    const hoops=[[20,-100],[30,-88],[46,-68],[64,-44],[79,-14],[87,16],[85,44],[74,68],[54,87],[28,98],[0,102]],n=16;
    for(let j=0;j<n;j++)skin(b,4,20,(u,v)=>{
      const f=v*10,k=min(9,floor(f)),t=f-k,[r,h]=mixed(hoops[k],hoops[k+1],t),q=2*u-1,a=(j+u)/n*TAU,R=r*(1+.045*(1-q*q));
      const band=h>-22&&h<2;
      return {p:[R*cos(a),h,R*sin(a)],c:lit(band?colours[2]:colours[j%2],.93+.09*(1-q*q)),m:[(j+u)*32,h+128]};
    },{kind:KINDS.cloth,away:p=>[p[0],p[1]*.7,p[2]]});
    for(let k=0;k<8;k++){const a=k*PI/4;rope(b,[19*cos(a),-101,19*sin(a)],[17*cos(a),-152,17*sin(a)],0,.9,hex('4a3a30'),1);}
    turned(b,[0,-184,0],[[0,0],[20,0],[22,3],[24,30],[26,31],[26,35],[22,35],[21,8],[0,8]],hex('b07f45'),{seg:18,flute:(a,v)=>1+.02*sin(a*18+v*40)});
    turned(b,[0,-122,0],[[0,0],[6,0],[7,12],[4,14]],hex('9aa4a8'),{seg:8,kind:KINDS.steel});
  },
  // Cabin of the ferris wheel: a round tub on a pin, four posts and a striped canopy.
  gondola(b,colour,trim,post) {
    turned(b,[0,-58,0],[[0,0],[19,1],[28,7],[31,16],[32,24],[34,25],[34,28],[30,28],[28,14],[0,12]],colour,{seg:20,kind:KINDS.gloss});
    for(let k=0;k<4;k++){const a=PI/4+k*PI/2;limb(b,[[27*cos(a),-32,27*sin(a)],[27*cos(a),-4,27*sin(a)]],1.7,post,{seg:5,kind:KINDS.steel});}
    const n=12;
    for(let k=0;k<n;k++)skin(b,2,5,(u,v)=>{
      const a=(k+u)/n*TAU,q=2*u-1,r=[1,20,32,37,37.5,37][Math.round(v*5)],h=[15,8,1,-5,-9,-10-3*sqrt(1-q*q)][Math.round(v*5)];
      return {p:[r*cos(a),h,r*sin(a)],c:k%2?trim:colour,m:[(k+u)*16,v*40]};
    },{kind:KINDS.cloth,away:p=>[p[0],20,p[2]]});
    turned(b,[0,14,0],[[0,0],[3.4,2],[2,6],[0,8]],trim,{seg:8,kind:KINDS.gloss});
  },
  // Gathered curtain that follows a path from its top. colours alternate over the width.
  drape(b,path,width,fold,colours) {
    const n=colours.length,last=path.length-1;
    for(let k=0;k<n;k++)skin(b,10,last,(u,v)=>{
      const s=(k+u)/n-.5,[x,y,z]=path[Math.round(v*last)],w=cos(s*30+.8*sin(v*4));
      return {p:[x+width*s,y,z+fold*w],c:lit(colours[k],.86+.20*w),m:[s*width*1.6+width,v*last*30]};
    },{kind:KINDS.cloth,away:()=>[0,0,1]});
  },
  // Airship along x: ribbed hull, painted bow, fins, cabin with windows and two engines.
  airship(b,colour,trim,dark,lamp) {
    const long=198,wide=[82,72],rows=22,seg=36;
    skin(b,seg,rows,(u,v)=>{
      const a=u*TAU,q=(v-.5)*PI,X=long*sin(q),r=cos(q)**.86*(1+.012*cos(12*a)),t=X/long;
      const c=abs(t)>.86?trim:abs(t)>.52&&abs(t)<.60?trim:colour;
      return {p:[X,wide[0]*r*sin(a),wide[1]*r*cos(a)],c:lit(c,.95+.07*cos(12*a)),m:[u*512,X+long]};
    },{kind:KINDS.cloth,round:true,away:p=>p});
    // Four fins with rudders at the stern.
    for(let k=0;k<4;k++) {
      const a=k*PI/2,C=cos(a),D=sin(a),at=([s,r],lift)=>[s,r*C-lift*D,r*D+lift*C],F=[[-112,48],[-150,88],[-200,92],[-206,22]];
      for(const s of [-1,1])skin(b,4,3,(u,v)=>{
        const p=mixed(mixed(F[0],F[1],v),mixed(F[3],F[2],v),u);
        return {p:at(p,s*4*(1-u)*(1.2-v)),c:lit(trim,u>.7?.72:1),m:[p[0]+220,p[1]]};
      },{kind:KINDS.cloth,away:()=>[0,-s*D,s*C]});
    }
    pillow(b,[-6,-93,0],[134,32,50],12,dark);
    for(const s of [-1,1])for(let k=-2;k<=2;k++)b.box(15,13,3,lamp,{pos:[-6+k*23,-91,s*24.5]});
    for(const s of [-1,1]) {
      limb(b,[[-30,-84,s*20],[-30,-78,s*58]],3,dark,{seg:6,kind:KINDS.steel});
      pillow(b,[-30,-78,s*62],[42,17,17],8,trim,{seg:12,ring:8});
      for(let k=0;k<3;k++){const a=k*TAU/3+.4;limb(b,[[-54,-78,s*62],[-54,-78+19*cos(a),s*62+19*sin(a)]],[2,.8],dark,{seg:5});}
    }
  },
  // Relay satellite: foil-clad body, two solar wings with cells, a dish and thrusters.
  satellite(b,foil,cell,frame,dark) {
    turned(b,[0,-66,0],[[0,0],[40,0],[44,4],[44,56],[40,60],[40,64],[44,68],[44,118],[36,122],[0,122]],foil,{seg:8,kind:KINDS.steel,
      paint:(c,a,v)=>lit(c,.82+.3*dice(Math.round(a*8/TAU)%8,Math.round(v*9)))});
    for(let k=0;k<4;k++){const a=k*PI/2+.4;turned(b,[27*cos(a),-86,27*sin(a)],[[9,0],[7,10],[4,16],[4,22]],dark,{seg:10,kind:KINDS.steel});}
    turned(b,[0,54,0],[[14,0],[14,34],[26,38]],frame,{seg:12,kind:KINDS.steel});
    const bowl=[[4,92],[26,95],[48,103],[68,116],[84,135],[86,137],[82,136],[66,119],[46,107],[24,99],[0,97]];
    turned(b,[0,0,0],bowl.map(([r,h])=>[r,h]),frame,{seg:32,kind:KINDS.gloss});
    for(let k=0;k<3;k++){const a=k*TAU/3;limb(b,[[62*cos(a),114,62*sin(a)],[0,186,0]],1.8,dark,{seg:5});}
    turned(b,[0,178,0],[[0,0],[9,3],[10,14],[4,20],[0,20]],dark,{seg:10,kind:KINDS.gloss});
    for(const s of [-1,1]) {
      limb(b,[[s*42,0,0],[s*240,0,0]],4,frame,{seg:7,kind:KINDS.steel});
      for(let i=0;i<2;i++) {
        const x=s*(92+i*98);
        b.box(92,118,4,frame,{pos:[x,0,0]});
        for(let p=0;p<4;p++)for(let q=0;q<5;q++)for(const f of [-1,1])
          b.box(20,20.5,1.3,Object.assign(lit(cell,.8+.5*dice(p,q,i+s)),{kind:'gloss'}),{pos:[x+(p-1.5)*22,(q-2)*22.6,f*2.6]});
      }
    }
  },
  // Flat rings around a planet with many fine bands. tilt is a rotation as for the core.
  rings(b,[x,y,z],r0,r1,colours,tilt) {
    const R=CT3D.M4.rot3(tilt),n=22,seg=96,seed=r0*.01;
    const at=(r,a,h)=>{const p=[r*cos(a),h,r*sin(a)];return [x+R[0]*p[0]+R[1]*p[1]+R[2]*p[2],y+R[3]*p[0]+R[4]*p[1]+R[5]*p[2],z+R[6]*p[0]+R[7]*p[1]+R[8]*p[2]];};
    const up=[R[1],R[4],R[7]];
    for(let j=0;j<n;j++) {
      const own=dice(j,seed),a=r0+(r1-r0)*j/n,e=r0+(r1-r0)*(j+(own<.18?.35:.96))/n,c=lit(blend(colours[0],colours[1],dice(j,seed,1)),.55+.6*own);
      for(const s of [-1,1])skin(b,seg,1,(u,v)=>({p:at(a+(e-a)*v,u*TAU,s*1.5),c}),{round:true,away:()=>scale(up,s)});
    }
  },
  // Beach umbrella with sagging gores and a fringe. pos is the tip, lean shifts the rim.
  parasol(b,[x,y,z],r,drop,lean,colours) {
    const n=10;
    for(let k=0;k<n;k++)skin(b,4,6,(u,v)=>{
      const a=(k+u)/n*TAU,q=2*u-1,j=Math.round(v*6),t=min(1,j/5),R=r*t*(1-.06*(1-q*q)*t),low=j===6?drop*.24*(.55+.45*sqrt(1-q*q)):0;
      return {p:[x+R*cos(a),y-drop*(.35*t+.65*t*t)-(lean*t*cos(a)+.05*r*(1-q*q)*t)-low,z+R*sin(a)],c:lit(colours[k%2],j===6?.86:1),m:[(k+u)*26,r*t+low]};
    },{kind:KINDS.cloth,away:()=>[0,1,.01]});
    for(let k=0;k<n;k++){const a=k/n*TAU;limb(b,[[x,y-drop*.9,z],[x+r*.62*cos(a),y-drop*.50-lean*.62*cos(a),z+r*.62*sin(a)]],1.3,hex('8a7a64'),{seg:4});}
    turned(b,[x,y-3,z],[[7,0],[5,6],[2,13],[0,15]],hex('c9a86a'),{seg:8,kind:KINDS.steel});
  },
  // Grazing cow, as long as 110 s. d is the side it looks to.
  cow(b,[x,y,z],s,d,hide,patch,horn,bell) {
    const at=(a,h,e)=>[x+d*a*s,y+h*s,z+e*s];
    skin(b,18,14,(u,v)=>{
      const a=u*TAU,X=-46+92*v,r=sin(PI*(.05+.90*v))**.34*(v<.02||v>.98?.55:1),h=19*r*(1+.10*sin(PI*v)),w=17*r;
      const spot=cloud(X*.045+2,a*.9+x*.01,5+(floor(abs(x))%7),2)>.03;
      return {p:at(X,48+h*sin(a)+(X>20?(X-20)*.12:0),w*cos(a)),c:lit(spot?patch:hide,.88+.14*sin(a)),m:[0,0]};
    },{round:true,away:p=>sub(p,[p[0],y+48*s,z])});
    for(const a of [-33,30])for(const q of [-1,1]) {
      limb(b,[at(a,40,q*10),at(a+(a<0?-3:1),21,q*11),at(a,5,q*11)],[7*s,4.6*s,3.8*s],hide,{seg:7,end:false});
      limb(b,[at(a,6,q*11),at(a,0,q*11)],[4.4*s,5*s],hex('3a2c28'),{seg:7});
    }
    limb(b,[at(34,56,0),at(50,68,0),at(60,69,0)],[14*s,11*s,10.5*s],patch,{seg:10});
    limb(b,[at(56,69,0),at(68,61,0),at(76,56,0)],[10.5*s,8.4*s,7.6*s],patch,{seg:10});
    limb(b,[at(74,57,0),at(80,54,0)],[7.8*s,7*s],hex('e4b5a0'),{seg:9});
    for(const q of [-1,1]) {
      limb(b,[at(53,78,q*6),at(54,86,q*13),at(57,92,q*13)],[2.6*s,2*s,.7*s],horn,{seg:6});
      limb(b,[at(52,73,q*9),at(48,72,q*20)],[4.2*s,2*s],patch,{seg:6});
      b.sphere(1,hex('1c1a1e'),{pos:at(64,68,q*8.4),scale:[2*s,2.2*s,1.4*s],seg:7,ring:5});
    }
    limb(b,[at(-45,60,0),at(-52,44,0),at(-51,24,0)],[2.4*s,1.8*s,1.5*s],hide,{seg:5});
    limb(b,[at(-51,26,0),at(-51,16,0)],[3*s,2*s],patch,{seg:6});
    pillow(b,at(-20,26,0),[20*s,12*s,16*s],6*s,hex('e4b5a0'),{kind:'plain',seg:10,ring:6});
    turned(b,at(44,38,8),[[5.6*s,0],[5*s,4*s],[3.6*s,10*s],[0,12*s]],bell,{seg:10,kind:KINDS.steel});
  },
  // Round vault, drum or onion from a smooth curve through [radius, height].
  onion(b,pos,points,colour,kind=0,seg=24) {
    const n=points.length-1,fine=[];
    for(let i=0;i<n;i++)for(let k=0;k<4;k++) {
      const [a,p,q,c]=[points[max(0,i-1)],points[i],points[i+1],points[min(n,i+2)]],t=k/4;
      fine.push([0,1].map(d=>max(0,.5*(2*p[d]+(q[d]-a[d])*t+(2*a[d]-5*p[d]+4*q[d]-c[d])*t*t+(3*p[d]-a[d]-3*q[d]+c[d])*t*t*t))));
    }
    turned(b,pos,[...fine,points[n]],colour,{seg,kind});
  },
  // Free-standing kitchen mixer. x is the middle of its foot, y the worktop.
  mixer(b,[x,y,z],colour) {
    const chrome=hex('c9d2d6');
    pillow(b,[x,y+22,z],[340,44,190],22,colour,{seg:24,ring:12});
    pillow(b,[x-112,y+150,z],[92,270,132],40,colour,{seg:24,ring:14});
    turned(b,[x+66,y+42,z],[[0,0],[50,0],[54,5],[62,10],[88,40],[104,78],[110,116],[115,118],[115,123],[106,122],[97,80],[60,34]],chrome,{seg:32,kind:KINDS.steel});
    turned(b,[x+66,y+144,z],[[104,0],[70,6],[30,13],[0,12]],hex('f3dcae'),{seg:24,kind:KINDS.gloss,flute:(a,v)=>1+.02*sin(5*a+v*7)});
    // The head lies along x: a body of rotation, slightly flattened.
    const long=330,rows=16;
    skin(b,24,rows,(u,v)=>{
      const a=u*TAU,t=2*v-1,r=v===0||v===1?.001:58*(1-abs(t)**4.2)**.46*(1-.10*t);
      return {p:[x+10+t*long/2,y+334+r*1.02*sin(a),z+r*1.12*cos(a)],c:colour,m:[0,0]};
    },{kind:KINDS.gloss,round:true,away:(p,u,v)=>[2*(2*v-1)**9,sin(u*TAU),cos(u*TAU)]});
    b.box(250,7,5,Object.assign(hex('e9eef0'),{kind:'steel'}),{pos:[x+6,y+334,z+64]});
    turned(b,[x+178,y+313,z],[[0,0],[17,2],[20,18],[17,38],[0,41]],chrome,{seg:14,kind:KINDS.steel});
    turned(b,[x+66,y+252,z],[[0,0],[13,0],[15,8],[24,12],[28,34]],chrome,{seg:18,kind:KINDS.steel});
  },
  // Horn of a record player: twelve petals that open towards d.
  horn(b,from,d,long,wide,outer,inner) {
    const t=unit(d),n=unit(V3.cross([0,1,0],t)),s=V3.cross(t,n),seg=48;
    for(const [lift,colour,sign] of [[0,outer,1],[-2.5,inner,-1]])skin(b,seg,12,(u,v)=>{
      const a=u*TAU,petal=1+.075*abs(cos(6*a))*v**2,r=(7+(wide-7)*(v**2.6*.86+.14*v))*petal+lift*(sign<0?1:0);
      const p=add(add(from,scale(t,long*v-(v>.9?long*.35*(v-.9)*(v-.9):0))),add(scale(n,r*cos(a)),scale(s,r*sin(a))));
      return {p,c:lit(colour,.86+.22*abs(cos(6*a))),m:[0,0]};
    },{kind:KINDS.steel,round:true,away:(p,u,v)=>scale(sub(p,add(from,scale(t,long*v+wide*.6*v))),sign)});
  },
  // One tier of a cake: sponge, filling, and icing that runs down the side. top is the height of the glaze.
  tier(b,[x,y,z],r,tall,sponge,cream,glaze,seed) {
    turned(b,[x,y,z],[[r*.985,0],[r,5],[r,tall*.30],[r*1.012,tall*.31],[r*1.012,tall*.42],[r,tall*.43],[r,tall*.96]],sponge,{seg:40,kind:KINDS.plaster,
      paint:(c,a,v)=>v>.40&&v<.75?cream:lit(c,.92+.16*noise(cos(a)*7+seed,sin(a)*7+v*9,5))});
    // The lower rim follows runs of different length.
    const seg=162,run=a=>{const f=a/TAU*18,k=floor(f+1e-6),q=max(0,f-k),own=.16+.62*dice(seed,k%18)**1.4;return .15+own*(.5-.5*cos(TAU*q))**.72*.66;};
    const rows=[[0,1],[.55,1],[.90,1],[.985,.985],[1.03,.93],[1.042,.80],[1.045,.45],[1.05,.12],[1.022,0]];
    skin(b,seg,rows.length-1,(u,v)=>{
      const a=u*TAU,[R,h]=rows[Math.round(v*(rows.length-1))],reach=tall*run(a),bead=v>.7?1+.012*sin(PI*min(1,reach/tall*1.5)):1;
      return {p:[x+r*R*bead*cos(a),y+tall*1.045-(1-h)*reach,z+r*R*bead*sin(a)],c:lit(glaze,1),m:[0,0]};
    },{kind:KINDS.gloss,round:true,away:(p,u,v)=>[cos(u*TAU)*v,1.05-v,sin(u*TAU)*v]});
  },
  // Piped rosette: a twisted star that ends in a tip.
  rosette(b,[x,y,z],r,colour,seed=0) {
    turned(b,[x,y,z],[[r*.7,0],[r,r*.22],[r*.96,r*.42],[r*.70,r*.66],[r*.42,r*.92],[r*.16,r*1.18],[0,r*1.34]],colour,
      {seg:24,kind:KINDS.gloss,flute:(a,v)=>1+.13*(1-v*.5)*cos(8*(a+2.1*v)+seed),paint:(c,a,v)=>lit(c,.93+.09*cos(8*(a+2.1*v)+seed))});
  },
  berry(b,[x,y,z],r,colour,stem) {
    turned(b,[x,y-r,z],[[0,0],[r*.5,r*.12],[r*.87,r*.5],[r,r],[r*.90,r*1.48],[r*.55,r*1.85],[r*.18,r*1.88],[0,r*1.78]],colour,{seg:16,kind:KINDS.gloss});
    if(stem)limb(b,[[x,y+r*.8,z],[x+r*.2,y+r*1.5,z],[x+r*.7,y+r*2.2,z]],[r*.07,r*.05,r*.07],stem,{seg:5});
  },
  // Rugged boulder in place of a smooth ellipsoid.
  rock(b,[x,y,z],[w,h,d],colour,{kind='rock',rough=.34,top}={}) {
    const seed=1+floor(1e6*dice(x,y,z)),reach=max(w,h,d),seg=reach>90?30:18,ring=reach>90?16:10;
    skin(b,seg,ring,(u,v)=>{
      const a=u*TAU,q=(v-.5)*PI,n=[cos(q)*cos(a),sin(q),cos(q)*sin(a)],s=n[0]*1.7+n[1]*.9,t=n[2]*1.7-n[1]*.8;
      const k=1-rough*.55+rough*ridge(s,t,seed,3)*.8+rough*.35*noise(s*3,t*3,seed+5);
      return {p:[x+n[0]*w*k,y+n[1]*h*k,z+n[2]*d*k],c:lit(top?blend(colour,top,smooth(.15,.75,n[1]+.5*noise(s*4,t*4,seed+7))):colour,.62+.50*k+.16*n[1]),m:[u*max(1,Math.round(TAU*(w+d)/256))*128,v*PI*h]};
    },{kind:KINDS[kind],round:true,away:p=>sub(p,[x,y,z])});
  },
  // Giant kelp: a stalk that sways and carries long ruffled blades with floats at their root.
  kelp(b,[x,y,z],tall,colour,tip) {
    // The current bends the whole plant one way. Long ruffled blades rise from floats and trail with it.
    const seed=dice(x,z),drift=.75+.5*seed,bend=t=>[x+tall*(.30*drift*t*t+.055*sin(5.2*t+seed*6)*t),y+tall*(t-.10*t*t*t),z+tall*.05*sin(4.1*t+seed*9)*t];
    limb(b,Array.from({length:8},(_,k)=>bend(k/7)),[4.6,4.3,3.9,3.5,3,2.5,1.9,1.2],lit(colour,.72),{seg:4});
    const count=max(8,Math.round(tall/44));
    for(let k=0;k<count;k++) {
      const t=.09+.91*(k+.6*dice(seed,k))/count,root=bend(min(1,t)),side=k%2?1:-1,phase=6*dice(seed,k,4);
      const long=tall*(.17+.10*dice(seed,k,2))*(1.2-.35*t)+36,w=13+7*dice(seed,k,3),open=side>0?.55+.35*dice(k,seed):-.35-.35*dice(k,seed);
      const dz=.55*(dice(seed,k,6)-.5);
      turned(b,add(root,[side*4,-3,dz*6]),[[0,0],[3.8,4],[0,9]],blend(colour,tip,.6),{seg:4});
      skin(b,6,2,(u,v)=>{
        const q=2*v-1,wide=w*sin(PI*min(1,.08+.94*u))**.6,wave=sin(u*15+phase+q*.8)*w*.30*u,lean=open*(1-.45*u)+.55*drift*u;
        return {p:[root[0]+side*4+sin(lean)*long*u+cos(lean)*(q*wide+wave*.6),root[1]+cos(lean*.9)*long*u*(1-.12*u)-sin(lean)*(q*wide+wave*.6),root[2]+dz*long*u+wave+abs(q)*w*.3],
          c:lit(blend(colour,tip,.15+u*.7),q?.90:1.16)};
      },{away:()=>[0,.3,1]});
    }
  },
  // Branching coral with swollen pale tips.
  // depth counts the forks: three close to the board, two in the haze.
  coral(b,[x,y,z],tall,colour,tip,seed=0,flat=.35,depth=3) {
    const grow=(p,yaw,lean,r,long,level)=>{
      const d=unit([sin(lean)*cos(yaw),cos(lean),sin(lean)*sin(yaw)*flat]),mid=add(p,scale(d,long*.5)),end=add(p,scale(add(d,[0,.12,0]),long));
      const c=blend(tip,colour,min(1,level/depth));
      limb(b,[p,add(mid,[r*.3*sin(seed+level*3),0,r*.3]),end],[r,r*.84,r*.72],c,{kind:KINDS.rock,seg:level>1?6:5,end:level===0,shade:v=>.88+.2*v});
      if(!level)return;
      const n=level>1||depth<3?3:2;
      for(let k=0;k<n;k++) {
        const h=dice(seed+k,p[0]+level,p[1]),a=yaw+(k-(n-1)/2)*2.1+h;
        grow(end,a,min(1.25,lean*.55+.38+.34*h),r*.70,long*(.66+.20*h),level-1);
      }
    };
    for(let k=-1;k<=1;k++)grow([x+k*tall*.05,y,z],k*1.4+seed,abs(k)*.62+.08,tall*.062,tall*(depth>2?.32:.40)*(1-.16*abs(k)),depth);
  },
  // Sea fan: a flat net of fine twigs in one plane.
  fan(b,[x,y,z],tall,colour,seed=0) {
    const twig=(p,a,long,r,level)=>{
      const q=[p[0]+long*sin(a),p[1]+long*cos(a),p[2]+long*.12*sin(a*2+seed)];
      limb(b,[p,q],[r,r*.72],lit(colour,.8+.08*(4-level)),{kind:KINDS.rock,seg:5,end:level===0});
      if(level)for(const s of [-1,1])twig(q,a+s*(.30+.14*dice(q[0],q[1],seed)),long*(.80+.1*dice(q[1],seed)),r*.70,level-1);
    };
    for(const s of [-.42,0,.42])twig([x+s*8,y,z],s,tall*.27,tall*.035,4);
  },
  // Group of tube sponges with open mouths.
  sponge(b,glow,[x,y,z],r,tall,colour,inside) {
    const lean=.10*(dice(x,z)-.5),n=9;
    skin(b,16,n,(u,v)=>{
      const a=u*TAU,w=r*(.72+.34*v+.07*sin(v*11+x)+.05*sin(3*a+v*5)),h=tall*v;
      return {p:[x+w*cos(a)+lean*h,y+h,z+w*sin(a)],c:lit(blend(colour,inside,.45*v**3),.66+.44*v),m:[u*128,h]};
    },{kind:KINDS.rock,round:true,away:(p,u)=>[cos(u*TAU),0,sin(u*TAU)]});
    skin(b,16,3,(u,v)=>{
      const a=u*TAU,w=r*1.06*(1-.12*v-.88*max(0,v-.9)*10),h=tall+(v===0?0:-tall*.16*v);
      return {p:[x+w*cos(a)+lean*tall,y+h+(v===0?0:1),z+w*sin(a)],c:lit(inside,1-.75*v)};
    },{round:true,away:(p,u)=>[-cos(u*TAU),.6,-sin(u*TAU)]});
    if(glow)limb(glow,Array.from({length:17},(_,k)=>[x+r*1.05*cos(k*TAU/16)+lean*tall,y+tall,z+r*1.05*sin(k*TAU/16)]),r*.10,inside,{seg:5,end:false});
  },
  // Jellyfish: a ribbed bell with a frilled hem, curled mouth arms and fine threads.
  jelly(b,[x,y,z],r,colour,pale,seed) {
    const profile=[[1.0,-.16],[1.05,-.04],[1.0,.16],[.86,.42],[.62,.66],[.34,.80],[0,.85]];
    skin(b,32,6,(u,v)=>{
      const a=u*TAU,[R,h]=profile[Math.round(v*6)],frill=v<.2?1+.06*cos(16*a):1;
      return {p:[x+r*R*frill*cos(a),y+r*(h-(v===0?.05*cos(16*a):0)),z+r*R*frill*sin(a)],c:blend(colour,pale,clamp((v<.08?.7:0)+.30*max(0,cos(8*a))**3*(1-v)+.35*v,0,1))};
    },{kind:KINDS.gloss,round:true,away:p=>sub(p,[x,y-r*.3,z])});
    skin(b,24,3,(u,v)=>{
      const a=u*TAU,R=r*(1-v)*.98;
      return {p:[x+R*cos(a),y-r*.15+r*.42*sin(v*PI/2),z+R*sin(a)],c:lit(blend(colour,pale,.2),.6)};
    },{round:true,away:()=>[0,-1,0]});
    for(let k=0;k<5;k++) {
      const a=k*TAU/5+seed,long=r*(1.7+.6*dice(seed,k));
      skin(b,10,2,(u,v)=>{
        const q=2*v-1,w=r*.12*(1-u*.8)*(1+.25*sin(u*26+k)),curl=sin(u*5+k)*r*.09;
        return {p:[x+cos(a)*r*(.18+.10*u)+q*w*cos(a+1.4)+curl,y-r*.05-long*u,z+sin(a)*r*(.18+.10*u)+q*w*sin(a+1.4)+curl*.8+r*.05*q*sin(u*26+k)],c:blend(pale,colour,.3+.4*u)};
      },{away:()=>[0,0,1]});
    }
    for(let k=0;k<12;k++) {
      const a=k*TAU/12,long=r*(1.6+1.5*dice(seed,k,7));
      limb(b,Array.from({length:6},(_,j)=>{const t=j/5;return [x+cos(a)*r*(.98-.2*t)+r*.12*sin(t*6+k)*t,y-r*.15-long*t,z+sin(a)*r*(.98-.2*t)];}),[1.5,1.3,1.1,.9,.7,.4],pale,{seg:4});
    }
  },
  // Bubble: a thin bright rim, a light patch where the sky shows and its small counterpart below.
  bubble(b,[x,y,z],r) {
    const w=max(.5,r*.06),rim=hex('d9f7f6'),shine=hex('f4fffd');
    skin(b,16,3,(u,v)=>{const a=u*TAU,q=v*TAU,R=r*.95+w*cos(q);return {p:[x+R*cos(a),y+R*sin(a),z+w*sin(q)],c:rim};},
      {kind:KINDS.gloss,round:true,away:(p,u,v)=>[cos(u*TAU)*cos(v*TAU),sin(u*TAU)*cos(v*TAU),sin(v*TAU)]});
    // Both patches follow the rim.
    for(const [from,to,R,wide] of [[1.9,2.9,.66,.13],[-1.2,-.4,.74,.06]])skin(b,5,1,(u,v)=>{
      const a=from+(to-from)*u,k=r*(R+wide*(2*v-1)*sin(PI*u));
      return {p:[x+k*cos(a),y+k*sin(a),z+r*.2],c:shine};
    },{kind:KINDS.gloss,away:()=>[0,0,1]});
  },
  // Fish seen from the side: a round body with tail, back fin, belly fin and eyes. It swims towards +x.
  fish(b,[x,y,z],size,colour) {
    const belly=blend(colour,[1,.95,.85],.55),L=size;
    skin(b,14,12,(u,v)=>{
      const a=u*TAU,t=v,r=sin(PI*min(1,t*.94+.03))**.75*(1-.45*t*t),X=1.05-2.25*t;
      return {p:[x+L*X,y+L*(.56*r*sin(a)+.03*cos(t*3)),z+L*.38*r*cos(a)],c:lit(blend(colour,belly,smooth(.1,-.8,sin(a))),.92+.12*sin(t*36)*(t>.25&&t<.85)*sin(a*6))};
    },{kind:KINDS.gloss,round:true,away:(p,u,v)=>[(.4-v)*1.5,sin(u*TAU),cos(u*TAU)]});
    // Large fish get more rays and a soft edge.
    const big=size>66,rays=big?4:5,nu=big?12:5,nv=3;
    const fin=(points,bow=0)=>skin(b,nu,nv,(u,v)=>{
      const p=mixed(mixed(points[0],points[1],u),mixed(points[3],points[2],u),v),ray=.5+.5*cos(u*rays*TAU);
      const edge=big?1-.10*(1-ray)*v**3:1,far=mixed(points[0],points[1],u);
      return {p:[x+L*(far[0]+(p[0]-far[0])*edge),y+L*(far[1]+(p[1]*(1+bow*sin(PI*u)*v)-far[1])*edge),z+L*(p[2]||0)+L*.03*sin(u*16)*v],
        c:big?lit(blend(colour,belly,.55*v*v),(1.04-.16*v)*(.86+.18*ray)):lit(colour,1.08-.34*v*(u*5%2<1?1:.4))};
    },{away:()=>[0,0,1]});
    if(big) {
      // The tail is forked, its edge runs in a curve.
      skin(b,20,4,(u,v)=>{
        const s=2*u-1,ray=.5+.5*cos(u*5*TAU),out=(.44+.34*abs(s)**1.5-.05*(1-ray)*v)*v;
        return {p:[x+L*(-1.03-out),y+L*s*(.12+.62*v**1.1),z+L*.05*sin(u*13)*v],c:lit(blend(colour,belly,.6*v*v),(1.02-.12*v)*(.84+.20*ray))};
      },{away:()=>[0,0,1]});
      // Gill cover.
      for(const s of [-1,1])limb(b,Array.from({length:6},(_,k)=>{const q=-1+k/2.5;return [x+L*(.36-.13*(1-q*q)),y+L*(.03+.32*q),z+s*L*(.385*sqrt(max(0,1-(q*.72)**2)))];}),L*.012,lit(colour,.62),{seg:4});
    } else fin([[-1.05,.10,0],[-1.05,-.10,0],[-1.78,-.62,0],[-1.78,.62,0]]);
    fin([[.35,.46,0],[-.70,.30,0],[-.88,.62,0],[-.05,.88,0]],.12);
    fin([[.05,-.46,0],[-.55,-.32,0],[-.78,-.72,0],[-.30,-.80,0]]);
    for(const s of [-1,1]) {
      fin([[.36,.0,s*.33],[.30,-.20,s*.33],[-.22,-.34,s*.52],[-.16,.02,s*.54]]);
      b.sphere(1,hex('f3ead2'),{pos:[x+L*.68,y+L*.13,z+s*.235*L],scale:[L*.13,L*.13,L*.06],seg:10,ring:7});
      b.sphere(1,hex('14171f'),{pos:[x+L*.70,y+L*.13,z+s*.282*L],scale:[L*.075,L*.08,L*.035],seg:9,ring:6});
    }
  },
  // Arching leaf with a pale midrib, folded halves and a wavy rim. Same arguments as leaf() of the core.
  frond(b,[x,y,z],heading,reach,rise,half,dark,light) {
    const C=cos(heading),S=sin(heading),seed=dice(heading,reach,rise),n=11;
    for(const s of [-1,1])skin(b,n,3,(u,v)=>{
      const w=half*sin(PI*min(1,.06+.94*u)**.82)**.85*v,wave=half*.13*sin(u*19+seed*9)*v*v;
      const d=reach*u*(1-.06*u),h=rise*(1.62*u-.62*u*u*(1+.55*u))+half*.34*v*(1-.4*u)+wave,q=s*w;
      const vein=abs(sin((u*9-v*1.1)*PI))<.22?1.12:1;
      return {p:[x+C*d-S*q,y+h,z+S*d+C*q],c:lit(blend(light,dark,smooth(0,.30,v)),v===0?1.12:vein*(1-.10*v)*(.80+.28*u))};
    },{away:()=>[0,1,.001]});
  },
  // Pot with a rolled rim, soil and a dense crown of fronds.
  // big stretches the crown of the plant. Towards the board it stays short.
  planter(b,[x,y,z],pot,leaves,seed,big=1) {
    turned(b,[x,y-13,z],[[56,0],[62,4],[70,48],[81,96],[90,99],[93,108],[90,119],[82,120],[79,108],[0,107]],pot,{seg:36,kind:KINDS.gloss});
    turned(b,[x,y+93,z],[[79,0],[60,6],[30,9],[0,8]],hex('4a3324'),{seg:18,kind:KINDS.rock});
    for(let k=0;k<20;k++) {
      const a=k*2.39996+seed,t=k/19,own=dice(seed,k),front=1-.42*max(0,sin(a)),reach=(62+66*t)*(.85+.3*own)*big*front,rise=(188-120*t)*(.85+.3*own)*big,[dark,light]=leaves[k%leaves.length];
      pieces.frond(b,[x+5*cos(a),y+98,z+5*sin(a)],a,reach,rise,(20+9*dice(k,seed,1))*big,dark,light);
    }
  },
  // Tuft of long sea grass.
  seagrass(b,[x,y,z],tall,colours,seed,count=16) {
    for(let k=0;k<count;k++) {
      const a=k*2.39996+seed,own=dice(seed,k),r=5+34*sqrt(k/count),X=x+r*cos(a),Z=z+.6*r*sin(a),h=tall*(.55+.55*own),w=5+4*dice(k,seed,1),lean=(own-.5)*.9,[dark,light]=colours[k%colours.length];
      skin(b,8,2,(u,v)=>{
        const q=2*v-1,s=sin(u*4.4+seed+k)*u*h*.09,W=w*(1-u**3);
        return {p:[X+lean*h*.42*u*u+s+q*W*cos(k),y+h*u,Z+q*W*.6*sin(k)+s*.5+(q?0:W*.35)],c:lit(blend(dark,light,u),q?.9:1.12)};
      },{away:()=>[0,.1,1]});
    }
  },
  // Planet with bands or craters. Its colours come from smooth noise around the ball.
  planet(b,[x,y,z],r,colours,{craters=0,bands=0,seg=72,ring=40}={}) {
    const seed=1+floor(1e5*dice(x,y,z)),pits=Array.from({length:craters},(_,k)=>{
      const q=-.9+1.8*dice(seed,k),a=TAU*dice(seed,k,1),s=sqrt(1-q*q);return [[s*cos(a),q,s*sin(a)],.05+.20*dice(seed,k,2)**3];
    });
    skin(b,seg,ring,(u,v)=>{
      const a=u*TAU,q=(v-.5)*PI,n=[cos(q)*cos(a),sin(q),cos(q)*sin(a)];
      const f=(s,k)=>.5*(cloud(n[0]*s+7,n[1]*s-n[2]*s*.7,seed+k)+cloud(n[2]*s-5,n[1]*s+n[0]*s*.6,seed+k+9));
      let h=0,c;
      if(bands) {
        // Gas giant: bands of cloud, drawn out along the equator, with curls at their edges and one great storm.
        const spot=hypot((((a-1.15+3*PI)%TAU)-PI)*cos(q)/.34,(q+.36)/.17),turn=smooth(1.5,.2,spot);
        const flow=(s,k)=>f(s,k)*.6+.5*(cloud(cos(a)*s*1.4+3,n[1]*s*7,seed+k+21)+cloud(sin(a)*s*1.4-9,n[1]*s*7,seed+k+30));
        const t=n[1]*bands*(1-.12*n[1]*n[1])+.42*flow(1.7,1)+.16*flow(4.5,2)+turn*.8*(1-spot);
        c=blend(colours[0],colours[1],smooth(-.55,.55,sin(t*PI)));
        c=blend(c,colours[2],.85*smooth(.30,.85,sin(t*PI*1.9+2)+.35*flow(3,5)));
        c=lit(c,(1+.26*flow(5,3))*(1-.22*n[1]**4));
        c=blend(c,blend([.80,.40,.26],[.96,.80,.62],.5+.5*sin(spot*9+a*3)),.8*smooth(1.05,.75,spot));
      }
      else {const t=f(1.5,1);c=blend(colours[0],colours[1],smooth(-.10,.16,t));c=blend(c,colours[2],smooth(.10,.34,f(3.2,4)));c=lit(c,1+.45*f(7,6));}
      for(const [p,w] of pits) {
        const d=hypot(n[0]-p[0],n[1]-p[1],n[2]-p[2])/w;
        if(d<1.5){const rim=Math.exp(-(((d-1)/.17)**2)),floor_=smooth(1,.65,d);h+=w*(.10*rim-.13*floor_);c=lit(c,1+.30*rim-.26*floor_);}
      }
      return {p:[x+n[0]*r*(1+h),y+n[1]*r*(1+h),z+n[2]*r*(1+h)],c};
    },{round:true,away:p=>sub(p,[x,y,z])});
  },
  // Lit cottage window in front of a wall at z: a warm room behind four panes, curtains, a candle and snow on the sill.
  casement(b,[x,y,z],w,h,{cat=false}={}) {
    const W=w/2,H=h/2,oak=Object.assign(hex('8a5637'),{kind:'board'}),flame=[-W*.42,-H*.46],glow=hex('ffe9a6'),dusk=hex('c9702f'),deep=hex('6d3520');
    // The room is brightest around the candle. A small attic window needs fewer steps.
    const n=w<90?9:26;
    skin(b,n,n,(u,v)=>{
      const X=(u-.5)*w,Y=(v-.5)*h,d=hypot(X-flame[0],(Y-flame[1])*.85)/w,far=smooth(.05,.95,d);
      return {p:[x+X,y+Y,z+4],c:lit(blend(blend(glow,dusk,smooth(0,.75,far)),deep,smooth(.6,1.15,far)),1+.05*noise(X*.05,Y*.05,4))};
    },{kind:KINDS.gloss,away:()=>[0,0,1]});
    turned(b,[x+flame[0],y-H+3,z+8],[[7,0],[8,2],[5.6,3],[5.6,20],[4.8,22],[0,22]],hex('fff2d6'),{seg:14,kind:KINDS.gloss});
    turned(b,[x+flame[0],y-H+25,z+8],[[0,0],[2.6,3],[2.9,6],[1.6,11],[0,15]],hex('fff6cf'),{seg:10,kind:KINDS.gloss});
    if(cat) {
      // A cat dozes on the sill, dark against the light.
      const fur=hex('3a2530'),X=x+W*.50,Y=y-H+4;
      const lump=(dx,dy,a,c,e=5)=>skin(b,18,10,(u,v)=>{const q=(v-.5)*PI,s=u*TAU;return {p:[X+dx+a*cos(q)*cos(s),Y+dy+c*sin(q),z+9+e*cos(q)*sin(s)],c:fur};},{round:true,away:p=>[(p[0]-X-dx)/a/a,(p[1]-Y-dy)/c/c,(p[2]-z-9)/e/e]});
      lump(0,13,25,14);lump(-20,27,13,11.5);
      for(const s of [-1,1])limb(b,[[X-20+s*7,Y+34,z+9],[X-20+s*9.5,Y+45,z+9]],[5,.6],fur,{seg:7,end:false});
      limb(b,[[X+20,Y+8,z+10],[X+31,Y+5,z+11],[X+33,Y-8,z+13],[X+30,Y-20,z+14]],[4.2,4,3.6,3],fur,{seg:8});
    }
    // Curtains, gathered to the sides.
    for(const s of [-1,1])skin(b,n<18?9:18,n<18?7:14,(u,v)=>{
      const tie=.47-.34*smooth(.02,.52,v)+.07*smooth(.60,1,v),X=s*(W-3-(W*2*tie-6)*u);
      return {p:[x+X,y+H-3-(h-8)*v,z+10+3.2*sin(u*17+v*1.5)*(.5+.5*v)],c:lit(hex('b8414e'),(.80+.24*sin(u*17+v*1.5))*(1-.12*v)),m:[u*W*.9,v*h]};
    },{kind:KINDS.cloth,away:()=>[0,0,1]});
    // Frame, glazing bars and sill.
    for(const s of [-1,1]) {
      b.box(15,h+30,26,oak,{pos:[x+s*(W+6),y,z+12]});
      b.box(w+27,15,26,oak,{pos:[x,y+s*(H+7),z+12]});
    }
    b.box(8,h,9,oak,{pos:[x,y,z+19]});b.box(w,8,9,oak,{pos:[x,y,z+19]});
    pillow(b,[x,y-H-18,z+18],[w+52,11,40],3,hex('9c6439'),{kind:'board'});
    for(const [Y,l,d] of [[y-H-11,w+44,34],[y+H+16,w+34,28]])pieces.drift(b,[x,Y,z+15],l,d,9);
    // Shutters, folded back against the wall.
    for(const s of [-1,1])if(abs(s*(W+42))>0) {
      const X=x+s*(W+35);
      for(const k of [-1,1])b.box(6,h+20,7,Object.assign(hex('2f6b5f'),{kind:'board'}),{pos:[X+k*18,y,z+5]});
      for(const k of [-1,0,1])b.box(36,7,7,Object.assign(hex('2f6b5f'),{kind:'board'}),{pos:[X,y+k*(H+6),z+5]});
      for(let k=0;k<14;k++)b.box(31,3,h/16,Object.assign(hex('3b8070'),{kind:'board'}),{pos:[X,y-H+(k+.5)*h/14,z+4],rot:[-.9,0,0]});
    }
  },
  // Snow lying on a ledge. Its edge hangs over a little and is never straight.
  drift(b,[x,y,z],w,d,h) {
    const snow=hex('eef6ff'),seed=floor(1e4*dice(x,y,z));
    skin(b,max(12,Math.round(w/9)),10,(u,v)=>{
      const q=2*u-1,a=v*PI,edge=(1-abs(q)**9),tall=h*(.75+.45*noise(u*w*.045,3,seed))*edge**.5,out=d/2*(1+.10*noise(u*w*.09,9,seed))*(.86+.14*edge);
      const lip=v>0&&v<1?0:-h*.34*(.6+.7*noise(u*w*.12,5,seed));
      return {p:[x+q*w/2,y+tall*sin(a)**.62+lip*edge,z+out*cos(a)],c:lit(snow,.93+.07*sin(a)),m:[u*w,v*(d+h)]};
    },{kind:KINDS.plaster,away:(p,u,v)=>[0,sin(v*PI)+.2,cos(v*PI)]});
  },
  // Panelled cottage door, front at z. Leaves room for the wreath in its upper half.
  door(b,[x,y,z],w,h,colour) {
    const oak=Object.assign(hex('8a5637'),{kind:'board'}),wood=(l=1)=>Object.assign(lit(colour,l),{kind:'board'}),low=y-h/2,iron=hex('2b2f3a'),brass=hex('e2ab3f');
    for(const s of [-1,1])b.box(16,h+14,18,oak,{pos:[x+s*(w/2+8),y+7,z+2]});
    b.box(w+48,18,22,oak,{pos:[x,y+h/2+9,z+3]});
    pieces.drift(b,[x,y+h/2+18,z+5],w+42,24,10);
    // Stiles, rails and two raised panels below the wreath.
    for(const s of [-1,1])b.box(15,h,6,wood(1.12),{pos:[x+s*(w/2-8),y,z+2]});
    for(const Y of [low+12,low+h*.36,low+h-8])b.box(w-28,16,6,wood(1.12),{pos:[x,Y,z+2]});
    for(const s of [-1,1])pillow(b,[x+s*w*.20,low+h*.185,z+1],[w*.31,h*.25,8],4,lit(colour,1.25),{kind:'board',seg:16,ring:8});
    for(const Y of [low+30,low+h-30])for(const k of [0,1])limb(b,[[x-w/2+2,Y,z+6],[x-w/2+30-7*k,Y+(k?5:0),z+6]],[2.6,1.4],iron,{seg:6,kind:KINDS.steel});
    skin(b,18,10,(u,v)=>{const a=u*TAU,q=(v-.5)*PI;return {p:[x+w/2-14+5.4*cos(q)*cos(a),y-20+5.4*sin(q),z+12+5.4*cos(q)*sin(a)],c:brass};},{kind:KINDS.steel,round:true,away:p=>sub(p,[x+w/2-14,y-20,z+12])});
    b.box(9,24,3,Object.assign(brass,{kind:'steel'}),{pos:[x+w/2-14,y-22,z+6]});
    pillow(b,[x,low+4,z+22],[w+46,13,52],4,hex('8d93a3'),{kind:'block'});
    pieces.drift(b,[x-w*.42,low+10,z+24],36,36,7);
  },
  // Wreath of fir twigs with berries, small bells and a bow at the foot.
  wreath(b,[x,y,z],r,berry,gold) {
    limb(b,Array.from({length:33},(_,k)=>{const a=k/32*TAU;return [x+r*cos(a),y+r*sin(a),z];}),r*.17,hex('1c3a2c'),{seg:8,end:false});
    const n=980;
    for(let k=0;k<n;k++) {
      const a=k/n*TAU+.04*dice(k,1),q=TAU*dice(k,2),C=cos(a),D=sin(a),long=r*(.17+.13*dice(k,3)),wide=r*.034,run=.75*(k%2?1:-1)*dice(k,4)+.35;
      const o=[C*cos(q),D*cos(q),sin(q)];if(o[2]<-.4)continue;
      const t=[-D,C,0],root=[x+r*C+o[0]*r*.12,y+r*D+o[1]*r*.12,z+o[2]*r*.12],dir=unit(add(o,scale(t,run))),side=scale(unit(V3.cross(dir,o[2]>.8?[1,0,0]:[0,0,1])),wide),n_=unit(add(o,[0,0,.5]));
      const green=lit(hex(k%3?'2f6b46':'3f8354'),.75+.6*dice(k,5)),tip=add(root,scale(dir,long));
      const [A,B]=V3.dot(V3.cross(scale(side,-1),sub(tip,root)),n_)>0?[add(root,side),sub(root,side)]:[sub(root,side),add(root,side)];
      b.vert(A,n_,lit(green,.55)).vert(B,n_,lit(green,.55)).vert(tip,n_,lit(green,1.25));
    }
    const pearl=(X,Y,Z,s,c)=>skin(b,12,8,(u,v)=>{const a=u*TAU,q=(v-.5)*PI;return {p:[X+s*cos(q)*cos(a),Y+s*sin(q),Z+s*cos(q)*sin(a)],c};},{kind:KINDS.gloss,round:true,away:p=>sub(p,[X,Y,Z])});
    for(let k=0;k<9;k++)for(let j=0;j<3;j++) {
      const a=(k+.5)/9*TAU+PI/2+(j-1)*.09,R=r*(1+.07*(j%2?1:-1));
      pearl(x+R*cos(a),y+R*sin(a),z+r*.24,r*(k%3?.055:.085),k%3?berry:gold);
    }
    // Bow.
    const Y=y-r,Z=z+r*.30;
    for(const s of [-1,1]) {
      limb(b,Array.from({length:15},(_,k)=>{const a=k/14*TAU;return [x+s*r*.27*(1-cos(a)),Y+r*.17*sin(a),Z];}),r*.062,berry,{seg:8,end:false,kind:KINDS.cloth});
      limb(b,[[x,Y,Z],[x+s*r*.16,Y-r*.28,Z],[x+s*r*.24,Y-r*.56,Z-1]],[r*.06,r*.075,r*.05],berry,{seg:8,kind:KINDS.cloth});
    }
    pearl(x,Y,Z+1,r*.12,berry);
  },
  // Snowman of three rolled balls with coal, carrot, knitted scarf, top hat and branches for arms.
  snowman(b,[x,y,z],colours) {
    const [snow,scarf,felt]=colours,coal=hex('20222b'),bark=hex('5a3b28'),carrot=hex('e8762f'),seed=1+floor(1e4*dice(x,z));
    const roll=(h,r,s)=>skin(b,30,20,(u,v)=>{
      const a=u*TAU,q=(v-.5)*PI,n=[cos(q)*cos(a),sin(q),cos(q)*sin(a)],l=1+.045*(cloud(n[0]*2.4+seed,n[1]*2.4+n[2]*1.9,seed+s)-.02);
      return {p:[x+r*l*n[0],y+h+r*.96*l*n[1],z+r*l*n[2]],c:lit(snow,.94+.07*n[1]),m:[u*max(1,Math.round(TAU*r/128))*128,v*PI*r]};
    },{kind:KINDS.plaster,round:true,away:p=>sub(p,[x,y+h,z])});
    const dot=(p,s,c,kind=KINDS.gloss)=>skin(b,10,7,(u,v)=>{const a=u*TAU,q=(v-.5)*PI,k=s*(1+.12*(dice(Math.round(u*10)%10,v*7,p[0])-.5));return {p:[p[0]+k*cos(q)*cos(a),p[1]+k*sin(q),p[2]+k*.8*cos(q)*sin(a)],c};},{kind,round:true,away:q=>sub(q,p)});
    roll(38,58,1);roll(98,43,2);roll(144,32,3);
    // A skirt of snow where he stands.
    turned(b,[x,y-8,z],[[84,0],[76,6],[64,11],[50,14],[0,14]],snow,{seg:30,kind:KINDS.plaster,flute:a=>1+.06*sin(3*a+seed)+.03*sin(7*a)});
    for(let k=0;k<3;k++)dot([x,y+82+15*k,z+[41,43,38][k]],3.6,coal);
    for(const s of [-1,1]) {
      dot([x+s*11,y+153,z+29],4,coal);
      const from=[x+s*36,y+106,z+4],to=[x+s*78,y+136,z+8];
      limb(b,[from,mixed(from,to,.5).map((v,i)=>v+(i===1?-4:0)),to],[3.6,3,2],bark,{seg:7,kind:KINDS.board});
      for(const [dx,dy] of [[15,4],[9,15],[-3,14]])limb(b,[mixed(from,to,.86),add(mixed(from,to,.86),[s*dx,dy,3])],[1.9,.9],bark,{seg:5});
    }
    for(let k=-2;k<=2;k++)dot([x+k*5.6,y+132.5+k*k*1.3,z+30-.5*k*k],2.3,coal);
    limb(b,Array.from({length:9},(_,k)=>[x+k*.35,y+144-.25*k,z+28+k*3.4]),Array.from({length:9},(_,k)=>(5.4-.6*k)*(k%2?.93:1)),carrot,{seg:12,kind:KINDS.gloss});
    // Scarf: a thick ring with ribs and one hanging end with a fringe.
    limb(b,Array.from({length:41},(_,k)=>{const a=k/40*TAU;return [x+33*cos(a),y+121+2.5*sin(a*2+seed),z+33*sin(a)];}),7.6,scarf,{seg:12,end:false,kind:KINDS.cloth,shade:v=>.88+.2*(sin(v*TAU*24)>0)});
    const band=u=>[x+20+4*sin(u*3),y+120-46*u,z+36+3.5*sin(u*2.6)+5*u];
    skin(b,8,16,(u,v)=>{const [X,Y,Z]=band(v),q=2*u-1;return {p:[X+q*9.5,Y,Z+3.4*(1-q*q)],c:floor(v*8)%3===1?hex('fff0d8'):scarf,m:[u*19,v*46]};},{kind:KINDS.cloth,away:()=>[0,0,1]});
    for(let k=-3;k<=3;k++){const [X,Y,Z]=band(1);limb(b,[[X+k*2.9,Y,Z+1],[X+k*3.2,Y-8,Z+1]],1.1,scarf,{seg:5});}
    // Hat, a little askew.
    const hat=new MeshBuilder();
    turned(hat,[0,0,0],[[29,0],[41,.6],[42.5,2.2],[41,3.8],[29,4.6],[27.4,10],[26,24],[27,38],[26,42.5],[23,44],[0,44.5]],felt,{seg:32,kind:KINDS.cloth});
    turned(hat,[0,0,0],[[28.4,5],[29,7],[28.4,14],[27.4,15.5]],scarf,{seg:32,kind:KINDS.cloth});
    b.merge(hat,{pos:[x,y+166,z-1],rot:[-.05,0,-.13]});
  },
  // Wall of glazed tiles, front at z. Every tile has its own tone and sits a hair out of line.
  tiles(b,[x,y,z],cols,rows,size,colour,band) {
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++) {
      const own=dice(i,j,x),c=j===band?blend(colour,[.10,.30,.36],.62):lit(colour,.93+.12*own),tilt=.012;
      b.box(size-5,size-5,9,Object.assign(c,{kind:'gloss'}),{pos:[x+(i-cols/2+.5)*size,y+(j+.5)*size,z-4],rot:[tilt*(dice(j,i)-.5),tilt*(dice(i,j,7)-.5),0]});
    }
  },
  // Soap dispenser, 690 high: round shoulders, threaded collar, pump with a bent spout to the side of s and a label with a paw.
  dispenser(b,[x,y,z],colour,light,s) {
    const cap=hex('f3ead6'),R=144;
    turned(b,[x,y,z],[[0,0],[128,0],[139,4],[R,14],[R,392],[142,408],[135,428],[122,448],[104,470],[86,494],[72,518],[65,540],[63,560]],colour,{seg:48,kind:KINDS.gloss,paint:(c,a,v)=>v>.55?blend(c,light,smooth(.55,.95,v)):c});
    turned(b,[x,y,z],[[70,548],[73,552],[73,596],[69,603],[24,605],[22,609],[22,652],[0,652]],cap,{seg:44,kind:KINDS.gloss,flute:(a,v)=>v>.1&&v<.45?1+.018*sin(a*44):1});
    pillow(b,[x-s*4,y+664,z],[104,32,70],14,cap,{kind:'gloss'});
    limb(b,[[x-s*30,y+666,z],[x-s*86,y+668,z],[x-s*120,y+663,z],[x-s*132,y+644,z]],[13,11,9.5,8],cap,{seg:14,end:false,kind:KINDS.gloss});
    // The label follows the round body.
    const on=(X,Y,out)=>{const a=X/R;return [x+(R+out)*sin(a),y+Y,z+(R+out)*cos(a)];};
    const patch=(X,Y,w,h,c,out,n=2,seg=36)=>skin(b,seg,5,(u,v)=>{
      const a=u*TAU,C=cos(a),D=sin(a),r=(abs(C)**n+abs(D)**n)**(-1/n)*v;
      return {p:on(X+w*r*C,Y+h*r*D,out),c};
    },{kind:KINDS.gloss,round:true,away:q=>[q[0]-x,0,q[2]-z]});
    patch(0,262,106,112,lit(colour,.62),1,5);patch(0,262,100,106,hex('fbf3df'),2,5);patch(0,262,94,100,lit(light,1.02),2.8,5);patch(0,262,91,97,hex('fbf3df'),3.6,5);
    patch(0,246,33,27,colour,4.6);for(const [X,Y,w] of [[-40,280,12],[-15,300,13.5],[15,300,13.5],[40,280,12]])patch(X,Y,w,w*1.3,colour,4.6,2,20);
    for(const [Y,w] of [[196,52],[182,34]])patch(0,Y,w,3.4,lit(colour,.8),4.6,4,16);
    // What is left inside shows as a darker line on the shoulder.
    turned(b,[x,y,z],[[R+.4,398],[R+1.8,401],[R+.4,404]],lit(light,1.1),{seg:48,kind:KINDS.gloss});
  },
  // Folded towel: three layers of terry cloth with a woven border at both ends.
  towel(b,[x,y,z],[w,h,d],colour) {
    const n=3,H=h/n;
    for(let k=0;k<n;k++) {
      const Y=y-h/2+(k+.5)*H,own=dice(x,y,k),X=x+7*(own-.5),Z=z+9*(dice(y,k,x)-.5),long=2*(H+d);
      skin(b,28,40,(u,v)=>{
        const a=u*TAU,q=2*v-1,C=cos(a),D=sin(a),e=sqrt(max(0,1-(max(0,abs(q)-.94)/.06)**2)),puff=1+.05*noise(q*5,a*2,k+x)+.03*noise(q*13,a*3,k);
        const r=(abs(C)**4+abs(D)**4)**-.25,edge=abs(q)>.66&&abs(q)<.71||abs(q)>.75&&abs(q)<.86;
        return {p:[X+q*w/2,Y+H*.52*r*D*puff*(edge?.96:1)*(.42+.58*e),Z+d/2*r*C*(edge?.985:1)*(.94+.06*e)],c:edge?hex('f8f2dc'):lit(colour,.94+.12*own+.05*D),m:[v*w,u*long]};
      },{kind:KINDS.cloth,round:true,away:(q,u,v)=>[0,sin(u*TAU)*d/H,cos(u*TAU)]});
    }
  },
  // Water from a shower head: many thin threads that break into drops on the way down.
  shower(b,[x,y,z],h,r) {
    const water=hex('a3d6e6');
    for(let k=0;k<34;k++) {
      const a=k*2.39996,q=r*sqrt((k+.5)/34),X=x+q*cos(a),Z=z+q*sin(a),far=.22+.48*dice(k,3),wide=1.5+.9*dice(k,5),out=1+.18*dice(k,9);
      const at=t=>[x+(X-x)*(1+(out-1)*t)+1.6*sin(t*19+k),y-h*t*t*.35-h*t*.65,z+(Z-z)*(1+(out-1)*t)+1.6*cos(t*17+k)];
      limb(b,Array.from({length:13},(_,i)=>at(far*i/12)),Array.from({length:13},(_,i)=>wide*(1-.45*i/12)*(1+.22*sin(i*2.2+k))),water,{seg:6,kind:KINDS.gloss});
      for(let j=0;j<8;j++) {
        const t=far+(1-far)*(j+.6)/8.2,p=at(t),s=wide*(1.35-.09*j);
        skin(b,8,6,(u,v)=>{const A=u*TAU,Q=(v-.5)*PI;return {p:[p[0]+s*cos(Q)*cos(A),p[1]+s*3.2*sin(Q),p[2]+s*cos(Q)*sin(A)],c:water};},{kind:KINDS.gloss,round:true,away:o=>sub(o,p)});
      }
    }
  },
  // A slot of a bookcase, w wide, with two or three books. Front of the spines at z.
  tomes(b,[x,y,z],w,h,d,colour) {
    const own=dice(x,y,z),n=own<.55?2:3,parts=Array.from({length:n},(_,k)=>.75+.5*dice(x,k,y)),sum=parts.reduce((a,c)=>a+c),trim=hex('e0b04a'),page=hex('eadcb8');
    let X=x-w/2;
    parts.forEach((part,k)=>{
      const W=part/sum*w,H=h*(.84+.16*dice(k,x,y)),c=lit(blend(colour,[.24,.17,.15],.12+.30*dice(k,y,x)),.86+.25*dice(y,k,x)),mid=X+W/2,style=dice(x+k,y),D=d*(.86+.12*dice(k,x));X+=W;
      b.box(W-3.4,H-4,D-6,page,{pos:[mid,y+H/2,z-D/2-3]});
      for(const s of [-1,1])b.box(1.6,H,D,Object.assign([...c],{kind:'cloth'}),{pos:[mid+s*(W/2-1.3),y+H/2,z-D/2]});
      const back=(lo,hi,out,tint,kind=KINDS.cloth)=>skin(b,8,1,(u,v)=>{
        const a=(u-.5)*PI;return {p:[mid+(W/2-.6+out)*sin(a),y+lo+(hi-lo)*v,z-1+(4.5+out)*cos(a)],c:tint,m:[u*W*1.3,lo+(hi-lo)*v]};
      },{kind,away:(q,u)=>[sin((u-.5)*PI),0,cos((u-.5)*PI)+.01]});
      back(0,H,0,c);
      for(const t of style<.4?[.09,.14,.86,.91]:style<.7?[.12,.32,.68,.88]:[.18,.82])back(H*t-1.1,H*t+1.1,.7,trim,KINDS.steel);
      if(style>.25)back(H*.52,H*.72,.5,style>.6?hex('f0e4c4'):lit(c,.5),KINDS.gloss);
    });
  },
  // Television of the fifties: round cabinet, bulging screen with a view under water, two knobs and a loudspeaker.
  television(b,[x,y,z],[w,h,d]) {
    const shell=hex('2a2f42'),brass=hex('d9a441'),bone=hex('f2e6c6'),X=x-60,Y=y,W=640,H=360,front=z+d/2;
    pillow(b,[x,y,z],[w,h,d],46,shell,{kind:'gloss',seg:48,ring:24});
    const ring=(rx,ry,n,a)=>{const C=cos(a),D=sin(a),r=(abs(C)**n+abs(D)**n)**(-1/n);return [rx*r*C,ry*r*D];};
    // Frame around the screen.
    skin(b,144,8,(u,v)=>{const a=u*TAU,q=v*PI,[p,o]=ring(W/2+6+13*cos(q),H/2+6+13*cos(q),5,a);return {p:[X+p,Y+o,front+1+14*sin(q)],c:bone};},{kind:KINDS.gloss,round:true,away:()=>[0,0,1]});
    // Sea with light from above, sand and weed on the bent glass of a tube.
    skin(b,120,64,(u,v)=>{
      const a=u*TAU,[p,o]=ring(W/2*v,H/2*v,5,a),s=p/(W/2),t=o/(H/2),deep=smooth(-1,1,t);
      let c=blend([.05,.20,.30],[.30,.68,.76],deep);
      c=lit(c,1+.30*smooth(.35,1,noise(s*3.2+t*.9,1.5,3))*smooth(-.4,1,t));
      const sand=-.70+.09*sin(s*4+1)+.03*noise(s*9,2,5);
      if(t<sand)c=lit([.72,.62,.42],.75+.25*noise(s*22,t*22,4)+.2*(t+1));
      for(let k=0;k<7;k++){const g=-.92+.30*k+.10*dice(k,1),top=sand+.35+.60*dice(k,2);if(t>=sand-.03&&t<top&&abs(s-g-.045*sin(t*9+k))<.030*(1-(t-sand)/(top-sand))+.006)c=lit([.10,.36,.26],.8+.4*dice(k,3));}
      return {p:[X+p,Y+o,front+15-9*(s*s+t*t)/2],c:lit(c,1-.38*max(abs(s),abs(t))**5)};
    },{kind:KINDS.gloss,round:true,away:()=>[0,0,1]});
    // Knobs, scale and loudspeaker.
    const K=x+w/2-73;
    for(const [q,turn] of [[-76,.5],[81,-.7]]) {
      const knob=new MeshBuilder();
      turned(knob,[0,0,0],[[50,0],[50,5],[44,8],[41,9],[40,26],[36,31],[0,33]],bone,{seg:48,kind:KINDS.gloss,flute:(a,v)=>v>.55&&v<.8?1+.03*cos(a*24):1});
      pillow(knob,[0,33,-18],[7,5,30],2,brass,{kind:'steel',seg:12,ring:6});
      b.merge(knob,{pos:[K,y+q,front-3],rot:[PI/2,0,turn]});
      for(let k=0;k<9;k++){const a=-.35+k*(PI+.7)/8;b.box(3,k%4?7:12,2,bone,{pos:[K+59*cos(a),y+q+59*sin(a),front+.5],rot:[0,0,a-PI/2]});}
    }
    for(let k=0;k<7;k++)pillow(b,[K,y-162-9*k,front+1],[96-abs(k-3)*7,4.6,8],2,brass,{kind:'steel',seg:12,ring:6});
  },
  // Pleated lamp shade with a lit inside on a slim brass stand. y is the lower edge, foot the floor.
  lamp(b,[x,y,z],r,top,h,foot) {
    const cloth=hex('e9bf72'),glow=hex('fff0bd'),brass=hex('b98a3c');
    turned(b,[x,y,z],[[r,0],[r*.985,h*.1],[mix(r,top,.5)*.985,h*.5],[mix(r,top,.9),h*.9],[top,h]],cloth,{seg:192,kind:KINDS.cloth,
      flute:a=>1+.014*sin(a*48),paint:(c,a,v)=>lit(blend(c,glow,.75*smooth(1,.1,abs(v-.42)*1.7)),.90+.14*sin(a*48))});
    turned(b,[x,y,z],[[r*.97,2],[top*.97,h-2]],glow,{seg:40,kind:KINDS.gloss,flute:()=>.985});
    for(const [Y,R] of [[0,r],[h,top]])turned(b,[x,y+Y,z],[[R*.98,-4],[R*1.012,-3.5],[R*1.018,3.5],[R*.98,4]],hex('8a4b34'),{seg:64,kind:KINDS.cloth});
    turned(b,[x,y+h*.35,z],[[0,-26],[15,-20],[21,-6],[19,8],[10,22],[9,32],[0,33]],hex('fffbe6'),{seg:20,kind:KINDS.gloss});
    turned(b,[x,foot,z],[[0,0],[74,0],[77,5],[73,11],[38,17],[19,28],[12,44],[10,60],[17,68],[17,74],[8.5,84],[7.5,(y-foot)*.6],[14,(y-foot)*.6+5],[14,(y-foot)*.6+15],[7.5,(y-foot)*.6+22],[6.5,y-foot+h*.35]],brass,{seg:28,kind:KINDS.steel});
    // Pull cord with a bead.
    limb(b,[[x+30,y+20,z+20],[x+31,y-44,z+20]],1.6,brass,{seg:5,kind:KINDS.steel});
    turned(b,[x+31,y-58,z+20],[[0,0],[5,4],[6,9],[3,15],[0,16]],hex('8a4b34'),{seg:12,kind:KINDS.gloss});
  },
  // Round window with a riveted frame, crossbars and a look at sky, clouds and hills.
  porthole(b,[x,y,z],R) {
    const enamel=hex('efe6cf'),brass=hex('c0954a');
    skin(b,72,40,(u,v)=>{
      const a=u*TAU,X=R*v*cos(a),Y=R*v*sin(a),s=X/R,q=Y/R;
      let c=blend([.80,.90,.90],[.28,.58,.76],smooth(-.55,.95,q));
      const puff=smooth(.50,.72,noise(s*2.1+3,q*4.4,2)+.30*noise(s*6,q*9,5)-.12)*smooth(-.5,-.1,q)*smooth(1,.55,q);
      c=blend(c,blend([.80,.85,.90],[1,.98,.93],smooth(.2,.8,noise(s*2.1+3,q*4.4+.5,2))),.85*puff);
      for(const [lift,swing,tint,n] of [[-.40,.13,[.50,.68,.70],1],[-.56,.10,[.36,.57,.50],2],[-.72,.08,[.27,.47,.33],3]]) {
        const top=lift+swing*sin(s*(2.2+n)+n*2.1)+.05*noise(s*5,n,3);
        if(q<top)c=lit(tint,.86+.28*noise(s*(8+4*n),q*(12+5*n),n));
      }
      return {p:[x+X,y+Y,z+3],c};
    },{kind:KINDS.gloss,round:true,away:()=>[0,0,1]});
    const ring=(r,w,d,c,kind)=>skin(b,96,10,(u,v)=>{const a=u*TAU,q=v*PI,e=r+w*cos(q);return {p:[x+e*cos(a),y+e*sin(a),z+d*sin(q)],c,m:[u*TAU*r,v*w*3]};},{kind,round:true,away:p=>[p[0]-x-r*(p[0]-x)/hypot(p[0]-x,p[1]-y),p[1]-y-r*(p[1]-y)/hypot(p[0]-x,p[1]-y),p[2]-z+.01]});
    ring(R+8,37,46,enamel,KINDS.gloss);ring(R-28,9,40,brass,KINDS.steel);
    for(let k=0;k<16;k++){const a=(k+.5)*TAU/16;skin(b,12,5,(u,v)=>{const q=u*TAU,w=v*PI/2;return {p:[x+(R+8)*cos(a)+9*cos(w)*cos(q),y+(R+8)*sin(a)+9*cos(w)*sin(q),z+43+8*sin(w)],c:brass};},{kind:KINDS.steel,round:true,away:()=>[0,0,1]});}
    pillow(b,[x,y,z+18],[15,2*R-50,20],5,enamel,{kind:'gloss'});pillow(b,[x,y,z+18],[2*R-50,15,20],5,enamel,{kind:'gloss'});
  },
  // Bathroom window: grooved glass in a white frame, the upper wing tilted, a sill with a small bottle.
  frosted(b,[x,y,z],w,h) {
    const white=hex('ece4d0'),W=w/2,H=h/2,low=y-H+h*.62;
    const glass=(x0,y0,ww,hh,lean)=>skin(b,40,14,(u,v)=>{
      const X=(u-.5)*ww,Y=v*hh,t=(y0+Y-y+H)/h,g=noise((x0+X)*.012,(y0+Y)*.016,3),leaf=smooth(.52,.70,noise((x0+X)*.02,(y0+Y)*.018,8))*smooth(.75,.15,t);
      return {p:[x0+X,y0+Y,z+4+lean*Y+1.1*cos(u*40*PI)],c:lit(blend(blend([.62,.80,.80],[.86,.95,.95],smooth(0,1,t+.3*(g-.5))),[.42,.63,.50],.6*leaf),.95+.05*cos(u*40*PI))};
    },{kind:KINDS.gloss,away:()=>[0,0,1]});
    glass(x,y-H,w,low-y+H,0);glass(x,low,w,y+H-low,.16);
    const bar=(X,Y,ww,hh,d=0)=>pillow(b,[X,Y,z+10+d],[ww,hh,20],3,white,{kind:'gloss',seg:12,ring:8});
    for(const s of [-1,1])bar(x+s*(W+6),y,22,h+34);
    bar(x,y-H-5,w+34,22);bar(x,y+H+5,w+34,22);bar(x,low,w+6,17);bar(x,(y-H+low)/2,13,low-y+H);
    // The tilted wing with its own frame.
    const wing=(y+H-low)*.16;
    bar(x,y+H-13,w-8,14,wing);for(const s of [-1,1])limb(b,[[x+s*(W-12),low+8,z+12],[x+s*(W-12),y+H-10,z+10+wing]],8,white,{seg:8,kind:KINDS.gloss});
    pillow(b,[x,y-H-23,z+26],[w+64,14,56],4,white,{kind:'gloss'});
    turned(b,[x-W*.55,y-H-16,z+30],[[0,0],[17,0],[19,4],[19,38],[15,47],[7,53],[7,64],[9,65],[9,73],[0,74]],hex('3f7f8a'),{seg:22,kind:KINDS.gloss});
    turned(b,[x-W*.24,y-H-16,z+30],[[0,0],[23,0],[25,4],[25,20],[23,24],[0,26]],hex('c9713f'),{seg:24,kind:KINDS.gloss});
  },
  // Towel over a rail at height top, both ends hanging down in soft folds.
  hanging(b,[x,top,z],w,drop,colour) {
    const back=drop*.55,round=16;
    skin(b,30,40,(u,v)=>{
      const run=v*(drop+back+round*2),X=(u-.5)*w;
      let y,Z;
      if(run<back){y=top-back+run;Z=-9;}else if(run<back+round*2){const a=PI*(run-back)/(round*2);y=top+9*sin(a);Z=-9*cos(a);}else{y=top-(run-back-round*2);Z=9;}
      const hang=smooth(0,.7,(top-y)/drop),fold=(4.6*sin(u*15+x)+2.4*sin(u*29+x*.3))*hang,end=run-back-round*2;
      const stripe=end>drop*.70&&end<drop*.75||end>drop*.79&&end<drop*.88;
      return {p:[x+X*(1-.05*hang),y+(end>drop-2?1.4*sin(u*60):0),z+Z+(Z>0?fold:-fold)],c:lit(stripe?hex('f3ead2'):colour,.92+.10*sin(u*15+x)*hang),m:[u*w,run]};
    },{kind:KINDS.cloth,away:p=>[0,.2,p[2]-z]});
  },
  // Goods on a shop shelf, standing at y with the front at z+27. kind 0 packet, 1 tin, 2 jar.
  goods(b,[x,y,z],kind,h,colour,own) {
    const cream=hex('f0e2c0'),tin=hex('b9bec0'),dark=lit(colour,.55),light=blend(colour,cream,.45);
    // Label with a fish, a paw or stripes on it, bent around the body when r is given.
    const label=(w,H,Y,front,r)=>{
      const on=(X,q,out)=>{if(!r)return [x+X,Y+q,front+out];const a=X/r;return [x+(r+out)*sin(a),Y+q,z+(r+out)*cos(a)];};
      const field=(x0,y0,ww,hh,c,out,n=r?5:1)=>skin(b,n,1,(u,v)=>({p:on(x0+(u-.5)*ww,y0+(v-.5)*hh,out),c}),{kind:KINDS.gloss,away:q=>r?[q[0]-x,0,q[2]-z]:[0,0,1]});
      const oval=(x0,y0,rx,ry,c,out)=>skin(b,9,1,(u,v)=>({p:on(x0+rx*v*cos(u*TAU),y0+ry*v*sin(u*TAU),out),c}),{kind:KINDS.gloss,round:true,away:q=>r?[q[0]-x,0,q[2]-z]:[0,0,1]});
      field(0,0,w,H,cream,.5);field(0,H*.36,w,H*.10,dark,.9);field(0,-H*.38,w,H*.07,dark,.9);
      const s=min(w*.30,H*.22);
      if(own%3===0){oval(s*.15,0,s,s*.55,colour,.9);skin(b,1,1,(u,v)=>({p:on(-s*(.7+.55*v),(u-.5)*s*1.1*(.15+v),1),c:colour}),{kind:KINDS.gloss,away:()=>[0,0,1]});oval(s*.62,s*.14,s*.10,s*.10,cream,1.3);}
      else if(own%3===1){oval(0,-s*.22,s*.52,s*.42,colour,.9);for(const [p,q] of [[-.62,.18],[-.22,.5],[.22,.5],[.62,.18]])oval(p*s,q*s,s*.17,s*.23,colour,.9);}
      else{oval(0,0,s*.72,s*.72,colour,.9);oval(0,0,s*.46,s*.46,cream,1.2);oval(0,0,s*.24,s*.24,dark,1.5);}
    };
    if(kind===1) {
      // Tin with ribs and folded rims. The label leaves the ribs free.
      const rows=[[0,0],[22,0],[23.4,1],[23.4,3.4],[22,4.4]];
      for(let k=0;k<2;k++)rows.push([22,6+4.5*k],[20.9,8.2+4.5*k]);
      rows.push([22,h*.32],[22,h*.90]);rows.push([23.4,h-3.4],[23.4,h-1],[22.4,h],[21,h],[20.6,h-2.4],[0,h-2.4]);
      turned(b,[x,y,z],rows,tin,{seg:16,kind:KINDS.steel});
      turned(b,[x,y,z],[[22.3,h*.30],[22.8,h*.31],[22.8,h*.89],[22.3,h*.90]],colour,{seg:16,kind:KINDS.gloss});
      label(34,h*.44,y+h*.60,0,23.1);
    } else if(kind===2) {
      // Jar with preserves under a checked cloth cap.
      turned(b,[x,y,z],[[0,0],[21,0],[23.5,2],[24.5,6],[24.5,h*.62],[22.5,h*.74],[18.5,h*.80],[18.5,h*.86]],blend(colour,[.75,.24,.12],.35),{seg:16,kind:KINDS.gloss,paint:(c,a,v)=>v>.70?hex('bcd3cf'):lit(c,.8+.4*dice(floor(a*4),floor(v*9),own))});
      skin(b,20,5,(u,v)=>{const a=u*TAU,f=v>.65?1+.12*sin(a*5)*(v-.5):1,q=[[0,1.01],[14,1],[19.6,.97],[20,.88],[20.4,.86],[26,.79]][Math.round(v*5)];return {p:[x+q[0]*f*cos(a),y+h*q[1],z+q[0]*f*sin(a)],c:(floor(u*20)+Math.round(v*5))%2?light:cream};},{kind:KINDS.cloth,round:true,away:(q,u,v)=>[cos(u*TAU)*v,1-.6*v,sin(u*TAU)*v]});
      turned(b,[x,y+h*.86,z],[[20.2,-1.4],[21.4,0],[20.2,1.4]],hex('a8422f'),{seg:12,kind:KINDS.cloth});
      label(30,h*.34,y+h*.36,0,25.2);
    } else {
      // Paper packet: soft edges, folded top with a clip.
      const H=h*.86;
      pillow(b,[x,y+H/2,z],[48,H,52],3.4,colour,{kind:'gloss',seg:12,ring:6});
      skin(b,12,2,(u,v)=>{const a=(u+.5/12)*TAU,C=cos(a),D=sin(a),n=(abs(C)**8+abs(D)**8)**(-1/8);return {p:[x+22.6*C*n*(1-.02*v),y+H-2+(h-H+2)*v,z+24.6*D*n*(1-v)**.8],c:lit(colour,1.08-.12*v)};},{kind:KINDS.gloss,round:true,away:p=>[p[0]-x,.4,p[2]-z]});
      pillow(b,[x,y+h-2,z],[47,6,7],1.6,light,{kind:'gloss',seg:8,ring:4});
      pillow(b,[x,y+h-3,z],[13,11,9],1.4,hex('b98a3c'),{kind:'steel',seg:8,ring:4});
      label(34,H*.62,y+H*.48,z+26.1);
    }
  },
  // Pendant lamp: stepped brass cap, copper bell and a milk glass ring. y is the middle of the glass.
  pendant(b,[x,y,z],cord) {
    const brass=hex('c0954a'),copper=hex('9a5638'),dark=hex('2a2a36');
    limb(b,[[x,y+92,z],[x,(y+cord)/2,z],[x,cord,z]],2.6,dark,{seg:6,end:false});
    turned(b,[x,y,z],[[56,-9],[86,-10],[89,-8],[89,-3],[86,0],[76,1]],dark,{seg:56,kind:KINDS.gloss});
    turned(b,[x,y,z],[[74,30],[81,28],[84,30],[84,34],[80,36],[77,38],[70,45],[57,56],[43,66],[30,74],[19,80],[16,84],[16,92],[12,95],[5,97],[0,98]],copper,{seg:56,kind:KINDS.steel,
      paint:(c,a,v)=>v<.35||v>.75?brass:c,flute:(a,v)=>v>.38&&v<.70?1+.010*cos(a*28):1});
  },
  // Outside the kitchen window: haze over the hills, a church tower and orchards. Morning, unless a mission
  // plays at sunset or at night.
  outlook(b,[x,y,z],w,h,hour) {
    const night=hour==='night',late=hour==='sunset',sun=night?[-.30,.52]:late?[.24,-.02]:[.24,.18];
    // Horizon, middle and top of the sky, shade and light of the clouds, glow and disc, and the light on the land.
    const [low,mid,high,under,over,halo,disc,land]=night?[[.34,.27,.47],[.15,.15,.36],[.05,.06,.20],[.12,.11,.26],[.30,.28,.47],[.55,.56,.78],[.97,.95,.84],[.26,.30,.52]]
      :late?[[1,.60,.30],[.93,.50,.45],[.42,.34,.58],[.60,.34,.42],[1,.70,.48],[1,.78,.42],[1,.90,.62],[.86,.62,.56]]
      :[[1,.86,.62],[.62,.82,.90],[.30,.60,.84],[.86,.80,.80],[1,.98,.93],[1,.95,.76],[1,.98,.88],null];
    const shade=c=>land?c.map((v,i)=>v*land[i]):c,warm=night?[.30,.32,.52]:late?[1,.56,.30]:[1,.86,.58];
    skin(b,88,66,(u,v)=>{
      const s=u*2-1,q=v*2-1,X=s*w/2,Y=q*h/2,d=hypot(s-sun[0],(q-sun[1])*h/w);
      let c=blend(blend(low,mid,smooth(-.25,.45,q)),high,smooth(.35,1.05,q));
      const puff=noise(s*2.6+7,q*5.2,4)+.35*noise(s*7,q*13,6)-.17,thick=smooth(.47,.68,puff)*smooth(-.05,.25,q);
      c=blend(c,blend(under,over,smooth(.45,.85,puff+.25*q)),.88*thick);
      c=blend(c,halo,.75*smooth(night?.36:.60,.0,d)**2);if(d<.085)c=blend(c,disc,smooth(.085,.07,d));
      for(const [lift,swing,tint,n] of [[-.16,.12,[.58,.70,.74],1],[-.32,.10,[.47,.63,.55],2],[-.50,.09,[.38,.56,.36],3],[-.72,.08,[.27,.45,.25],4]]) {
        const top=lift+swing*sin(s*(1.9+n*.8)+n*2.4)+.035*noise(s*(5+3*n),n,3);
        // Rows of trees on the ridge of the two hills in front.
        const trees=n>2?.055*abs(sin(s*(26-3*n)+n))**.6*smooth(.42,.6,noise(s*3,n,9)):0;
        if(q<top+trees){const near=1-.045*n+.075*n*noise(s*(9+5*n),q*(14+7*n),n),field=n>1&&q<top-.03?.05*sin(s*22+q*70*n):0;c=lit(q>top?lit(shade(tint),.72):blend(shade(tint),warm,.28*smooth(.6,0,abs(s-sun[0]))),near+field);}
      }
      return {p:[x+X,y+Y,z],c};
    },{kind:KINDS.gloss,away:()=>[0,0,1]});
    // Village with a church in the valley.
    const wall=shade(hex('efdcb8')),roof=shade(hex('a8503a')),lamp=hex('ffd27a'),X=x-w*.17,Y=y-h*.225;
    b.box(20,64,4,wall,{pos:[X,Y+32,z+3]});b.tri([X-13,Y+63,z+6],[X+13,Y+63,z+6],[X,Y+118,z+6],shade(hex('5b6f73')));b.box(44,30,4,wall,{pos:[X+30,Y+15,z+3]});
    b.quad([X+6,Y+29,z+6],[X+56,Y+29,z+6],[X+48,Y+48,z+6],[X+10,Y+48,z+6],roof);b.box(5,9,1,night?lamp:hex('54433c'),{pos:[X,Y+50,z+6]});
    if(night) {
      // Stars, and lamps in the houses.
      for(let k=0;k<46;k++){const S=.95*(2*dice(k,1,8)-1),Q=.10+.86*dice(k,2,8),r=1.6+2.2*dice(k,3,8)**2;if(hypot(S-sun[0],(Q-sun[1])*h/w)>.12)b.quad([x+S*w/2-r,y+Q*h/2,z+2],[x+S*w/2,y+Q*h/2-r,z+2],[x+S*w/2+r,y+Q*h/2,z+2],[x+S*w/2,y+Q*h/2+r,z+2],lit([1,.97,.88],.62+.38*dice(k,4,8)));}
      for(const s of [-1,1])b.box(6,8,1,lamp,{pos:[X+30+s*9,Y+16,z+6]});
    }
    for(let k=0;k<6;k++){const A=X-128+k*24+(k>3?106:0),B=Y-6-7*dice(k,4),W=15+5*dice(k,6);b.box(W*1.5,15,4,wall,{pos:[A,B+8,z+3]});b.tri([A-W,B+15,z+6],[A+W,B+15,z+6],[A,B+28,z+6],lit(roof,.85+.3*dice(k,2)));if(night&&k!==2)b.box(5,6,1,lamp,{pos:[A,B+8,z+6]});}
  },
  // Low sun: bright in the middle, redder towards the rim and the horizon, with thin bands of cloud.
  sun(b,[x,y,z],r) {
    skin(b,72,26,(u,v)=>{
      const a=u*TAU,e=v**.8,s=e*cos(a),q=e*sin(a),low=smooth(.45,-1,q);
      let c=blend(blend([1,.90,.48],[1,.62,.14],smooth(.25,1,e)),[1,.34,.08],.75*low);
      const band=smooth(.60,.74,noise(s*1.5+4,q*8,6)+.25*noise(s*5,q*17,2)-.10)*smooth(.35,-.25,q);
      c=blend(c,[.93,.55,.42],.55*band);
      return {p:[x+r*s,y+r*q,z],c};
    },{round:true,away:()=>[0,0,1]});
  },
  // Skull over a gate. r is half its width.
  skull(b,[x,y,z],r) {
    const bone=hex('e6d8b8'),dark=hex('2a2027');
    // Hollows: [x, y, width, height, depth] on the front.
    const holes=[[-.37,-.10,.25,.24,.34],[.37,-.10,.25,.24,.34],[0,-.46,.10,.15,.22],[-.80,-.10,.16,.34,.16],[.80,-.10,.16,.34,.16]];
    skin(b,72,48,(u,v)=>{
      const a=u*TAU,q=(v-.5)*PI,X=cos(q)*cos(a),Y=sin(q),Z=cos(q)*sin(a);
      // Narrower towards the jaw, with a brow and cheekbones.
      const jaw=smooth(-.15,-.9,Y),w=1-.30*jaw,brow=.07*Math.exp(-(((Y-.16)/.10)**2))*smooth(.1,.6,Z),cheek=.10*Math.exp(-(((Y+.36)/.12)**2)-(((abs(X)-.52)/.2)**2));
      let h=1+brow+cheek,c=lit(bone,.96+.10*cloud(X*3,Y*3+Z,5)-.10*jaw);
      if(Z>0)for(const [p,o,s,k,deep] of holes) {
        const d=hypot((X-p)/s,(Y-o)/k),pit=smooth(1.08,.70,d);
        h-=deep*pit;c=blend(c,deep>.2?dark:lit(bone,.70),pit*(deep>.2?1:.6));
      }
      // Cracks from the crown.
      const crack=smooth(.020,.004,abs(X-.22-.10*sin(Y*11)-.05*sin(Y*23)))*smooth(.30,.45,Y)*(Z>0?1:0);c=blend(c,lit(bone,.42),crack);
      return {p:[x+r*X*w*h,y+r*.90*Y*(1+.10*(Y>0?1:0)),z+r*.62*Z*h],c};
    },{round:true,away:(p,u,v)=>[cos(u*TAU)*cos((v-.5)*PI),sin((v-.5)*PI),sin(u*TAU)*cos((v-.5)*PI)]});
    // Two rows of worn teeth and the jaw below.
    for(let k=0;k<8;k++)for(const s of [0,1]) {
      const q=(k-3.5)/3.5,w=r*(k===0||k===7?.105:.125),long=r*(.20+.05*dice(k,s,3)),X=x+q*r*.44,Z=z+r*(.52-.20*q*q);
      if(s&&k===5)continue;
      pillow(b,[X,y-r*.86-(s?r*.235:0),Z],[w,long,r*.13],r*.035,lit(hex('ecdcae'),.84+.22*dice(k,s)),{kind:'gloss',seg:12,ring:8});
    }
    limb(b,Array.from({length:15},(_,k)=>{const q=-1+k/7;return [x+q*r*.56,y-r*(1.27-.70*abs(q)**3.2),z+r*(.40-.34*q*q)];}),Array.from({length:15},(_,k)=>r*(.12-.03*abs(-1+k/7))),lit(bone,.93),{seg:12});
  },
  // One windmill vane in the direction a: stock, hemlaths, bars and sailcloth that bellies between them.
  vane(b,a,cloth,wood,patch,reefed) {
    const at=(r,o,d)=>[sin(a)*r+cos(a)*o,cos(a)*r-sin(a)*o,d],rot=[0,0,-a],from=62,to=218,top=reefed?160:to;
    const lath=(r0,o0,r1,o1,d,w)=>limb(b,[at(r0,o0,d),at((r0+r1)/2,(o0+o1)/2,d),at(r1,o1,d)],w,wood,{seg:7,kind:KINDS.board});
    b.box(12,226,11,Object.assign([...wood],{kind:'board'}),{pos:at(112,0,0),rot});
    lath(from,48,to+4,48,2,2.6);lath(from,25,to+4,25,1,2);
    for(let k=0;k<8;k++)lath(from+2+k*22,-9,from+2+k*22,51,-1,2);
    const n=reefed?36:52;
    skin(b,18,n,(u,v)=>{
      const o=5+42*u,r=from+(top-from)*v,pocket=abs(sin((r-from-2)/22*PI)),slack=reefed&&v>.93;
      let c=lit(cloth,.93+.10*noise(o*.12,r*.05,5)-.10*(1-pocket)**3);
      if(patch&&abs(r-159)<13&&abs(o-28)<13)c=lit(patch,.95+.08*(floor(r/4)+floor(o/4))%2);
      return {p:at(r,o,6+7*sin(u*PI)*(.35+.65*pocket)+(slack?3*sin(u*21):0)),c,m:[o*3,r*3]};
    },{kind:KINDS.cloth,away:()=>[0,0,1]});
    // Lacing along the stock. A reefed sail is rolled up at its upper edge.
    for(let k=0;k<9;k++){const r=from+6+k*(top-from-12)/8;limb(b,[at(r,6,9),at(r+3,0,8),at(r+6,-6,4)],1.1,hex('d9c49a'),{seg:5});}
    if(reefed)limb(b,Array.from({length:9},(_,k)=>at(top+3+1.5*sin(k*1.9),4+k*5.5,8)),Array.from({length:9},(_,k)=>6+1.6*sin(k*2.3)),lit(cloth,.96),{seg:10,kind:KINDS.cloth});
  }
};
return pieces;
};

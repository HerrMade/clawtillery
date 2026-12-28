'use strict';
// Small things that lie on the board in Ultra: cutlery, sweets, crumbs, shells, rope, roof fittings. They stand
// where the core has scattered its own light shapes and keep their size. Nothing here can be hit.
const {V3,MeshBuilder}=CT3D;
const {land,KINDS}=require('./Facades.cjs');
const {skin,turned,limb,pillow}=land;
const {sin,cos,abs,max,min,sqrt,PI}=Math,TAU=2*PI;
const hex=t=>t.match(/../g).map(v=>parseInt(v,16)/255);
const lit=(c,l)=>c.map(v=>min(1,v*l)),mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const steel=hex('b9c4cf'),zinc=hex('93a4b4'),lead=hex('4b5870'),cream=hex('fff0d0');
// Uneven lump, flattened below: bread crumbs and bits of biscuit.
const lump=(b,[x,y,z],r,colour,seed,seg=9)=>skin(b,seg,6,(u,v)=>{
  const a=u*TAU,q=(v-.5)*PI,n=[cos(q)*cos(a),sin(q),cos(q)*sin(a)];
  const f=1+.16*sin(3*n[0]+5*n[1]+seed)*cos(4*n[2]-seed)+.09*sin(9*n[0]-7*n[2]+seed*2);
  return {p:[x+n[0]*r[0]*f,y+max(-.55,n[1])*r[1]*f,z+n[2]*r[2]*f],c:lit(colour,.72+.34*v+.9*(f-1))};
},{round:true,away:p=>V3.sub(p,[x,y,z])});
const things={
  crumbs(b) {
    lump(b,[-6,1.7,-2],[3.4,2.6,2.9],hex('d08a45'),1);lump(b,[0,2.3,0],[3.8,3.5,3.3],hex('e8b566'),2.4);lump(b,[6,1.8,2],[3.1,2.8,3.5],hex('c67a38'),4.1);
    for(const [x,z,s] of [[-2.5,4,1],[3,-3.6,1.2],[8.4,-1,.8]])lump(b,[x,.6*s,z],[s,.9*s,s],hex('e0a458'),x,6);
  },
  // A fork that stuck in the worktop, handle down.
  fork(b) {
    const kind=KINDS.steel,row=[[0,1.5,.7],[3,1.35,.62],[7,.85,.5],[10.6,.75,.52],[12.6,1.5,.56],[14,3.1,.5],[15.6,3.75,.42]];
    skin(b,12,row.length-1,(u,v)=>{
      const [y,w,d]=row[Math.round(v*(row.length-1))],a=u*TAU;
      return {p:[w*cos(a),y,d*sin(a)+.5*sin(y*.2)],c:steel};
    },{kind,round:true,away:p=>[p[0],0,p[2]-.5*sin(p[1]*.2)]});
    for(let k=0;k<4;k++){
      const x=-3.1+k*2.07,z=.5*sin(15*.2);
      limb(b,[[x,14.9,z],[x,18,z+.5],[x*.97,21,z+.1]],[.55,.5,.3],steel,{kind,seg:6});
    }
  },
  macaron(b) {
    const half=(y,s,c)=>turned(b,[0,y,0],(s>0?[[7.4,0],[7.9,.5],[7.5,1.1],[7.7,1.6],[7.1,2.9],[5.4,4],[2.9,4.6],[.01,4.8]]:
      [[.01,-3],[4.6,-3],[7,-2.4],[7.7,-1.4],[7.5,-.9],[7.9,-.4],[7.4,0]]),hex(c),{seg:26,
      // The ruffled foot next to the filling.
      flute:(a,v)=>{const foot=s>0?v<.4:v>.6;return foot?1+.035*sin(a*17)+.02*sin(a*29):1;},
      paint:(k,a,v)=>lit(k,(s>0?v<.4:v>.6)?1.12+.08*sin(a*17):.94+.06*sin(a*5+v*9))});
    half(3,-1,'e57f9c');
    turned(b,[0,2.9,0],[[6.9,0],[7.35,.6],[7.35,1.4],[6.9,2]],cream,{seg:22,flute:a=>1+.02*sin(a*7)});
    half(4.8,1,'f09ab0');
    land.berry(b,[0,9.4,0],1.5,hex('b72a4a'),hex('4c7f3a'));
  },
  shingles(b) {
    const tone=['50628a','6c7ea6','5d5a7c'];
    for(let i=0;i<3;i++)pillow(b,[(i-1)*.9,1.3+2.4*i,(1-i)*.5],[16.6-2.4*i,2.2,12-.5*i],.55,hex(tone[i]),{kind:'block',seg:12,ring:6,yaw:.13*i-.08});
  },
  // Roof aerial: foot, mast, folded dipole and directors.
  aerial(b) {
    const kind=KINDS.steel;
    turned(b,[0,0,0],[[4.2,-1],[4.2,.7],[3.1,1.6],[1.3,2.2],[1.1,4]],lead,{kind:KINDS.gloss,seg:14});
    limb(b,[[0,2,0],[0,12,0],[0,21.4,0]],[.72,.66,.6],zinc,{kind,seg:8});
    for(let i=0;i<3;i++){
      const y=20-4*i,w=9-1.5*i,s=.23,p=[w*cos(s),w*sin(s)];
      limb(b,[[-p[0],y-p[1],.7],[0,y,.7],[p[0],y+p[1],.7]],.42,steel,{kind,seg:6});
      pillow(b,[0,y,.4],[1.9,1.5,1.9],.4,lead,{seg:8,ring:4});
    }
    turned(b,[0,20.9,0],[[.6,0],[1.45,.7],[1.5,1.3],[1.1,2.1],[.01,2.6]],hex('d8374a'),{kind:KINDS.gloss,seg:12});
  },
  // Sheet metal roof vent with a rain cap on three struts.
  vent(b) {
    const kind=KINDS.steel;
    turned(b,[0,0,0],[[7.4,-1],[7.4,.5],[6.3,1.1],[6,1.4],[6,5.1],[6.35,5.3],[6.35,5.9],[6,6.1],[6,10.6],[6.5,10.9],[6.5,11.5],[5.6,11.6],[5.3,9.4],[.01,9.4]],zinc,{kind,seg:22,
      paint:(c,a,v)=>v>.9?lit(c,.28):c});
    for(let k=0;k<3;k++){const a=k*TAU/3;limb(b,[[5.8*cos(a),10.6,5.8*sin(a)],[5.8*cos(a),14,5.8*sin(a)]],.45,lead,{kind,seg:5});}
    turned(b,[0,13.4,0],[[8.3,0],[8.5,.35],[5,2.2],[1.2,3.6],[.01,3.8]],steel,{kind,seg:22});
  },
  // Lies flat on the sand, arms slightly bent, with rows of light spines.
  starfish(b) {
    const reach=a=>{const k=((a/TAU*5+.5)%1+1)%1-.5,t=abs(k)*2;return 3.6+6.6*(1-t)**1.55;};
    const bend=(r,a)=>a+.018*r*sin(a*2+1);
    skin(b,50,7,(u,v)=>{
      const a=u*TAU,R=reach(a),r=R*(1-v),A=bend(r,a),k=((a/TAU*5+.5)%1+1)%1-.5;
      const spine=(abs(k)<.03&&v>.15&&v<.95?.35:0)+.22*max(0,sin(r*3.1)*cos(k*42));
      return {p:[r*cos(A),-.5+3.3*sqrt(1-(r/(R+.01))**2)*(.42+.58*(1-r/11))+spine,r*sin(A)],c:mix(hex('e2602f'),hex('ffcf96'),min(1,spine*1.9))};
    },{round:true,away:()=>[0,1,0]});
  },
  // Three turns of laid rope, loose end on top.
  hawser(b) {
    const path=[],n=66;
    for(let i=0;i<=n;i++){const t=i/n,a=t*TAU*3,r=7+.25*sin(a*1.3);path.push([r*cos(a),1.5+7.2*t,r*sin(a)]);}
    const e=path[n];path.push([e[0]+1.4,e[1]-.4,e[2]+3],[e[0]+3.4,e[1]-2.6,e[2]+5.2]);
    limb(b,path,1.62,hex('d9a765'),{seg:7,shade:(v,a)=>.86+.2*sin(a*3+v*210)});
  },
  // Scallop: a ribbed fan, tilted so that its back shows.
  shell(b) {
    const ribs=9,wide=1.15;
    for(const s of [1,-1])skin(b,36,8,(u,v)=>{
      const q=2*u-1,a=q*wide,rib=.5+.5*cos(q*ribs*PI),r=.6+11*v*(1-.10*q*q)+.35*rib*v;
      const h=s*(2.1*sin(PI*min(1,v*.86+.06))*(1-.55*q*q)+.42*rib*sqrt(v)),x=r*sin(a),y=r*cos(a);
      const ring=.5+.5*sin(v*17+.6*rib);
      return {p:[x,.9+y*.56-h*.45*s,y*-.35+h],c:lit(mix(cream,hex('e8926f'),.18+.5*ring*v+.22*(1-rib)),.86+.2*rib)};
    },{away:()=>[0,.3*s,s]});
    for(const s of [-1,1])limb(b,[[0,1.1,0],[s*2.6,1.5,-.2]],[1.05,.5],hex('eeb596'),{seg:6});
  },
  // Sugar strands from the kitchen floor.
  sprinkles(b) {
    ['e2405f','fff0d0','2f9d95','f2b632','8a4a33'].forEach((c,i)=>{
      const x=4*cos(i*2.4),z=3*sin(i*2.4),a=i*1.35,d=[1.25*cos(a),.06*(i%3-1),-1.25*sin(a)],m=[x,.62,z];
      limb(b,[V3.sub(m,V3.scale(d,1.45)),V3.sub(m,V3.scale(d,1.1)),V3.add(m,d)],[.05,.64,.66],hex(c),{seg:6,kind:KINDS.gloss});
    });
  },
  biscuit(b) {
    for(const [x,z,r,c] of [[-2,1,1.7,'dd9550'],[1,0,2.4,'b0662f'],[4,-1,1.1,'e6a660']])lump(b,[x,r*.45,z],[r,r*.86,r*.82],hex(c),x+r,8);
  }
};
const made=new Map();
// Shared mesh of one thing.
const trinket=name=>{
  if(!made.has(name)){const b=new MeshBuilder();things[name](b);made.set(name,b.build());}
  return made.get(name);
};
module.exports={trinket,trinkets:Object.keys(things)};

'use strict';
// Things that stand on the board in Ultra: shelves, tins, chests, balls, Christmas trees, ducks and panes. They
// take the place, the size and the collider of the light shapes of the core, so nothing changes in play.
const {V3,MeshBuilder,Node}=CT3D;
const {land,craft}=require('./Facades.cjs');
const {skin,turned,limb,pillow}=land;
const {sin,cos,abs,max,min,sqrt,floor,PI}=Math,TAU=2*PI;
const hex=t=>t.match(/../g).map(v=>parseInt(v,16)/255);
const lit=(c,l)=>c.map(v=>max(0,min(1,v*l))),mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const dice=(a,b=0,c=0)=>{const n=sin(a*12.9898+b*78.233+c*37.719)*43758.5453;return n-floor(n);};
const smooth=(a,b,x)=>{const t=max(0,min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
const none={kind:'',seg:12,ring:6};
const cream=hex('fff0d0'),gold=hex('f2b632'),ink=hex('1b2233'),steel=hex('8f98a0'),oak=hex('a8663c'),pine=hex('c98a52');
const slab=(b,at,size,colour,rot)=>craft.box.call(b,...size,colour,{pos:at,rot});
const ball=(b,[x,y,z],[w,h,d],colour,seg=24,ring=14,shade=()=>1)=>skin(b,seg,ring,(u,v)=>{
  const a=u*TAU,q=(v-.5)*PI,n=[cos(q)*cos(a),sin(q),cos(q)*sin(a)];
  return {p:[x+w*n[0],y+h*n[1],z+d*n[2]],c:lit(colour,shade(n))};
},{round:true,away:p=>[(p[0]-x)/w/w,(p[1]-y)/h/h,(p[2]-z)/d/d]});
// Flat shape on the outside of an upright cylinder. edge(a) is its radius around [along, height] in the direction a.
const sticker=(b,R,[along,height],edge,colour,seg=24)=>{
  const at=(a,k)=>{const r=edge(a)*k,t=(along+r*cos(a))/R;return [[R*sin(t),height+r*sin(a),R*cos(t)],[sin(t),0,cos(t)],colour];};
  // Rings keep a wide shape on the curve instead of cutting through it.
  for(let i=0;i<seg;i++)for(let j=0;j<3;j++) {
    const a=i/seg*TAU,e=(i+1)/seg*TAU,A=at(a,j/3),B=at(a,(j+1)/3),C=at(e,(j+1)/3),D=at(e,j/3);
    b.vert(...A).vert(...B).vert(...C);
    if(j)b.vert(...A).vert(...C).vert(...D);
  }
};
const oval=(w,h)=>a=>w*h/Math.hypot(h*cos(a),w*sin(a));

// One book that stands upright with its back towards the board. lean tips it sideways.
function book(b,x,y,[w,h,d],colour,own,lean=0) {
  const C=cos(lean),S=sin(lean),at=([X,Y,Z])=>[x+X*C+Y*S,y-X*S+Y*C,Z];
  const part=(p,size,c)=>slab(b,at(p),size,c,[0,0,-lean]);
  for(const s of [-1,1])part([s*(w/2-.45),h/2,0],[.9,h,d],colour);
  part([0,h/2,-.7],[w-1.6,h-1.6,d-1.6],hex('efe2c4'));
  const back=(lo,hi,out,c)=>skin(b,6,1,(u,v)=>{
    const a=(u-.5)*PI;
    return {p:at([(w/2+out)*sin(a),lo+(hi-lo)*v,d/2-.3+(1.7+out)*cos(a)]),c};
  },{away:(p,u)=>[sin((u-.5)*PI),0,cos((u-.5)*PI)+.01]});
  back(0,h,0,lit(colour,.94));
  const trim=own<.55?gold:mix(colour,cream,.65);
  for(const t of own<.35?[.10,.16,.84,.90]:own<.7?[.12,.86]:[.2,.5,.8])back(h*t-.35,h*t+.35,.14,trim);
  if(own>.3)back(h*.58,h*.76,.12,own>.65?cream:lit(colour,.55));
}
const COVERS=['7d2f3d','2c5f66','b98f3a','3d4c84','86466a','4b7348','d7c49c','2a3350','a4492f','5f7f93'].map(hex);
// Two lying books with the narrow side towards the board.
function pile(b,x,y,seed) {
  for(let k=0;k<3;k++) {
    const w=17-1.6*k,c=COVERS[floor(10*dice(seed,k,3))],t=3.1+.8*dice(seed,k,5),Y=y+k*3.9,a=.22*(dice(seed,k,7)-.5);
    for(const s of [0,1])slab(b,[x,Y+.4+s*(t-.8),0],[w,.8,21],c,[0,a,0]);
    slab(b,[x,Y+t/2,-.5],[w-1.4,t-1.4,19.6],hex('ecdfc0'),[0,a,0]);
  }
}
const things={
  // Bookcase with books on three floors. Open at the front, braced at the back.
  shelf(kit,odd) {
    const b=kit.body,books=kit.extra('books'),H=124,seed=odd?31:7;
    for(const s of [-1,1]) {
      pillow(b,[s*37.7,61,0],[5.6,120,34.6],1.1,oak,none);
      // Recessed field on the outside.
      for(const [y,h] of [[32,50],[90,50]])for(const [Y,Z,hh,dd] of [[y-h/2,0,2.4,27],[y+h/2,0,2.4,27],[y,-12.4,h,2.4],[y,12.4,h,2.4]])
        slab(b,[s*40.4,Y,Z],[1.2,hh,dd],lit(oak,1.16));
    }
    for(let k=0;k<6;k++)slab(b,[-29+11.6*k,62,-15.6],[11.2,114,1.8],lit(hex('8a5034'),.86+.22*dice(k,seed)));
    for(let j=0;j<3;j++)for(const s of [-1,1])slab(b,[0,20+j*39,-17.4],[.5+68/cos(.42),4.4,1.6],lit(oak,.92),[0,0,s*.42]);
    slab(b,[0,3,0],[70,6,32],lit(oak,.8));
    for(const y of [7,42,81])pillow(b,[0,y,1],[70.5,4.2,33],1,pine,none);
    pillow(b,[0,117.4,0],[79,4,35],1.6,lit(oak,1.1),none);
    pillow(b,[0,121.6,0],[82,4.8,35.6],1.8,pine,none);
    for(let j=0;j<3;j++) {
      const y=[9.1,44.1,83.1][j],tall=[30.6,34.6,31.6][j],gap=(j+(odd?1:0))%3;
      let x=-34.2;
      const end=gap===0?12:gap===1?14:33;
      for(let k=0;x<end;k++) {
        const w=5+4.2*dice(seed,j,k),h=tall*(.74+.24*dice(seed,j,k+20)),d=21+5*dice(seed,j,k+40);
        if(x+w>end+3)break;
        book(books,x+w/2,y,[w,h,d],COVERS[floor(10*dice(seed,j,k+60))],dice(seed,j,k+80));
        x+=w+.25;
      }
      if(gap===2)continue;
      // The last book of a row that is not full leans against the others.
      book(books,x+2.8,y,[5.4,tall*.80,22],COVERS[(j*3+(odd?4:1))%10],.2+.3*j,-.17);
      if(gap===0)pile(books,25,y,seed+j);
      else if(odd) {
        // Globe on a turned foot.
        turned(b,[25,y,0],[[6.4,0],[6.6,1],[3.4,2],[1.3,4],[1.2,7]],oak,{seg:16});
        ball(books,[25,y+15,0],[8.6,8.6,8.6],hex('5b93a8'),28,16);
        for(const [a,q,s] of [[1.4,.3,4.4],[.6,-.3,3.6],[2.4,-.1,3.2],[4,.4,4.5],[5.2,-.2,4]]) {
          const n=[cos(q)*cos(a),sin(q),cos(q)*sin(a)];
          ball(books,[25+n[0]*5.3,y+15+n[1]*5.3,n[2]*5.3],[s,s,s],hex('b9a563'),14,9);
        }
        limb(b,Array.from({length:13},(_,k)=>{const a=-1.35+k/12*2.7;return [25+9.7*cos(a),y+15+9.7*sin(a),0];}),.6,gold,{seg:6});
      } else {
        turned(books,[25,y,0],[[3.6,0],[4.4,.5],[7.6,6],[8,10],[5.4,15],[3,18],[2.9,20.5],[4.6,23],[4.2,23.3],[2.4,20.5],[0,20]],hex('3f8f93'),{seg:26,
          paint:(c,a,v)=>v>.28&&v<.42?mix(c,cream,.75):c});
      }
    }
    return [41,H];
  },
  // Tin of fish: ribbed sheet metal, rolled rims, a paper label and a ring to pull.
  food(kit,odd) {
    const b=kit.body,tin=kit.extra('tin'),R=20.1,H=36,main=odd?hex('2f9d95'):hex('c93d57'),dark=lit(main,.62);
    turned(tin,[0,0,0],[[0,.3],[19.2,.3],[20.4,0],[21.3,.7],[21.3,1.7],[20.3,2.5],[19.7,3.3],[20.2,4.1],[19.7,4.9],[19.7,H-5.4],[20.2,H-4.6],[19.7,H-3.8],[20.3,H-3],
      [21.3,H-2.2],[21.3,H-1.2],[20.5,H-.4],[19.6,H-.6],[19.3,H-2.2],[17.2,H-2.5],[16.7,H-1.9],[15.4,H-1.8],[14.9,H-2.3],[0,H-2.3]],steel,{seg:48});
    const band=(lo,hi,r,c)=>skin(b,48,1,(u,v)=>{const a=u*TAU;return {p:[r*cos(a),lo+(hi-lo)*v,r*sin(a)],c};},{round:true,away:p=>[p[0],0,p[2]]});
    band(5,H-5.6,R,main);
    for(const [lo,hi,c] of [[5,7.4,cream],[8.2,9,gold],[H-9.2,H-8.4,gold],[H-7.8,H-5.6,cream]])band(lo,hi,R+.09,c);
    for(const s of [0,PI*R]) {
      sticker(b,R+.12,[s,17.6],oval(12.4,7.6),dark,40);
      sticker(b,R+.2,[s,17.6],oval(11.7,6.9),cream,40);
      // Fish with a forked tail.
      sticker(b,R+.32,[s+1.3,17.6],oval(6.4,3.5),main,30);
      sticker(b,R+.3,[s-6.2,17.6],a=>{const k=abs(((a/TAU*4+4.5)%1)-.5)*2;return .9+3*k**2.2;},main,32);
      sticker(b,R+.42,[s+4.6,18.5],oval(.85,.85),cream,12);sticker(b,R+.5,[s+4.7,18.5],oval(.45,.45),ink,10);
      for(const k of [-1,1])for(let j=0;j<3;j++)sticker(b,R+.3,[s+PI*R/2+k*(3.4*j-3.4),17.6+k*3],oval(1.1,1.1),j===1?gold:cream,12);
    }
    // Ring to pull, held by a rivet.
    limb(tin,Array.from({length:21},(_,k)=>{const a=k/20*TAU;return [7+5.4*cos(a),H-1.3+.5*cos(a),4.2*sin(a)];}),.75,lit(steel,.86),{seg:7,end:false});
    pillow(tin,[.2,H-1.5,0],[5.6,1.1,3.4],.5,lit(steel,.9),none);
    ball(tin,[-1,H-1.1,0],[1.5,.9,1.5],steel,14,8);
    return [22,H];
  },
  // Treasure chest of the pirates.
  chest(kit) {
    const b=kit.body,iron=kit.extra('fittings'),wood=hex('8f5432'),brass=hex('eab03c'),W=23.2,D=15.4;
    for(let k=0;k<4;k++)for(const [x,z,w,d] of [[0,D-1,2*W,2.6],[0,1-D,2*W,2.6],[W-1.2,0,2.4,2*D-4],[1.2-W,0,2.4,2*D-4]])
      slab(b,[x,2.8+k*5.1,z],[w,4.9,d],lit(wood,.86+.28*dice(k,x,z)));
    slab(b,[0,1,0],[2*W+1,2,2*D+1],lit(wood,.7));
    const arch=(x0,x1,r,c,to,n=14)=>{
      const at=(x,a,k)=>[x,20.8+(8.6+k)*sin(a),(D+k)*cos(a)];
      skin(to,1,n,(u,v)=>({p:at(x0+(x1-x0)*u,v*PI,r),c}),{away:p=>[0,p[1]-19,p[2]]});
      for(const [x,s] of [[x0,-1],[x1,1]])skin(to,2,n,(u,v)=>({p:u<.6&&u>0?at(x,v*PI,r-2):u?at(x,v*PI,r):[x,20.8,0],c:lit(c,.8)}),{away:()=>[s,0,0]});
    };
    // The lid is made of narrow staves.
    for(let k=0;k<9;k++)skin(b,1,3,(u,v)=>{
      const a=(k+.06+.88*v)/9*PI,o=v>0&&v<1?.25:0;
      return {p:[(u-.5)*2*W,20.8+(8.3+o)*sin(a),(D+o)*cos(a)],c:lit(wood,.95+.3*dice(k,9)-(o?0:.25))};
    },{away:p=>[0,p[1]-19,p[2]]});
    arch(-W,W,-.35,lit(wood,.62),b);
    slab(b,[0,21,0],[2*W+.6,1.5,2*D+.6],lit(wood,.6));
    for(const x of [-W+3.4,0,W-3.4]) {
      arch(x-1.9,x+1.9,.7,brass,iron);
      for(const s of [-1,1]) {
        slab(iron,[x,10.6,s*(D+.6)],[3.8,20,1],brass);
        for(let k=0;k<4;k++)ball(iron,[x,3+k*5.1,s*(D+1.2)],[.9,.9,.7],lit(brass,1.15),10,6);
      }
    }
    for(const s of [-1,1]) {
      for(const y of [1.6,19.4])slab(iron,[s*(W+.2),y,0],[1,2.4,2*D],brass);
      limb(iron,Array.from({length:9},(_,k)=>{const a=k/8*PI;return [s*(W+1+2.2*sin(a)),13-3.8*sin(a),-4.6*cos(a)];}),.75,lit(brass,.8),{seg:7,end:false});
    }
    pillow(iron,[0,18.6,D+1.6],[8.2,9.2,2.4],1.2,lit(brass,1.08),none);
    ball(iron,[0,19.6,D+2.9],[1.3,1.3,.5],ink,12,7);
    slab(iron,[0,17.6,D+3],[1,2.8,.5],ink);
    return [24,31];
  },
  // Ball of wool, wound in many directions, with a loose end.
  yarn(kit,odd) {
    const b=kit.body,c=odd?hex('2f9d95'):hex('c93d57'),R=22.4;
    ball(b,[0,23,0],[R-5,R-5,R-5],lit(c,.4),20,12);
    // Every turn lies on top of the ones before it.
    for(let k=0;k<12;k++) {
      const a=k*2.39996,q=Math.acos(1-2*(k*5%12+.5)/12),n=[sin(q)*cos(a),cos(q),sin(q)*sin(a)],m=V3.norm(V3.cross(n,abs(n[1])>.9?[1,0,0]:[0,1,0])),s=V3.cross(n,m),out=R-4.3+.34*k;
      for(let j=-3;j<=3;j++) {
        const lift=j*2.15,r=sqrt(out*out-lift*lift),tone=lit(c,.84+.26*dice(k,j));
        limb(b,Array.from({length:35},(_,i)=>{const t=i/34*TAU;return [0,1,2].map(e=>(e===1?23:0)+n[e]*lift+(m[e]*cos(t)+s[e]*sin(t))*r);}),1.2,tone,{seg:5,end:false});
      }
    }
    limb(b,[[14,6,14],[18,2,15],[20.5,1.1,11],[21.5,1.1,5],[19.5,1.1,-1],[21,1.1,-6]],1.12,c,{seg:6});
    return [23,46];
  },
  // Inflated ball with six panels.
  beach(kit) {
    const b=kit.body,R=22.8,tones=['2f9d95','fff0d0','e9a63a','fff0d0','c93d57','fff0d0'].map(hex);
    for(let k=0;k<6;k++)skin(b,8,22,(u,v)=>{
      const a=(k+u)/6*TAU,q=(v-.5)*PI,seam=1-.012*(1-smooth(0,.09,min(u,1-u)))*cos(q);
      return {p:[R*seam*cos(q)*cos(a),23+R*seam*sin(q),R*seam*cos(q)*sin(a)],c:lit(tones[k],u===0||u===1?.86:1)};
    },{away:p=>[p[0],p[1]-23,p[2]]});
    for(const s of [-1,1])turned(b,[0,s>0?44.9:.2,0],s>0?[[4.8,-.1],[4.7,.7],[0,1]]:[[0,-.1],[4.7,.1],[4.8,.9]],cream,{seg:20});
    turned(b,[0,45.4,0],[[1.4,0],[1.5,1],[1.1,1.4],[0,1.4]],hex('dfe7ea'),{seg:12});
    return [23,46];
  },
  // Rubber ball with raised hoops.
  ball(kit,odd) {
    const b=kit.body,c=odd?hex('2f9d95'):hex('c93d57'),R=22.4,trim=odd?cream:gold;
    ball(b,[0,23,0],[R,R,R],c,40,24);
    for(let j=-2;j<=2;j++){const y=j*7.8,r=sqrt(R*R-y*y);limb(b,Array.from({length:41},(_,k)=>[r*cos(k*TAU/40),23+y,r*sin(k*TAU/40)]),j?.75:1.15,trim,{seg:7,end:false});}
    return [23,46];
  },
  // Christmas ball that fell from the tree.
  bauble(kit,odd) {
    const b=kit.body,c=odd?hex('2f9d95'):hex('c93d57'),R=20.6,trim=odd?cream:gold;
    ball(b,[0,R,0],[R,R,R],c,48,28);
    for(const y of [-7.4,7.4]){const r=sqrt(R*R-y*y)+.1;limb(b,Array.from({length:49},(_,k)=>[r*cos(k*TAU/48),R+y,r*sin(k*TAU/48)]),.8,trim,{seg:6,end:false});}
    // Zigzag with dots between the hoops.
    const on=(a,y,k=.25)=>{const r=sqrt(R*R-y*y)+k;return [r*cos(a),R+y,r*sin(a)];};
    limb(b,Array.from({length:97},(_,k)=>on(k*TAU/96,4.6*(abs((k/8)%2-1)*2-1))),.55,trim,{seg:5,end:false});
    for(let k=0;k<12;k++)ball(b,on((k+.5)*TAU/12,k%2?2.4:-2.4,-.1),[.95,.95,.95],trim,10,6);
    turned(b,[0,2*R-.7,0],[[5.2,0],[5.4,.6],[4.8,1.2],[4.6,4],[4.1,4.7],[0,4.9]],gold,{seg:28,flute:a=>1+.05*cos(a*14)});
    limb(b,Array.from({length:15},(_,k)=>{const a=-.35*PI+k/14*1.7*PI;return [2.2*cos(a),2*R+4.6+1.4*sin(a)*.6,0];}),.5,lit(gold,.85),{seg:6,end:false});
    return [23,46];
  },
  // Christmas tree: drooping boughs with single needles, snow on top, garland, baubles and a star.
  tree(kit) {
    const b=kit.body,hang=kit.extra('bauble'),H=134,wide=y=>H*(.335-.29*y/H);
    limb(b,[[0,-1,0],[0,H*.5,0],[0,H*.95,0]],[4.6,3,1.1],hex('4a3122'),{seg:9});
    // A dark heart, so nobody looks through the tree.
    const heart=new MeshBuilder();land.conifer(heart,[0,0,0],1,.2,false,true);
    heart.paint(0,(p,n,c)=>lit(c,.62));b.merge(heart,{pos:[0,H*.13,0],scale:[H*.60,H*.82,H*.60]});
    const needle=(p,d,n,c)=>{
      const q=V3.norm(V3.cross(d,n)),w=.42,tip=V3.add(p,d),low=lit(c,.7);
      b.vert(V3.add(p,V3.scale(q,w)),n,low).vert(V3.sub(p,V3.scale(q,w)),n,low).vert(tip,n,c);
    };
    const rows=13;
    for(let j=0;j<rows;j++) {
      const t=j/(rows-1),base=H*(.155+.79*t),reach=wide(base)*(.96+.05*(j%2)),n=Math.round(13-6*t),turn=j*.77;
      for(let k=0;k<n;k++) {
        const own=dice(j,k),a=turn+(k+.35*(own-.5))/n*TAU,far=reach*(.88+.16*dice(k,j,3)),drop=far*(.34-.1*t),C=cos(a),Z=sin(a);
        const at=(s,side=0)=>[C*far*s-Z*side,base+far*.10*sin(s*PI)-drop*s**1.6+far*.07*s**6,Z*far*s+C*side];
        const green=lit([.12,.27,.165],.78+.42*dice(k,j,5)),snowy=.35+.65*dice(k,j,8);
        const brush=(from,to,count,long)=>{
          const d=V3.sub(to,from),l=V3.len(d)||1,e=V3.scale(d,1/l),s=V3.norm(V3.cross(e,[0,1,0])),up=V3.cross(s,e);
          for(let i=0;i<count;i++) {
            const f=(i+.5)/count,r=i*2.39996,side=cos(r),high=sin(r),p=V3.add(from,V3.scale(d,f));
            const o=V3.add(V3.scale(s,side),V3.scale(up,high*.75+.12)),v=V3.scale(V3.norm(V3.add(V3.scale(e,.85),o)),long*(1-.35*f)*(.85+.3*dice(i,k,j)));
            const white=high>.05?snowy*(.45+.55*high)*(.6+.4*dice(i,j,k)):0;
            needle(p,v,V3.norm(V3.add(V3.add(o,[0,.8,0]),[C*.4,0,Z*.4])),mix(lit(green,.75+.5*f),[.88,.93,.98],white));
          }
        };
        limb(b,[at(.05),at(.4),at(.75),at(.99)],[.95,.75,.5,.2],hex('54382a'),{seg:4,end:false});
        for(let i=0;i<4;i++)brush(at(.2+.2*i),at(i===3?1.02:.42+.2*i),13,far*.055+3.4);
        // Side twigs reach forward and get shorter towards the tip.
        for(let i=0;i<4;i++)for(const s of [-1,1]) {
          const f=.30+.17*i,w=far*(.25-.045*i)*(1+.2*(dice(i,k,j)-.5));
          brush(at(f),at(min(1,f+.20),s*w),12,far*.045+3);
        }
      }
    }
    // The core hangs its 19 baubles at the same places.
    const tones=[gold,hex('c93d57'),hex('2f9d95')];
    for(let i=0;i<19;i++) {
      const a=i*2.39,y=.2+i*.036,r=.349-y*.283,p=[r*cos(a)*H,y*H,r*sin(a)*H],R=4.5;
      ball(hang,p,[R,R,R],tones[i%3],20,13);
      turned(hang,[p[0],p[1]+R-.35,p[2]],[[1.3,0],[1.35,.9],[1,1.3],[0,1.4]],gold,{seg:10});
    }
    // String of beads in four turns.
    for(let k=0;k<116;k++) {
      const s=k/115,a=s*TAU*4+.6,y=H*(.20+.68*s),r=wide(y)*.90+.5,sag=1.6*cos(a*5);
      ball(hang,[r*cos(a),y-3+sag,r*sin(a)],[1.15,1.15,1.15],k%4?hex('f6d98c'):hex('d8586e'),7,5);
    }
    // Star with five raised points.
    for(const s of [-1,1])skin(hang,20,3,(u,v)=>{
      const a=u*TAU+PI/2,k=abs(((u*5+.5)%1)*2-1),r=11.5*(1-v)*(1-.58*k);
      return {p:[r*cos(a),H*1.0+r*sin(a),s*(.35+3*v)],c:lit(hex('ffdf6e'),k<.05?1:.9)};
    },{round:true,away:()=>[0,0,s]});
    return [H,H];
  },
  // Rubber duck. It looks towards +x.
  duck(kit) {
    const b=kit.body,yellow=hex('ffc72e'),shade=hex('f0a21c'),beak=hex('ff7a26');
    skin(b,36,24,(u,v)=>{
      const a=u*TAU,q=(v-.5)*PI,n=[cos(q)*cos(a),sin(q),cos(q)*sin(a)],tail=smooth(.25,1,-n[0]),breast=smooth(.3,1,n[0]);
      const p=[n[0]*28.5+(tail?-1.4*tail:0),18.6+n[1]*18.6*(1-.42*tail)+13.5*tail**1.6+2*breast,n[2]*24.2*(1-.45*tail*tail)];
      p[1]=max(.4,p[1]);
      return {p,c:mix(yellow,shade,.55*smooth(-.1,-1,n[1])+.25*tail)};
    },{round:true,away:p=>[p[0]*.6,(p[1]-19)*1.3,p[2]]});
    ball(b,[9.6,43.6,0],[16.2,15.9,16.2],hex('ffd03c'),36,22,n=>1-.10*smooth(-.2,-1,n[1]));
    // Curl on the head.
    limb(b,[[6,58,0],[4,60.2,0],[1,60.4,0]],[2.6,1.8,.7],yellow,{seg:10});
    // Upper and lower half of the beak. Both turn up a little towards the tip.
    for(const [y,h,far,wide,c] of [[37.6,2.5,9.6,8.4,lit(beak,.78)],[40.6,3.3,12.4,10,beak]])skin(b,26,14,(u,v)=>{
      const a=u*TAU,q=(v-.5)*PI,X=far*cos(q)*cos(a);
      return {p:[21+X,y+h*sin(q)+.030*max(0,X)**2,wide*cos(q)*sin(a)*(1-.018*max(0,X))],c};
    },{round:true,away:p=>[(p[0]-21)/far,(p[1]-y-.030*max(0,p[0]-21)**2)/h*3,p[2]/wide]});
    for(const s of [-1,1]) {
      ball(b,[20.6,47.6,s*9.6],[3.3,4,3.1],ink,18,12);
      ball(b,[23,49.4,s*10.4],[1.15,1.25,1.05],cream,10,7);
      // Wing with three feathers at its end.
      skin(b,26,10,(u,v)=>{
        const a=u*TAU,f=1+.10*max(0,-cos(a))*sin(a*7+1),k=sin(v*PI/2),e=sqrt(max(0,1-v*v));
        const X=-3+17*cos(a)*e*f,Y=20.5+9.6*sin(a)*e*f+(cos(a)<0?5*cos(a)*cos(a)*e:0);
        const flank=24.2*sqrt(max(.05,1-(X/29)**2-((Y-18.6)/19.5)**2));
        return {p:[X,Y,s*(flank+.2+3.2*k)],c:lit(shade,1.04+.10*k+(e>.75&&cos(a)<-.4?.10*sin(a*7+1):0))};
      },{round:true,away:()=>[0,.15,s]});
    }
    return [34,60];
  },
  // Pane in a metal frame. The frame keeps its own surface.
  glass(kit) {
    const b=kit.body,frame=kit.extra('pane frame'),W=36,H=108,c=hex('39505f'),brass=hex('e8b24a');
    slab(b,[0,H/2,0],[2*W-3.4,H-4,3.4],hex('9adfee'));
    for(const s of [-1,1])for(const [x,w,l] of [[-9,4.4,76],[-1.5,1.6,76],[15,3.4,38]])
      slab(b,[x,H/2+(x>9?6:0),s*2],[w,l,.4],hex('e6fbff'),[0,0,-.5]);
    for(const s of [-1,1]) {
      pillow(frame,[s*(W-2),H/2,0],[4.2,H,9.6],1.5,c,none);
      pillow(frame,[0,s>0?H-2.2:2.6,0],[2*W+1,s>0?4.2:5.2,10.4],1.5,c,none);
      for(const y of [2.6,H-2.2])for(const z of [-1,1]) {
        slab(frame,[s*(W-5),y,z*5.2],[11,3.4,.9],brass);
        slab(frame,[s*(W-2),y+(y<9?6:-6),z*4.9],[3.2,10,.9],brass);
        for(const [X,Y] of [[W-8.5,0],[W-2,y<9?9:-9]])ball(frame,[s*X,y+Y,z*5.6],[.95,.95,.7],lit(brass,1.15),9,6);
      }
    }
    return [37,H];
  }
};
// Fittings of the board that the core seats on the ground. One mesh each, in world units around their place.
const deck={
  // Handle of a bath tap on its porcelain base.
  tap(b,side) {
    const glaze=hex('8fcbe4'),mark=side>0?hex('d8415c'):hex('2b8fdc');
    turned(b,[0,0,0],[[40.5,-1],[41,2.5],[39.6,5],[39,10],[36,13.4],[22,14.6],[15,17],[13,20]],glaze,{seg:44});
    for(let k=0;k<4;k++) {
      const a=k*PI/2,C=cos(a),Z=sin(a),at=x=>[C*x,21,Z*x];
      limb(b,[at(6),at(14),at(24),at(32),at(37)],[8.2,6.6,6,7,7.2],cream,{seg:18,end:false});
      ball(b,at(37),[7.2,7.2,7.2],cream,22,14);
    }
    turned(b,[0,14,0],[[14.5,0],[15.2,5],[14.6,11],[12.8,14.6],[12.2,15],[11.7,14.4]],cream,{seg:32});
    turned(b,[0,28.2,0],[[12,0],[11.6,1.6],[8,2.6],[0,2.9]],mark,{seg:32});
  },
  // Till with a tilted display, three rows of keys, a drawer and a receipt.
  register(b) {
    const shell=hex('39435a'),dark=hex('222a3c');
    pillow(b,[0,5.6,0],[63,11.2,53],2.2,shell,none);
    slab(b,[0,5.2,26.2],[56,6.4,1],lit(shell,1.25));slab(b,[0,5.2,26.9],[13,1.6,1],gold);
    const top=new MeshBuilder();
    pillow(top,[0,25,-12],[47,25,11],2.4,shell,none);
    slab(top,[0,25.4,-6.4],[40,17,.8],dark);
    slab(top,[0,25.4,-5.9],[37,14,.4],hex('123a3a'));
    // Digits of a seven-segment display.
    [[1,1,1,1,1,1,0],[1,0,1,1,0,1,1],[1,1,1,0,0,0,0],[1,1,1,1,0,1,1]].forEach((on,i)=>{
      const x=-12+8*i;
      [[0,4,4,1],[2.2,2,1,3.2],[2.2,-2,1,3.2],[0,-4,4,1],[-2.2,-2,1,3.2],[-2.2,2,1,3.2],[0,0,4,1]].forEach(([X,Y,w,h],k)=>on[k]&&slab(top,[x+X,25.4+Y,-5.5],[w,h,.4],hex('6dffbd')));
    });
    slab(top,[7.9,21.6,-5.5],[1,1,.4],hex('6dffbd'));
    b.merge(top,{rot:[.17,0,0]});
    slab(b,[0,11.4,11.4],[56,1,23],dark);
    for(let j=0;j<3;j++)for(let i=-3;i<=3;i++)pillow(b,[i*7.2,12.9,4+j*7],[5.6,3,5.4],.9,i===3?(j===2?hex('46b28a'):hex('d8415c')):lit(cream,.96),{kind:'',seg:8,ring:4});
    // The receipt curls out of the printer.
    pillow(b,[26,14,-14],[9,7,12],1.4,dark,none);
    skin(b,2,12,(u,v)=>({p:[22.6+6.8*u,17+9*sin(v*2.1),-13+13*v*v],c:lit(cream,v*9%1<.25&&v<.9?.74:1)}),{away:()=>[0,.5,1]});
  },
  // Satin bow on a present: two loops, a knot and two tails with a notch.
  'satin bow'(b) {
    const satin=hex('eab03c'),fold=lit(satin,.72);
    for(const s of [-1,1]) {
      const C=cos(.4*s),Z=sin(.4*s),turn=(x,y,z)=>[x*C+z*Z,y,z*C-x*Z];
      // The ribbon is a flat tube, so it has an inside, an outside and no open edge.
      skin(b,16,26,(u,v)=>{
        const a=v*TAU,q=cos(u*TAU),thick=.55*sin(u*TAU),open=sin(PI*v),wide=4+7.5*open;
        const x=s*22.5*(1-cos(a)),y=14+14.5*sin(a)*sqrt(max(0,open)),n=[-s*cos(a),sin(a)];
        return {p:turn(x+1.2*q*q*s+n[0]*thick,y+.7*cos(q*7)*open+n[1]*thick,q*wide),c:mix(satin,fold,.45*(1-open)+.18*abs(sin(q*5)))};
      },{round:true,away:(p,u,v)=>{const a=v*TAU,k=sin(u*TAU);return turn(-s*cos(a)*k,sin(a)*k,.12*cos(u*TAU));}});
      skin(b,14,16,(u,v)=>{
        const q=cos(u*TAU),thick=v===1?0:.55*sin(u*TAU),x=s*(5+58*v),notch=v===1?-6*(1-abs(q)):0;
        return {p:[x+s*notch,6-9*v+3.2*sin(v*8)+thick,34*v**1.15+q*(4+4.5*v)],c:mix(satin,fold,.3*(1+sin(v*8+q)))};
      },{round:true,away:(p,u)=>[0,sin(u*TAU),.12*cos(u*TAU)]});
    }
    pillow(b,[0,13,0],[17,19,21],6,satin,{kind:'',seg:22,ring:12});
    for(const z of [-5,0,5])limb(b,Array.from({length:9},(_,k)=>{const a=k/8*PI;return [8.7*cos(a),13+9.6*sin(a),z];}),.55,fold,{seg:5,end:false});
  },
  // Ring of a landing pad with eight domed lamps.
  'landing lights'(b) {
    const ring=hex('bfeef4'),metal=hex('7d8ea0'),lamp=hex('ffd45c');
    turned(b,[0,0,0],[[69.8,-.5],[69.8,1.6],[69,2.6],[67,2.6],[66.2,1.6],[66.2,-.5]],ring,{seg:96});
    for(let k=0;k<8;k++) {
      const a=k*PI/4,x=62*cos(a),z=62*sin(a);
      turned(b,[x,0,z],[[4.6,-.5],[4.6,1.4],[3.9,2.2],[3.5,2.2]],metal,{seg:20});
      ball(b,[x,1.7,z],[3.5,2.5,3.5],lamp,18,10);
      for(const s of [-1,1])limb(b,[[x-s*3.9*sin(a),1.6,z+s*3.9*cos(a)],[x,4.5,z],[x+s*3.9*sin(a),1.6,z-s*3.9*cos(a)]],.34,metal,{seg:5});
    }
  },
  // Compass card of brass with sixteen facets.
  'compass rose'(b) {
    const brass=hex('eab03c'),dark=hex('232b3f');
    turned(b,[0,0,0],[[46.4,-.5],[46.4,3],[45.2,4.6],[43,4.6],[41.8,3.2],[41.8,2.6],[0,2.6]],brass,{seg:72,paint:(c,a,v)=>v>.8?lit(hex('d9c08c'),.9):c});
    for(let k=0;k<32;k++){const a=k*TAU/32,l=k%4?1.6:3.2;limb(b,[[(40.8-l)*cos(a),2.8,(40.8-l)*sin(a)],[40.8*cos(a),2.8,40.8*sin(a)]],.32,dark,{seg:4});}
    for(let k=7;k>=0;k--) {
      const a=k*PI/4,main=k%2===0,l=main?38:24,w=main?7.4:5,y=main?5.8:4.6,far=[l*cos(a),2.9,l*sin(a)],mid=[0,y,0];
      for(const s of [-1,1]) {
        const e=a+s*PI/4,side=[w*cos(e)*1.1,2.9,w*sin(e)*1.1],n=V3.cross(V3.sub(side,mid),V3.sub(far,mid)),up=V3.norm(n[1]<0?V3.scale(n,-1):n);
        const c=s>0?(main?cream:brass):dark;
        b.vert(mid,up,c).vert(far,up,c).vert(side,up,c);
      }
    }
    ball(b,[0,5.4,0],[3,2,3],brass,18,10);
  },
  // Small piles of gold coins with a milled edge.
  doubloons(b) {
    const coin=hex('f0b93a');
    for(let k=0;k<9;k++)for(let j=0;j<=k%4;j++) {
      const x=k*5-22+.9*(dice(k,j)-.5),z=11*sin(k*9)+.9*(dice(j,k)-.5);
      turned(b,[x,3*j-.6,z],[[7.8,0],[8,.4],[8,2.1],[7.7,2.7],[6.7,2.7],[6.4,2.2],[0,2.2]],lit(coin,.9+.2*dice(k,j,4)),{seg:28,flute:(a,v)=>v>.1&&v<.4?1+.012*cos(a*28):1});
    }
    // Paw stamped on the coins that lie on top.
    for(let k=0;k<9;k++) {
      const x=k*5-22,z=11*sin(k*9),y=3*(k%4)+1.7;
      ball(b,[x,y,z+1.3],[2,.5,1.6],coin,12,6);
      for(let j=-1;j<=1;j++)ball(b,[x+j*2,y,z-1.6+.5*j*j],[.8,.45,.9],coin,9,5);
    }
  },
  // Round coaster with a rolled edge and a paw.
  coaster(b) {
    turned(b,[0,0,0],[[53,-.5],[54,1],[53.4,3.6],[51.6,4.6],[49.6,4.2],[48.6,3.4],[0,3.4]],hex('8a4456'),{seg:72});
    turned(b,[0,3.2,0],[[46.4,0],[46.2,.8],[44.4,.8],[44.2,0]],cream,{seg:72});
    ball(b,[0,3.4,9],[18,1.6,13],gold,32,8);
    for(const [x,z,r] of [[-21,-5,6.4],[-8,-14,7],[8,-14,7],[21,-5,6.4]])ball(b,[x,3.4,z],[r,1.5,r*1.3],gold,20,8);
  },
  'quilt buttons'(b) {
    for(const x of [-68,68])for(const z of [-44,44]) {
      turned(b,[x,0,z],[[8.6,-.6],[9.2,.6],[8.8,2],[7.6,2.6],[6.4,2.1],[5.6,1.6],[0,1.6]],hex('2f86ab'),{seg:32});
      for(const [i,j] of [[1,1],[1,-1],[-1,1],[-1,-1]])ball(b,[x+i*1.7,1.6,z+j*1.7],[.85,.3,.85],hex('123247'),10,5);
      for(const s of [-1,1])limb(b,[[x-1.7,1.8,z-s*1.7],[x,2.3,z],[x+1.7,1.8,z+s*1.7]],.42,cream,{seg:5});
    }
  },
  // Raft of the rope ferry. Its deck stays level with the top of the core.
  'rope ferry'(b) {
    const berry=hex('c93d57');
    for(let i=0;i<7;i++) {
      const x=(i-3)*16,c=lit(i%2?hex('d99a55'):hex('c47d45'),.92+.16*dice(i,3));
      pillow(b,[x,-4,0],[15.4,8,104+3*(dice(i,5)-.5)],1.1,c,{kind:'',seg:12,ring:6});
      for(const z of [-38,38])for(const s of [-1,1])ball(b,[x+s*4,-.1,z],[1,.35,1],hex('3a3f4a'),10,5);
    }
    for(const s of [-1,1]) {
      limb(b,[[-57,-15,s*38],[0,-15,s*38],[57,-15,s*38]],[7,7.4,7],hex('7a4a30'),{seg:14});
      for(const x of [-40,0,40])limb(b,Array.from({length:15},(_,k)=>{const a=k/14*TAU;return [x+1.1*sin(a),-15+7.9*cos(a),s*38+7.9*sin(a)];}),1.1,hex('d9b27a'),{seg:6,end:false});
      // Life belt with four cords.
      const P=[s*42,-6,s*50.5];
      limb(b,Array.from({length:33},(_,k)=>{const a=k/32*TAU;return [P[0]+9.6*cos(a),P[1]+9.6*sin(a),P[2]];}),3.4,berry,{seg:12,end:false,shade:(v)=>1});
      for(let k=0;k<4;k++){const a=PI/4+k*PI/2;limb(b,Array.from({length:11},(_,j)=>{const q=j/10*TAU,r=9.6+3.7*cos(q);return [P[0]+r*cos(a),P[1]+r*sin(a),P[2]+3.7*sin(q)];}),.9,cream,{seg:6,end:false});}
    }
  }
};
const fitted=new Map();
function fitting(name) {
  const key=name.startsWith('tap')?'tap':name;
  if(!Object.hasOwn(deck,key))return null;
  if(!fitted.has(name)){const b=new MeshBuilder();deck[key](b,name.endsWith('-1')?-1:1);fitted.set(name,finish(b));}
  return fitted.get(name);
}
// The same ball is wool on the sofa, a bauble in the snow and a beach ball in the bath.
const BALLS={lounge:'yarn',winter:'bauble',bath:'beach'};
const thing=(kind,theme)=>kind==='ball'?BALLS[theme]||'ball':kind==='food'&&theme==='pirates'?'chest':things[kind]?kind:null;
const memo=new Map();
// Facades.cjs takes long brown boxes for planks of a house and packs a wall material into their colour. M_Atelier wants the plain colour.
const finish=b=>{for(let i=6;i<b.v.length;i+=9)for(let k=i;k<i+3;k++)b.v[k]-=2*floor(b.v[k]/2);return b.build();};
// Meshes in the unit space of the prop: its node stretches them by radius and height.
function model(name,odd) {
  const key=name+(odd?1:0);
  if(!memo.has(key)) {
    const parts=[['',new MeshBuilder()]],kit={body:parts[0][1],extra:part=>{const b=new MeshBuilder();parts.push([part,b]);return b;}};
    const [r,h]=things[name](kit,odd);
    memo.set(key,parts.map(([part,raw])=>[part,finish(new MeshBuilder().merge(raw,{scale:[1/r,1/h,1/r]}))]));
  }
  return memo.get(key);
}
// Timber, wool and rubber need their own surface, see PROPS in Scene.cjs.
const LABELS={chest:'sea chest',yarn:'yarn ball'};
// Swaps the shapes of all props of a stage. Returns the parts that have to follow their prop.
function furnish(view,{props,decals,rafts}) {
  const {id,props:list}=view.state.level,parts=[];
  props.forEach((root,i)=>{
    const {kind}=list[i],name=thing(kind,id);
    // Keep the hay bales and planters built by CT.regionProp at every quality.
    if((id==='hirnsdorf'&&kind==='food')||(id==='weedshop'&&kind==='vase'))return;
    if(!name)return;
    const [[,mesh],...extras]=model(name,i%2===1),body=root.children[0];
    body.mesh=mesh;view.meshes.add(mesh);
    if(LABELS[name])body.name=LABELS[name];
    for(const [label,own] of extras) {
      const n=new Node(label,own);
      n.userData.instance=true;view.meshes.add(own);
      body.add(n);view.track(n);parts.push({body,part:n,clear:body.alpha});
    }
  });
  for(const n of [...decals,...rafts]) {
    const mesh=fitting(n.name);
    if(mesh){n.mesh=mesh;view.meshes.add(mesh);}
  }
  return parts;
}
module.exports={furnish,model,thing,fitting,names:Object.keys(things),fittings:['tap1','tap-1',...Object.keys(deck).filter(n=>n!=='tap')]};

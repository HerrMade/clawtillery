// Two maps of Hirnsdorf in eastern Styria. Compiled into levels.js by
// Sync-Core, right after Region.js. Everything a cat can touch is made of the destructible field.
// prop() takes a last argument here: the highest floor to use, so that barrels can stand indoors.
// note() only reports finished walls and roofs to CountryArt.js. It never changes the match.
const country=(()=>{
  const {min,max,abs,sqrt,hypot,sin,cos,atan2,floor,PI}=Math;
  const ease=(a,b,x)=>{const t=CT.clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  const mix=(a,b,t)=>a+(b-a)*t;
  // Most callers ask for the same column several times in a row.
  function memo(f){let x=NaN,z=NaN,v;return (u,w)=>{if(u!==x||w!==z){v=f(u,w);x=u;z=w;}return v;};}
  // Distance to a set of polylines of [x,z,y,radius]. d is negative inside.
  function path(...lines){
    return memo((u,v)=>{
      let d=Infinity,y=0,r=1;
      for(const pts of lines)for(let i=1;i<pts.length;i++){
        const [x,z,h,q]=pts[i-1],[X,Z,H,Q]=pts[i],dx=X-x,dz=Z-z;
        const t=CT.clamp(((u-x)*dx+(v-z)*dz)/(dx*dx+dz*dz||1),0,1),R=mix(q,Q,t);
        const e=hypot(u-x-t*dx,v-z-t*dz)-R;
        if(e<d){d=e;y=mix(h,H,t);r=R;}
      }
      return {d,y,r};
    });
  }
  // A rounded island outline with an uneven shore.
  function shore(noise,x,X,z,Z,r=120,rough=26){
    const cx=(x+X)/2,cz=(z+Z)/2,w=(X-x)/2-r,d=(Z-z)/2-r;
    return memo((u,v)=>{
      const p=abs(u-cx)-w,q=abs(v-cz)-d;
      return r-hypot(max(p,0),max(q,0))-min(max(p,q),0)-rough*(1+noise(u*.008,v*.008));
    });
  }

  function kit(t){
    const {layer,deck,oval,prop,note=()=>{}}=t;
    const put=([x,X,z,Z],bottom,top,tone,edge,lean)=>layer((x+X)/2,(z+Z)/2,(X-x)/2,(Z-z)/2,bottom,top,tone,edge,lean);
    // Cosine of the slope of a surface, never flatter than one in twelve.
    const leaning=f=>(u,v)=>{const h=f(u,v);return max(.08,1/hypot(1,(f(u+3,v)-f(u-3,v))/6,(f(u,v+3)-f(u,v-3))/6));};
    const block=(x,X,z,Z,top,tone,bottom=0,r=3)=>deck((x+X)/2,(z+Z)/2,(X-x)/2,(Z-z)/2,top,tone,bottom,r);
    // Solid ground from two height functions. A cave splits it into the rock beside, below and above
    // the passage, because layers can only add material.
    function mass({box,top,bottom=0,edge,tone,cap,cave,high=74,floorTone,steep=.7,skin}){
      const lean=leaning(top),lid=memo(top),foot=typeof bottom==='function'?memo(bottom):()=>bottom,rim=memo(edge);
      const body=(b,h,c,e)=>{
        if(!cave)return put(box,b,h,c,e,lean);
        const vault=(u,v)=>{const {d,y,r}=cave(u,v),q=(d+r)/r;return y+(q<1?high*sqrt(1-q*q):0);};
        const over=(u,v)=>min(e(u,v),20-cave(u,v).d);
        put(box,b,h,c,(u,v)=>min(e(u,v),cave(u,v).d),lean);
        put(box,b,(u,v)=>min(h(u,v),cave(u,v).y),c,over);
        put(box,(u,v)=>max(b(u,v),vault(u,v)),h,c,over);
      };
      body(foot,lid,tone,rim);
      if(skin!=null){
        body((u,v)=>lid(u,v)-15,(u,v)=>lid(u,v)+.7,skin,rim);
        body(foot,(u,v)=>min(foot(u,v)+15,lid(u,v)),skin,rim);
        body(foot,lid,skin,(u,v)=>min(rim(u,v),20-rim(u,v))+.7);
      }
      if(cap!=null)body((u,v)=>lid(u,v)-17,(u,v)=>lid(u,v)+.7,cap,(u,v)=>{
        const h=lid(u,v),slope=hypot(top(u+7,v)-h,top(u,v+7)-h)/7;
        return min(rim(u,v),(steep-slope)*42);
      });
      if(cave&&floorTone!=null)put(box,(u,v)=>cave(u,v).y-15,(u,v)=>min(cave(u,v).y,lid(u,v))+.7,floorTone,(u,v)=>min(rim(u,v),-cave(u,v).d));
    }
    // Street, plank bridge, stairs or slide along a polyline.
    function road(pts,tone,{thick=26,bottom}={}){
      const at=path(pts),R=Math.max(...pts.map(p=>p[3]))+4,X=pts.map(p=>p[0]),Z=pts.map(p=>p[1]);
      const low=bottom==null?(u,v)=>at(u,v).y-thick:()=>bottom;
      put([min(...X)-R,max(...X)+R,min(...Z)-R,max(...Z)+R],low,(u,v)=>at(u,v).y,tone,(u,v)=>-at(u,v).d);
    }
    function sag(x,z,y,X,Z,Y,r,tone,drop,o){
      const pts=[];for(let i=0;i<=10;i++){const k=i/10;pts.push([mix(x,X,k),mix(z,Z,k),mix(y,Y,k)-drop*4*k*(1-k),r]);}
      road(pts,tone,o);
      note('rails',{pts,tone,rope:drop>0});
    }
    // Ellipsoid, optionally a hollow envelope with a mouth below.
    function ball(x,z,y,w,h,d,tone,{shell=0,mouth=0,stripe,n=8}={}){
      const box=[x-w,x+w,z-d,z+d],R=min(w,d);
      const q=memo((u,v)=>hypot((u-x)/w,(v-z)/d)),arc=k=>k<1?sqrt(1-k*k):0,in1=1-shell/R;
      const up=(u,v)=>y+h*arc(q(u,v)),down=(u,v)=>y-h*arc(q(u,v));
      const inner=(u,v)=>q(u,v)<in1?(h-shell)*arc(q(u,v)/in1):0;
      const rim=(u,v)=>(1-q(u,v))*R;
      const lean=leaning((u,v)=>h*arc(q(u,v)));
      const gore=(u,v)=>{const a=atan2(v-z,u-x)*n/PI,k=((a%2)+2)%2;return (k<1?min(k,1-k):-min(k-1,2-k))*q(u,v)*R*PI/n;};
      for(const [c,e,p] of stripe==null?[[tone,()=>99,0]]:[[tone,()=>99,0],[stripe,gore,.7]]){
        if(!shell){put(box,(u,v)=>down(u,v)-p,(u,v)=>up(u,v)+p,c,(u,v)=>min(rim(u,v)+p,e(u,v)),lean);continue;}
        put(box,(u,v)=>y+inner(u,v)-(q(u,v)<in1?0:8),(u,v)=>up(u,v)+p,c,(u,v)=>min(rim(u,v)+p,e(u,v)),lean);
        put(box,(u,v)=>down(u,v)-p,(u,v)=>y-inner(u,v)+(q(u,v)<in1?0:8),c,(u,v)=>min(rim(u,v)+p,q(u,v)*R-mouth,e(u,v)),lean);
      }
    }
    function cone(x,z,base,tip,r,tone,end=0){
      const k=1/hypot(1,(tip-base)/(r-end));
      put([x-r,x+r,z-r,z+r],base,(u,v)=>mix(tip,base,CT.clamp((hypot(u-x,v-z)-end)/(r-end),0,1)),tone,(u,v)=>r-hypot(u-x,v-z),()=>k);
    }
    function tree(x,z,y,s,bark,leaf){
      oval(x,z,12*s,12*s,y+64*s,bark,y-20);
      ball(x,z,y+92*s,50*s,42*s,50*s,leaf);
      ball(x+29*s,z-16*s,y+76*s,32*s,28*s,32*s,leaf);
      ball(x-25*s,z+21*s,y+80*s,34*s,30*s,34*s,leaf);
      note('crown',{x,z,y:y+92*s,s});
    }
    function fir(x,z,y,s,bark,leaf){
      oval(x,z,11,11,y+50*s,bark,y-20);
      for(let i=0;i<3;i++)cone(x,z,y+(26+34*i)*s,y+(88+36*i)*s,(46-10*i)*s,leaf);
      note('fir',{x,z,y,s});
    }
    // Four walls with real openings: [side,centre,width,height]. Sides are n, s, w and e.
    function hall(x,X,z,Z,y,Y,tone,doors=[],{t=19,look='house',rows,floor,skin}={}){
      for(const side of 'nswe'){
        const flat=side==='n'||side==='s',[a,A]=flat?[x,X]:[z,Z];
        const wall=(p,P,top,bottom)=>{
          if(P-p<2)return;
          if(flat)block(p,P,side==='n'?z:Z-t,side==='n'?z+t:Z,top,tone,bottom);
          else block(side==='w'?x:X-t,side==='w'?x+t:X,p,P,top,tone,bottom);
        };
        const holes=doors.filter(d=>d[0]===side).sort((p,q)=>p[1]-q[1]);
        let from=a;
        for(const [,c,w,h] of holes){
          wall(from,c-w/2,Y,y-24);wall(c-w/2-2,c+w/2+2,Y,y+h);
          from=c+w/2;
        }
        wall(from,A,Y,y-24);
        if(skin)note('skin',{side,x,X,z,Z,y,Y,holes,color:skin,t});
        note('wall',{side,x,X,z,Z,y,Y,holes,look,rows,tone,t});
      }
      if(floor)block(x+4,X-4,z+4,Z-4,floor,4,floor-22);
    }
    // Hollow gable or hip roof. The ridge runs along z, or along x with cross.
    // half lowers a hip to the last part of the ridge, as on the old farmhouses here.
    function roof(x,X,z,Z,base,pitch,tone,{cross=false,hip=0,half=0,thick=27,over=15,gable=2,skin,gutter=false}={}){
      x-=over;X+=over;z-=over;Z+=over;base-=pitch*over*.6;
      const c=cross?(z+Z)/2:(x+X)/2,w=cross?(Z-z)/2:(X-x)/2;
      const top=(u,v)=>base+pitch*(w-max(abs((cross?v:u)-c),hip?w-half-hip*min(cross?u-x:v-z,cross?X-u:Z-v):0));
      put([x,X,z,Z],(u,v)=>top(u,v)-thick,top,tone,(u,v)=>min(u-x,X-u,v-z,Z-v));
      // Triangular walls close the ends of a plain gable.
      if(!hip||half)for(const s of [0,1]){
        const g=cross?[s?X-over-19:x+over,s?X-over:x+over+19,z+over,Z-over]:[x+over,X-over,s?Z-over-19:z+over,s?Z-over:z+over+19];
        put(g,base-6,(u,v)=>top(u,v)-8,gable,(u,v)=>min(u-g[0],g[1]-u,v-g[2],g[3]-v));
        if(skin)note('skin',{side:cross?(s?'e':'w'):(s?'s':'n'),x:g[0],X:g[1],z:g[2],Z:g[3],y:base+pitch*over*.6,Y:top,color:skin,t:19});
      }
      note('roof',{x,X,z,Z,base,pitch,cross,hip,top,tone,thick,gutter});
      return top;
    }
    function post(x,z,y,Y,tone,r=11){oval(x,z,r,r,Y,tone,y-16);}
    function bush(x,z,y,s){cone(x,z,y-8,y+38*s,20*s,5,6);note('bush',{x,z,y,s});}
    // A parked car, 100 long.
    function car(x,z,y,tone,along){
      const box=(a,b,h,l)=>along?block(x+a,x+b,z-h,z+h,y+l[0],tone,y+l[1],6):block(x-h,x+h,z+a,z+b,y+l[0],tone,y+l[1],6);
      box(-49,49,22,[30,8]);box(-32,24,18,[48,24]);
      note('car',{x,z,y,along,tone});
    }
    return {...t,note,put,block,mass,road,sag,ball,cone,tree,fir,hall,roof,post,bush,car};
  }

  const places={};
  // Main road 54 through Hirnsdorf, house by house as it stands along the street, drawn by hand:
  // yellow house, garden gate, barn with brick lattices, hay barn, bus stop, brown roof, fire station, filling station.
  places.b54={
    name:'B54 Hirnsdorf', theme:'backyard', blurb:'Die ganze Ortsdurchfahrt: vom gelben Haus über Stadel und Rüsthaus bis aufs Tankstellendach.',
    colors:'86a94c 656b70 f2dfae c4532d 8a5832 4c7a35 4f9be0 ffe3b0 dcc79c 4f8c80 ffe9bd bcd6f2 cf9560',
    haze:[1300,4300], sun:[-.52,.6,.6],
    build(t){
      const {mass,road,sag,block,hall,roof,tree,fir,cone,post,oval,put,note,prop,bush,car}=kit(t),noise=makeNoise(54);
      const g=160,low=84,ditch=path([[-40,1222,0,64],[500,1227,0,67],[1000,1221,0,66],[1640,1231,0,64]]);
      const coast=shore(noise,46,1554,46,1554,150,22);
      // Two old storm drains run under the street. Each climbs to a yard behind the houses.
      const drain=path([[750,1185,low,34],[750,715,low,34],[750,585,g+3,34]],
        [[1290,1185,low,34],[1290,890,low,40],[1290,800,low,62],[1080,745,low,34],[1080,705,low,34],[1080,570,g+3,34]]);
      const top=(u,v)=>g+82*ease(1275,1455,v+26*noise(u*.006,3))+86*ease(310,130,v+24*noise(u*.007,9))+3*noise(u*.02,v*.02);
      mass({box:[40,1560,40,1560],tone:4,cap:0,floorTone:1,cave:drain,high:59,top,edge:(u,v)=>min(coast(u,v),ditch(u,v).d)});
      // Towpath along the water, with a ramp at each end.
      road([[290,1140,g+3,28],[430,1180,124,28],[560,1182,low,28],[1400,1182,low,28],[1540,1146,g+3,28]],1,{bottom:0});
      // Street with raised pavements, paved farm lane and concrete yards.
      road([[-20,1000,g+4,80],[1620,1000,g+4,80]],1,{thick:15});
      road([[-20,902,g+10,17],[1620,902,g+10,17]],2,{thick:20});road([[-20,1098,g+10,17],[1620,1098,g+10,17]],2,{thick:20});
      note('street',{pts:[[60,1000],[1545,1000]],y:g+2,Y:g+10,w:72});
      road([[646,900,g+4,46],[646,430,g+4,46],[560,360,g+4,46],[300,350,g+4,40]],2,{thick:15});
      road([[1195,585,g+4,60],[1500,585,g+4,60]],2,{thick:15});
      road([[1165,800,g+4,92],[1520,800,g+4,92]],2,{thick:15});
      // Yellow house: half hip facing the street, green shutters, solar panels on the west slope.
      hall(70,262,590,880,g+4,g+118,2,[['e',690,54,64],['n',166,54,64],['w',800,54,64]],{look:'shutter',skin:'fbecba'});
      const home=roof(70,262,590,880,g+118,.95,3,{hip:1.25,half:76,thick:20,gutter:true,skin:'fbecba'});
      for(const x of [130,202])note('pane',{x,z:880,y:g+137,side:'s',look:'shutter',w:23,h:26});
      note('solar',{x:76,X:154,z:620,Z:830,top:home});
      block(214,266,690,742,g+196,4,g+120);roof(222,262,690,742,g+190,.5,3,{cross:true,over:7,thick:16});note('pane',{x:266,z:716,y:g+172,side:'e',look:'plain',w:28,h:24});
      block(96,122,628,654,g+218,2,g+130);note('cap',{x:109,z:641,y:g+218});
      // Balcony over the courtyard, reached by a wooden stair.
      block(262,318,610,830,g+72,4,g+52);for(const z of [622,720,818])post(310,z,g,g+54,2,9);
      road([[352,600,g+4,20],[352,770,g+72,20],[300,800,g+72,20]],4,{thick:18});
      // Garden wall with the round brick arch above the door.
      block(262,296,850,878,g+66,2,g-20);block(366,404,850,878,g+66,2,g-20);
      hall(296,366,846,882,g+4,g+94,2,[['s',331,46,66],['n',331,46,66]],{look:'plain',t:16,skin:'fbecba'});
      roof(262,296,850,878,g+64,.6,3,{cross:true,over:7,thick:18});roof(366,404,850,878,g+64,.6,3,{cross:true,over:7,thick:18});
      roof(296,366,846,882,g+94,.6,3,{cross:true,over:8,thick:20,gutter:true});
      note('gate',{x:331,z:882,y:g+4});
      // Barn: three brick lattices to the street, two doors with a carved sun to the lane.
      hall(404,594,590,880,g+4,g+106,2,[['e',800,66,74],['w',690,56,64],['n',470,58,64]],{look:'plain',skin:'fbecba'});
      const barn=roof(404,594,590,880,g+106,.92,3,{hip:1.25,half:76,thick:20,gutter:true,skin:'fbecba'});
      for(const [x,h,y] of [[499,40,g+108],[453,30,g+95],[545,30,g+95]])note('lattice',{x,z:880,y,w:h>30?30:23,h});
      for(const x of [447,551])note('pane',{x,z:880,y:g+50,side:'s',look:'plain',w:28,h:20});
      note('sundoor',{x:594,z:800,y:g+4,w:66,h:74,open:true});note('sundoor',{x:594,z:705,y:g+4,w:66,h:74});
      block(424,575,609,690,g+74,4,g+54);road([[446,828,g+2,20],[446,685,g+74,20]],4,{thick:18});
      // Hay barn across the end. Its dark gable hangs far out over the lane.
      hall(262,606,404,590,g+4,g+120,2,[['e',500,60,66],['s',340,56,64],['s',470,58,64],['n',420,62,66],['w',500,56,64]],{look:'plain',skin:'fbecba'});
      const hay=roof(262,694,404,590,g+120,.86,3,{cross:true,gable:4});
      put([587,606,404,590],g+112,(u,v)=>hay(u,v)-8,2,(u,v)=>min(u-587,606-u));
      for(const z of [428,566])put([600,684,z-9,z+9],u=>g+58+max(0,u-604)*.92,g+126,4,(u,v)=>min(u-600,684-u,9-abs(v-z)));
      note('hayloft',{x:606,z:497,y:g+128});note('gablewood',{x:694,z:497,y:g+124,w:92,h:76});
      for(const z of [440,554])note('pane',{x:606,z,y:g+48,side:'e',look:'plain',w:22,h:26});
      note('solar',{x:300,X:680,z:512,Z:588,top:hay,cross:true});
      block(281,587,423,500,g+88,4,g+68);road([[300,566,g+4,18],[470,566,g+88,18],[520,500,g+88,18]],4,{thick:18});
      // Stable with a wooden gable and the red loader in front of it.
      hall(716,820,390,500,g,g+66,2,[['s',768,50,56],['n',768,50,56]],{look:'plain',t:17});
      roof(716,820,390,500,g+66,.85,3,{gable:4,over:12});note('gablewood',{x:768,z:500,y:g+72,w:44,h:38,side:'s'});
      block(806,850,560,596,g+30,3,g+6);block(826,846,564,592,g+56,3,g+20);block(850,872,560,596,g+20,1,g+4);
      note('loader',{x:828,z:578,y:g});
      // Front garden with a low wall, picket fence and two fruit trees.
      block(700,806,874,884,g+16,1,g-10);block(700,710,780,884,g+16,1,g-10);
      note('fence',{pts:[[702,784],[702,880],[804,880]],y:g+16,h:30,look:'picket'});
      tree(722,820,g,.72,4,5);tree(792,742,g,.8,4,5);
      // Bus stop.
      block(818,926,850,858,g+70,1,g-8);block(818,826,850,888,g+70,1,g-8);post(920,884,g,g+78,1,6);post(822,884,g,g+78,1,6);
      block(808,936,842,896,g+88,1,g+72,8);block(846,898,862,876,g+22,4,g+12);block(848,854,862,876,g+14,4,g-6);block(890,896,862,876,g+14,4,g-6);
      note('shelter',{x:808,X:936,z:842,Z:896,y:g+88});note('stop',{x:948,z:890,y:g+8});
      // White house with a long brown roof.
      hall(850,1030,640,800,g+4,g+84,2,[['s',990,52,62],['n',900,52,62],['e',720,52,62]],{look:'plain',skin:'fbf8ee'});
      const brown=roof(850,1030,640,800,g+84,.98,4,{cross:true,skin:'fbf8ee'});
      for(const x of [885,940])note('pane',{x,z:800,y:g+48,side:'s',look:'plain',w:26,h:30});
      note('pane',{x:1030,z:752,y:g+112,side:'e',look:'plain',w:20,h:28});note('pane',{x:850,z:690,y:g+112,side:'w',look:'plain',w:20,h:28});
      for(const x of [890,940,1000])note('skylight',{x,z:772,top:brown});
      note('fence',{pts:[[960,868],[1036,868],[1036,810]],y:g,h:34,look:'rail'});
      // Row of garages behind it.
      hall(868,1016,440,530,g,g+64,2,[['s',893,38,48],['s',942,38,48],['s',991,38,48],['n',942,44,52]],{look:'plain',t:15});block(858,1026,430,542,g+82,1,g+62);
      // Fire station with hose tower, siren and four dormers. The stair leads to the upper floor and balcony.
      hall(1130,1460,380,520,g+4,g+144,2,[['s',1180,58,68],['s',1252,58,68],['s',1335,62,66],['n',1290,60,66],['e',450,56,64],['w',440,50,64]],{look:'plain',skin:'eeeabf'});
      const station=roof(1130,1460,380,520,g+144,.72,3,{cross:true,skin:'eeeabf'});
      for(const x of [1180,1252,1410])note('pane',{x,z:520,y:g+112,side:'s',look:'plain',w:32,h:28});
      note('pane',{x:1410,z:520,y:g+48,side:'s',look:'plain',w:32,h:32});
      for(const x of [1190,1258,1332,1400]){block(x-21,x+21,466,514,g+194,2,g+140);block(x-26,x+26,460,521,g+203,3,g+190);note('pane',{x,z:514,y:g+178,side:'s',look:'plain',w:28,h:18});}
      block(1149,1441,399,452,g+84,4,g+64);road([[1300,482,g+4,17],[1425,482,g+84,17],[1425,440,g+84,17]],4,{thick:18});
      block(1298,1372,500,556,g+84,2,g+72);for(const x of [1306,1364])post(x,548,g,g+74,2,7);
      note('fence',{pts:[[1300,520],[1300,553],[1370,553],[1370,520]],y:g+84,h:22,look:'rail'});
      for(const x of [1180,1252])note('garage',{x,z:520,y:g+4,w:58,h:68});
      block(1076,1138,412,482,g+262,2,g-20);block(1068,1146,404,490,g+276,1,g+258);
      note('hose',{x:1107,z:482,y:g,w:31});note('siren',{x:1107,z:447,y:g+276});
      // Shop and the huge flat canopy. Both roofs can be reached from the yard behind.
      hall(1190,1450,650,742,g+4,g+78,1,[['s',1310,84,62],['w',698,48,60],['n',1250,54,60]],{look:'plain',t:17});
      block(1180,1460,640,754,g+94,1,g+76);note('shop',{x:1190,X:1450,z:742,y:g+4,Y:g+78,door:1310});
      for(const x of [1222,1398])block(x-20,x+20,686,700,g+40,4,g);
      for(const x of [1210,1430])for(const z of [782,868])post(x,z,g,g+130,1,11);
      block(1120,1530,736,906,g+160,1,g+124);note('canopy',{x:1120,X:1530,z:736,Z:906,y:g+142,text:'FEISTRITZTAL'});
      road([[1500,520,g+4,20],[1500,676,g+94,20],[1440,690,g+94,20]],4,{thick:18});
      road([[1215,668,g+94,17],[1360,668,g+160,17],[1360,745,g+160,17]],4,{thick:18});
      for(const x of [1210,1430]){block(x-44,x+44,808,842,g+14,2,g-6);block(x-15,x+15,814,836,g+58,1,g);note('pump',{x,z:836,y:g+14});}
      block(1086,1098,858,884,g+130,1,g-12);block(1052,1132,862,882,g+256,1,g+112);note('pylon',{x:1092,z:882,y:g+184,w:76,h:140});
      block(1128,1184,694,704,g+52,4,g-10);note('sign',{text:'GUTE FAHRT',x:1156,z:704,y:g+36,side:'s',w:44});
      car(1476,612,g+4,2,true);car(1190,600,g+4,1,true);car(560,1030,g+4,3,true);
      for(const [x,s] of [[238,1],[660,1],[1010,1],[1400,1]])note('lamp',{x,z:898,y:g+10,s});
      for(const [x,z,s] of [[110,896,.8],[206,897,1],[436,896,.9],[570,896,.7]])bush(x,z,g+8,s);
      cone(520,900,g-6,g+104,24,5,7);
      // Over the brook lies the orchard, behind the houses the wooded hill.
      sag(210,1108,g+4,210,1336,g+28,34,4,-22);sag(860,1108,g+4,860,1336,g+28,40,4,-30);sag(1200,1108,g+4,1200,1336,g+28,34,4,-22);
      for(const [x,z,s] of [[110,1420,1],[330,1400,1.1],[470,1470,1],[600,1395,1.1],[740,1460,1],[980,1400,1.15],[1090,1475,.95],[1320,1410,1.1],[1450,1450,1]])tree(x,z,top(x,z)-3,s,4,5);
      for(const [x,z,s] of [[150,190,1],[260,120,.9],[380,220,1],[500,130,1.05],[640,200,.95],[760,120,1],[880,220,1.05],[1010,130,1],[1130,210,.95],[1260,120,1],[1390,200,1.05],[1470,130,.9]])fir(x,z,top(x,z)-4,s,4,5);
      for(const [x,z] of [[520,640],[340,460],[945,490],[1230,440],[1300,870],[180,760]])prop('barrel',x,z,22,45,g+40);
      for(const [x,z] of [[540,760],[560,460],[960,700],[1395,480],[1390,700],[660,1410],[1180,1400]])prop('food',x,z,20,38,g+110);
      prop('barrel',1290,820,20,45,g-40);prop('vase',395,905,14,40);
    }
  };

  // The filling station from up close, with the fire station behind it and the tanks below.
  places.tankstelle={
    name:'Tankstelle Feistritztal', theme:'backyard', blurb:'Oben das große Flugdach, unten der Tankkeller. Dazwischen Rüsthaus und Waschstraße.',
    colors:'c3bba8 566068 f3e9cc c64f2c 8f5b34 6f9a44 4d97dd ffdcab d8c3a0 3f8590 ffe6b9 b9d2ee cb9a66',
    haze:[1300,4300], sun:[.46,.6,.65],
    build(t){
      const {mass,road,sag,block,hall,roof,tree,fir,cone,post,oval,put,note,prop,bush,car}=kit(t),noise=makeNoise(2229);
      const g=158,pit=68,coast=shore(noise,46,1554,46,1554,140,20);
      const river=path([[-40,560,0,64],[250,470,0,66],[400,250,0,62],[470,-40,0,66]]);
      // Tank cellar with a ramp on either side and a long way out to the river.
      const cellar=path([[190,1130,g+3,44],[390,1040,pit,44],[610,930,pit,96],[990,930,pit,96],[1210,1040,pit,44],[1410,1130,g+3,44]],
        [[610,930,pit,50],[480,700,pit+10,40],[300,455,pit+16,40]]);
      const top=(u,v)=>g+70*ease(1330,1450,u)*ease(620,420,v)+62*ease(180,90,u)*ease(700,800,v)*ease(1100,1000,v)+2*noise(u*.02,v*.02);
      mass({box:[40,1560,40,1560],tone:1,cap:0,floorTone:0,cave:cellar,high:74,top,edge:(u,v)=>min(coast(u,v),river(u,v).d)});
      // Lawns around the yard, planted strip along the main road.
      const lawn=(x,X,z,Z,r=30)=>put([x,X,z,Z],(u,v)=>top(u,v)-14,(u,v)=>top(u,v)+5,5,(u,v)=>min(coast(u,v),river(u,v).d-6,cellar(u,v).y>104?cellar(u,v).d-4:99,r-hypot(max(0,abs(u-(x+X)/2)-(X-x)/2+r),max(0,abs(v-(z+Z)/2)-(Z-z)/2+r))));
      lawn(40,560,40,420);lawn(1290,1560,40,560);lawn(40,170,560,1090);lawn(300,1300,1172,1216,20);lawn(40,1560,1440,1560,20);
      road([[-20,1330,g+5,98],[1620,1330,g+5,98]],1,{thick:26});
      note('street',{pts:[[60,1330],[1545,1330]],y:g+2,Y:g+11,w:88});
      // Leave the parapet open at both gangways. Each ramp levels off before the roof edge.
      const X=430,Q=1170,Z=770,W=1090,roofY=g+188;
      for(const x of [600,1000])for(const z of [850,1010])block(x-17,x+17,z-17,z+17,roofY-20,1,g-40,5);
      block(X,Q,Z,W,roofY,1,roofY-34);
      const gaps={n:[560,760],e:[796,872]};
      for(const [a,b,c,d] of [[X,Q,W-16,W],[X,gaps.n[0],Z,Z+16],[gaps.n[1],Q,Z,Z+16],[X,X+16,Z,W],
        [Q-16,Q,Z,gaps.e[0]],[Q-16,Q,gaps.e[1],W]])block(a,b,c,d,roofY+24,1,roofY-34);
      block(740,860,900,960,roofY+44,2,roofY-4);block(500,590,1010,1040,roofY+30,2,roofY-4);block(1010,1040,840,930,roofY+30,2,roofY-4);
      note('solar',{x:480,X:700,z:815,Z:905,top:()=>roofY});note('solar',{x:900,X:1120,z:960,Z:1050,top:()=>roofY});
      note('canopy',{x:X,X:Q,z:Z,Z:W,y:roofY-6,text:'FEISTRITZTAL',h:50,gaps});
      // Pump islands.
      for(const x of [600,1000]){block(x-96,x+96,908,952,g+13,2,g-10,10);for(const k of [-1,1]){block(x+k*48-19,x+k*48+19,915,945,g+82,1,g);note('pump',{x:x+k*48,z:945,y:g+13,s:1.45});}}
      block(752,848,916,946,g+44,4,g-6);
      // Shop with shelves. A stair at the back leads up to its roof, a gangway on to the canopy.
      hall(540,1060,540,730,g+3,g+118,1,[['s',800,124,84],['w',640,64,76],['e',640,64,76],['n',930,62,74]],{look:'plain',t:20});
      block(526,1074,526,744,g+138,1,g+114);note('shop',{x:540,X:1060,z:730,y:g+3,Y:g+118,door:800});
      for(const x of [600,665,935,1000]){block(x-11,x+11,590,690,g+64,4,g-4);for(const y of [24,46])block(x-19,x+19,592,688,g+y,2,g+y-7);note('shelf',{x,z:640,y:g});}
      block(745,855,575,597,g+34,4,g-4);
      road([[1180,500,g+3,24],[960,500,g+138,24],[925,545,g+138,24]],4);
      road([[600,640,g+138,24],[635,686,g+146,24],[655,754,roofY,24],[655,791,roofY,24]],4);
      // Fire station: both gates are open, one engine is about to leave.
      hall(600,1240,170,390,g+3,g+168,2,[['s',780,104,104],['s',930,104,104],['s',1075,72,84],['n',850,74,78],['e',280,64,76],['w',280,64,76]],{look:'plain',skin:'eeeabf',t:21});
      roof(600,1240,170,390,g+168,.62,3,{cross:true,skin:'eeeabf',thick:30});
      for(const x of [780,930,1165])note('pane',{x,z:390,y:g+138,side:'s',look:'plain',w:44,h:34});
      note('pane',{x:1165,z:390,y:g+62,side:'s',look:'plain',w:44,h:44});
      for(const x of [730,860,990,1120]){block(x-31,x+31,318,384,g+236,2,g+160);block(x-38,x+38,310,392,g+247,3,g+230);note('pane',{x,z:384,y:g+212,side:'s',look:'plain',w:42,h:26});}
      block(621,1219,191,276,g+104,4,g+82);road([[1010,332,g+3,24],[1175,332,g+104,24],[1175,262,g+104,24]],4);
      for(const x of [780,930])note('garage',{x,z:390,y:g+3,w:104,h:104});
      block(1026,1124,385,436,g+104,2,g+90);for(const x of [1036,1114])post(x,428,g,g+92,2,8);
      note('fence',{pts:[[1029,390],[1029,433],[1121,433],[1121,390]],y:g+104,h:26,look:'rail'});
      // Hose tower with two inner floors, a lookout and the siren.
      hall(512,606,190,300,g+3,g+318,2,[['s',560,48,66],['e',250,48,66]],{look:'plain',skin:'eeeabf',t:17});
      block(498,620,176,314,g+334,1,g+314);for(const y of [112,216])block(516,602,194,296,g+y,4,g+y-16);
      note('hose',{x:560,z:300,y:g+40,w:47});note('siren',{x:560,z:245,y:g+334,s:1.5});
      // Fire engine: cab, body and ladder.
      block(738,822,330,470,g+62,3,g+14,6);block(738,822,470,520,g+76,3,g+14,8);block(770,790,320,515,g+90,2,g+78);note('engine',{x:780,z:330,Z:520,y:g,w:42});
      // Car wash, open at both ends, with two rows of brushes.
      hall(1230,1420,570,900,g+3,g+124,2,[['s',1325,112,96],['n',1325,112,96],['w',800,60,76]],{look:'plain',t:20});
      block(1216,1434,556,914,g+142,1,g+120);note('sign',{text:'WASCHSTRASSE',x:1325,z:914,y:g+131,side:'s',w:170});
      for(const z of [660,745])for(const x of [1268,1382])oval(x,z,17,17,g+92,3,g-6);
      block(1252,1398,690,708,g+118,3,g+96);
      road([[1455,930,g+3,22],[1455,700,g+142,22],[1420,680,g+142,22]],4);
      road([[1254,800,g+142,24],[1184,834,roofY,24],[1148,834,roofY,24]],4);
      // Tanker at the kerb. Its round back is the way up to the canopy for the brave.
      block(486,800,1118,1166,g+30,1,g+14);put([500,800,1106,1178],g+24,(u,v)=>g+62+34*sqrt(max(0,1-((v-1142)/37)**2)),2,(u,v)=>min(u-500,800-u,36-abs(v-1142)));
      block(812,872,1108,1176,g+84,3,g+12,8);block(796,816,1130,1154,g+28,1,g+14);note('tanker',{x:500,X:872,z:1142,y:g,w:36});
      // Price board as a watchtower.
      block(1262,1290,1150,1184,g+190,1,g-20);block(1196,1356,1150,1184,g+330,1,g+120);note('pylon',{x:1276,z:1184,y:g+226,w:150,h:200});
      // Tanks in the cellar.
      for(const [x,tone] of [[640,3],[800,1],[960,3]])put([x-50,x+50,872,956],(u,v)=>pit-8,(u,v)=>pit+8+44*sqrt(max(0,1-((u-x)/46)**2)),tone,(u,v)=>min(46-abs(u-x),42-abs(v-914)));
      block(190,390,602,618,g+84,4,g-20);note('sign',{text:'GUTE FAHRT',x:290,z:618,y:g+52,side:'s',w:150});
      sag(170,390,g+4,300,620,g+4,34,4,-26);sag(260,180,g+4,560,120,g+4,30,4,-30);
      // Stacks of tyres, parked cars and plants.
      for(const [x,z,n] of [[1130,700,4],[1168,730,3],[1130,745,2],[400,760,4],[372,800,2]]){oval(x,z,24,24,g+17*n,1,g-6);note('tyres',{x,z,y:g,n});}
      car(420,900,g+3,2,false);car(1130,463,g+3,1,true);car(1000,1330,g+5,3,true);car(330,1330,g+5,2,true);car(1325,1010,g+3,3,false);
      for(let i=0;i<9;i++)if(i!==8)bush(340+i*112,1194,g+5,1+.2*(i%3));
      for(const [x,z,s] of [[110,660,1],[90,1000,1],[1480,540,.9],[180,140,1.1],[90,300,1]])tree(x,z,top(x,z)+2,s,4,5);
      for(const [x,z,s] of [[1490,130,1],[1400,190,1.1],[1500,260,.95],[1420,340,1],[1310,110,.9],[1500,420,1]])fir(x,z,top(x,z),s,4,5);
      for(const [x,z] of [[352,1180],[1230,960]])note('lamp',{x,z,y:g+5,s:1.25});
      for(const x of [560,650,950,1040])prop('barrel',x,978,21,45,g+40);
      for(const [x,z] of [[720,640],[1100,240],[880,300],[560,230],[1330,620]])prop('barrel',x,z,22,45,g+40);
      for(const [x,z] of [[880,660],[690,585],[1110,900],[230,900],[870,1070],[330,560]])prop('food',x,z,21,40,g+40);
      for(const [x,z] of [[720,985],[880,985]])prop('barrel',x,z,22,45,pit+20);
      prop('bottle',830,924,12,40,g+60);
    }
  };
  for(const d of Object.values(places))d.country=true;
  return places;
})();
Object.assign(region,country);

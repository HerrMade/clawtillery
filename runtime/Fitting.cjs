'use strict';
require('./Visuals.cjs');

const SIZE=256,GRID=3,WIDE=SIZE*GRID,MAP=320,RANGE=110;
const DISC=127*GRID,HEAD_FILL=.82,HEAD_LIFT=.12;
const SLOTS=['breed','fur','eyes','hat','body','outfit','personality','voice'],LAST=[7,7,5,11,3,4,3,3];
const MOODS=[[.1,.03,.05],[-.06,.06,-.04],[.05,-.04,.02],[-.1,.07,-.09]];
const GLOSS=[[26,.14],[10,.05],[110,1.5],[18,.06],[44,.9],[10,.05],[38,.24],[24,.1]];
const AIM=-.6,RISE=.13,HEAD_TURN=.16;

const unit=v=>{const s=1/Math.hypot(...v);return v.map(n=>n*s);};
const cross=(p,q)=>[p[1]*q[2]-p[2]*q[1],p[2]*q[0]-p[0]*q[2],p[0]*q[1]-p[1]*q[0]];
const RIGHT=[Math.sin(AIM),0,-Math.cos(AIM)];
const UP=[-Math.sin(RISE)*Math.cos(AIM),Math.cos(RISE),-Math.sin(RISE)*Math.sin(AIM)];
const BACK=[Math.cos(RISE)*Math.cos(AIM),Math.sin(RISE),Math.cos(RISE)*Math.sin(AIM)];
const KEY=unit([-.52,.6,.62]),FILL=unit([.79,.12,.6]);
const KEY_X=unit([KEY[2],0,-KEY[0]]),KEY_Y=cross(KEY,KEY_X);
const GLINT=unit([KEY[0],KEY[1],KEY[2]+1]),SPARK=unit([FILL[0],FILL[1]-.5,FILL[2]+1]);

const whole=(v,low,high)=>Number.isInteger(v)&&v>=low&&v<=high;
function valid(w){
  return !!w&&typeof w==='object'&&whole(w.ticket,1,0x7fffffff)&&whole(w.seed,2,17)
    &&(w.spin===undefined||whole(w.spin,0,15))
    &&Array.isArray(w.color)&&w.color.length===3&&w.color.every(v=>Number.isFinite(v)&&v>=0&&v<=1)
    &&Array.isArray(w.look)&&w.look.length===LAST.length&&w.look.every((v,i)=>whole(v,0,LAST[i]));
}

function framed(node,head){
  if(/^(mouth|fans|eye[LR]|pupil[LR])$/.test(node.name))return false;
  for(let n=node;n;n=n.parent)if(n===head)return true;
  return false;
}

function place(parts,origin){
  const total=parts.reduce((sum,p)=>sum+p.data.length/3,0);
  const view=new Float32Array(total),light=new Float32Array(total),normal=new Float32Array(total),paint=new Float32Array(total);
  const owner=new Uint16Array(total/9);
  let at=0;
  for(let index=0;index<parts.length;index++){
    const part=parts[index],{data,m,n}=part,tint=n.tint||[1,1,1];
    const [X,Y,Z]=[RIGHT,UP,BACK].map(a=>{
      const along=o=>a[0]*m[o]+a[1]*m[o+1]+a[2]*m[o+2];
      return [along(0),along(4),along(8),along(12)-a[0]*origin[0]-a[1]*origin[1]-a[2]*origin[2]];
    });
    const NX=cross(Y,Z),NY=cross(Z,X),NZ=cross(X,Y);
    const flip=X[0]*NX[0]+X[1]*NX[1]+X[2]*NX[2]<0?-1:1;
    part.start=at;
    owner.fill(index,at/9,(at+data.length/3)/9);
    for(let i=0;i<data.length;i+=9,at+=3){
      const x=data[i],y=data[i+1],z=data[i+2],a=data[i+3],b=data[i+4],c=data[i+5];
      const px=X[0]*x+X[1]*y+X[2]*z+X[3],py=Y[0]*x+Y[1]*y+Y[2]*z+Y[3],pz=Z[0]*x+Z[1]*y+Z[2]*z+Z[3];
      const s=RANGE/(RANGE-pz);
      view[at]=px*s;view[at+1]=py*s;view[at+2]=s;
      light[at]=px*KEY_X[0]+py*KEY_X[1]+pz*KEY_X[2];
      light[at+1]=px*KEY_Y[0]+py*KEY_Y[1]+pz*KEY_Y[2];
      light[at+2]=px*KEY[0]+py*KEY[1]+pz*KEY[2];
      const nx=NX[0]*a+NX[1]*b+NX[2]*c,ny=NY[0]*a+NY[1]*b+NY[2]*c,nz=NZ[0]*a+NZ[1]*b+NZ[2]*c;
      const size=flip/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
      normal[at]=nx*size;normal[at+1]=ny*size;normal[at+2]=nz*size;
      const red=data[i+6]*tint[0],green=data[i+7]*tint[1],blue=data[i+8]*tint[2];
      paint[at]=red*red;paint[at+1]=green*green;paint[at+2]=blue*blue;
    }
    part.end=at;
  }
  return {view,light,normal,paint,owner};
}

function circle(points,spans){
  let left=Infinity,right=-Infinity,low=Infinity,high=-Infinity;
  for(const {start,end} of spans)for(let i=start;i<end;i+=3){
    const x=points[i],y=points[i+1];
    if(x<left)left=x;
    if(x>right)right=x;
    if(y<low)low=y;
    if(y>high)high=y;
  }
  let x=(left+right)/2,y=(low+high)/2;
  for(let step=8;;step++){
    let far=0,fx=x,fy=y;
    for(const {start,end} of spans)for(let i=start;i<end;i+=3){
      const dx=points[i]-x,dy=points[i+1]-y,d=dx*dx+dy*dy;
      if(d>far){far=d;fx=points[i];fy=points[i+1];}
    }
    if(step===56)return [x,y,Math.sqrt(far)];
    x+=(fx-x)/step;y+=(fy-y)/step;
  }
}

function raster(points,size,depth,front){
  for(let t=0,i=0;i<points.length;t++,i+=9){
    const ax=points[i],ay=points[i+1],az=points[i+2];
    const bx=points[i+3],by=points[i+4],cx=points[i+6],cy=points[i+7];
    const area=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
    if(!(Math.abs(area)>1e-7))continue;
    const left=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)),right=Math.min(size-1,Math.floor(Math.max(ax,bx,cx)-.5));
    const top=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5)),bottom=Math.min(size-1,Math.floor(Math.max(ay,by,cy)-.5));
    if(left>right||top>bottom)continue;
    const ux=(cy-ay)/area,uy=(ax-cx)/area,vx=(ay-by)/area,vy=(bx-ax)/area;
    const du=points[i+5]-az,dv=points[i+8]-az,px=left+.5-ax;
    for(let y=top;y<=bottom;y++){
      const py=y+.5-ay;
      let u=px*ux+py*uy,v=px*vx+py*vy;
      for(let x=left,at=y*size+left;x<=right;x++,at++,u+=ux,v+=vx){
        if(u<-1e-6||v<-1e-6||u+v>1.000001)continue;
        const z=az+u*du+v*dv;
        if(z>depth[at]){
          depth[at]=z;
          if(front)front[at]=t;
        }
      }
    }
  }
}

function blocked(map,x,y,z){
  let sum=0;
  for(let j=-2;j<=2;j++){
    const row=Math.floor(y+1.5*j);
    if(row<0||row>=MAP)continue;
    for(let i=-2;i<=2;i++){
      const col=Math.floor(x+1.5*i);
      if(col>=0&&col<MAP&&map[row*MAP+col]>z)sum++;
    }
  }
  return sum/25;
}

const roll=x=>x<.62?x:.62+.38*(1-Math.exp((.62-x)/.38));

function compose(parts,{view,light,normal,paint,owner},front,map,reach,color){
  const out=new Uint8ClampedArray(4*SIZE*SIZE),cells=GRID*GRID,team=color.map(c=>c*c);
  const ids=new Int32Array(cells),hits=new Int32Array(cells),sumX=new Float64Array(cells),sumY=new Float64Array(cells);
  for(let y=0,o=0;y<SIZE;y++)for(let x=0;x<SIZE;x++,o+=4){
    const h=(x+.5)*2/SIZE-1,v=1-(y+.5)*2/SIZE,far=Math.sqrt(h*h+v*v);
    let seen=0,bare=cells,r=0,g=0,b=0;
    if(far<1.02)for(let j=0;j<GRID;j++)for(let i=0;i<GRID;i++){
      const sx=x*GRID+i,sy=y*GRID+j,t=front[sy*WIDE+sx];
      if(t<0)continue;
      let k=0;
      while(k<seen&&ids[k]!==t)k++;
      if(k===seen){ids[k]=t;hits[k]=0;sumX[k]=0;sumY[k]=0;seen++;}
      hits[k]++;sumX[k]+=sx+.5;sumY[k]+=sy+.5;bare--;
    }
    const dim=1-.34*Math.min(1,Math.max(0,(-v-.42)/.58));
    for(let k=0;k<seen;k++){
      const t=ids[k],q=t*9,part=parts[owner[t]],count=hits[k];
      const ax=view[q],ay=view[q+1],bx=view[q+3]-ax,by=view[q+4]-ay,cx=view[q+6]-ax,cy=view[q+7]-ay;
      const dx=sumX[k]/count-ax,dy=sumY[k]/count-ay,area=bx*cy-by*cx;
      const wb=(dx*cy-dy*cx)/area,wc=(bx*dy-by*dx)/area,wa=1-wb-wc;
      let nx=wa*normal[q]+wb*normal[q+3]+wc*normal[q+6];
      let ny=wa*normal[q+1]+wb*normal[q+4]+wc*normal[q+7];
      let nz=Math.abs(wa*normal[q+2]+wb*normal[q+5]+wc*normal[q+8]);
      const size=1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
      nx*=size;ny*=size;nz*=size;
      const lit=nx*KEY[0]+ny*KEY[1]+nz*KEY[2];
      const lx=wa*light[q]+wb*light[q+3]+wc*light[q+6];
      const ly=wa*light[q+1]+wb*light[q+4]+wc*light[q+7];
      const lz=wa*light[q+2]+wb*light[q+5]+wc*light[q+8];
      const open=lit>-.22?1-(part.eye?.4:.74)*blocked(map,lx,ly,lz+reach*(.03+.07*(1-lit))):0;
      const key=Math.max(0,(lit+.22)/1.22)*open,sky=.5+.5*ny;
      const fill=Math.max(0,nx*FILL[0]+ny*FILL[1]+nz*FILL[2]),rim=1-nz;
      const extra=part.glow+(part.fur?.35*rim*rim:0);
      const kick=1.7*rim*rim*rim*Math.max(0,.8*nx+.35*ny+.1);
      let shine=part.gloss[1]*Math.pow(Math.max(0,nx*GLINT[0]+ny*GLINT[1]+nz*GLINT[2]),part.gloss[0]);
      if(part.eye)shine+=.45*Math.pow(Math.max(0,nx*SPARK[0]+ny*SPARK[1]+nz*SPARK[2]),70);
      else shine*=open;
      const red=wa*paint[q]+wb*paint[q+3]+wc*paint[q+6];
      const green=wa*paint[q+1]+wb*paint[q+4]+wc*paint[q+7];
      const blue=wa*paint[q+2]+wb*paint[q+5]+wc*paint[q+8];
      r+=count*roll(dim*(red*(1.15*key+.25-.01*sky+.1*fill+extra)+shine)+kick*(team[0]+.05));
      g+=count*roll(dim*(green*(1.06*key+.18+.13*sky+.2*fill+extra)+.96*shine)+kick*(team[1]+.05));
      b+=count*roll(dim*(blue*(.92*key+.14+.26*sky+.27*fill+extra)+.88*shine)+kick*(team[2]+.05));
    }
    if(bare){
      const halo=Math.exp(-2.1*((h+.12)*(h+.12)+(v-.16)*(v-.16)));
      const edge=Math.min(1,Math.max(0,(far-.78)/.22));
      const ring=.34*Math.exp(-5.2*((h-.66)*(h-.66)+(v+.06)*(v+.06)))+.5*edge*edge*Math.max(0,.86*h-.5*v);
      const dusk=bare*(1-.35*Math.min(1,far*far));
      r+=dusk*(.0018+.007*halo+team[0]*ring);
      g+=dusk*(.0058+.066*halo+team[1]*ring);
      b+=dusk*(.0165+.098*halo+team[2]*ring);
    }
    const grain=.06711056*x+.00583715*y,spin=52.9829189*(grain-Math.floor(grain)),dither=spin-Math.floor(spin)-.5;
    out[o]=255*Math.sqrt(b/cells)+dither;
    out[o+1]=255*Math.sqrt(g/cells)+dither;
    out[o+2]=255*Math.sqrt(r/cells)+dither;
    out[o+3]=255*Math.min(1,Math.max(0,SIZE/2-far*SIZE/2));
  }
  return out;
}

function render({seed,color,look,spin=0}){
  const cat=globalThis.Art.createCat({seed,teamColor:color.slice(),ultra:true,
    look:Object.fromEntries(SLOTS.map((key,i)=>[key,look[i]]))});
  const head=cat.find('head'),mouth=cat.find('mouth'),[tilt,nod,smirk]=MOODS[look[6]];
  if(spin)cat.rot[1]+=spin*Math.PI/8;
  head.rot[0]+=tilt;head.rot[1]+=HEAD_TURN;head.rot[2]+=nod;
  if(mouth){mouth.rot[0]+=smirk;mouth.scale[2]*=1.08;}
  const parts=CT3D.Renderer.prototype._collect([cat]).map(({n,m})=>{
    const finish=n.userData.finish|0,eye=finish===2;
    return {n,m,data:n.mesh.data,fit:framed(n,head),gloss:GLOSS[finish]||GLOSS[0],eye,fur:finish===1,
      glow:(n.emissive||0)+(n.unlit?1:0)+(eye?.14:0),start:0,end:0};
  });
  const scene=place(parts,head.worldMatrix().slice(12,15)),{view,light}=scene;
  const [cx,cy,reach]=circle(view,parts.filter(p=>p.fit));
  if(!(reach>0&&reach<Infinity))throw new Error('Portrait has no head');
  const zoom=HEAD_FILL*DISC/reach,span=MAP/(3.8*reach);
  const lx=cx*KEY_X[0]+cy*KEY_X[1],ly=cx*KEY_Y[0]+cy*KEY_Y[1];
  for(let i=0;i<view.length;i+=3){
    view[i]=WIDE/2+(view[i]-cx)*zoom;
    view[i+1]=WIDE/2-HEAD_LIFT*DISC-(view[i+1]-cy)*zoom;
    light[i]=MAP/2+(light[i]-lx)*span;
    light[i+1]=MAP/2+(light[i+1]-ly)*span;
  }
  const front=new Int32Array(WIDE*WIDE).fill(-1),map=new Float32Array(MAP*MAP).fill(-1e9);
  raster(view,WIDE,new Float32Array(WIDE*WIDE),front);
  raster(light,MAP,map,null);
  return Buffer.from(compose(parts,scene,front,map,reach,color).buffer).toString('base64');
}

function answer(wish){
  if(!valid(wish))return null;
  let pixels='';
  try{pixels=render(wish);}catch{pixels='';}
  return {ticket:wish.ticket,pixels};
}

module.exports={answer,render};

'use strict';
// Every map has a pub and a hoarding at its edge. On the winter map both stood inside the big house, and so did the
// fir on the music box: a door hid half of the name, and the hoarding was never seen at all.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createView}=require('../runtime/Visuals.cjs');
// Map, side of the pub and colour of its tubes. The hoarding with the same colour is opposite.
const pubs=[['backyard',3,'ffd563'],['kitchen',1,'fc7f52'],['rooftops',2,'fc4e91'],['harbor',0,'60efd0'],['lounge',3,'f5bc63'],
  ['market',0,'f05c64'],['bath',1,'57e3d6'],['aquarium',1,'ed7fc1'],['winter',3,'ff635b'],['orbit',2,'77dfff'],['pirates',0,'fec764']];
const team=(name,color)=>({name,color,cats:['x','y']});
const edge=level=>{
  const sim=new CT.Sim({level,seed:476,teams:[team('a',[1,0,0]),team('b',[0,0,1])]}),view=createView(sim,'ultra'),nodes=[];
  view.update(1/60,sim,[],{});
  const walk=(n,on)=>{on||=/^(backdrop|panorama|Ultra diorama)$/.test(n.name);if(on&&n.mesh)nodes.push(n);n.children.forEach(c=>walk(c,on));};
  walk(view.root,false);
  // Corners of all triangles as seen from the board: right, up and towards the board.
  return side=>{
    const a=side*Math.PI/2,c=Math.cos(a),s=Math.sin(a),found=[];
    for(const n of nodes) {
      const m=n.worldMatrix(),v=n.mesh.data;
      for(let i=0;i<v.length;i+=27) {
        const p=[0,9,18].map(k=>{
          const [x,y,z]=[0,1,2].map(r=>m[r]*v[i+k]+m[4+r]*v[i+k+1]+m[8+r]*v[i+k+2]+m[12+r]);
          return [(x-800)*c-(z-800)*s,y,(x-800)*s+(z-800)*c];
        });
        // Only what stands beyond this edge of the board.
        if(p.every(q=>q[2]<-790))found.push({p,name:n.name,colour:[v[i+6]%2||+(v[i+6]>0),v[i+7]%2,v[i+8]%2]});
      }
    }
    return found;
  };
};
const middle=({p})=>[0,1,2].map(k=>(p[0][k]+p[1][k]+p[2][k])/3);
const covers=({p:[a,b,c]},[x,y,z])=>{
  const d=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]);
  if(Math.abs(d)<1e-6)return false;
  const u=((x-a[0])*(c[1]-a[1])-(c[0]-a[0])*(y-a[1]))/d,v=((b[0]-a[0])*(y-a[1])-(x-a[0])*(b[1]-a[1]))/d;
  return u>=0&&v>=0&&u+v<=1&&a[2]+u*(b[2]-a[2])+v*(c[2]-a[2])>z+30;
};
const share=(all,some)=>{
  const step=Math.max(1,Math.floor(some.length/150)),spots=some.filter((_,i)=>i%step===0).map(middle);
  return spots.filter(q=>!all.some(t=>covers(t,q))).length/spots.length;
};
for(const [level,side,hex] of pubs)test(`${level}: pub and hoarding can be read from the board`,t=>{
  const tube=hex.match(/../g).map(v=>parseInt(v,16)/255),look=edge(level);
  for(const [name,at] of [['pub',side],['hoarding',(side+2)%4]]) {
    const all=look(at),lit=all.filter(f=>f.colour.every((c,k)=>Math.abs(c-tube[k])<.004));
    assert.ok(lit.length>50,`${name}: ${lit.length} faces`);
    const free=share(all,lit);
    t.diagnostic(`${name} ${(100*free).toFixed(0)} %`);
    assert.ok(free>.6,`${name}: only ${(100*free).toFixed(0)} % in sight`);
  }
});
test('winter: the star of the fir on the music box is in sight',()=>{
  const look=edge('winter');let stars=0;
  for(let side=0;side<4;side++) {
    const all=look(side),star=all.filter(f=>f.name==='Tree topper');
    if(!star.length)continue;
    stars++;assert.ok(share(all,star)>.6,`side ${side}`);
  }
  assert.equal(stars,2);
});

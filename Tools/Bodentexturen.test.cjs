'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const list=text=>[...text.matchAll(/'([A-Za-z]+)'/g)].map(m=>m[1]).sort();
const grounds=list(/^grounds = (.+)$/m.exec(read('BuildMaterials.py'))[1]);
const walls=[.../^walls = (.+)$/m.exec(read('BuildMaterials.py'))[1].matchAll(/'(\w+)'/g)].map(m=>m[1]);

// Brightness and channel means of an 8 bit RGB PNG as produced by RenderSurfaces.py.
function luma(file){
 const data=fs.readFileSync(file),wide=data.readUInt32BE(16),high=data.readUInt32BE(20),size=data[25]===6?4:3,parts=[];
 assert.equal(data[24],8);assert.equal(data[28],0);
 for(let at=8;at<data.length;){const length=data.readUInt32BE(at);if(data.toString('latin1',at+4,at+8)==='IDAT')parts.push(data.subarray(at+8,at+8+length));at+=12+length;}
 const raw=zlib.inflateSync(Buffer.concat(parts)),row=wide*size,out=new Float32Array(wide*high),mean=[0,0,0];let last=new Uint8Array(row);
 for(let y=0;y<high;y++){
  const kind=raw[y*(row+1)],line=raw.subarray(y*(row+1)+1,(y+1)*(row+1));
  for(let i=0;i<row;i++){
   const a=i<size?0:line[i-size],b=last[i],c=i<size?0:last[i-size];let guess=0;
   if(kind===1)guess=a;else if(kind===2)guess=b;else if(kind===3)guess=a+b>>1;
   else if(kind===4){const p=a+b-c,x=Math.abs(p-a),v=Math.abs(p-b),z=Math.abs(p-c);guess=x<=v&&x<=z?a:v<=z?b:c;}
   line[i]=line[i]+guess&255;
  }
  for(let i=0;i<row;i++)if(i%size<3)mean[i%size]+=line[i]/(255*wide*high);
  for(let x=0;x<wide;x++)out[y*wide+x]=.3*line[x*size]+.59*line[x*size+1]+.11*line[x*size+2];
  last=line;
 }
 return {wide,high,out,mean};
}

// Mean step from each column or row to the next. The last entry is the step across the tile border.
function steps({wide,high,out}){
 const across=new Float64Array(wide),down=new Float64Array(high);
 for(let y=0;y<high;y++)for(let x=0;x<wide;x++){
  const here=out[y*wide+x];
  across[x]+=Math.abs(here-out[y*wide+(x+1)%wide])/high;
  down[y]+=Math.abs(here-out[(y+1)%high*wide+x])/wide;
 }
 return [across,down];
}

test('jede Bodentextur hat eine Szene, ein Farbziel und wird normal wiederholt',()=>{
 const render=read('RenderSurfaces.py');
 assert.equal(grounds.length,10);
 assert.deepEqual(list(/SCENES = \{([^}]+)\}/.exec(render)[1]),grounds);
 assert.deepEqual(list(/TARGET = \{([^}]+)\}/.exec(render)[1]),grounds);
 assert.match(read('BuildMaterials.py'),/TA_WRAP if relief or name in grounds else u\.TextureAddress\.TA_MIRROR/);
 const packed=list(/^\$Surfaces = (.+)$/m.exec(read('Package-Windows.ps1'))[1]);
 for(const name of grounds)assert.ok(packed.includes(name),name);
 assert.deepEqual(list(/^\$Surfaces \+= (.+)$/m.exec(read('Package-Windows.ps1'))[1]),grounds);
 const steep=text=>/^STEEP = ([\d.]+)/m.exec(text)[1];
 assert.equal(steep(render),steep(read('BuildMaterials.py')),'Relief wird mit einer anderen Steilheit gelesen als gespeichert');
});

for(const name of [...grounds.flatMap(name=>[name,name+'_Form']),...walls])test('Bodentextur '+name+' passt am Rand nahtlos aneinander',()=>{
 const image=luma(path.join(__dirname,'Surfaces',name+'.png'));
 // A relief that is not level on average would tilt the whole floor.
 const wall=walls.includes(name);
 if(wall||name.endsWith('_Form'))for(const side of [0,1])assert.ok(Math.abs(image.mean[side]-.5)<.004,name+' steht schief');
 // The material divides the brightness of a wall by this mean.
 if(wall)assert.ok(Math.abs(image.mean[2]-+/^WHITE = ([\d.]+)/m.exec(read('BuildMaterials.py'))[1])<.02,name+' '+image.mean);
 const size=wall?1024:2048;
 assert.equal(image.wide,size);assert.equal(image.high,size);
 for(const row of steps(image)){
  // A joint may lie on the border. It must then look like the joints inside the picture.
  const border=row.at(-1),inside=[...row.slice(0,-1)].sort((a,b)=>a-b),usual=inside[Math.floor(inside.length*.97)];
  assert.ok(border<=usual*1.15,`${name}: Sprung am Rand ${border.toFixed(2)}, innen ${usual.toFixed(2)}`);
 }
});

'use strict';
// Developer tool. Run ExportGear.cjs, render that folder with RenderGear.py, then
// node Tools/WeaponAtlas.cjs <render.png> [contact-sheet.png] with @napi-rs/canvas.
const fs=require('node:fs'),path=require('node:path');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
require('../runtime/Scene.cjs');
async function bake(file) {
 const ids=JSON.parse(fs.readFileSync(path.join(path.dirname(file),'order.json'),'utf8'));
 if(ids.length!==57||JSON.stringify(ids)!==JSON.stringify(CT.WEAPON_ORDER))throw Error('Gear order changed');
 const src=await loadImage(file),side=src.width/8;
 if(side<256||side*8!==src.height)throw Error('Use an 8x8 render at least 256 px per cell');
 const atlas=createCanvas(2048,2304),a=atlas.getContext('2d');
 const tile=createCanvas(512,512),g=tile.getContext('2d');
 const sheet=createCanvas(1400,700),s=sheet.getContext('2d');
 const seen=new Set();
 a.imageSmoothingQuality='high';s.fillStyle='#192644';s.fillRect(0,0,1400,700);
 const glow=(x,y,r,c)=>{
   let grad=g.createRadialGradient(x,y,.01,x,y,r);grad.addColorStop(0,c);grad.addColorStop(1,c+'00');
   g.fillStyle=grad;g.fillRect(x-r,y-r,2*r,2*r);
 };
 const star=(x,y,r,c)=>{
   glow(x,y,r*1.35,c);
   g.beginPath();for(let i=0;i<8;i++){const t=i*Math.PI/4,b=i%2?r*.25:r;g.lineTo(x+b*Math.cos(t),y+b*Math.sin(t))}
   g.closePath();g.fillStyle='#fffdeb';g.fill();
 };
 for(const [i,id] of ids.entries()){
   g.clearRect(0,0,512,512);
   g.save();g.scale(5.12,5.12);
   g.imageSmoothingQuality='high';
   g.shadowColor='#080c22';g.shadowBlur=14;g.shadowOffsetY=9;
   g.drawImage(src,(i%8)*side,Math.floor(i/8)*side,side,side,1,1,98,98);
   g.shadowColor='transparent';
   if(['milkBomb','hairball','tunaTnt'].includes(id)){
     const [x,y]=id==='milkBomb'?[32,12]:id==='hairball'?[32,11]:[32,9];star(x,y,10,'#ffb71c');
   }
   if(id==='dot'||id==='laserMissile'){
     const x=id==='dot'?81:80,y=id==='dot'?23:11;star(x,y,12,'#ff214f');
   }
   if(['teleport','nova','life','flap','sunbeam','royalClaw','saintBell','iceCannon','deflector'].includes(id)){
     const c=['life','royalClaw','saintBell','sunbeam'].includes(id)?'#ffe582':'#82faff';
     star(78,22,10,c);star(87,35,5,c);star(17,68,6,c);
   }
   if(id==='flamethrower'){
     for(const [c,x,y,w] of [['#ff4a26',79,31,1],['#ffb526',80,35,.75],['#fff9a3',80,40,.44]]){
      g.save();g.translate(x,y);g.scale(w,w);g.rotate(.26);
      g.beginPath();g.moveTo(-2,17);g.bezierCurveTo(-26,12,-7,0,-12,-12);g.lineTo(-4,-6);
      g.quadraticCurveTo(-6,-18,8,-25);g.bezierCurveTo(2,-4,23,9,-2,17);g.fillStyle=c;g.fill();g.restore();
     }
   }
   if(id==='jetpack')for(const [x,y] of [[37,85],[61,86]])glow(x,y,13,'#ff8324');
   g.restore();
   const rgba=g.getImageData(0,0,512,512).data, key=Buffer.from(rgba).toString('base64');
   if(seen.has(key)||!rgba.some((b,i)=>i%4===3&&b>244))throw Error('Empty or repeated: '+id);
   seen.add(key);
   for(const [x,y,n] of [[i%8*256,Math.floor(i/8)*256,256],[i%25*80,2048+Math.floor(i/25)*80,80]]){
    a.drawImage(tile,x,y,n,n);
   }
   s.drawImage(tile,i%10*140,Math.floor(i/10)*140,140,140);
 }
 const pixels=Buffer.from(a.getImageData(0,0,2048,2304).data);
 for(let i=0;i<pixels.length;i+=4){const red=pixels[i];pixels[i]=pixels[i+2];pixels[i+2]=red}
 fs.writeFileSync(path.join(__dirname,'../runtime/Showcase/arsenal.bgra'),pixels);
 if(process.argv[3])fs.writeFileSync(process.argv[3],sheet.toBuffer('image/png'));
 console.log(seen.size+' unique renders at both sizes');
}
bake(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1});

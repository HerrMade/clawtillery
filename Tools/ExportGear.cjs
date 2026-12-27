'use strict';
// Dump the 50 authored in-game models with their assembled accessory transforms.
const path=require('node:path'),fs=require('node:fs');
require('../runtime/Scene.cjs');
const dir=process.argv[2];fs.mkdirSync(dir,{recursive:true});
const order=CT.WEAPON_ORDER;
for(const id of order) {
 if(id==='skip')continue; // rendered separately as a crescent moon
 const model=Art.createWeapon(id),out=[];
 model.traverse(n=>{
   if(!n.visible||!n.mesh||n.alpha<.35)return;
   const a=n.mesh.data,m=n.worldMatrix(),c=n.tint||[1,1,1];
   for(let j=0;j<a.length;j+=9){
     for(const k of [0,3])for(let i=0;i<3;i++)
       out.push(m[i]*a[j+k]+m[4+i]*a[j+k+1]+m[8+i]*a[j+k+2]+(k?0:m[12+i]));
     for(let q=0;q<3;q++)out.push(a[j+q+6]*c[q]);
   }
 });
 if(!out.length||out.some(n=>!Number.isFinite(n)))throw Error(id);
 fs.writeFileSync(path.join(dir,id+'.mesh'),Buffer.from(Float32Array.from(out).buffer));
}
fs.writeFileSync(path.join(dir,'order.json'),JSON.stringify(order));
console.log('Exported '+order.length+' models');

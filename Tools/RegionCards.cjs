'use strict';
// node Tools/RegionCards.cjs <working directory>, then see RegionCards.py.
// Use the shipping scene, including the facades pass, and preserve local transforms.
const fs=require('node:fs'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const dir=path.resolve(process.argv[2]);
fs.mkdirSync(dir,{recursive:true});
const host=new Host(fs.mkdtempSync(path.join(dir,'mesh-')));
for(const level of Object.keys(CT.region)){
  host.frame({init:{level,seed:476,players:4,catsPerTeam:4,bots:4,voice:'off'},
    quality:'ultra',steps:0,width:1920,height:1080});
  const pack=[];
  for(const n of host.scene.view.ultraSet.sides[0].side.children){
    const file=level+'-'+pack.length+'.f32',a=n.mesh.data;
    fs.writeFileSync(path.join(dir,file),Buffer.from(a.buffer,a.byteOffset,a.byteLength));
    pack.push({name:n.name,pos:n.pos,file,emissive:n.emissive});
  }
  fs.writeFileSync(path.join(dir,level+'.json'),JSON.stringify(pack));
}

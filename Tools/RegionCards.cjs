'use strict';
// node Tools/RegionCards.cjs <working directory>, then see RegionCards.py.
// Use the shipping scene, including the facades pass, and preserve local transforms.
const fs=require('node:fs'),path=require('node:path');
const {Host}=require('../runtime/Host.cjs');
const dir=path.resolve(process.argv[2]);
fs.mkdirSync(dir,{recursive:true});
const host=new Host(fs.mkdtempSync(path.join(dir,'mesh-')));
for(const level of (process.argv.length>3?process.argv.slice(3):Object.keys(CT.region).filter(id=>!CT.region[id].country))){
  if(!Object.hasOwn(CT.region,level))throw new Error('Unknown venue');
  host.frame({init:{level,seed:476,players:4,catsPerTeam:4,bots:4,voice:'off'},
    quality:'ultra',steps:0,width:1920,height:1080});
  const pack=[];
  const view=host.scene.view, nodes=[...view.ultraSet.sides[0].side.children];
  if(view.courtyard){
    // On these two maps the landmark IS the playable ground, not a backdrop.
    nodes.push(...view.mesher.tiles.values(),...view.courtyard.root.children);
  }
  for(const n of nodes){
    if(!n.mesh?.data?.length)continue;
    const file=level+'-'+pack.length+'.f32',a=n.mesh.data;
    fs.writeFileSync(path.join(dir,file),Buffer.from(a.buffer,a.byteOffset,a.byteLength));
    const pos=view.courtyard?n.pos.map((v,i)=>v-(i===0?800:0)):n.pos;
    pack.push({name:n.name,pos,file,emissive:n.emissive});
  }
  fs.writeFileSync(path.join(dir,level+'.json'),JSON.stringify(pack));
}

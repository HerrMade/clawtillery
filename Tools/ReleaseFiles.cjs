'use strict';
// Maintainer build only. No signing material, profile or local player data goes in the package.
const fs=require('node:fs'),path=require('node:path');
const R=require('../runtime/Release.cjs');
// --verify FOLDER ID compares an unpacked release with its signed list. It never writes.
const verify=process.argv[2]==='--verify',[folder,id,out]=process.argv.slice(verify?3:2);
if(!verify&&(!/^20\d{6}-\d{6}$/.test(id)||path.basename(folder)!=='Clawtillery'||fs.existsSync(path.join(folder,R.NAME))))throw Error('Not a new release');
const files=[];
function collect(rel){
 for(const d of fs.readdirSync(path.join(folder,rel),{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
   const n=rel?rel+'/'+d.name:d.name;
   if(verify&&n===R.NAME)continue;
   if(d.isSymbolicLink()||!R.safeName(n)||/(^|\/)(?:Saved|Clawtillery\.json|\.env|[^/]+\.(?:pfx|pem|key|log))($|\/)/i.test(n))throw Error('Unapproved package file '+n);
   if(d.isDirectory()){collect(n);continue}
   if(!d.isFile())throw Error('Not regular');
   const file=path.join(folder,n),size=fs.statSync(file).size,fd=fs.openSync(file,'r'),buf=Buffer.alloc(R.BLOCK),list=[];
   try{
    for(let i=0;i<size;i+=R.BLOCK){
     const count=Math.min(size-i,R.BLOCK);
     if(fs.readSync(fd,buf,0,count,i)!==count)throw Error('Package changed');
     list.push(R.hash(buf.subarray(0,count)));
    }
   }finally{fs.closeSync(fd)}
   files.push([n,size,list]);
 }
}
if(verify){
 const faults=[];
 try{
  const signed=R.readLocal(path.resolve(folder));
  if(!signed)throw Error('Missing or unsigned '+R.NAME);
  if(signed.release!==id)throw Error(`Release ${signed.release} instead of ${id}`);
  collect('');
  const found=new Map(files.map(row=>[row[0],row]));
  for(const [n,size,list] of signed.files){
   const row=found.get(n);found.delete(n);
   if(!row)faults.push('Missing '+n);
   else if(row[1]!==size)faults.push(`Wrong size ${n} (${row[1]} instead of ${size} bytes)`);
   else if(row[2].join()!==list.join())faults.push('Modified '+n);
  }
  for(const n of found.keys())faults.push('Unexpected '+n);
 }catch(e){faults.push(e.message)}
 console.log(faults.length?faults.join('\n'):`Unpacked release ${id} is complete, ${files.length} files.`);
 process.exitCode=faults.length?1:0;
 return;
}
collect('');
const {BUILD}=require(path.join(folder,'ClawtilleryUE/runtime/Room.cjs'));
if(!BUILD)throw Error('Missing build hash');
fs.writeFileSync(out,JSON.stringify({format:'claw-win64-1',release:id,build:BUILD,files}),{flag:'wx'});

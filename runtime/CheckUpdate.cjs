'use strict';
// The update window next to the game asks one question per start, as one JSON line on stdin.
// Four fixed tasks. The game folder follows from the place of this file and a prepared copy is
// only known by its random name, so no caller chooses a path or a command.
// Signature, file list and swap stay in Release.cjs of the INSTALLED version. Nothing from a new package runs here.
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os');
const R=require('./Release.cjs');
const root=path.resolve(__dirname,'../..'),parent=path.dirname(root);
const LEAF=/^\.Claw-new-[\da-f]{24}$/,LIMIT=512*1024,MB=1024*1024;
// A cause the player can act on. Never contains a path.
class Refusal extends Error{}
const DENIED='Windows verweigert den Schreibzugriff. Bitte Ordnerrechte und Virenschutz prüfen.';
const CAUSES={ENOSPC:'Das Laufwerk ist voll.',EBUSY:'Ein anderes Programm sperrt eine Spieldatei.',
  EIO:'Das Laufwerk meldet einen Lese- oder Schreibfehler.',EPERM:DENIED,EACCES:DENIED,EROFS:DENIED};
function explain(e){
  return e instanceof Refusal?e.message:CAUSES[e?.code]??'Eine Datei ist unvollständig oder beschädigt.';
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Virus scanners hold fresh files for a moment. Same patience as the swap, up to ten seconds per file.
async function settle(base,names){
  for(const name of names){
    for(let retry=0;;retry++){
      try{fs.closeSync(fs.openSync(path.join(base,name),'r'));break}catch(e){
        if(!['EPERM','EACCES','EBUSY'].includes(e.code)||retry>=50)throw e;
        await sleep(200);
      }
    }
  }
}
async function room(dir,bytes,where){
  const disk=await fsp.statfs(dir),free=disk.bavail*disk.bsize;
  if(!(free>bytes))throw new Refusal(`Zu wenig Platz ${where}. Nötig sind ${Math.ceil(bytes/MB)} MB, frei sind ${Math.floor(free/MB)} MB.`);
}
async function installed(){
  await settle(root,[R.NAME]).catch(()=>{}); // readLocal decides
  const local=R.readLocal(root);
  if(!local)throw new Refusal('Die installierte Version lässt sich nicht prüfen. Bitte einmalig die vollständige ZIP in einen neuen Ordner entpacken.');
  return local;
}
function newer(local,target){
  if(target.release===local.release)throw new Refusal('Diese Version ist bereits installiert.');
  if(target.release<local.release)throw new Refusal('Das Paket ist älter als die installierte Version.');
}
async function staged(leaf,release){
  if(typeof leaf!=='string'||!LEAF.test(leaf))throw new Refusal('Diese Anfrage kennt der Prüfer nicht.');
  const local=await installed(),dir=path.join(parent,leaf);
  await settle(dir,[R.NAME]).catch(()=>{});
  const target=R.readLocal(dir);
  if(!target||target.release!==release)throw new Refusal('Die vorbereitete Kopie ist nicht mehr vollständig. Bitte das Update neu vorbereiten.');
  newer(local,target);
  return {dir,target};
}
const tasks={
  async local(){return {release:(await installed()).release}},
  // Before anything is unpacked: signature, version and space. The signed list becomes the only allowlist.
  async offer({manifest}){
    if(parent===root)throw new Refusal('Clawtillery liegt direkt auf dem Laufwerk. Bitte das Spiel zuerst in einen eigenen Ordner verschieben.');
    const local=await installed();
    let target;
    try{target=R.unpack(Buffer.from(manifest,'base64').toString('utf8'))}
    catch{throw new Refusal('Die Signatur des Pakets ist ungültig. Bitte Clawtillery-Win64.zip erneut laden.')}
    newer(local,target);
    await room(parent,target.total+160*MB,'neben dem Spielordner');
    await room(os.tmpdir(),fs.statSync(process.execPath).size+8*MB,'im Windows-Ordner Temp');
    return {parent,release:target.release,files:target.files};
  },
  async check({stage,release},step){
    const {dir,target}=await staged(stage,release);
    await settle(dir,target.files.map(row=>row[0]));
    let done=0;
    await R.validate(dir,target,bytes=>{done+=bytes;step(Math.floor(100*done/Math.max(1,target.total)))});
    return {release};
  },
  // Exactly the start used by the lobby. It copies this node.exe and the installed Release.cjs to Temp and
  // passes on process.ppid. Here that is the update window, which has to close before anything is renamed.
  // The copy then repeats the full validation, moves the profile, swaps, rolls back and restarts.
  async install({stage,release}){
    const {dir,target}=await staged(stage,release);
    const swap=Object.assign(Object.create(R.GuestUpdate.prototype),{base:root,stage:dir,remote:target,closed:false});
    try{await swap.install()}catch(e){swap.discard();throw e}
    return {release};
  }
};
async function answer(request,step=()=>{}){
  if(!Object.hasOwn(tasks,String(request?.t)))throw new Refusal('Diese Anfrage kennt der Prüfer nicht.');
  return tasks[request.t](request,step);
}
if(require.main===module){
  const say=(value,done)=>process.stdout.write(JSON.stringify(value)+'\n',done);
  const quit=()=>process.exit(3);
  let text='',asked=false;
  async function run(line){
    let last=-1,reply;
    try{reply={ok:await answer(JSON.parse(line),percent=>{if(percent!==last)say({progress:last=percent})})}}
    catch(e){
      reply={error:explain(e)};
      // Translations are local to the already installed game. The downloaded
      // archive never supplies code or display strings for its own verification.
      if(process.argv[2]==='--ui-en') reply=require('./UiEvents.cjs')(reply);
    }
    say(reply,()=>process.exit(reply.error?1:0));
  }
  process.stdout.on('error',quit);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data',part=>{
    if(asked)return;
    text+=part;
    const end=text.indexOf('\n');
    if(end<0){if(text.length>LIMIT)quit();return;}
    asked=true;
    run(text.slice(0,end).replace(/^﻿/,'')); // .NET sends a BOM when Windows uses UTF-8 as its code page
  });
  // The window closes its end to cancel or when it is gone. The helper never keeps running on its own.
  process.stdin.on('end',quit);
  process.stdin.on('error',quit);
}
module.exports={answer,explain};

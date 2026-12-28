'use strict';
// A host is a mirror, never a signer. The verification key travels with the game.
// No paths, commands or replacement key are chosen by either peer.
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os');
const {createHash,verify,constants,randomBytes}=require('node:crypto'),{spawn}=require('node:child_process');
const {promisify}=require('node:util'),{deflateRaw,inflateRawSync}=require('node:zlib');
const compress=promisify(deflateRaw),pin="-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAx4YxDqAz7+cgXbgn/BTZ\ncGjkosvejSyyf3a51KvFejkSFoWf9iDv49epkwx6TPF4Ys8a3pqow4UdtHX61Uo0\nRVYDw6pMOt3O/M+QeURWBo0pyGG1BVwuwvj4sFVKzE4ZZgFFrLgC7OvtRn3fghwb\n1Xz7/8CGJVFxV37fQwUk/PbxsgNql59+kDv1Qi5gGeY1F3I/pQEmaW6E5pToaPQW\nPWLvVfbEig63Aa1pDaFlHebtLYki4PqbQjrBvquigavDl/fctTApa+igIIdEGWmw\ntI7as0Go3TJkAd+q9zT17oLA5pisi0FWA0hsUpiydO7VIVcgby8+98UHc79XxPSu\n1xUTs6koYyCaeFzyuBaqqVuVO9UB/iWdCDbbkeHp5IMTuGXlDRcztBNn03IM41GI\nPTRrG10bdEcPsXHreH1rxVXpLBrLhjsMsGXZ6qHvNch+DqiU6N3k9PUTjkiLgm1Z\ncpfRkuv0jM8i2lnEQBvvvHRsXZjsiYJIA2jEv6DK3wbdAgMBAAE=\n-----END PUBLIC KEY-----";
const NAME='Clawtillery.release',BLOCK=256*1024,MAX=320*1024,VERSION=/^20\d{6}-\d{6}$/;
const root=path.resolve(__dirname,'../..'),hash=data=>createHash('sha256').update(data).digest('base64url');
function need(ok){if(!ok)throw new Error('Paketprüfung fehlgeschlagen.');}
// A cause the player can act on. Keep it below 98 characters, the game shows 160 of the whole message.
class Hint extends Error{}
const DENIED='Windows verweigert den Schreibzugriff. Bitte Ordnerrechte und Virenschutz prüfen.';
const CAUSES={ENOSPC:'Das Laufwerk ist voll.',EBUSY:'Ein anderes Programm sperrt eine Spieldatei.',
  EIO:'Das Laufwerk meldet einen Lese- oder Schreibfehler.',EPERM:DENIED,EACCES:DENIED,EROFS:DENIED};
function explain(e){
  if(!e)return 'Die Verbindung zum Gastgeber wurde unterbrochen.';
  return e instanceof Hint?e.message:CAUSES[e.code]??'Eine Datei ist unvollständig oder beschädigt.';
}
// Set by the helper when it had to go back to this version. Shown with the next offer.
const lastCause=String(process.env.CLAW_UPDATE_NOTE??'').slice(0,97);
delete process.env.CLAW_UPDATE_NOTE;
async function space(dir,bytes,where){
  const disk=await fsp.statfs(dir),free=disk.bavail*disk.bsize,MB=1024*1024;
  if(!(free>bytes))throw new Hint(`Zu wenig Platz ${where}. Nötig sind ${Math.ceil(bytes/MB)} MB, frei sind ${Math.floor(free/MB)} MB.`);
}
function safeName(s){
  return typeof s==='string'&&s.length>0&&s.length<=205&&!/^Clawtillery\.json$/i.test(s)&&s.toLowerCase()!==NAME.toLowerCase()&&!/(^|\/)Saved(\/|$)/i.test(s)&&
    s.split('/').every(n=>/^[A-Za-z0-9._ +()-]+$/.test(n)&&!/[. ]$/.test(n)&&!/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(n));
}
function unpack(envelope){
  need(typeof envelope==='string'&&envelope.length<=MAX);
  const outer=JSON.parse(envelope);
  need(typeof outer.data==='string'&&typeof outer.signature==='string'&&outer.signature.length===512);
  const data=Buffer.from(outer.data,'base64');
  need(outer.data===data.toString('base64')&&verify('sha256',data,{key:pin,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32},Buffer.from(outer.signature,'base64')));
  const m=JSON.parse(data.toString('utf8')), names=new Set(),blocks=[];
  need(m.format==='claw-win64-1'&&VERSION.test(m.release)&&/^[a-f0-9]{64}$/.test(m.build)&&Array.isArray(m.files)&&m.files.length<=2048);
  let total=0;
  for(const [name,size,values] of m.files){
    need(safeName(name)&&!names.has(name.toLowerCase())&&Number.isSafeInteger(size)&&size>=0&&Array.isArray(values)&&values.length===Math.ceil(size/BLOCK));
    names.add(name.toLowerCase());total+=size;
    for(const [i,digest] of values.entries()){
      need(typeof digest==='string'&&/^[\w-]{43}$/.test(digest));
      blocks.push({name,offset:i*BLOCK,length:Math.min(BLOCK,size-i*BLOCK),digest});
    }
  }
  for(const n of ['clawtilleryue.exe','clawtilleryue/runtime/host.cjs','clawtilleryue/runtime/release.cjs','clawtilleryue/runtime/node/node.exe','clawtilleryue/binaries/win64/clawtilleryue-win64-shipping.exe'])need(names.has(n));
  need(total<=2*1024**3&&blocks.length<9000);
  return {...m,blocks,total,envelope};
}
function at(base,relative){
  need(safeName(relative));
  const file=path.resolve(base,relative);
  need(file.startsWith(base+path.sep));
  return file;
}
function regular(base,name){
  let current=base;
  for(const s of ['',...name.split('/')]){
    current=path.join(current,s);
    const st=fs.lstatSync(current);
    need(!st.isSymbolicLink()&&(current===path.join(base,name)?st.isFile():st.isDirectory()));
  }
  return current;
}
function readLocal(base=root){
  try{
    const f=regular(base,NAME);need(fs.statSync(f).size<=MAX);
    return unpack(fs.readFileSync(f,'utf8'));
  }catch{return null;}
}
async function block(base,b){
  const h=await fsp.open(regular(base,b.name),'r');
  try{
    const buf=Buffer.alloc(b.length);
    need((await h.read(buf,0,b.length,b.offset)).bytesRead===b.length&&hash(buf)===b.digest);
    return buf;
  }finally{await h.close()}
}
// Every signed file is whole. The player's own files next to them do not matter here.
async function intact(base,release,step){
  for(const [name,size] of release.files)need(fs.statSync(regular(base,name)).size===size);
  for(const b of release.blocks){await block(base,b);step?.(b.length)}
}
async function validate(base,release,step){
  const names=new Set(release.files.map(row=>row[0]));names.add(NAME);
  async function walk(rel){
    for(const d of await fsp.readdir(path.join(base,rel),{withFileTypes:true})){
      const n=rel?rel+'/'+d.name:d.name;
      if(d.isDirectory()){need(!d.isSymbolicLink()&&safeName(n));await walk(n);}
      else need(d.isFile()&&names.delete(n));
    }
  }
  await walk('');need(!names.size);
  await intact(base,release,step);
}
function send(ws,data){
 return new Promise((ok,fail)=>{
   need(ws.readyState===1);
   ws.send(data,{compress:false},e=>e?fail(e):ok());
 });
}
const offers=new Set();
function serve(ws,m){
  need(offers.size<3);
  offers.add(ws);
  const timer=setTimeout(()=>ws.terminate(),25*60*1000);timer.unref();
  ws.once('close',()=>{clearTimeout(timer);offers.delete(ws)});
  ws.send(JSON.stringify({t:'release1',manifest:m.envelope}));
  let started=false;
  async function transmit(bits){
    for(const [i,b] of m.blocks.entries())if(bits[i>>3]&(1<<(i%8))){
      need(ws.readyState===1);
      // Verify each original chunk BEFORE sending it. Changed local files can never be served.
      const raw=await block(root,b),zip=await compress(raw,{level:1});
      await send(ws,zip);
    }
    await send(ws,JSON.stringify({t:'complete1'}));
  }
  return request=>{
    need(!started&&request?.t==='get1'&&typeof request.bits==='string');
    started=true;
    const bits=Buffer.from(request.bits,'base64');
    need(bits.length===Math.ceil(m.blocks.length/8));
    transmit(bits).catch(()=>ws.terminate());
  };
}
function writeBlock(stage,b,bytes){
 const fd=fs.openSync(regular(stage,b.name),'r+');
 try{need(fs.writeSync(fd,bytes,0,bytes.length,b.offset)===bytes.length)}finally{fs.closeSync(fd)}
}
function cleanup(stage,base,release,home=base){
 if(!stage||path.dirname(stage)!==path.dirname(base)||!/^\.Claw-new-[\da-f]{24}$/.test(path.basename(stage)))return;
 try{
   if(!fs.lstatSync(stage).isDirectory()||fs.lstatSync(stage).isSymbolicLink())return;
   // The copied profile only goes while the original is still the same.
   const copy=path.join(stage,'Clawtillery.json');
   try{if(fs.readFileSync(copy).equals(fs.readFileSync(regular(home,'Clawtillery.json'))))fs.unlinkSync(copy)}catch{}
   const dirs=new Set();
   for(const name of [NAME,...release.files.map(row=>row[0])]){
     try{fs.unlinkSync(regular(stage,name))}catch{}
     for(let dir=path.dirname(path.join(stage,name));dir!==stage&&dir.startsWith(stage+path.sep);dir=path.dirname(dir))dirs.add(dir);
   }
   for(const dir of [...dirs].sort((a,b)=>b.length-a.length))try{fs.rmdirSync(dir)}catch{}
   fs.rmdirSync(stage);
 }catch{} // No recursive deletion, leave unexpected files alone.
}
class GuestUpdate{
 constructor(ws,local,offer,fail,base=root){
   this.base=base;this.local=local;this.remote=unpack(offer);this.ws=ws;this.fail=fail;
   need(local&&this.remote.release>local.release);
   this.state='check';this.bytes=this.received=0;this.closed=false;this.missing=[];
   this.live=Date.now();
   this.scan().catch(e=>this.problem(e));
 }
 // Local disk work reports its own progress. A slow drive counts as alive, a stuck one does not.
 track(text,total){this.work={text,total,done:0};this.live=Date.now()}
 step(bytes){if(this.work)this.work.done+=bytes;this.live=Date.now()}
 status(){
   const work=this.work;
   const message=work?`${work.text} ${Math.min(99,Math.floor(100*work.done/Math.max(1,work.total)))} %`:{
    check:'Prüfe die signierte Version und lokale Dateien …',
    offer:(lastCause?`Letzter Versuch: ${lastCause} `:'')+'Eine neuere Spielversion ist verfügbar.',
    loading:'Fehlende Daten werden kopiert und geprüft …',ready:'Alle Dateien geprüft. Einstellungen bleiben erhalten.',
    restart:'Spiel wird neu gestartet. Auf langsamen Laufwerken dauert das etwas. Danach erneut beitreten.'}[this.state];
   return {state:'opening',update:this.state,message,localRelease:this.local.release,targetRelease:this.remote.release,
     receivedBytes:this.received,updateBytes:this.bytes};
 }
 // Without a cause the line is gone. Once everything has arrived, it is no longer needed.
 problem(e=this.cause){
   if(!this.closed&&(e||!this.verifying))this.fail(explain(e)+' Die bisherige Version bleibt erhalten. Bitte erneut beitreten.');
 }
 tick(){
   if(['ready','restart'].includes(this.state)||Date.now()-this.live<=(this.state==='offer'?600000:90000))return;
   this.problem(new Hint(this.state==='offer'?'Das Angebot ist abgelaufen.':this.work?'Das Laufwerk antwortet seit 90 Sekunden nicht.':
    'Seit 90 Sekunden kommen keine Daten vom Gastgeber.'));
 }
 close(){
   this.closed=true;
   if(this.state!=='restart'&&!this.busy)cleanup(this.stage,this.base,this.remote);
 }
 async scan(){
   const bits=Buffer.alloc(Math.ceil(this.remote.blocks.length/8));
   const previous=new Set(this.local.files.map(row=>row[0]));
   this.track('Prüfe die signierte Version und lokale Dateien …',this.remote.total);
   for(const [i,b] of this.remote.blocks.entries()){
     if(this.closed)return;
     this.step(b.length);
     // Never read a profile, configuration or any file outside the previous signed list.
     if(previous.has(b.name)){try{await block(this.base,b);continue}catch{}}
     this.bytes+=b.length;this.missing.push(i);bits[i>>3]|=1<<(i%8);
   }
   this.work=null;this.live=Date.now();this.bits=bits;this.state='offer';
 }
 action(action,quality){
   if(action==='download'&&this.state==='offer'){
     this.state='loading';this.busy=true;this.live=Date.now();
     this.prepare().catch(e=>this.problem(e)).finally(()=>this.idle());
   }else if(action==='install'&&this.state==='ready'&&!this.busy){
     this.busy=true;
     this.install(quality).catch(e=>{this.discard();this.problem(e)}).finally(()=>this.idle());
   }
 }
 // The helper never started, so its copies must not fill the drive with every attempt.
 discard(){
   if(!this.helper)return;
   for(const name of ['Swap.cjs','node.exe'])try{fs.unlinkSync(path.join(this.helper,name))}catch{}
   try{fs.rmdirSync(this.helper)}catch{}
 }
 idle(){this.busy=false;if(this.closed&&this.state!=='restart')cleanup(this.stage,this.base,this.remote)}
 async prepare(){
   const parent=path.dirname(this.base);
   // The old version only changes its folder name and stays as the way back. One more full copy is enough.
   await space(parent,this.remote.total+160*1024*1024,'neben dem Spielordner');
   await space(os.tmpdir(),fs.statSync(process.execPath).size+8*1024*1024,'im Windows-Ordner Temp');
   need(!this.closed);
   const dest=path.join(parent,'.Claw-new-'+randomBytes(12).toString('hex'));
   fs.mkdirSync(dest);this.stage=dest;
   for(const [name,size] of this.remote.files){
     const f=at(dest,name);
     fs.mkdirSync(path.dirname(f),{recursive:true});
     const h=fs.openSync(f,'wx');try{fs.ftruncateSync(h,size)}finally{fs.closeSync(h)}
   }
   this.track('Unveränderte Dateien werden kopiert …',this.remote.total-this.bytes);
   for(const [i,b] of this.remote.blocks.entries()){
     if(this.closed)return;
     if(!(this.bits[i>>3]&(1<<(i%8)))){writeBlock(dest,b,await block(this.base,b));this.step(b.length)}
   }
   need(!this.closed);
   fs.writeFileSync(path.join(dest,NAME),this.remote.envelope,{flag:'wx'});
   this.work=null;this.index=0;this.live=Date.now();
   await send(this.ws,JSON.stringify({t:'get1',bits:this.bits.toString('base64')})).catch(()=>{throw new Hint(explain())});
 }
 receive(buf,binary){
   try{this.take(buf,binary)}catch(e){this.cause=e;throw e} // the room only reports that it failed
 }
 take(buf,binary){
   need(this.state==='loading'&&this.index!==undefined&&!this.verifying);
   this.live=Date.now();
   if(binary){
     need(this.index<this.missing.length&&buf.length<BLOCK+4096);
     const b=this.remote.blocks[this.missing[this.index++]];
     const bytes=inflateRawSync(buf,{maxOutputLength:b.length});
     need(bytes.length===b.length&&hash(bytes)===b.digest);
     writeBlock(this.stage,b,bytes);this.received+=bytes.length;
   }else{
     need(this.index===this.missing.length&&JSON.parse(String(buf))?.t==='complete1');
     this.verifying=true;this.busy=true;
     this.track('Alle Dateien werden vor der Installation geprüft …',this.remote.total);
     validate(this.stage,this.remote,bytes=>this.step(bytes)).then(()=>{
       if(this.closed)return;
       this.work=null;this.state='ready';this.ws.close(1000);
     }).catch(e=>this.problem(e)).finally(()=>this.idle());
   }
 }
 async install(quality){
   need(this.base===root&&!this.closed);
   // Run the CURRENT local verifier from its own temporary directory so the game
   // folder can be renamed on Windows after UE and its bootstrapper have quit.
   const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Clawtillery-Install-'));
   this.helper=dir;
   const exe=path.join(dir,'node.exe'),app=path.join(dir,'Swap.cjs');
   fs.copyFileSync(process.execPath,exe,fs.constants.COPYFILE_EXCL);
   fs.copyFileSync(__filename,app,fs.constants.COPYFILE_EXCL);
   const child=spawn(exe,['--no-addons',app,this.base,path.basename(this.stage),String(process.ppid),this.remote.release],
     {windowsHide:true,detached:true,cwd:dir,stdio:'ignore',env:{...process.env,NODE_OPTIONS:'',NODE_PATH:'',CLAW_RESTART_LOW:quality==='low'?'1':'0',
       CLAW_RESTART_NATIVE:process.argv.includes('--claw-native')?'1':'0'}});
   await new Promise((ok,no)=>{child.once('spawn',ok);child.once('error',no)});
   child.unref();this.state='restart';
 }
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const LOCKED=['EPERM','EACCES','EBUSY'];
// Virus scanners and backups hold a file for a moment. That is no damage, so wait up to ten seconds.
async function unlocked(base,names){
  for(const name of names){
    for(let retry=0;;retry++){
      try{fs.closeSync(fs.openSync(regular(base,name),'r'));break}catch(e){
        if(!LOCKED.includes(e.code)||retry>=50)throw e;
        await sleep(200);
      }
    }
  }
}
// Windows refuses to open a running program for writing. Nothing is written here.
async function unused(base){
  for(const name of ['ClawtilleryUE.exe','ClawtilleryUE/Binaries/Win64/ClawtilleryUE-Win64-Shipping.exe','ClawtilleryUE/runtime/node/node.exe','ClawtilleryUE/runtime/ClawGuard.exe']){
    for(let retry=0;;retry++){
      try{fs.closeSync(fs.openSync(regular(base,name),'r+'));break}catch(e){
        if(e.code!=='EBUSY')break; // missing or protected, the rename decides
        if(retry>=50)throw Object.assign(new Hint('Aus dem Spielordner läuft noch ein weiteres Spiel oder ein Hilfsprogramm.'),{open:true});
        await sleep(200);
      }
    }
  }
}
async function move(from,to){
  for(let retry=0;;retry++){
    try{fs.renameSync(from,to);return}catch(e){
      if(!LOCKED.includes(e.code))throw e;
      if(retry>=50)throw new Hint('Ein anderes Programm hält den Spielordner offen. Bitte offene Fenster daraus schließen.');
      await sleep(200);
    }
  }
}
async function replace(base,leaf,pid,expected){
  need(path.isAbsolute(base)&&path.normalize(base)===base&&path.dirname(base)!==base&&/^\.Claw-new-[\da-f]{24}$/.test(leaf));
  const parent=path.dirname(base),stage=path.join(parent,leaf);
  need(path.dirname(stage)===parent&&stage!==base);
  // Wait for the process whose user confirmed installation, never stop other processes.
  // This comes first. During a long check Windows could give its number to another program,
  // and a failed check must not start the old version next to the closing one.
  if(pid){
    need(Number.isSafeInteger(pid)&&pid>0);
    for(let i=0;;i++){
      // Access denied does not prove a process exited. Never swap underneath an unconfirmed game.
      try{process.kill(pid,0)}catch(e){
        if(e.code==='ESRCH')break;
        throw Object.assign(new Hint('Windows konnte das Ende des Spiels nicht bestätigen. Schließe alle Spielfenster und versuche es erneut.'),{open:true});
      }
      if(i>=240)throw Object.assign(new Hint('Das Spiel wurde nicht rechtzeitig geschlossen.'),{open:true});
      await sleep(250);
    }
  }
  for(const dir of [base,stage])await unlocked(dir,[NAME]);
  const local=readLocal(base),target=readLocal(stage);
  need(local&&target&&target.release===expected&&target.release>local.release);
  await unlocked(stage,target.files.map(row=>row[0]));
  await validate(stage,target);
  await unused(base);
  const old=path.join(parent,'Clawtillery-Vorher-'+local.release+'-'+randomBytes(6).toString('hex'));
  need(!fs.existsSync(old)&&path.dirname(old)===parent&&readLocal(base)?.release===local.release);
  // Only the portable local profile crosses the directory boundary, after the last save.
  if(fs.existsSync(path.join(base,'Clawtillery.json'))){
    await unlocked(base,['Clawtillery.json']);
    const src=regular(base,'Clawtillery.json'),dst=path.join(stage,'Clawtillery.json');
    fs.copyFileSync(src,dst,fs.constants.COPYFILE_EXCL);
    need(fs.readFileSync(src).equals(fs.readFileSync(dst)));
  }
  await move(base,old);
  try{
    await move(stage,base);
    need(readLocal(base)?.release===expected);
    regular(base,'ClawtilleryUE.exe');
  }catch(e){
    try{
      if(fs.existsSync(base)&&!fs.existsSync(stage))await move(base,stage);
      await move(old,base);
    }catch{e.kept=old} // still whole, but under its backup name
    throw e;
  }
  return old;
}
// After a failed change only the old version may start, and only if every signed file is whole.
// The download is removed after that proof. There is no automatic second attempt.
async function recover(base,leaf,e){
  need(path.isAbsolute(base)&&path.normalize(base)===base&&path.dirname(base)!==base&&/^\.Claw-new-[\da-f]{24}$/.test(leaf));
  const home=e.kept??base,stage=path.join(path.dirname(base),leaf);
  need(path.dirname(home)===path.dirname(base)&&path.dirname(stage)===path.dirname(base)&&stage!==home&&stage!==base);
  let whole=false,locked=false;
  try{
    await unlocked(home,[NAME]);
    const release=readLocal(home);
    need(release);
    await unlocked(home,release.files.map(row=>row[0]));
    await intact(home,release);whole=true;
  }catch(why){locked=LOCKED.includes(why.code)}
  const target=whole&&readLocal(stage);
  if(target)cleanup(stage,base,target,home);
  const start=whole&&!e.open;
  return {home,start,text:['Clawtillery wurde nicht aktualisiert.','Ursache: '+explain(e),'',
    whole?'Die bisherige Version ist vollständig geprüft'+(start?' und startet gleich wieder.':'. Bitte das offene Spiel zuerst schließen.')
      :locked?'Die bisherige Version ist gerade gesperrt, ließ sich nicht prüfen und wird deshalb nicht gestartet.'
      :'Die bisherige Version ist nicht vollständig lesbar und wird deshalb nicht gestartet.',
    (e.kept?'Der Spielordner heißt jetzt: ':'Spielordner: ')+home,'Teams und Einstellungen stehen dort unverändert in Clawtillery.json.',
    ...(fs.existsSync(stage)?['Der Download belegt noch Platz und kann weg, sobald das Spiel wieder läuft: '+stage]:[]),'',
    whole?'Neuer Versuch: Ursache beheben und das Update noch einmal laden, im Menü über „Updates“ (U) oder über die Einladung des Gastgebers.'
      :locked?'Neuer Versuch: Virenschutz, Sicherung und offene Fenster beenden lassen, dann ClawtilleryUE.exe im Spielordner öffnen.'
      :'Neuer Versuch: Die vollständige ZIP in einen neuen Ordner entpacken und Clawtillery.json neben die neue ClawtilleryUE.exe kopieren.'].join('\r\n')};
}
// Shows the first file that can be written, Temp may be full while the game drive is not.
// With the BOM every text viewer gets the umlauts right.
function leaveNote(text,files,show){
  for(const note of files)try{
    fs.appendFileSync(note,(fs.existsSync(note)?'':String.fromCharCode(0xFEFF))+text+'\r\n\r\n');
    return show(note);
  }catch{}
}
// One-shot cleanup after a confirmed restart. Only remove the two helper copies if
// both their names and bytes match. No host paths or command text are accepted.
function finishRestart(){
 const note=process.env.CLAW_FINISH;
 delete process.env.CLAW_FINISH;
 if(!note)return;
 const [leaf,nodeHash,scriptHash,extra]=note.split(':');
 if(extra||!/^Clawtillery-Install-[A-Za-z0-9]{6}$/.test(leaf))return;
 const dir=path.join(os.tmpdir(),leaf);
 setTimeout(async()=>{
  try{
   const files=[regular(dir,'node.exe'),regular(dir,'Swap.cjs')];
   for(const [i,digest] of [nodeHash,scriptHash].entries()){
     need(fs.statSync(files[i]).size<=180*1024*1024&&hash(await fsp.readFile(files[i]))===digest);
   }
   for(const file of files)await fsp.unlink(file);
   await fsp.rmdir(dir);
  }catch{} // Sharing violation or unrelated files: leave them alone.
 },3500).unref();
}
if(require.main===module){
  const [base,leaf,pid,release,...args]=process.argv.slice(2);
  if(!/^[1-9]\d{0,8}$/.test(pid)||args.length||!VERSION.test(release)||!path.isAbsolute(base)||!/^\.Claw-new-[\da-f]{24}$/.test(leaf))process.exit(1);
  let home=base;
  // The game window is gone, so the note opens in the text viewer of Windows.
  const notes=[path.join(__dirname,'Fehler.txt'),path.join(path.dirname(base),'Clawtillery-Fehler.txt')];
  const tell=text=>leaveNote(text,notes,note=>{
    spawn(path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe'),[note],{detached:true,stdio:'ignore'}).on('error',()=>{}).unref();
  });
  const stuck=()=>{process.exitCode=2;tell('Clawtillery ließ sich nicht automatisch starten. Bitte ClawtilleryUE.exe selbst öffnen.\r\nSpielordner: '+home)};
  replace(base,leaf,Number(pid),release).catch(async e=>{
    process.exitCode=1;
    const old=await recover(base,leaf,e);
    tell(old.text);
    if(!old.start)return true;
    home=old.home;
    process.env.CLAW_UPDATE_NOTE=explain(e);
    await sleep(8000); // time to read before the old game covers the note
  }).then(stay=>{
    if(stay===true)return;
    const flags=process.env.CLAW_RESTART_LOW==='1'?['-ClawLow','-noraytracing','-windowed','-ResX=1920','-ResY=1080']:[];
    process.env.CLAW_FINISH=[path.basename(__dirname),hash(fs.readFileSync(process.execPath)),hash(fs.readFileSync(__filename))].join(':');
    if(!flags.length&&process.env.CLAW_RESTART_NATIVE==='1')flags.push('-ClawNative');
    delete process.env.CLAW_RESTART_LOW;
    delete process.env.CLAW_RESTART_NATIVE;
    const game=spawn(path.join(home,'ClawtilleryUE.exe'),flags,{cwd:home,detached:true,stdio:'ignore',windowsHide:false});
    game.on('error',stuck);game.unref();
  }).catch(stuck);
}
module.exports={finishRestart,readLocal,serve,GuestUpdate,unpack,hash,BLOCK,NAME,safeName,validate,replace,recover,leaveNote};

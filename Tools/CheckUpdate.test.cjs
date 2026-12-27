'use strict';
// Local fixtures with an own short-lived signer. No real installation, profile, key or game is touched.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),processes=require('node:child_process');
const {generateKeyPairSync,sign,constants,createHash}=require('node:crypto'),{EventEmitter}=require('node:events');
const {spawn}=processes;
const code=name=>fs.readFileSync(path.join(__dirname,'../runtime',name),'utf8');
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072});
const verifier=code('Release.cjs').replace(/pin="[^"]+";/,'pin='+JSON.stringify(publicKey.export({type:'spki',format:'pem'}).trim())+';');
assert.notEqual(verifier,code('Release.cjs'));
const older='20261224-120000',first='20261225-180000',last='20261226-090000',BLOCK=256*1024;
const runtime='ClawtilleryUE/runtime/',helper=runtime+'CheckUpdate.cjs',host=runtime+'Host.cjs',leaf='.Claw-new-'+'a1'.repeat(12);
function write(dir,release){
 const files=[];
 for(const [name,bytes] of Object.entries({
  'ClawtilleryUE.exe':Buffer.from('fixture'),[runtime+'Release.cjs']:Buffer.from(verifier),[helper]:Buffer.from(code('CheckUpdate.cjs')),
  [host]:Buffer.from(release),[runtime+'node/node.exe']:Buffer.from('node fixture'),
  'ClawtilleryUE/Binaries/Win64/ClawtilleryUE-Win64-Shipping.exe':Buffer.from('UE fixture'),
  'art/empty':Buffer.alloc(0),'art/speech':Buffer.alloc(2*BLOCK+7,51)
 })){
  const f=path.join(dir,name),list=[];
  fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,bytes);
  for(let i=0;i<bytes.length;i+=BLOCK)list.push(createHash('sha256').update(bytes.subarray(i,i+BLOCK)).digest('base64url'));
  files.push([name,bytes.length,list]);
 }
 const data=Buffer.from(JSON.stringify({format:'claw-win64-1',release,build:'c'.repeat(64),files}));
 const envelope=JSON.stringify({data:data.toString('base64'),signature:sign('sha256',data,{key:privateKey,
  padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}).toString('base64')});
 fs.writeFileSync(path.join(dir,'Clawtillery.release'),envelope);
 return {files,envelope,manifest:Buffer.from(envelope).toString('base64')};
}
function setup(t){
 const temp=fs.realpathSync(os.tmpdir()),home=fs.mkdtempSync(path.join(temp,'Clawtillery-Unit-'));
 t.after(()=>{if(path.dirname(home)===temp&&path.basename(home).startsWith('Clawtillery-Unit-'))fs.rmSync(home,{recursive:true,force:true,maxRetries:5})});
 const base=path.join(home,'Spiel für Gäste'),stage=path.join(home,leaf);
 write(base,first);
 return {home,base,stage,load:()=>require(path.join(base,helper))};
}
const says=text=>e=>{assert.match(e.message,text);return true};
test('the installed version is only reported with a valid signature',async t=>{
 const x=setup(t),{answer}=x.load();
 assert.deepEqual(await answer({t:'local'}),{release:first});
 fs.writeFileSync(path.join(x.base,'Clawtillery.release'),'{}');
 await assert.rejects(answer({t:'local'}),says(/installierte Version/));
});
test('a package is offered with its signed list only when it is newer',async t=>{
 const x=setup(t),{answer}=x.load(),next=write(path.join(x.home,'neu'),last);
 assert.deepEqual(await answer({t:'offer',manifest:next.manifest}),{parent:x.home,release:last,files:next.files});
 await assert.rejects(answer({t:'offer',manifest:write(path.join(x.home,'gleich'),first).manifest}),says(/bereits installiert/));
 await assert.rejects(answer({t:'offer',manifest:write(path.join(x.home,'alt'),older).manifest}),says(/älter/));
 const forged=JSON.parse(next.envelope);forged.signature='A'.repeat(512);
 for(const manifest of [Buffer.from(JSON.stringify(forged)).toString('base64'),'',undefined,'AAAA'])
  await assert.rejects(answer({t:'offer',manifest}),says(/Signatur/));
 t.mock.method(fs.promises,'statfs',async()=>({bavail:1,bsize:1}));
 await assert.rejects(answer({t:'offer',manifest:next.manifest}),says(/Zu wenig Platz neben dem Spielordner/));
 assert.equal(fs.existsSync(x.stage),false);
});
test('the unpacked copy is read back completely, extra, changed and missing files are refused',async t=>{
 const x=setup(t),{answer}=x.load(),steps=[],ask={t:'check',stage:leaf,release:last};
 await assert.rejects(answer(ask),says(/neu vorbereiten/));
 write(x.stage,last);
 assert.deepEqual(await answer(ask,percent=>steps.push(percent)),{release:last});
 assert.equal(steps.at(-1),100);assert.deepEqual(steps,[...steps].sort((a,b)=>a-b));
 await assert.rejects(answer({...ask,release:first}),says(/neu vorbereiten/));
 const extra=path.join(x.stage,'unexpected.dll');
 fs.writeFileSync(extra,'fixture');await assert.rejects(answer(ask));fs.unlinkSync(extra);
 fs.writeFileSync(path.join(x.stage,host),'x'.repeat(last.length));await assert.rejects(answer(ask));
 fs.unlinkSync(path.join(x.stage,host));await assert.rejects(answer(ask));
 assert.equal(fs.readFileSync(path.join(x.base,host),'utf8'),first);
});
test('only fixed tasks and generated folder names are accepted',async t=>{
 const x=setup(t),{answer}=x.load();
 for(const request of [null,'local',{},{t:'constructor'},{t:'run',file:'calc.exe'}])await assert.rejects(answer(request),says(/kennt der Prüfer nicht/));
 for(const stage of [undefined,'','..','../'+leaf,leaf+'/..',leaf.toUpperCase(),x.stage,[leaf]])
  for(const task of ['check','install'])await assert.rejects(answer({t:task,stage,release:last}),says(/kennt der Prüfer nicht/));
});
// The spawn double has to be in place before Release.cjs of this fixture is loaded.
function doubles(t,x,event,value){
 const dir=path.join(x.home,'Clawtillery-Install-abc123'),copies=[],starts=[];
 t.mock.method(processes,'spawn',(...args)=>{
  starts.push(args);
  const child=Object.assign(new EventEmitter(),{unref(){this.free=true}});
  setImmediate(()=>child.emit(event,value));
  return child;
 });
 const {answer}=x.load();
 t.mock.method(fs,'mkdtempSync',()=>{fs.mkdirSync(dir);return dir});
 t.mock.method(fs,'copyFileSync',(from,to)=>{copies.push([from,to]);fs.writeFileSync(to,'copy')});
 return {answer,dir,copies,starts};
}
test('installing starts a copy of the installed verifier which waits for the update window',async t=>{
 const x=setup(t),{answer,dir,copies,starts}=doubles(t,x,'spawn');
 write(x.stage,last);
 assert.deepEqual(await answer({t:'install',stage:leaf,release:last}),{release:last});
 const exe=path.join(dir,'node.exe'),app=path.join(dir,'Swap.cjs');
 assert.deepEqual(copies,[[process.execPath,exe],[path.join(x.base,runtime,'Release.cjs'),app]]);
 assert.equal(starts.length,1);
 const [file,args,options]=starts[0];
 assert.equal(file,exe);
 assert.deepEqual(args,['--no-addons',app,x.base,leaf,String(process.ppid),last]);
 assert.equal(options.detached,true);assert.equal(options.cwd,dir);assert.equal(options.env.NODE_OPTIONS,'');
 assert.equal(options.env.CLAW_RESTART_LOW,'0');
 assert.equal(fs.readFileSync(path.join(x.base,host),'utf8'),first);
});
test('a swap that could not start leaves no copies and keeps the prepared update',async t=>{
 const x=setup(t),{answer,dir}=doubles(t,x,'error',Object.assign(Error('denied'),{code:'EACCES'}));
 write(x.stage,last);
 await assert.rejects(answer({t:'install',stage:leaf,release:last}),e=>e.code==='EACCES');
 assert.equal(fs.existsSync(dir),false);
 assert.deepEqual(await answer({t:'check',stage:leaf,release:last}),{release:last});
});
function talk(x,input,end){
 return new Promise((ok,no)=>{
  const child=spawn(process.execPath,['--no-addons',path.join(x.base,helper)],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  let out='';
  child.stdout.setEncoding('utf8').on('data',part=>{out+=part});
  child.stdin.on('error',()=>{});
  child.once('error',no).once('close',status=>ok({status,lines:out.split('\n').filter(Boolean).map(line=>JSON.parse(line))}));
  child.stdin.write(input);
  if(end)child.stdin.end();
 });
}
test('the helper answers one line, reports progress and ends with its window',async t=>{
 const x=setup(t);
 assert.deepEqual(await talk(x,'﻿{"t":"local"}\n'),{status:0,lines:[{ok:{release:first}}]});
 write(x.stage,last);
 const {status,lines}=await talk(x,JSON.stringify({t:'check',stage:leaf,release:last})+'\n');
 assert.equal(status,0);assert.deepEqual(lines.at(-1),{ok:{release:last}});assert.deepEqual(lines.at(-2),{progress:100});
 const refused=await talk(x,'{"t":"other"}\n');
 assert.equal(refused.status,1);assert.match(refused.lines[0].error,/kennt der Prüfer nicht/);
 assert.deepEqual(await talk(x,'{"t":"local"}',true),{status:3,lines:[]});
 assert.deepEqual(await talk(x,'x'.repeat(600*1024)),{status:3,lines:[]});
});

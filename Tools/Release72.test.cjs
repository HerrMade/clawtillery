'use strict';
// Entirely local test signer. Never opens a real installation, profile or signing key.
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {generateKeyPairSync,sign,constants}=require('node:crypto'),{EventEmitter}=require('node:events');
const {deflateRawSync}=require('node:zlib');
const source=fs.readFileSync(path.join(__dirname,'../runtime/Release.cjs'),'utf8');
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072});
const pin=publicKey.export({type:'spki',format:'pem'}).trim();
const verifier=source.replace(/pin="[^"]+";/,'pin='+JSON.stringify(pin)+';');
assert.notEqual(source,verifier);
const first='20261225-180000',last='20261226-090000';
const runtime='ClawtilleryUE/runtime/',entry=runtime+'Release.cjs',game=runtime+'Host.cjs';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(cond){
 for(let i=0;i<800;i++){if(cond())return;await delay(5)}
 throw Error('local timeout');
}
function seal(m){
 const bytes=Buffer.from(JSON.stringify(m));
 return JSON.stringify({data:bytes.toString('base64'),signature:sign('sha256',bytes,{key:privateKey,
  padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}).toString('base64')});
}
function pair(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'Clawtillery-Unit-'));
 t.after(()=>{if(path.dirname(home)===path.normalize(os.tmpdir())&&path.basename(home).startsWith('Clawtillery-Unit-'))fs.rmSync(home,{recursive:true,force:true})});
 const base=path.join(home,'Gast'),host=path.join(home,'Wirt');
 fs.mkdirSync(path.join(host,runtime),{recursive:true});
 fs.writeFileSync(path.join(host,entry),verifier);
 const R=require(path.join(host,entry)),profile=path.join(base,'Clawtillery.json');
 function generate(dir,release){
  const files=[];
  for(const [name,bytes] of Object.entries({
   'ClawtilleryUE.exe':Buffer.from('fixture'),[entry]:Buffer.from(verifier),
   [game]:Buffer.from(release),[runtime+'node/node.exe']:Buffer.from('node fixture'),
   'ClawtilleryUE/Binaries/Win64/ClawtilleryUE-Win64-Shipping.exe':Buffer.from('UE fixture'),
   'art/empty':Buffer.alloc(0),'art/speech':Buffer.alloc(2*R.BLOCK+7,51)
  })){
   const f=path.join(dir,name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,bytes);
   const blocks=[];for(let i=0;i<bytes.length;i+=R.BLOCK)blocks.push(R.hash(bytes.subarray(i,i+R.BLOCK)));
   files.push([name,bytes.length,blocks]);
  }
  fs.writeFileSync(path.join(dir,R.NAME),seal({format:'claw-win64-1',release,build:'c'.repeat(64),files}));
  const m=R.readLocal(dir);assert.equal(m?.release,release);return m;
 }
 const local=generate(base,first),target=generate(host,last);
 fs.writeFileSync(profile,'{"team":"Gast","mix":true}');
 fs.writeFileSync(path.join(host,'Clawtillery.json'),'{"team":"Geheim"}');
 let packet,guest,errors=0;
 const ws=Object.assign(new EventEmitter(),{readyState:1,
  send(data,opts,done){
   if(!done){packet=JSON.parse(data);return;}
   if(ws.broken)return;
   setImmediate(()=>{try{guest.receive(data,Buffer.isBuffer(data));done()}catch(e){done(e)}});
  },
  terminate(){this.broken=true;this.emit('close')},
  close(){this.emit('close')}
 });
 const get=R.serve(ws,target);
 assert.equal(packet.t,'release1');assert.equal(packet.manifest,target.envelope);
 const requests=[];
 const client={readyState:1,send(data,opts,done){requests.push(JSON.parse(data));done()},close(){ws.close()}};
 guest=new R.GuestUpdate(client,local,packet.manifest,()=>{errors++;guest.close()},base);
 t.after(()=>{guest.close();ws.close()});
 return {base,profile,host,ws,R,get,guest,local,target,requests,errors:()=>errors,async download(){
   await wait(()=>guest.state==='offer');guest.action('download');guest.action('download');
   await wait(()=>requests.length);assert.equal(requests.length,1);return requests[0];
 }};
}
test('only changed blocks cross the connection, install saves the last local profile and rolls back by folder',async t=>{
 const x=pair(t),{R,base,profile,guest:g}=x;
 g.action('install');await wait(()=>g.state==='offer');
 assert.equal(g.bytes,last.length);assert.equal(x.requests.length,0);assert.equal(g.stage,undefined);
 x.get(await x.download());await wait(()=>g.state==='ready'&&!g.busy);
 assert.equal(g.received,g.bytes);assert.equal(x.errors(),0);assert.equal(R.readLocal(base).release,first);
 assert.equal(fs.existsSync(path.join(g.stage,'Clawtillery.json')),false);
 const bytes=Buffer.from('{"name":"Ölprinz","team":["Miezi"],"volume":0.65}\r\n');
 fs.writeFileSync(profile,bytes);
 const backup=await R.replace(base,path.basename(g.stage),0,last);
 assert.deepEqual(fs.readFileSync(profile),bytes);assert.deepEqual(fs.readFileSync(path.join(backup,'Clawtillery.json')),bytes);
 assert.equal(R.readLocal(base).release,last);assert.equal(R.readLocal(backup).release,first);
 assert.equal(fs.readFileSync(path.join(base,game),'utf8'),last);
});
test('unknown signature, malformed file list, private files and downgrades are rejected',t=>{
 const {R,local,target,base}=pair(t);
 const envelope=JSON.parse(target.envelope);envelope.signature='A'.repeat(512);
 assert.throws(()=>R.unpack(JSON.stringify(envelope)));
 assert.throws(()=>require('../runtime/Release.cjs').unpack(target.envelope));
 for(const name of ['Clawtillery.json','../profile','C:/Windows','\\\\host\\share','run:stream','CON.exe','Saved/user.ini','A/../B','A/a.','clawtilleryUE.exe']){
  const {format,build,release,files}=target;
  assert.throws(()=>R.unpack(seal({format,build,release,files:[...files,[name,0,[]]]})),name);
 }
 assert.throws(()=>new R.GuestUpdate({},target,local.envelope,()=>{},base));
 assert.throws(()=>new R.GuestUpdate({},local,local.envelope,()=>{},base));
});
test('cancellation and a corrupt or incomplete packet never replace an installed file',async t=>{
 const x=pair(t),g=x.guest;await x.download();
 assert.throws(()=>g.receive('{"t":"complete1"}',false));
 assert.throws(()=>g.receive(deflateRawSync(Buffer.from(first)),true));
 g.close();await wait(()=>!fs.existsSync(g.stage));
 assert.equal(x.R.readLocal(x.base).release,first);assert.equal(fs.readFileSync(path.join(x.base,game),'utf8'),first);
});
test('a modified host block is refused before sending',async t=>{
 const x=pair(t);fs.writeFileSync(path.join(x.host,game),'untrusted');
 x.get(await x.download());await wait(()=>x.ws.broken);
 assert.equal(x.guest.received,0);assert.equal(x.R.readLocal(x.base).release,first);
});
test('a file injected after download prevents the swap',async t=>{
 const x=pair(t),g=x.guest;x.get(await x.download());await wait(()=>g.state==='ready'&&!g.busy);
 const extra=path.join(g.stage,'unexpected.dll');fs.writeFileSync(extra,'fixture');
 await assert.rejects(x.R.replace(x.base,path.basename(g.stage),0,last));
 assert.equal(x.R.readLocal(x.base).release,first);fs.unlinkSync(extra);
});
test('failure at the second rename restores the old game at its original path',async t=>{
 const x=pair(t),g=x.guest;x.get(await x.download());await wait(()=>g.state==='ready'&&!g.busy);
 const rename=fs.renameSync;
 t.mock.method(fs,'renameSync',function(a,b){if(a===g.stage&&b===x.base)throw Error('locked');return rename(a,b)});
 await assert.rejects(x.R.replace(x.base,path.basename(g.stage),0,last),/locked/);
 assert.equal(x.R.readLocal(x.base).release,first);assert.equal(fs.readFileSync(path.join(x.base,game),'utf8'),first);
 assert.equal(JSON.parse(fs.readFileSync(x.profile)).team,'Gast');
});

test('guest recovery verifies every old file before allowing a restart',async t=>{
 const x=pair(t),g=x.guest
 x.get(await x.download());await wait(()=>g.state==='ready'&&!g.busy)
 const old=fs.readFileSync(x.profile)
 const leaf=path.basename(g.stage)
 const running=await x.R.recover(x.base,leaf,{open:true,code:'EBUSY'})
 assert.equal(running.start,false)
 assert.match(running.text,/sperrt/)
 assert.equal(fs.existsSync(g.stage),false)
 assert.deepEqual(fs.readFileSync(x.profile),old)
 const restored=await x.R.recover(x.base,leaf,{code:'EACCES'})
 assert.equal(restored.start,true)
 assert.match(restored.text,/Schreibzugriff/)
 // The update window needs no invitation, so the advice has to fit both ways.
 assert.match(restored.text,/Updates.*\(U\).*Einladung/)
 fs.writeFileSync(path.join(x.base,game),'altered')
 const broken=await x.R.recover(x.base,leaf,{code:'ENOSPC'})
 assert.equal(broken.start,false)
 assert.match(broken.text,/voll/)
 assert.deepEqual(fs.readFileSync(x.profile),old)
 await assert.rejects(x.R.recover(x.base,'../invalid',{}))
})
test('running out of disk space is reported before staging',async t=>{
 const x=pair(t),g=x.guest
 await wait(()=>g.state==='offer')
 let message=''
 const fail=g.fail
 g.fail=msg=>{message=msg;fail(msg)}
 t.mock.method(fs.promises,'statfs',async()=>({bavail:1,bsize:1}))
 g.action('download')
 await wait(()=>x.errors()>0)
 assert.match(message,/Zu wenig Platz/)
 assert.equal(g.stage,undefined)
 assert.equal(x.requests.length,0)
 assert.equal(x.R.readLocal(x.base).release,first)
})
test('copy and verification heartbeats refresh the timeout on local drives',async t=>{
 const x=pair(t),g=x.guest
 await wait(()=>g.state==='offer')
 const time=Date.now(); let elapsed=0
 t.mock.method(Date,'now',()=>time+elapsed)
 g.state='loading';g.track('Kopieren',4)
 for(let i=1;i<=3;i++){
   elapsed+=80000;g.tick();assert.equal(x.errors(),0);g.step(1)
   assert.match(g.status().message,new RegExp((25*i)+' %'))
 }
 elapsed+=91000;g.tick();assert.equal(x.errors(),1)
})
// Another program holds these files. The number says how many attempts to open each one fail.
function lock(t,files){
 for(const [owner,name] of [[fs,'openSync'],[fs,'copyFileSync'],[fs.promises,'open']]){
  const real=owner[name]
  t.mock.method(owner,name,(file,...rest)=>{
   if(files[file]-->0)throw Object.assign(Error('locked'),{code:'EBUSY'})
   return real(file,...rest)
  })
 }
}
const hurry=t=>t.mock.method(globalThis,'setTimeout',job=>setImmediate(job))
test('files that are only locked for a moment neither stop the swap nor lose the profile',async t=>{
 const x=pair(t),g=x.guest
 x.get(await x.download());await wait(()=>g.state==='ready'&&!g.busy)
 const bytes=fs.readFileSync(x.profile)
 hurry(t);lock(t,{[path.join(g.stage,game)]:3,[x.profile]:3})
 const backup=await x.R.replace(x.base,path.basename(g.stage),0,last)
 assert.equal(x.R.readLocal(x.base).release,last)
 assert.deepEqual(fs.readFileSync(x.profile),bytes)
 assert.deepEqual(fs.readFileSync(path.join(backup,'Clawtillery.json')),bytes)
})
test('a locked old version is not called damaged and starts once it could be checked',async t=>{
 const x=pair(t),g=x.guest
 x.get(await x.download());await wait(()=>g.state==='ready'&&!g.busy)
 const leaf=path.basename(g.stage),old=fs.readFileSync(x.profile),held={[path.join(x.base,game)]:Infinity}
 hurry(t);lock(t,held)
 const blocked=await x.R.recover(x.base,leaf,{code:'EPERM'})
 assert.equal(blocked.start,false)
 assert.match(blocked.text,/gerade gesperrt/)
 assert.doesNotMatch(blocked.text,/vollständige ZIP/)
 assert.ok(blocked.text.includes(g.stage),'the remaining download is named')
 assert.equal(fs.existsSync(g.stage),true)
 held[path.join(x.base,game)]=3
 const free=await x.R.recover(x.base,leaf,{code:'EPERM'})
 assert.equal(free.start,true)
 assert.equal(fs.existsSync(g.stage),false)
 assert.equal(free.text.includes(g.stage),false)
 assert.deepEqual(fs.readFileSync(x.profile),old)
})
test('the game has closed before the download is checked, an inaccessible process prevents replacement',async t=>{
 const x=pair(t),g=x.guest
 x.get(await x.download());await wait(()=>g.state==='ready'&&!g.busy)
 const leaf=path.basename(g.stage),extra=path.join(g.stage,'unexpected.dll')
 fs.writeFileSync(extra,'fixture')
 let polls=0,code='ESRCH'
 hurry(t)
 t.mock.method(process,'kill',(pid,signal)=>{
  assert.deepEqual([pid,signal],[4711,0])
  if(++polls<3)return true
  throw Object.assign(Error('gone'),{code})
 })
 await assert.rejects(x.R.replace(x.base,leaf,4711,last))
 assert.equal(polls,3)
 assert.equal(x.R.readLocal(x.base).release,first)
 fs.unlinkSync(extra);code='EPERM'
 await assert.rejects(x.R.replace(x.base,leaf,4711,last),e=>e.open===true)
 assert.equal(x.R.readLocal(x.base).release,first)
 assert.equal(x.R.readLocal(g.stage).release,last)
 code='ESRCH'
 await x.R.replace(x.base,leaf,4711,last)
 assert.equal(x.R.readLocal(x.base).release,last)
})
test('a helper that could not be copied leaves nothing on the full drive',async t=>{
 const x=pair(t),home=path.dirname(x.base),file=require.resolve(path.join(x.base,entry))
 const {GuestUpdate}=require(file),make=fs.mkdtempSync
 await wait(()=>x.guest.state==='offer')
 t.mock.method(fs,'mkdtempSync',prefix=>make(path.join(home,path.basename(prefix))))
 t.mock.method(fs,'copyFileSync',(from,to)=>{
  if(path.basename(to)==='Swap.cjs')throw Object.assign(Error('full'),{code:'ENOSPC'})
  fs.writeFileSync(to,'helper')
 })
 let message=''
 const g=Object.assign(Object.create(GuestUpdate.prototype),{base:path.resolve(path.dirname(file),'../..'),
  state:'ready',busy:false,closed:false,remote:x.target,fail:text=>{message=text}})
 g.action('install','low');await wait(()=>message&&!g.busy)
 assert.match(message,/Laufwerk ist voll/)
 assert.equal(g.state,'ready')
 assert.deepEqual(fs.readdirSync(home).filter(name=>name.startsWith('Clawtillery-Install-')),[])
})
test('the note after closing keeps its umlauts and moves on when the first drive is full',async t=>{
 const x=pair(t),home=path.dirname(x.base),full=path.join(home,'voll.txt'),spare=path.join(home,'frei.txt')
 const append=fs.appendFileSync,shown=[]
 await wait(()=>x.guest.state==='offer')
 t.mock.method(fs,'appendFileSync',(file,...rest)=>{
  if(file===full)throw Object.assign(Error('full'),{code:'ENOSPC'})
  return append(file,...rest)
 })
 for(const text of ['Prüfung für Ölprinz','Zweiter Hinweis'])x.R.leaveNote(text,[full,spare],file=>shown.push(file))
 assert.deepEqual(shown,[spare,spare])
 assert.equal(fs.readFileSync(spare,'utf8'),String.fromCharCode(0xFEFF)+'Prüfung für Ölprinz\r\n\r\nZweiter Hinweis\r\n\r\n')
})


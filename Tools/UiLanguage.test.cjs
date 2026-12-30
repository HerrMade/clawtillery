'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Host,localView}=require('../runtime/Host.cjs');
const {spawnSync}=require('node:child_process');

test('localizing one four-team frame does not change the simulation or the other clients',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ClawUi-')),host=new Host(dir);
  t.after(()=>{host.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
  const init={level:'hirnsdorf',seed:88,players:4,catsPerTeam:4,bots:0,voice:'off',teams:[{name:'Rot'}]};
  const raw=host.frame({init,quality:'low',steps:0,inputs:[],width:1920,height:1080});
  assert.equal(raw.cats.length,16);
  assert.equal(raw.arsenal.length,57);
  const original=JSON.stringify(raw);
  const en=localView(raw,true,false,host.uiTeamLabels);
  assert.deepEqual(en.teams.map(t=>t.name),['Rot','Blue','Green','Yellow']);
  assert.equal(en.arsenal.find(w=>w.id==='yarnRocket').name,'Yarn Rocket');
  assert.equal(en.book[0].title,'On the Fence');
  assert.equal(en.cats,raw.cats);
  assert.deepEqual(en.turn,raw.turn);
  assert.equal(JSON.stringify(raw),original);
  assert.equal(localView(raw,false),raw);
  const paused={turn:raw.turn};
  const page=localView(paused,true,true).book;
  assert.equal(page.length,32);
  assert.deepEqual(page,en.book);
  assert.deepEqual(localView(paused,false,true).book,raw.book);
  assert.equal(localView(paused,true).book,undefined);
  assert.equal(localView({net:{state:'hold'}},true,true).book,undefined);
});

test('a message about a team uses the name that the team list shows',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ClawUi-')),host=new Host(dir);
  t.after(()=>{host.scene?.closeTiles?.();fs.rmSync(dir,{recursive:true,force:true})});
  const says=(init,name)=>{
    const raw=host.frame({init:{seed:88,voice:'off',...init},quality:'low',steps:0,inputs:[],width:1280,height:720});
    return localView({...raw,notice:`Sitzplatz für ${name}!`},true,false,host.uiTeamLabels).notice;
  };
  assert.equal(says({story:17},'Frostpfoten-Syndikat'),'Frostpaw Syndicate holds the perch!');
  assert.equal(says({story:17},'Verandapfoten'),'Porch Paws holds the perch!');
  const table={level:'backyard',players:2,catsPerTeam:1,bots:0};
  assert.equal(says(table,'Blau'),'Blue holds the perch!');
  // Names that a player chose stay as they are, also if a built-in team has the same one.
  assert.equal(says({...table,teams:[{name:'Rot'}]},'Rot'),'Rot holds the perch!');
  assert.equal(says({...table,teams:[{name:'Blau'}]},'Blau'),'Blau holds the perch!');
});

test('connection state, user text and voice subtitles are independent from local captions',()=>{
  const text='Verbindung unterbrochen. Neuer Versuch läuft … Noch 12 s.';
  const raw={net:{state:'hold',message:text,names:['Rot','Katze 1']},voiceText:'Griaß di!',cats:[{name:'Rot'}],teams:[{name:'Rot'}]};
  const en=localView(raw,true);
  assert.equal(en.net.message,text);
  assert.match(en.net.messageText,/^Connection interrupted/);
  assert.equal(en.voiceText,raw.voiceText);
  assert.equal(en.net.names,raw.net.names);
  assert.equal(en.cats,raw.cats);
  assert.equal(en.teams,raw.teams);
  assert.equal(raw.net.messageText,undefined);
});

test('standalone checker keeps the response format and localizes the refusal',()=>{
  const reply=(args)=>JSON.parse(spawnSync(process.execPath,['--no-addons',require.resolve('../runtime/CheckUpdate.cjs'),...args],
    {input:'{"t":"unknown"}\n',encoding:'utf8',timeout:15000}).stdout);
  assert.match(reply([]).error,/Diese Anfrage/);
  assert.match(reply(['--ui-en']).error,/checker/);
});

'use strict';
/* A made-up team profile on its way to the screen, over several matches in one process.
 * The packets have the shape of FClawProfile::Apply and cross the pipe as ASCII, both ways. Real Host,
 * Match, Scene, Acting, Art and Cast. Only the recordings are stand-ins that carry their own bank and
 * key, as in SpeechNight.test.cjs. The file parser and the HUD itself only run in Unreal. */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const {createHash}=require('node:crypto');
const {banks,roles}=require('../runtime/VoiceBanks.json');

const HEAD=44;
function clip(bank,key) {
  const head=Buffer.alloc(HEAD);
  head.write('OggS',0,'latin1');
  head.writeBigUInt64LE(24000n,6);
  head[39]=1;
  head.writeUInt32LE(24000,40);
  return Buffer.concat([head,Buffer.from(`${bank} ${key}`)]).toString('base64');
}
const bankOf=data=>Buffer.from(data,'base64').subarray(HEAD).toString().split(' ')[0];
const KEYS=[0,1,2,3].flatMap(n=>[`v${n}_0`,`v${n}_30`]),shelf=new Map();
const read=fs.readFileSync;
fs.readFileSync=function(file,...rest) {
  const [,bank]=/^voices-([a-z]+)-combat\.js$/.exec(typeof file==='string'?path.basename(file):'')||[];
  if(!bank)return read.call(this,file,...rest);
  if(!shelf.has(bank))shelf.set(bank,'x='+JSON.stringify(Object.fromEntries(KEYS.map(key=>[key,clip(bank,key)]))));
  return shelf.get(bank);
};
const load=Module._load;
Module._load=function(request,...rest) {
  return request==='./VoiceText.json'?{}:load.call(this,request,...rest);
};
const {Host,encodeLine}=require('../runtime/Host.cjs'),{Cast}=require('../runtime/Cast.cjs');
const {Match}=require('../runtime/Match.cjs'),{MARK}=require('../runtime/Acting.cjs');
Module._load=load;

// 16 UTF-16 units for a cat and 20 for a team are the limits of ClawProfile.cpp.
const CATS=['Überkätzchen-Öse','Jörg','Zoë','Ærøskøbing-Mauzi','Ñandú','Großfußtatze','Señorita Añejo','Mia',
  'mia','Łódź','Schnurrbärtchen!','Fräulein Zähnle','WWWWWWWWWWWWWWWW','😺 Flöhchen','Brösel'.normalize('NFD'),'Jo"h\\n'];
const SIDES=[['Straßenkätzchen Köln','#c2410c'],['"Zwölf" \\ {[,]} 😺','#0f766e'],['Señor Ñandú & Söhne','#7c3aed'],['Łódź','#f5c518']];
const FOUR=[0,1,2,3];
// Two crews of 16 wear every choice between them. The first team of the second crew is all Maine Coon,
// so coat, hat and jacket alone have to keep its four cats apart.
function crew(from) {
  return FOUR.map(t=>{
    const [name,hex]=SIDES[(t+from/16)%4],seats=FOUR.map(k=>from+4*t+k);
    return {name,hex,cats:seats.map(n=>CATS[(n+(from?5:0))%16]),looks:seats.map(n=>({
      breed:n>>2===4?1:n%8,fur:(n+(n>>3))%8,eyes:n%6,hat:n%12,body:(n>>1)%4,outfit:n%5,
      personality:(n>>2)%4,voice:n%4,dub:n%26}))};
  });
}
const FIRST=crew(0),SECOND=crew(16),ALL=[...FIRST,...SECOND];
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const packet=profile=>profile.map(({name,hex,cats,looks})=>({name,color:rgb(hex),cats,looks}));

// What ClawHUD.cpp reads from a frame, after the trip through the pipe.
function shown(frame,what) {
  const line=encodeLine(frame,true);
  assert.ok(line.endsWith('\n')&&!/[^\x00-\x7f]/.test(line),what+': the pipe only carries ASCII');
  const {teams,cats}=JSON.parse(line.split('\t',1)[0]);
  assert.equal(cats.length,16,what);
  return teams.map(({name,color,catIds},t)=>({name,color,cats:catIds.map(id=>{
    const cat=cats.find(c=>c.id===id);
    assert.equal(cat.team,t,what);
    return {name:cat.name,look:cat.look};
  })}));
}
const wanted=profile=>profile.map(({name,hex,cats,looks})=>
  ({name,color:hex,cats:cats.map((cat,k)=>({name:cat,look:looks[k]}))}));

const PARTS=['head','body','earL','earR','legFL','tail','facewear','jacket'];
const print=mesh=>createHash('sha1').update(new Uint8Array(mesh.data.buffer,mesh.data.byteOffset,mesh.data.byteLength)).digest('hex');
const skin=find=>PARTS.map(name=>find(name)?.mesh?print(find(name).mesh):'-').join(' ');
// The last vertex of a shaped skin names its breed for ClawGroom.cpp. A house cat has no mark.
function breedOf({data}) {
  const [crest,seal,pitch]=Array.from(data.subarray(-3),x=>Math.floor(255*x));
  return crest===MARK.crest&&seal===MARK.seal?pitch/MARK.pitch:0;
}
function dressed(host,profile,wardrobe,what) {
  const {view}=host.scene,{teams}=host.match.sim;
  return profile.map(({name,hex,cats,looks},t)=>{
    const skins=teams[t].catIds.map((id,k)=>{
      const {nodes}=view.cats.get(id),look=looks[k],label=`${what}, ${name}, ${cats[k]}`;
      assert.equal(breedOf(nodes.head.mesh),look.breed,label+': breed');
      for(const [part,choice] of [['facewear',look.hat],['jacket',look.outfit]]) {
        assert.equal(!!nodes[part],choice>0,`${label}: ${part} for choice ${choice}`);
        if(!choice)continue;
        // One choice is one model, in every match and on every cat.
        const key=part+choice,model=print(nodes[part].mesh);
        assert.equal(model,wardrobe.get(key)??model,`${label}: ${key} has changed`);
        wardrobe.set(key,model);
      }
      assert.ok(rgb(hex).every((x,i)=>Math.abs(x-nodes.scarf.tint[i])<=1/254),label+': scarf '+nodes.scarf.tint);
      return skin(part=>nodes[part]);
    });
    assert.equal(new Set(skins).size,4,`${what}, ${name}: two cats look the same`);
    return skins;
  });
}

test('the made-up crews use up the length of a name and every choice there is',()=>{
  const looks=ALL.flatMap(side=>side.looks),range=n=>Array.from({length:n},(_,i)=>i);
  const used=key=>[...new Set(looks.map(look=>look[key]))].sort((a,b)=>a-b);
  for(const key of ['breed','fur','eyes','hat','body','outfit','personality','voice'])
    assert.deepEqual(used(key),range(Art.LOOKS[key].length),key);
  assert.deepEqual(used('dub'),range(roles.length+2),'package, international and every fixed role');
  assert.equal(Math.max(...CATS.map(name=>name.length)),16);
  assert.equal(Math.max(...SIDES.map(([name])=>name.length)),20);
});

// Crew, map, listener, first seat and the role that its first cat has to speak with.
const MATCHES=[[FIRST,'tavern','at',2,'defarm'],[SECOND,'winter','en',1,'esmexico'],[FIRST,'orbit','esrough',3,'ennature']];
for(const quality of ['low','ultra'])test('names, colours, looks and voices survive three matches / '+quality,t=>{
  const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-roster-'));
  t.after(()=>fs.rmSync(cache,{recursive:true,force:true,maxRetries:3}));
  const wardrobe=new Map(),seen=[];
  for(const [i,[profile,level,voice,seat,role]] of MATCHES.entries()) {
    // A new Host per match with the module caches of the last one, exactly like a rematch in Online.cjs.
    const host=new Host(cache),what=`match ${i+1} on ${level}`,want=wanted(profile);
    const step=(steps,extra)=>host.frame({width:1280,height:720,steps,inputs:[],...extra});
    const init={level,seed:476,players:4,catsPerTeam:4,bots:0,crateRate:0,startSeat:seat,voice,
      sensitivity:1,mixVoices:false,onlyMyLanguage:false,tipsy:false,teams:packet(profile)};
    let frame=step(0,JSON.parse(encodeLine({init,quality})));
    assert.deepEqual(shown(frame,what),want,what+', first frame');
    seen.push(dressed(host,profile,wardrobe,what));

    for(let k=0;k<10&&!frame.voice;k++)frame=step(1);
    const speaker=frame.cats.find(c=>c.id===frame.voiceCat);
    assert.ok(frame.voice&&speaker,what+': nobody speaks');
    assert.deepEqual([speaker.id,speaker.team,speaker.name,bankOf(frame.voice)],[frame.active,seat,profile[seat].cats[0],role],what);

    // Only one crew is left. The real rules end the match, and the result screen shows its cats.
    const {sim}=host.match,winner=(seat+1)%4;
    for(const c of sim.cats)if(c.team!==winner)Object.assign(c,{alive:false,hp:0,state:'dead'});
    Object.assign(sim.turn,{phase:'settle',phaseT:0});
    for(let k=0;k<160&&frame.turn.phase!=='over';k++)frame=step(8);
    assert.deepEqual([frame.turn.phase,frame.turn.winner],['over',winner],what);
    assert.deepEqual(shown(frame,what),want,what+', result');
  }
  assert.deepEqual(seen[2],seen[0],'the first crew came back with other skins');
  seen[1].flat().forEach((other,i)=>assert.notEqual(other,seen[0].flat()[i],`cat ${i+1} kept the skin of the last match`));
  assert.equal(new Set(wardrobe.values()).size,11+4,'two hats or two jackets share a model');
});

test('all 36 voice packs respect role, language and family for every cat',()=>{
  const safe=new Set(banks.filter(b=>b.safe).map(b=>b.id)),tongue=id=>id==='at'?'de':id.slice(0,2);
  assert.equal(banks.length,36);
  for(const profile of [FIRST,SECOND]) {
    const {sim}=new Match({level:'backyard',seed:476,players:4,catsPerTeam:4,teams:packet(profile)});
    assert.equal(new Cast('off',{},'backyard',476,sim.cats,-1).take(sim.cats[0],1,'turn'),null,'off is silent');
    for(const {id:bank} of banks)for(const onlyMyLanguage of [false,true])for(const mixVoices of [false,true]) {
      const cast=new Cast(bank,{mixVoices,onlyMyLanguage,tipsy:false},'backyard',476,sim.cats,-1);
      for(const cat of sim.cats) {
        const {dub}=cat.look,wish=roles[dub-2],heard=cast.take(cat,1,'turn');
        const what=`${bank}, only this language ${onlyMyLanguage}, mixed ${mixVoices}, ${cat.name} with ${wish??dub}: ${heard?.id}`;
        assert.ok(heard,what);
        assert.equal(bankOf(heard.data),heard.id,what);
        if(safe.has(bank))assert.ok(safe.has(heard.id),what);
        if(onlyMyLanguage)assert.equal(tongue(heard.id),tongue(bank),what);
        if(!wish) {
          if(dub===1||mixVoices)assert.ok(roles.includes(heard.id),what);
          else assert.equal(heard.id,bank,what);
        } else if(!onlyMyLanguage||tongue(wish)===tongue(bank)) {
          // An adult role only steps aside for the family, and then for one of its own language.
          if(!safe.has(bank)||safe.has(wish))assert.equal(heard.id,wish,what);
          else assert.equal(tongue(heard.id),tongue(wish),what);
        } else assert.equal(heard.id,bank,what);
      }
    }
  }
});

// FClawTeamEditor::Roll uses these aliases to avoid lookalikes in a team.
test('five breeds wear the same coat as Original and as one named colour',()=>{
  const twins=[];
  for(let breed=0;breed<Art.LOOKS.breed.length;breed++) {
    const coat=fur=>{
      const cat=Art.createCat({teamColor:[1,1,1],seed:1,look:{breed,fur}});
      return skin(name=>cat.find(name));
    };
    const own=coat(0);
    for(let fur=1;fur<Art.LOOKS.fur.length;fur++)if(coat(fur)===own)twins.push([breed,fur]);
  }
  assert.deepEqual(twins,[[0,1],[1,3],[2,6],[3,7],[5,4]]);
});

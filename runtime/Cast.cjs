'use strict';
// Entirely local. Selection never consumes simulation RNG or mutates a team.
const fs=require('node:fs'),path=require('node:path');
const {resolve,strength,toast}=require('./VoiceRoles.cjs');
const {banks,roles}=require('./VoiceBanks.json');
const textByBank=require('./VoiceText.json');
const byId=new Map(banks.map(b=>[b.id,b])),safe=new Set(banks.filter(b=>b.safe).map(b=>b.id));
const slotSets={solo:[31],win:[32],turn:[0,1,6,7,8,17,18,20,21,22,23],dmg:[2,3,9,10,11,24,25],
  pickup:[4,5,12,13,14,26,27],rivalry:[15,16,28,29]};
const asides=new Set(['vchain','vbounce','vflight','vlaugh','vcurse','vsob','vgloat']);
function readClip(data) {
  if(typeof data!=='string'||data.length>512*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))return null;
  const ogg=Buffer.from(data,'base64'),last=ogg.lastIndexOf('OggS');
  if(ogg.indexOf('OggS')!==0||last+14>ogg.length||ogg.length<44||ogg[39]!==1||ogg.readUInt32LE(40)!==24000)return null;
  const samples=Number(ogg.readBigUInt64LE(last+6));
  if(samples<1||samples>24000*15)return null;
  return {data,ticks:Math.ceil(samples*60/24000)};
}
function loadVoices(id,scene=-1) {
  if(!byId.has(id)||!Number.isInteger(scene)||scene< -1||scene>32)return null;
  const file=scene<0?'voices-'+id+'-combat.js':'voices-'+byId.get(id).film+'-film'+Math.min(3,scene>>3)+'.js';
  if(!/^voices-[a-z]+-(combat|film[0-3])\.js$/.test(file))return null;
  try {
    const text=fs.readFileSync(path.join(__dirname,'core',file),'utf8');
    const bank=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1)),clips=new Map();
    for(const [key,data] of Object.entries(bank)){
      if(scene>=0&&key!=='m'+scene+'a'&&key!=='m'+scene+'b'&&key!=='m'+scene+'c')continue;
      const clip=readClip(data);
      if(clip){
        const [caption,score]=textByBank[scene<0?id:byId.get(id).film]?.[key]||[];
        clips.set(key,{...clip,caption,score});
      }
    }
    if(clips.size)return clips;
  } catch(e) {process.stderr.write('Voice bank unavailable: '+id+' '+e.name+'\n');}
  return null;
}
// Speech rolls its own dice. The match seed only salts them, the rules never notice a draw.
function dice(salt){
  let h=0x811c9dc5;
  for(let i=0;i<salt.length;i++)h=Math.imul(h^salt.charCodeAt(i),0x01000193);
  h=Math.imul(h^h>>>16,0x85ebca6b);
  h=Math.imul(h^h>>>13,0xc2b2ae35);
  return (h^h>>>16)>>>0;
}
class Cast {
  constructor(bank,opts,level,seed,cats,mission){
    if(opts?.familyOnly===true&&byId.has(bank)&&!safe.has(bank))bank=(bank.startsWith('es')?'es':bank.startsWith('en')?'en':'de')+'family';
    this.bank=byId.has(bank)?bank:'off';this.opts=opts;this.seed=seed>>>0;this.level=level;
    this.loaded=new Map();this.toasts=new Set();this.lines=new Map();this.pools=new Map();this.next=0;
    this.base=this.clips(this.bank);
    // Warm only the distinct performers on this machine, before the match starts.
    if(this.base)for(const cat of cats)this.clips(this.actor(cat));
    this.intro=mission>=0&&this.base?loadVoices(this.bank,mission):null;
    this.outro=mission===31&&this.base?loadVoices(this.bank,32):null;
    this.scene=mission;this.part=0;
  }
  // Two guest performers, once at a waterside venue. The local listener's exact roles win.
  pier(cat,partner,part){
    if(!['h','r','t'].includes(part)||this.scene>=0||this.opts?.familyOnly||this.opts?.tipsy||
        !['harbor','tavern','pirates'].includes(this.level)||!['at','dedry'].includes(this.bank)||
        !cat||!partner||this.actor(cat)!==this.bank||this.actor(partner)!==this.bank)return null;
    const take=require('./Hafen77.json')[part],clip=readClip(take.data);
    return clip?{...clip,caption:take.caption,tone:0,wet:0,id:this.bank,clipKey:'pier'+part}:null;
  }
  actor(cat){
    return resolve(this.bank,cat.look?.dub,cat.id,this.seed,this.opts,roles,safe);
  }
  clips(id){
    if(!this.loaded.has(id))this.loaded.set(id,loadVoices(id));
    return this.loaded.get(id);
  }
  // Everyone with the same voice shares one shuffled pool per occasion. A text only returns after all
  // others, and a refilled pool holds back the last two as long as it has something else to offer.
  draw(clips,list,key){
    const text=k=>clips.get(k).caption||k,pool=this.pools.get(key)||{left:[],last:[],count:0};
    if(!pool.left.length)pool.left=list;
    const fresh=pool.left.filter(k=>!pool.last.includes(text(k)));
    const pick=fresh[dice(this.seed+':'+key+':'+pool.count++)%fresh.length],said=text(pick);
    // Two recordings of the same text count as one line.
    pool.left=pool.left.filter(k=>text(k)!==said);
    pool.last=[said,...pool.last].slice(0,Math.min(2,new Set(list.map(text)).size-1));
    this.pools.set(key,pool);
    return pick;
  }
  take(cat,round,kind,event={},spoken=this.lines){
    const id=this.actor(cat),clips=this.clips(id);
    if(!clips)return null;
    const n=(cat.look?.voice??cat.id)&3,role=roles.includes(id),voice=role?0:n;
    const wet=strength(id,this.level,round,this.opts,safe);
    const key=id+':'+(role&&kind==='turn'?cat.id:role?'all':n)+':'+kind;
    const used=spoken.get(key)||0;
    let clipKey;
    if(kind==='talk'){
      if(!/^[fphrscdgtjqwab]$/.test(event.part))return null;
      const classic='ko'+voice+event.part;
      const base=event.encore&&clips.has(classic)?classic:'bar'+voice+event.part;
      const variants=['','1','2','3'].filter(extra=>clips.has(base+extra));
      if(!variants.length)return null;
      const series=Number.isSafeInteger(event.series)&&event.series>=0?event.series:used;
      clipKey=base+variants[series%variants.length];
      // The family option uses the alternate take for a few ambiguous jokes. Preserve the
      // series number, so the call and rejoinder still fit and the recorded subtitle follows.
      if(this.opts?.familyOnly){
        if(id==='decartoon'&&clipKey==='bar3p')clipKey='bar3p1';
        if(id==='encartoon'&&clipKey==='bar3s')clipKey='bar3s1';
        if(id==='estoon'&&(clipKey==='bar0r1'||clipKey==='bar0s1'))clipKey=base;
      }
    }else if(kind==='aside'){
      if(!asides.has(event.cue))return null;
      clipKey=event.cue+((event.cuePick??used)%2&&clips.has(event.cue+'2')?'2':'');
    }else{
      const signature='v'+n+'_30';
      const stage=kind==='turn'&&wet>=.4&&role?toast(this.seed,cat.id,round):null;
      if(stage&&clips.has(stage)&&!this.toasts.has(cat.id+stage)){
        this.toasts.add(cat.id+stage);clipKey=stage;
      }else{
        const list=(slotSets[kind]||[]).map(slot=>'v'+voice+'_'+slot).filter(k=>clips.has(k));
        // In a role every cat opens with its own greeting and then joins the shared pool.
        if(kind==='turn'&&role&&clips.has(signature)&&!(used&&list.length))clipKey=signature;
        else if(list.length)clipKey=this.draw(clips,list,id+':'+voice+':'+kind);
        else return null;
      }
    }
    const clip=clips.get(clipKey);
    if(!clip)return null;
    spoken.set(key,used+1);
    // Keep duration in game ticks in lockstep with ClawTavern::Perform.
    const tone=role&&clipKey!=='v'+n+'_30'?n:0;
    const rate=(1-.078*wet)*[1,1.06,.95,1.02][tone];
    return {...clip,id,clipKey,tone,wet,ticks:Math.ceil(clip.ticks/rate)};
  }
}
module.exports={Cast,loadVoices,slotSets};

'use strict';
// node Tools/Bildlauf77.cjs <Saved folder> [--sound] [--strict3]. Read only two probe files.
// Never export arbitrary JSON fields, command lines, user names, room codes or player data.
const fs=require('node:fs'),path=require('node:path');
const f=(v,d=2)=>Number.isFinite(v)?Number(v.toFixed(d)):null;
function pct(values,which=.99){if(!values.length)return null;
 const v=[...values].sort((a,b)=>a-b);return f(v[Math.ceil(v.length*which)-1],3)}
function peak(a){return a.length?f(a.reduce((a,b)=>Math.max(a,b)),3):null}
function summary(a){
 const seconds=a.reduce((s,n)=>s+n,0)/1000,high=a.filter(n=>n>50).length;
 return {rows:a.length,seconds:f(seconds),fps:seconds?f(a.length/seconds,1):null,p50:pct(a,.5),p99:pct(a),p999:pct(a,.999),max:peak(a),
  over50:high,over100:a.filter(n=>n>100).length,hitchesPerMinute:seconds?f(60*high/seconds):null};
}
function analyze(meta,csv,opts={}){
 const gaps=[];
 if(!meta||!csv)throw Error('Fehlende Messdatei');
 const info={};
 if(meta.rendering===false)gaps.push('ohne Grafikausgabe');
 for(const k of ['build','engine','cpu','gpu','driver','driver_internal','quality','map','voice']){
   const v=meta[k];
   if(typeof v!=='string'||!v.trim()||v.length>150||/[\\/\n\r@]/.test(v)){gaps.push(k);continue}
   info[k]=v;
 }
 for(const k of ['width','height','screen_percent','seed','focus','rows','dropped','measured_from_s','scene_s','picture_s','input_s','sound_s','lines_heard','line_wait_ms']){
   if(!Number.isFinite(meta[k])||k!=='sound_s'&&meta[k]<0){gaps.push(k);continue}
   info[k]=f(meta[k],4);
 }
 if(typeof meta.sound!=='boolean')gaps.push('sound');else info.sound=meta.sound;
 for(const key of ['music_starts','effect_starts','air_starts']){
   if(Number.isSafeInteger(meta[key])&&meta[key]>=0)info[key]=meta[key];
   if(opts.mix&&!(info[key]>0))gaps.push(key);
 }
 if(Number.isFinite(meta.voice_worker_max_ms)&&meta.voice_worker_max_ms>=0)info.voice_worker_max_ms=f(meta.voice_worker_max_ms,3);
 if(opts.sound&&(!info.sound||info.sound_s<0||!(info.lines_heard>0)))gaps.push('Stimmenstart');
 if(info.dropped>0)gaps.push('verlorene Zeilen');
 const blasts=Array.isArray(meta.blasts_s)?meta.blasts_s.filter(x=>Number.isFinite(x)&&x>=0).slice(0,3):[];
 info.blasts_s=blasts.map(x=>f(x,3));
 if(blasts.length<3&&opts.strict3)gaps.push('dritte Explosion');
 const lines=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/),cols=lines.shift().split(',');
 const names='frame end_s frame_ms controller_ms outside_ms receive_ms show_ms ipc_ms state_age_ms lost_ms blast say_ms say_decode_ms say_face_ms geo_submit_ms focus'.split(' ');
 const idx=names.map(n=>cols.indexOf(n));if(idx.includes(-1))throw Error('Messspalten fehlen');
 const all=[],play=[],warm=[],first=[],age=[],ipc=[],say=[],decode=[],face=[],near=[],hitches=[];
 let lost=0,markers=0,at=-1,bad=0;
 for(const line of lines){
   const parts=line.split(','),v=idx.map(i=>parts[i]?.trim()!==''?Number(parts[i]):NaN);
   const [frame,t,ms,ctl,out,rcv,show,wait,old,cut,boom,voice,vorbis,lips,mesh,focus]=v;
   if(parts.length!==cols.length||v.some(x=>!Number.isFinite(x))||frame!==all.length||ms<=0||t<at){bad++;continue}
   at=t;all.push(ms);if(t>=5)warm.push(ms);
   const wall=meta.measured_from_s+t;
   if(wall>=meta.input_s&&meta.input_s>=0){
     play.push(ms);
     if(blasts.length===3&&wall-ms/1000<=blasts[2])first.push(ms);
     if(old>=0)age.push(old);
     if(wait>0)ipc.push(wait);
     lost+=cut;
   }
   if(boom>0)markers+=boom;
   if(blasts.some(t0=>wall>=t0-.10&&wall<=t0+.55))near.push(ms);
   if(voice>0){say.push(voice);decode.push(vorbis);face.push(lips)}
   if(ms>50)hitches.push({frame,t:f(t,3),ms,ctl,out,rcv,show,mesh,wait,old,voice,boom,focus,pre:wall<meta.input_s});
 }
 if(bad||!all.length||all.length!==info.rows)gaps.push('unvollständige Bildfolge');
 if(!play.length)gaps.push('keine Eingabephase');
 if(blasts.length>markers)gaps.push('Explosionsmarken');
 return {gaps,info,all:summary(all),play:summary(play),warm:summary(warm),first:summary(first),near:summary(near),
   stateP99:pct(age),responseP99:pct(ipc),lostMs:f(lost),speech:{count:say.length,p99:pct(say),max:peak(say),decodeMax:peak(decode),faceMax:peak(face)},
   worst:hitches.sort((a,b)=>b.ms-a.ms).slice(0,8)};
}
function read(dir,opts={}){
 const text=name=>fs.readFileSync(path.join(dir,name),'utf8').replace(/^\uFEFF/,'');
 return analyze(JSON.parse(text('ClawProbeRun.json')),text('ClawProbeFrames.csv'),opts);
}
if(require.main===module){
 let result;
 try{result=read(process.argv[2],{mix:process.argv.includes('--mix'),sound:process.argv.includes('--sound'),strict3:process.argv.includes('--strict3')})}
 catch{result={gaps:['Messdatei fehlt oder Format ungültig']}}
 console.log(JSON.stringify(result));
 if(result.gaps.length)process.exitCode=2;
}
module.exports={analyze,read};

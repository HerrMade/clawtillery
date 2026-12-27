'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {analyze}=require('./Bildlauf77.cjs');
test('voluntary report uses allow-listed version fields only',()=>{
 const {sheet}=require('../runtime/Report77.cjs');
 const valid=sheet('20261227-000100','10.0.20001','x64');
 assert.ok(valid.includes('20261227-000100')&&valid.includes('10.0.20001')&&valid.includes('x64'));
 assert.equal(sheet('private','private','private'),sheet(null,null,null));
});
const head='frame,end_s,frame_ms,controller_ms,outside_ms,receive_ms,show_ms,ipc_ms,state_age_ms,lost_ms,blast,say_ms,say_decode_ms,say_face_ms,geo_submit_ms,focus';
const csv=[head,'0,0.2,200,1,199,0,1,0,205,20,0,0,0,0,0,0','1,0.22,20,5,15,2,1,4,8,2,1,1.1,0.7,0.4,0.5,1',
'2,0.28,60,8,52,2,1,8,12,1,1,0,0,0,1.5,1','3,0.29,10,3,7,2,1,12,4,0,1,0,0,0,0,1'].join('\n');
const info={build:'stamp',engine:'ue',cpu:'CPU',gpu:'GPU',driver:'384',driver_internal:'22',quality:'low',map:'tavern',voice:'defamily',
 width:1920,height:1080,seed:42,screen_percent:100,focus:0.75,sound:true,rows:4,dropped:0,measured_from_s:7,scene_s:7,picture_s:7.2,input_s:7.21,
 sound_s:7.28,lines_heard:1,line_wait_ms:27,blasts_s:[7.22,7.28,7.29],unexpected:'room or private path'};
test('input, first three impacts, service time and state age stay separate',()=>{
 const r=analyze(info,csv,{sound:true,strict3:true});
 assert.deepEqual(r.gaps,[]);assert.equal(r.all.max,200);assert.equal(r.play.max,60);
 assert.equal(r.first.max,60);assert.equal(r.first.over100,0);assert.equal(r.stateP99,12);assert.equal(r.responseP99,12);
 assert.equal(r.lostMs,3);assert.equal(r.speech.decodeMax,0.7);assert.equal(r.speech.count,1);
 assert.ok(!JSON.stringify(r).includes('unexpected'));assert.equal(r.warm.fps,null);
});
test('missing rows or wrongly labelled audio are gaps, never zeros in a release report',()=>{
 assert.throws(()=>analyze(info,''));
 const r=analyze({...info,lines_heard:0,blasts_s:[],driver:'',dropped:4},csv.split('\n').slice(0,3).join('\n'),{sound:true,strict3:true});
 for(const k of ['Stimmenstart','dritte Explosion','driver','unvollständige Bildfolge','verlorene Zeilen'])assert.ok(r.gaps.includes(k));
 assert.equal(r.first.max,null);
});
test('logic-only runs never qualify as a graphics test',()=>{
 assert.ok(analyze({...info,rendering:false},csv).gaps.includes('ohne Grafikausgabe'));
});
test('a spoken line alone is not a full audio run',()=>{
 const full={...info,music_starts:1,effect_starts:3,air_starts:1};
 assert.deepEqual(analyze(full,csv,{sound:true,mix:true}).gaps,[]);
 for(const key of ['music_starts','effect_starts','air_starts']){
   assert.deepEqual(analyze({...full,[key]:0},csv,{sound:true,mix:true}).gaps,[key]);
 }
});

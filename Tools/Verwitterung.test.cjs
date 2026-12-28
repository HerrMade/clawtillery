'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=(...name)=>fs.readFileSync(path.join(__dirname,'..',...name),'utf8').replace(/\r/g,'');
const stage=read('Source','ClawtilleryUE','ClawStage.cpp'),build=read('Tools','BuildMaterials.py'),pack=read('Tools','Package-Windows.ps1');

test('deckende Kulissen tragen Gebrauchsspuren, Flüssig behält den einfachen Anstrich',()=>{
 assert.match(build,/generate\('M_Weathered', solid=True, matt=True\)/);
 assert.match(pack,/'M_Weathered'/);
 assert.match(stage,/if \(!bLow && Look==Solid\.Get\(\)\) Look=Weathered\.Get\(\);/);
 // Without the asset the plain material stays in use.
 assert.match(stage,/if \(!Weathered\) Weathered=Solid;/);
});

test('Vorwärmen kennt das neue Material nur in Ultra',()=>{
 const full=/Full\[\]=\{([^}]+)\}/.exec(stage)[1],lite=/Lite\[\]=\{([^}]+)\}/.exec(stage)[1];
 assert.match(full,/Weathered\.Get\(\)/);
 assert.doesNotMatch(lite,/Weathered/);
});

test('nur der Nachthimmel verliert spürbar Farbe',()=>{
 assert.match(build,/scalar\('Colour', 1\)/);
 const found=/TEXT\("Colour"\),FCString::Strcmp\(Mood\.Image,TEXT\("Night"\)\)==0 \? ([\d.]+)f : ([\d.]+)f/.exec(stage);
 assert.ok(found);assert.ok(+found[1]<=.7&&+found[2]>=.85);
});

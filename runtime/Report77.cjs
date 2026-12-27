'use strict';
// Deliberately no directory walks, .ini files, logs, network, profile data or subprocesses.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
function sheet(release,platform,arch){
  const build=/^20\d{6}-\d{6}$/.test(release)?release:'unbekannt';
  const system=/^\d{1,3}\.\d{1,3}\.\d{1,8}(\.\d{1,8})?$/.test(platform)?platform:'unbekannt';
  const hardware=['x64','arm64'].includes(arch)?arch:'unbekannt';
  return ['Clawtillery · freiwilliger Fehlerbericht','Version '+build+'  |  Windows '+system+'  |  '+hardware,'',
    'Bitte erst prüfen, dann selbst weitergeben. Diese Datei wird nur lokal erstellt.',
    'Keine Namen, Einladungen, privaten Pfade, Profile, Kennwörter oder Serveradressen eintragen.','',
    '1. Was hast du gemacht? Welche Karte, Waffe und Runde?','',
    '2. Was ist passiert und was hattest du erwartet?','',
    '3. Lässt sich das wiederholen? Welche Schritte reichen dafür?','',
    '4. Falls relevant, lokal, Gastgeber oder Gast? Wie viele Teams und Katzen?','',
    '5. Bei Bildproblemen bitte Grafikkarte, Qualitätsstufe und Auflösung ergänzen.',''].join('\r\n');
}
if(require.main===module){
 try{
   const root=path.resolve(__dirname,'..','..');
   const data=sheet(require('./Release.cjs').readLocal(root)?.release,os.release(),process.arch);
   const name='Clawtillery-Bericht-'+new Date().toISOString().replace(/[-:.]/g,'')+'.txt';
   fs.writeFileSync(path.join(root,name),'\uFEFF'+data,{flag:'wx',encoding:'utf8'});
   console.log('Lokal erstellt neben ClawtilleryUE.exe');console.log(name);
 }catch{console.error('Schreiben fehlgeschlagen. Den Spielordner an einen beschreibbaren Ort entpacken.');process.exitCode=1}
}
module.exports={sheet};

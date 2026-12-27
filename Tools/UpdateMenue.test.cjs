'use strict';
// Only reads the C++ sources. Never starts the game or the update program.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const folder=path.join(__dirname,'../Source/ClawtilleryUE');
const read=name=>fs.readFileSync(path.join(folder,name),'utf8').replace(/\r\n/g,'\n');
const game=read('ClawGameMode.cpp'),hud=read('ClawHUD.cpp'),team=read('ClawTeamEditor.cpp');
// From the first brace behind the signature to the closing brace in the same column.
function body(source,head){
 const from=source.indexOf(head);
 assert.notEqual(from,-1,'missing '+head);
 const indent=source.slice(source.lastIndexOf('\n',from)+1,from);
 const open=source.indexOf('{',from),end=source.indexOf('\n'+indent+'}',open);
 assert.ok(open>from&&end>open,'no body for '+head);
 return source.slice(open+1,end);
}
function count(text,part){return text.split(part).length-1}
function pick(text,pattern){
 const found=text.match(pattern);
 assert.ok(found,'missing '+pattern);
 return found.slice(1).map(Number);
}
test('only a free setup in a complete game folder starts the update program',()=>{
 const code=body(game,'EClawUpdaterStep NextClawUpdaterStep(').replace(/EClawUpdaterStep::(\w+)/g,"'$1'");
 const step=Function('At',code);
 for(let bits=0;bits<32;bits++){
  const [bProbe,bOnline,bOpen,bPack,bFound]=[1,2,4,8,16].map(bit=>(bits&bit)!==0);
  const wanted=bProbe||bOnline||bOpen?'None':!bPack?'Source':bFound?'Start':'Missing';
  assert.equal(step({bProbe,bOnline,bOpen,bPack,bFound}),wanted,'case '+bits);
 }
});
test('the start passes no arguments, pipes or profile data and uses no shell',()=>{
 const start=body(game,'void AClawController::OpenUpdater()');
 assert.equal(count(start,'CreateProc('),1);
 assert.ok(start.includes('CreateProc(*File,TEXT(""),true,false,false,nullptr,0,*FPaths::GetPath(File),nullptr)'));
 assert.ok(start.includes('PackFile(TEXT("Clawtillery-Update.exe"),File)'));
 assert.ok(start.indexOf('if (Step==EClawUpdaterStep::None) return;')<start.indexOf('CreateProc('));
 assert.ok(start.includes('if (Step==EClawUpdaterStep::None) return;'));
 assert.doesNotMatch(start,/\bProfile\.|ExecProcess|ExecElevatedProcess|LaunchURL|ShellExecute|QuitGame|https?:/);
 for(const name of fs.readdirSync(folder).filter(n=>n.endsWith('.cpp')))
  assert.doesNotMatch(read(name),/TerminateProc\(\s*Updater/,name);
});
test('the key waits for every question and editor above the setup',()=>{
 const setup=body(game,'bool AClawController::TickSetup('),key='Pressed(EKeys::U)';
 assert.equal(count(setup,key),1);
 for(const first of ['TickEnd(bSetupOpen)','!bSetupOpen)','TickTeams()','TickInvite()']){
  assert.ok(setup.includes(first),first);
  assert.ok(setup.indexOf(first)<setup.indexOf(key),first);
 }
});
test('the card has its own click area between team hint and rooms on every screen',()=>{
 const draw=body(hud,'void AClawHUD::DrawSetup()');
 const [column,gap]=pick(draw,/constexpr float ColW = ([\d.]+)f, ColGap = ([\d.]+)f/);
 const [card,space]=pick(draw,/constexpr float UpdateW = ([\d.]+)f, CrewW = ColW - UpdateW - ([\d.]+)f;/);
 const [top]=pick(draw,/const float HintY = Top \+ ([\d.]+)f/),[next]=pick(draw,/GoY = Top \+ ([\d.]+)f/);
 assert.ok(draw.includes('const float UpdateX = RX + ColW - UpdateW;'));
 assert.ok(draw.includes('DrawTeamHint(RX, HintY, CrewW);'));
 assert.equal(count(draw,'Button(EKeys::U, UpdateX, HintY, UpdateW, 76.f);'),1);
 assert.equal(count(draw,'Button(EKeys::F1, RX, HintY, CrewW, 76.f);'),1);
 assert.equal(count(draw,'EKeys::U,'),1);
 assert.ok(top+76<=next);
 // The text of the team hint ends before its key.
 const [textX,rest]=pick(body(team,'void AClawHUD::DrawTeamHint('),/TextX=X\+([\d.]+)f, TextW=W-([\d.]+)f/);
 assert.ok(textX-rest<=-88);
 for(const [width,height] of [[1280,720],[1920,1080],[3440,1440],[3840,2160]]){
  const unit=Math.min(width/1920,height/1080),px=value=>Math.round(value*unit);
  const right=(width/unit-column*2-gap)/2+column+gap;
  const crewEnd=px(right+column-card-space),left=px(right+column-card),end=px(right+column);
  assert.ok(crewEnd<left,`${width} x ${height}`);
  assert.ok(end<=width&&end-left>=170&&px(top+76)-px(top)>=50,`${width} x ${height}`);
 }
});

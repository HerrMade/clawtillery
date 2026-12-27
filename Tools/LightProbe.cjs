'use strict';
// Generate a test version of Host.cjs for an expendable Win64 Development build.
// In both modes the sun brightness changes every 20 updates. The fill stays still.
// In reach mode its radius alternates. In control mode the radius stays fixed.
//
// From the project root in PowerShell 7.4+, set $scratch to a disposable copy
// of the packaged Development build containing the root ClawtilleryUE.exe.
// Run each mode on its own clean copy. Keep the project's Host.cjs intact.
//   $game = Join-Path $scratch 'ClawtilleryUE.exe'
//   $probe = Join-Path $scratch 'Host.probe'
//   node Tools/LightProbe.cjs reach > $probe
//   if ($LASTEXITCODE -ne 0) { throw 'Fixture failed' }
//   Copy-Item -LiteralPath $probe -Destination (Join-Path $scratch 'ClawtilleryUE/runtime/Host.cjs')
//   $flags = '-ClawProbe -ClawPixels -ClawSaveFrame -ClawMap=lounge -ClawBots=0 -ClawSeed=5212 -unattended -NoSound -nosplash -RenderOffscreen -windowed -ForceRes -ResX=1600 -ResY=900 -ClawReviewStats -ClawSeconds=12 -ClawFrameCsv -ClawSkill=3 -ClawScheme=builders -ClawAllowFinish -ClawUseProfile -ClawReview=hud'
//   $p = Start-Process -FilePath $game -WorkingDirectory $scratch -WindowStyle Hidden -ArgumentList $flags -Wait -PassThru
// Confirm exit code 42 AND inspect the fresh Development log for both modes.
// Neither 'GPU Scene Lights is stale' nor 'Ensure condition failed' should occur.
// The original bug appeared in reach mode only. Shipping omits this engine check.

const fs=require('node:fs');
const path=require('node:path');

const ANCHOR='    if(Number.isInteger(request.portrait))';
const RANGE={reach:'oddR?100:200',control:'100'};

function probe(source,mode) {
  if(source.includes('rProbe'))throw new Error('runtime/Host.cjs enthält bereits eine Lichtprobe.');
  const at=source.indexOf(ANCHOR);
  if(at<1||source[at-1]!=='\n'||source.indexOf(ANCHOR,at+1)>=0)
    throw new Error('Anker in runtime/Host.cjs fehlt oder ist nicht eindeutig.');
  const eol=source[at-2]==='\r'?'\r\n':'\n';
  const lines=[
    '    this.rProbe = 1 + (this.rProbe||0);',
    '    const oddR=(this.rProbe%40)<20;',
    `    const R=${RANGE[mode]};`,
    '    sceneData.camera={pos:[-36-.1*R,62-.15*R,0],target:[-36+.4*R,62-.15*R,0],up:[0,1,0],fov:.82};',
    '    sceneData.sun=[0,1,0]; sceneData.light=oddR?[1,1,1]:[.5,.5,.5];sceneData.fog=[.5,.5,.5];',
  ];
  return source.slice(0,at)+lines.map(line=>line+eol).join('')+source.slice(at);
}

try{
  const args=process.argv.slice(2);
  if(args.length!==1||!Object.hasOwn(RANGE,args[0]))throw new Error('Aufruf: node Tools/LightProbe.cjs reach|control');
  // latin1 maps every byte to one character, so the rest of the file stays byte-identical.
  const source=fs.readFileSync(path.join(__dirname,'..','runtime','Host.cjs'),'latin1');
  process.stdout.write(Buffer.from(probe(source,args[0]),'latin1'));
}catch(error){
  process.stderr.write(`LightProbe: ${error.message}\n`);
  process.exitCode=1;
}

'use strict';
// Run with: node --test Tools/Aspect80.test.cjs
// The picture of the engine has to be the picture the simulation computes with, in every shape of the window.
// Otherwise a click on the map lands beside the crosshair and the camera stands too close or too far away.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8').replace(/\r\n/g,'\n');
const engine=read('Config/DefaultEngine.ini'),stage=read('Source/ClawtilleryUE/ClawStage.cpp');

// What the engine makes of a horizontal field of view, see FMinimalViewInfo. The camera itself stays at 16:9.
function shown(horizontal,aspect,axis) {
  const wide=Math.tan(horizontal/2);
  if(axis==='AspectRatio_MaintainXFOV'||(axis==='AspectRatio_MajorAxisFOV'&&aspect>1))return {x:wide,y:wide/aspect};
  return {x:wide/(16/9)*aspect,y:wide/(16/9)};
}
const section=engine.split(/^(?=\[)/m).find(s=>s.startsWith('[/Script/Engine.LocalPlayer]'))||'';
const axis=section.match(/^AspectRatioAxisConstraint=(\w+)$/m)?.[1];

test('the picture keeps the field of view of the simulation in every window',()=>{
  assert.match(stage,/Horizontal=[^;]*Atan\(FMath::Tan\(\.5\*Vertical\)\*Aspect\)/,'the stage hands over the horizontal angle');
  const vertical=.91;
  for(const [w,h] of [[1920,1080],[2520,1080],[3840,1080],[1024,768],[900,1200],[1280,1369]]){
    const aspect=w/h,{x,y}=shown(2*Math.atan(Math.tan(vertical/2)*aspect),aspect,axis);
    assert.ok(Math.abs(y-Math.tan(vertical/2))<1e-9,`${w}x${h}: ${(y/Math.tan(vertical/2)).toFixed(2)} times the height`);
    assert.ok(Math.abs(x-Math.tan(vertical/2)*aspect)<1e-9,`${w}x${h}: width`);
  }
});

test('the camera does not letterbox the picture',()=>{
  assert.match(stage,/bConstrainAspectRatio=false/);
});

test('a cat is in the first picture after a cut',()=>{
  // Queries of the picture before would still hide what the old view had covered.
  const system=engine.split(/^(?=\[)/m).find(s=>s.startsWith('[SystemSettings]'))||'';
  assert.deepEqual([...system.matchAll(/^r\.AllowOcclusionQueries=(.*)$/gm)].map(m=>m[1].trim()),['0']);
});

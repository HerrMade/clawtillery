'use strict';
// Run with: node --test Tools/Kernliste.test.cjs
// Every change to runtime/core has to stand in its list as well, or the next Sync-Core.cjs loses it.
// Later entries may build on earlier ones, so the lists are undone from the end.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=(...name)=>fs.readFileSync(path.join(__dirname,'..',...name),'utf8').replace(/\r\n/g,'\n');

test('the core carries every entry of every list',()=>{
  const sync=read('Tools','Sync-Core.cjs'),lists=fs.readdirSync(__dirname).filter(name=>name.endsWith('.balance.json'));
  assert.ok(lists.length>=11);
  for(const list of lists) {
    const name=list.replace('.balance.json',''),patch=JSON.parse(read('Tools',list));
    assert.match(sync,new RegExp(`'(art|game)/${name}'`),name+' is not patched by Sync-Core.cjs');
    let core=read('runtime','core',name+'.js');
    for(let i=patch.length-1;i>=0;i--) {
      const {find,replace}=patch[i],found=core.split(replace).length-1;
      assert.ok(found>0,`${list} #${i+1} is missing in the core: ${replace.slice(0,80)}`);
      if(found===1)core=core.replace(replace,()=>find);
    }
  }
  for(const name of ['Courtyards.js','CountryArt.js'])
    assert.ok(read('runtime','core','dioramas.js').includes(read('Tools',name).trim()),name+' differs from the runtime');
  assert.ok(read('runtime','core','dioramas.js').includes(read('Tools','Districts71.js').trim()),'Districts71.js and the core differ');
});

test('every file the game loads at run time is part of the package',()=>{
  const pack=read('Tools','Package-Windows.ps1'),runtime=path.join(__dirname,'..','runtime');
  for(const name of fs.readdirSync(runtime).filter(name=>/\.(cjs|json)$/.test(name)&&!name.includes('.test.')))
    assert.ok(pack.includes(`'${name}'`)||pack.includes(`runtime\\${name}`),name+' is missing from the package');
});

test('native runtime keeps geometry and fur without browser assets or WebGL uploads',()=>{
  const core=name=>read('runtime','core',name+'.js');
  assert.match(core('forge'),/window\.CT_RUFF=/);
  assert.doesNotMatch(core('forge'),/CTForge|data:image/);
  assert.doesNotMatch(core('gl'),/webgl|#version 300 es|\.createShader\(/i);
  assert.doesNotMatch(core('view'),/renderer\.gl\b|coastPixels|shorePixels/);
  assert.doesNotMatch(read('runtime','Visuals.cjs'),/matinee|texSubImage2D/);
  assert.doesNotMatch(read('Tools','Sync-Core.cjs'),/art\/matinee/);
  const pack=read('Tools','Package-Windows.ps1');
  assert.doesNotMatch(pack,/matinee\.js|browser\.js|wrapper\.mjs|CompressionLevel\]::Fastest/);
  assert.ok(pack.includes('vendor\\ws\\LICENSE'));
});

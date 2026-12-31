'use strict';
// Keep the CPU scene graph, animation and projection used by the native stage.
// Apply after the gameplay/portrait patches. Stop on changed web source instead
// of silently dropping a second block or bringing back a browser dependency.
function nativeCore(name,source) {
  function at(marker) {
    const i=source.indexOf(marker);
    if(i<0||source.lastIndexOf(marker)!==i)throw Error(name+': missing or ambiguous '+marker);
    return i;
  }
  function cut(start,end,replacement='') {
    const from=at(start),to=at(end);
    if(to<=from)throw Error(name+': unexpected order at '+start);
    source=source.slice(0,from)+replacement+source.slice(to);
  }
  function drop(line) {
    at(line);
    source=source.replace(line,'');
  }
  if(name==='art/forge') {
    // The fur weights share a file with the browser's JPEG probes.
    if(!/^window\.CT_RUFF=[^\n]+;\nwindow\.CTForge=[^\n]+;\n?$/.test(source))throw Error('Changed forge layout');
    return source.split('\n')[0]+'\n';
  }
  if(name==='engine/gl') {
    cut('/* Clawtillery',' * Conventions:',"/* Clawtillery - CPU geometry and camera math for Unreal.\n");
    drop(' this.vao = null; this.vbo = null;');
    cut('  // --------------------------------------------------------------- shaders','    _collect(roots) {','  class Renderer {\n');
    cut('    _submit(it,u,depth) {','    project(p) {');
    cut('    // CSS pixel -> point on the plane','  global.CT3D =','  }\n\n');
  }
  if(name==='game/view') {
    // Unreal surveys the coast from the actual mesh in AClawStage::TraceCoast.
    // Keep water height, prop support, scorch/smoke effects and the coaster.
    drop('      CT.Premiere?.prepare(this);\n');
    cut('      const gl=this.renderer.gl, {nx,nz,C}', '      this.scorches=[];\n      this.ripples', '      this.island={water:-1};\n');
    cut('      this.ripples??=[];', '      this.island.burnAge=');
    cut('      this.island.probe=', '    updateShore() {','    }\n');
    cut('      // Clock the wash from the water','      if(t.version===this.shoreVersion');
    cut('      // A short chamfer distance transform','    // A close impact can arrive','    }\n');
    drop('          if(Math.abs(e.y-this.state.turn.waterLevel)<e.r*1.14)this.ripple(p,clamp(e.r*.017,.32,1.34));\n');
    drop('          this.ripple(p,e.big?1.18:.68);\n');
    cut('    contactShadows(state){','    update(dt,state,events=[],ui={}) {');
    drop('      this.contactShadows(state);\n');
    cut('      while(this.ripples.length','      this.scorches.forEach(');
    drop('      this.updateHeading(ui);\n');
    cut('      this.island.lightweight=', '      // Optional object module:');
    drop('      CT.Premiere?.update(this);\n');
    cut('      this.renderer.render(this.roots,this.camera,','    // Follow the animated head','      this.renderer.render(this.roots,this.camera);\n    }\n');
    cut('    // A heading, never a range forecast.', '    aimPoint(shot,hook,shooter) {');
    cut('      this.track(this.root);\n      for(const m of Object.values(this.fx.mesh))','      this.root.children.length=0;');
  }
  return source;
}
module.exports={nativeCore};

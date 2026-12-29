'use strict';
// Local hazard labels for the explosive barrels, and a tavern backdrop without the pirate palms.
// Pure text patch for Sync-Core: (name, LF source) => source. Presentation only.
const patches={
 'art/art':[
  ['draw({layer,W,H,L,range,pick,across,side});',
   'draw({layer,W,H,L,range,pick,across,side,place:world.id,hour});'],
  ['const harbor=backdrop(({layer,W,H,L,range,pick,across,side})=>{',
   'const harbor=backdrop(({layer,W,H,L,range,pick,across,side,place})=>{'],
  ['const a=x+j*135,y=L+range(284,427),u=a+j*74;',
   `const a=x+j*135,y=L+range(284,427),u=a+j*74;
          // Skip after the draw above, so boats and islands keep their RNG stream.
          if(place==='tavern')continue;`]
 ],
 'game/scenery':[
  ['function powderKeg(b,orbital){','function powderKeg(b,orbital,id){'],
  ['skullPlates(b,orbital,false);','skullPlates(b,id,false);'],
  ['skullPlates(b,orbital,true);','skullPlates(b,id,true);'],
  ['}else powderKeg(b,orbital);','}else powderKeg(b,orbital,id);'],
  [`  function skullPlates(b,orbital,studio){
    const accent=orbital?'ffad32':'eeb656',steel=orbital?'282d4b':'372936';
`,
   `  // Shape and stock belong to the map. The pale cat skull on a dark field with
  // a little amber is the shared warning. Outlines are convex, counterclockwise
  // and stay inside the old diamond's bounds. Layers run from rim to field.
  const hazardPlates={
    // Beer mat on a wooden disc.
    tavern:{shape:Array.from({length:12},(_,k)=>[cos(k*PI/6),sin(k*PI/6)]),bone:'fff2cd',
      layers:[[.475,'7a4a2b'],[.44,'ead2a2'],[.345,'e09a35'],[.31,'2a2130']]},
    // Embossed foil label from the rum store.
    pirates:{shape:[[-.76,-.8],[.76,-.8],[1,-.5],[1,.5],[.76,.8],[-.76,.8],[-1,.5],[-1,-.5]],bone:'fff2cd',
      layers:[[.44,'d9a54c'],[.405,'8d5a2a'],[.38,'4c1d2b']]},
    // Pewter tag cut like a lancet window.
    abbey:{shape:[[-.72,-1],[.72,-1],[.72,.2],[.42,.68],[0,1],[-.42,.68],[-.72,.2]],bone:'f1ecdd',
      layers:[[.475,'a9b1b8'],[.44,'d8963c'],[.405,'262939']]},
    // Enamelled cargo tag with one clipped corner. It fits a single pod panel.
    orbit:{shape:[[-1,-1],[1,-1],[1,.55],[.55,1],[-1,1]],bone:'f4f7f8',
      layers:[[.42,'dfe6ea'],[.385,'f59a2f'],[.345,'211f31']]}
  };
  function skullPlates(b,id,studio){
    const orbital=id==='orbit',{shape,layers,bone}=hazardPlates[id]||hazardPlates.tavern;
    const ground=layers[layers.length-1][1];
`],
  ['// A dark diamond with a cat skull faces each approach. Local y is',
   '// A local label with the cat skull faces each approach. Local y is'],
  [`      for(const [w,r,col] of [[.475,.967,steel],[.427,.976,accent],[.36,.986,'211f31']]){
        quad(r,col,[-w,0],[0,-w],[w,0],[0,w]);
      }
      const bone='fff2cd';
`,
   `      layers.forEach(([w,col],k)=>{
        const rim=shape.map(([x,y])=>point(x*w,y*w,.967+.006*k));
        for(let j=2;j<rim.length;j++)b.tri(rim[0],rim[j-1],rim[j],rgb(col));
      });
`],
  // The notch between the ears has to match the field behind it.
  [`quad(.997,'211f31',[-.175,.181]`,'quad(.997,ground,[-.175,.181]']
 ]
};
module.exports=(name,source)=>{
 if(!Object.hasOwn(patches,name)) return source;
 if(typeof source!=='string'||source.includes('\r')) throw new Error('Badges72 '+name+': expected LF text');
 patches[name].forEach(([find,replace],i)=>{
  const at=source.indexOf(find);
  if(at<0||at!==source.lastIndexOf(find))
   throw new Error('Badges72 '+name+' change #'+(i+1)+(at<0?' context missing: ':' context not unique: ')+JSON.stringify(find.slice(0,80)));
  source=source.slice(0,at)+replace+source.slice(at+find.length);
 });
 return source;
};

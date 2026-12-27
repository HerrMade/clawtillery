/* Clawtillery • Captain Dredge. Display only. The rig stays outside
 * the playable islands, away from the helm and target overlays. */
'use strict';
(function({CT,CT3D}){
  const {Node}=CT3D, {sin,cos}=Math;
  const sites={
    harbor:[.596,-250,78],
    pirates:[.599,-255,79],
    aquarium:[.50,-230,90],
  };
  function assemble(view,scale) {
    const body=new Node('Captain Dredge');
    body.scale.fill(scale);
    const arm=[],geometry=[];
    function solid(name,parent) {
      const n=new Node(name,CT.studioMesh(name));
      n.userData.backdrop=true;
      n.userData.enamel=true;
      n.castShadow=false;
      n.emissive=.11;
      parent.add(n);
      geometry.push(n);
      return n;
    }
    const bell=solid('dredge',body);
    const eye=solid('iris',bell);
    eye.emissive=.85;
    for(const s of [-1,1]) {
      for(const [name,x,y,z] of [['claw',.824,.25,.33],['boom',1.075,.396,-.071],['curl',3.874,.092,-.749]]) {
        const joint=new Node(name+' hinge');
        joint.pos=[x*s,y,z];
        const part=solid(name+s,joint);
        part.pos=joint.pos.map(p=>-p);
        body.add(joint);
        arm.push({joint,s,name});
      }
    }
    view.root.add(body);
    view.track(body);
    return {body,arm,eye,bell,geometry};
  }
  CT.salvage=function(view) {
    const L=view.state.level,site=sites[L.id||view.state.cfg?.level];
    if(!view.ultra||!site||!CT.dredgeParts||!CT.studioMesh||view.overview){
      if(view.dredge)view.dredge.body.visible=false;
      view.env.wake=null;
      return;
    }
    const t=view.clock,[frac,z,scale]=site;
    const rig=view.dredge||(view.dredge=assemble(view,scale));
    const {arm,body,eye,bell}=rig;
    const x=L.width*frac+sin(.095*t)*35;
    const y=view.state.turn.waterLevel+scale*(.038-.062*cos(t*.67)+.027*sin(t*1.72));
    const camera=view.camera.pos;
    const visible=camera[2]>z+scale*3.1;
    body.visible=visible;
    view.env.wake=visible?[x,z,scale,.65+.34*sin(t*1.72)]:null;
    if(!visible)return;
    const target=view.state.activeCat?.();
    const yaw=target?Math.atan2(target.x-x,Math.max(1,target.z-z)):0;
    // The operator follows the action at the speed of the brass turntable.
    const delta=Math.min(.09,Math.max(0,t-(rig.time??t)));rig.time=t;
    rig.pan=(rig.pan||0)+(yaw-(rig.pan||0))*(1-Math.exp(-delta*.55));
    body.pos=[x,y,z];
    body.rot=[.027*sin(t*.71),.33*rig.pan+.067*sin(t*.62),.041*sin(t*.91)];
    bell.rot[1]=.42*rig.pan+.044*sin(t*1.21);
    bell.rot[2]=.048*sin(t*.87+.3);
    const blink=Math.exp(-Math.pow((t%6.13-4.1)*12,2));
    eye.emissive=.57+.19*sin(t*2.7)+.13*sin(t*.55);
    eye.visible=blink<.57;
    for(const {joint,s,name} of arm){
      const p=t*1.21+s*1.86;
      if(name==='curl'){
        joint.rot=[.185*cos(.71*p),.208*sin(.65*p),s*(.121*sin(p*.73)+.038*sin(p*2.2))];
        joint.pos[1]=.08+.159*sin(p*.95);
      }else if(name==='boom'){
        joint.rot=[.159*cos(p),.119*sin(p*.63),s*(.095*sin(p)-.032)];
      }else {
        joint.rot=[.11*cos(p)+.095,.146*cos(p*.66),s*.156*sin(p+.7)];
      }
    }
    const ext=[x-6*scale,y-2*scale,z-4*scale,x+6*scale,y+4*scale,z+4*scale];
    for(const n of rig.geometry)n.userData.box=ext;
  };
})(window);

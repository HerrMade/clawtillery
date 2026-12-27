/* Clawtillery – local atmosphere. The match supplies the wind, time of
 * day and weather. All animation and debris stay on the rendering side. */
'use strict';
(function ({CT,CT3D}) {
  const {V3:V}=CT3D;
  const {sin,cos,min,max,exp}=Math;
  const skies={
    day:{
      skyTop:[.16,.65,.99],skyBottom:[.95,.94,.79],skySunColor:[1,.95,.77],
      sunDir:[-.45,.79,.43],sunColor:[1,.92,.78],fogColor:[.79,.9,.95],
      ambientTop:[.5,.63,.74],ambientBottom:[.51,.35,.4]
    },
    sunset:{
      skyTop:[.35,.24,.63],skyBottom:[1,.56,.27],skySunColor:[1,.8,.42],
      sunDir:[.79,.28,.54],sunColor:[1,.67,.39],fogColor:[.97,.56,.43],
      ambientTop:[.69,.55,.68],ambientBottom:[.56,.31,.48]
    },
    night:{
      skyTop:[.035,.039,.18],skyBottom:[.28,.27,.54],skySunColor:[.66,.82,1],
      sunDir:[-.62,.49,.59],sunColor:[.59,.77,1.04],fogColor:[.23,.23,.49],
      ambientTop:[.36,.41,.69],ambientBottom:[.37,.22,.46]
    }
  };

  function setup(view) {
    const {env,state}=view, cfg=state.cfg || {};
    const map=state.level.id || cfg.level;
    const weather=cfg.weather==='rain'?1:cfg.weather==='snow'?-1:
      ((!cfg.weather || cfg.weather==='auto') && map==='winter'?-1:0);
    const custom=Object.hasOwn(skies,cfg.sky);
    if(custom)for(const [key,value] of Object.entries(skies[cfg.sky]))env[key]=value.slice();
    const dark=env.skyTop[0]+env.skyTop[1]<.33;
    if(weather) {
      const rain=weather>0;
      const cloud=dark?[.27,.29,.49]:rain?[.43,.57,.72]:[.73,.86,.97];
      env.skyTop=V.lerp(env.skyTop,cloud,rain?.58:.36);
      env.skyBottom=V.lerp(env.skyBottom,cloud,.49);
      env.fogColor=V.lerp(env.fogColor,cloud,.54);
      env.skySunColor=V.scale(env.skySunColor,rain?.4:.72);
      env.sunColor=V.scale(env.sunColor,rain?.77:.93);
    }
    // Cool fill against low, amber key light. Keep the HUD and crosshair ungraded.
    // A map with its own light script is already balanced. Pulling it towards
    // this common grade would make all bright maps look alike.
    if(!dark && (custom || !view.theme.script)){
      const late=cfg.sky==='sunset'||map==='tavern'&&(!cfg.sky||cfg.sky==='auto');
      env.sunColor=V.lerp(env.sunColor,late?[1,.49,.21]:[1,.74,.5],.53);
      env.ambientTop=V.lerp(env.ambientTop||[.45,.5,.61],[.22,.34,.45],.63);
      env.ambientBottom=V.lerp(env.ambientBottom||[.25,.22,.21],[.23,.15,.19],.62);
      env.fogColor=V.lerp(env.fogColor,late?[.68,.37,.31]:[.45,.55,.57],.43);
      env.skyTop=V.lerp(env.skyTop,[.08,.24,.31],.36);
    }
    env.wind=state.turn.wind.slice();
    env.climate=[0,0,weather,dark?(weather?.26:1):0];
    env.flash=[0,0,0,0];
    env.precipitation=0;
    for(const prop of view.props) if(prop.grass)prop.restRoll=prop.node.rot[2];
    return {flashAge:1,flashRadius:0,random:CT.rng(5381)};
  }

  function breeze(view,dt) {
    const {env,state,clock:t,camera}=view, {wind,climate}=env;
    const gust=1+.13*sin(t*3.1)+.09*sin(t*6.8);
    // Integrate an eased wind velocity. Changing turns never moves the
    // clouds, wave pattern or suspended leaves to a new starting point.
    for(let i=0;i<2;i++){
      wind[i]=CT.lerp(wind[i],state.turn.wind[i],1-exp(-4.3*dt));
      climate[i]+=wind[i]*39*dt*gust;
    }
    if(climate[2]) {
      const roof=state.terrain.rayCast(camera.pos,[0,1,0],240);
      const visibility=view.overview || roof ? 0 : view.aiming ? .47 : 1;
      env.precipitation=CT.lerp(env.precipitation,visibility,1-exp(-12*dt));
      if(view.overview) env.precipitation=0;
      // The director recalculates both distances for each camera shot.
      const lift=max(0,env.fogNear-view.theme.env.fogNear);
      env.fogNear-=view.theme.env.fogNear*.18;
      env.fogFar=max(env.fogNear+600,env.fogFar-.17*view.theme.env.fogFar+lift*.1);
    }
    function bend(p,offset) {
      const n=p.node;
      n.rot[2]=offset;
      if(p.flat || !n.visible || p.gone)return;
      const phase=t*3.1-.046*(wind[0]*p.x+wind[1]*p.z);
      const lean=(.26+.083*sin(phase)+.035*sin(phase*1.7))*gust;
      n.rot[2]-=lean*wind[0];
      n.rot[0]+=lean*wind[1]*cos(n.rot[1]);
    }
    for(const p of view.props) if(p.grass) bend(p,p.restRoll);
    for(const p of view.nearby) {
      if(p.grass) bend(p,0);
      else p.node.rot[2]=0;
    }

    // Reuse the game's pooled leaf meshes. Coordinates wrap in world
    // space so orbiting the camera never reverses the direction of wind.
    if(view.overview)return;
    const eye=camera.pos, axis=V.norm(V.sub(camera.target,eye));
    const wrap=(v,center)=>v-420*Math.round((v-center)/420);
    for(let i=0;i<view.drift.length;i++) {
      if(view.quality==='low' && i>=9)break;
      const {x,y,z,n}=view.drift[i];
      n.pos[0]=wrap(420*x+climate[0]+6*sin(1.7*t+z*38),eye[0]+axis[0]*104);
      n.pos[2]=wrap(420*z+climate[1]+4*cos(t+y*14),eye[2]+axis[2]*104);
      n.visible=V.len(V.sub(n.pos,eye))>56 && n.pos[1]>view.island.water;
    }
  }

  // Incandescent fragments. Liquid sheets and drops use the shared splash pool.
  function streaks(view,air,p,r) {
    const {fx}=view, low=view.quality==='low', rand=air.random;
    const count=min(low?7:r>=56?26:19,(low?55:112)-fx.active.length);
    const start=rand()*6.283;
    for(let i=0;i<count;i++) {
      const a=i*2.4+start, speed=min(417,r*(2.5+rand()*3.7));
      const d=[cos(a),0,sin(a)], q=V.add(p,V.scale(d,r*.46));
      const v=V.scale(d,speed);
      v[1]=22+rand()*min(228,r*3.54);
      const color=i%4?[1,.77,.31]:[1,.26,.055];
      const item=fx.line(q,V.add(q,V.scale(v,.071)),color,.42+rand()*.39,.41+rand()*.38,v);
      if(!item)break;
      item.g=174;
      item.opacity=.96;
      item.jet='spark';
      item.n.emissive=1.22;
    }
  }

  function animateStreak(view,item,dt) {
    const {n,v}=item, t=1-item.left/item.life;
    if(n.pos[1]<view.state.turn.waterLevel-.8 || (t>.08 && view.state.terrain.solid(...n.pos))) {
      item.left=0;
      // Shape nodes are shared with other effects. Keep visibility at its
      // default during recycling and cull this last frame through alpha.
      n.alpha=0;
      return;
    }
    const drag=exp(-1.72*dt);
    v[0]*=drag; v[2]*=drag;
    const speed=max(.01,V.len(v));
    n.rot=[Math.asin(v[2]/speed),0,Math.atan2(-v[0],v[1])];
    n.scale[1]=speed*.074*(1-.81*t);
    n.tint=V.lerp([1,.96,.53],[1,.13,.025],CT.smooth(.03,.81,t));
    n.alpha*=CT.smooth(7,28,V.len(V.sub(n.pos,view.camera.pos)));
  }

  // Follow the terrain shader's eight actual impact marks. Find smouldering
  // spots on the freshly carved walls only once. Re-check the substrate on
  // emission in case the next hit has cut away that patch of ground.
  function embers(view,air) {
    const {island,scorches,clock,state,fx,env}=view;
    const low=view.quality==='low';
    let budget=low?2:6;
    for(let i=0;i<scorches.length;i++) {
      const mark=scorches[i], age=clock-mark.t;
      // View repacks the radii each frame. Leave world positions and the
      // fade-out intact while carrying the soot a bit beyond the crater lip.
      island.burns[i*4+3]*=1.17;
      if(age>3.7||view.overview||budget<=0||mark.r<18)continue;
      if(!mark.coals) {
        mark.coals=[]; mark.nextPuff=.31;
        for(let j=0;j<(low?3:7);j++) {
          const a=j*2.4+mark.t, d=V.norm([cos(a),-.21-air.random()*1.34,sin(a)]);
          const hit=state.terrain.rayCast(mark.p,d,mark.r*1.52);
          if(!hit||!hit.dist||hit.y<=state.turn.waterLevel)continue;
          const p=[hit.x,hit.y,hit.z], normal=state.terrain.normal(...p);
          mark.coals.push({p:V.add(p,V.scale(normal,1.8)),base:V.sub(p,V.scale(normal,2))});
        }
      }
      if(age<mark.nextPuff||!mark.coals.length)continue;
      mark.nextPuff=age+.057+age*.061;
      const c=mark.coals[Math.floor(air.random()*mark.coals.length)];
      if(c.p[1]<=state.turn.waterLevel||!state.terrain.solid(...c.base)||state.terrain.solid(...c.p))continue;
      budget--;
      const lift=air.random(),dx=env.wind[0]*16,dz=env.wind[1]*16;
      fx.dot(c.p,[1,.21,.019],5,.22,[0,0,0],0,true,-3,.58);
      fx.dot(c.p,[1,.36+.42*lift,.08],1.92,.47+.51*lift,[dx,16+lift*31,dz],20,true,-1.62,.92);
      if(!low&&lift>.25)
        fx.dot(c.p,[.115,.11,.14],5,.88,[dx,21,dz],-4,false,13,.4);
    }
  }

  function impacts(view,air,events,dt) {
    const {env,fx,state}=view;
    air.flashAge+=dt;
    for(const e of events) if(e.e==='boom' && e.r>0) {
      const p=[e.x,e.y+e.r*.35,e.z];
      if(air.flashAge>.1 || e.r*3.7>air.flashRadius){
        air.flashAge=0;
        air.close=view.localControl && V.len(V.sub(view.camera.pos,p))<max(145,e.r*2.4);
        air.flashRadius=min(275,e.r*(air.close?2.35:3.7));
        air.source=p;
        const color=CT.blastColors?.[e.weapon];
        air.flashTint=color?V.lerp(color,[1,.85,.58],.24):[1,.53,.145];
      }
      streaks(view,air,p,e.r);
    }
    embers(view,air);
    if(air.source)view.illuminate(air.source,air.flashRadius*(1-CT.smooth(.012,air.close?.17:.32,air.flashAge)),air.flashTint);
    for(const item of fx.active) {
      if(item.flare)view.illuminate(item.n.pos,65*item.left/item.life,[.87,.35,.052]);
      if(item.jet){animateStreak(view,item,dt);continue;}
      const {n,kind,v}=item;
      if(kind==='puff' || kind==='tuft') {
        v[0]+=env.wind[0]*dt*42;
        v[2]+=env.wind[1]*dt*42;
      }
      if(kind!=='chip' || item.life-item.left<.08 || v[1]>=0)continue;
      if(n.pos[1]<state.turn.waterLevel) {
        item.left=0;
        continue;
      }
      if(!state.terrain.solid(...n.pos))continue;
      // One rebound off the freshly cut terrain before settling.
      n.pos=V.sub(n.pos,V.scale(v,dt));
      if(item.bounced || state.terrain.solid(...n.pos)) {
        item.left=0;
        continue;
      }
      item.bounced=true;
      v[0]*=.56; v[1]*=-.41; v[2]*=.56;
    }
  }

  // Light-catching motes and ground splashes are anchored to the level
  // instead of the camera, with one emission clock per local view.
  function weatherDetails(v,a,dt){
    if(v.overview||!v.ready||v.quality==='low'||!dt)return;
    const {state:s,env,fx}=v, id=s.level.id||s.cfg.level;
    const rain=env.climate[2]>0,flakes=env.climate[2]<0;
    const tavern=id==='tavern',reef=id==='aquarium',orbit=id==='orbit';
    const rate=(v.ultra?1:.52)*(rain?43:flakes?14:tavern?26:reef?21:id==='abbey'?17:8);
    a.emit=(a.emit||0)+rate*min(dt,.08);
    const rand=a.random;
    while(a.emit>=1){
      a.emit-=1;
      if(fx.parts.length>580)continue;
      const theta=rand()*6.283,dist=39+rand()*195;
      const center=v.camera.target;
      const x=center[0]+dist*cos(theta),z=center[2]+dist*sin(theta);
      if(x<0||x>s.level.width||z<0||z>s.level.depth)continue;
      const y=s.terrain.topAt(x,z);
      if(rain||flakes){
        if(!env.precipitation||y<=s.turn.waterLevel||y>v.camera.pos[1]+24)continue;
        if(rain){
          for(let j=0;j<3;j++)
            fx.dot([x,y+1,z],[.67,.88,1],.86,.19,[rand()*31-15,12+rand()*14,rand()*26-13],174,true,-.69,.55);
        }else fx.dot([x,y+1,z],[.86,.93,1],1.2,.91,[env.wind[0]*12,4,env.wind[1]*12],8,true,.1,.78);
      }else if(id==='abbey'){
        const p=[x,max(y,s.turn.waterLevel)+19+rand()*125,z];
        fx.dot(p,rand()>.42?[1,.55,.13]:[1,.89,.54],.62+rand()*1.04,1.58+rand(),
          [env.wind[0]*9+4,3+rand()*7,env.wind[1]*9],0,true,-.16,.58);
      }else if(tavern && rand()<.39){
        // Blue-grey wisps curl upwards above the brass rail.
        const side=rand()<.5?1:-1;
        const p=[800+side*313,281,800-side*55];
        if(!s.terrain.solid(p[0],205,p[2]))continue;
        fx.dot(p,[.75,.79,.92],4+rand()*3,2.1,[7*sin(v.clock*2),24+rand()*12,4*cos(v.clock)],-2,false,18,.095);
      }else{
        const p=[x,max(y,s.turn.waterLevel)+7+rand()*104,z];
        const shade=reef?[.31,.91,1]:orbit?[.62,.75,1]:[1,.76,.34];
        fx.dot(p,shade,(reef?1.39:.57)+rand()*.84,1.3+rand(),
          [env.wind[0]*10,reef?26:3+rand()*9,env.wind[1]*10],0,true,-.2,reef?.49:.32);
      }
    }
  }

  const update=CT.View.prototype.update;
  CT.View.prototype.update=function(dt,state,events=[],ui={}) {
    update.call(this,dt,state,events,ui);
    if(this.disposed)return;
    if(!this.atmosphere) {
      this.atmosphere=setup(this);
    }
    breeze(this,dt);
    impacts(this,this.atmosphere,events,dt);
    weatherDetails(this,this.atmosphere,dt);
  };
})(typeof window!=='undefined'?window:globalThis);

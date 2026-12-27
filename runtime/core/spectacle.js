/* Presentation only. The pool, trail samples and random sequence belong to
 * a single view, so replays and network snapshots never own visual debris. */
'use strict';
(function ({CT,CT3D}) {
  const {MeshBuilder:Builder,Node,V3:V}=CT3D;
  const {sin,cos,PI,max,min,exp}=Math, TAU=2*PI;
  const {smooth}=CT;
  const WHITE=[1,1,1], HOT=[1,.9,.52], FIRE=[1,.155,.019], SOOT=[.088,.079,.095], DOWN=[0,-1,0];
  const MAX_PIECES=136, MAX_TRAIL=32;
  const offset=(p,d,s)=>V.add(p,V.scale(d,s));
  const direction=(a,h)=>[cos(a),h,sin(a)];
  const heat=CT.blastColors={
    laserMissile:[1,.045,.02],catnipCluster:[.29,.94,.085],catnipBomblet:[.34,.83,.063],
    milkBomb:[.98,.61,.28],saintBell:[1,.5,.045],sunbeam:[1,.44,.032],
    thunder:[.17,.54,1],nova:[.59,.094,1],sardineSwarm:[.11,.58,.98],sprat:[.19,.51,1],
    chainTuna:[.16,.65,.99],meteorStorm:[1,.108,.023],tunaTnt:[1,.11,.015]
  };

  // Sculpt one watertight billow. The lobes share one surface so translucent
  // smoke has no intersecting shells. Bake the creases and bounce light into it.
  function billow() {
    const b=new Builder(), lobes=[];
    for(let i=0;i<13;i++) {
      const y=(i+.5)*2/13-1, r=Math.sqrt(1-y*y), a=i*2.4;
      lobes.push([r*cos(a),y,r*sin(a)]);
    }
    b._surface((u,v)=>{
      const a=TAU*u,t=PI*v, d=[cos(a)*sin(t),-cos(t),sin(a)*sin(t)];
      let radius=.67;
      for(let j=0;j<lobes.length;j++)
        radius+=(.25+.11*sin(j*14))*exp((V.dot(d,lobes[j])-1)*14);
      return V.scale(d,radius);
    },32,20,WHITE);
    for(let i=0;i<b.v.length;i+=9) {
      const [x,y,z]=b.v.slice(i,i+3);
      const ao=.41+.59*smooth(.67,.91,Math.hypot(x,y,z)), bounce=1-smooth(-.85,.2,y);
      b.v[i+6]=ao;
      b.v[i+7]=ao*(1-.34*bounce);
      b.v[i+8]=ao*(1-.45*bounce);
    }
    return b.build();
  }

  // A chisel-cut flash core with a darker edge. +Y follows the burst.
  function lance() {
    const b=new Builder(), tip=[0,1,0], base=[0,0,0];
    const edge=[[1,.23,0],[0,.18,.38],[-.64,.33,0],[0,.18,-.38]];
    for(let i=0;i<4;i++) {
      const p=edge[i],q=edge[(i+1)%4], light=i%2?[1,.45,.12]:WHITE;
      b.tri(q,p,tip,[light,light,[1,.38,.07]]);
      b.tri(p,q,base,[light,light,WHITE]);
    }
    return b.build();
  }

  class Spectacle {
    constructor(view) {
      this.view=view;
      this.blasts=view.env.blasts=[];
      this.active=[]; this.spare=[]; this.trails=new Map(); this.trailCount=0;
      this.random=CT.rng(0x5ca7);
      const stone=new Builder().sphere(1,WHITE,{seg:5,ring:4,flat:true,scale:[1,.62,.85]});
      this.mesh={smoke:billow(),shard:stone.build(),flash:lance()};
      for(const m of Object.values(this.mesh))view.meshes.add(m);
      const original=view.fx.boom;
      view.fx.boom=(...args)=>{
        if(view.quality!=='low')this.burst(...args);
        else original.apply(view.fx,args);
      };
    }

    spawn(kind,p,size,life,color,v) {
      const n=this.spare.pop() || new Node('burst');
      n.mesh=this.mesh[kind==='shard'||kind==='flash'?kind:'smoke'];
      n.userData.instance=true; n.castShadow=false; n.visible=true;
      n.tint=color; n.alpha=.99; n.unlit=kind==='flash'; n.emissive=0;
      n.rot=[0,this.random()*TAU,0]; n.pos=p.slice(); n.scale.fill(size);
      this.view.root.add(n);
      const a={kind,n,size,life,color,v,start:p,age:0,spin:this.random()*2-1,bounces:0};
      this.active.push(a);
      if(kind==='trail')this.trailCount++;
      return a;
    }

    burst(p,r,palette,weapon,near=false) {
      const {fx,state}=this.view, rand=this.random;
      const big=r>=60, ultra=this.view.ultra,free=(ultra?MAX_PIECES:79)-this.active.length;
      const fire=heat[weapon]||FIRE, spark=V.lerp(fire,HOT,.45);
      const soot=V.lerp([.11,.094,.117],palette.dust,.084);
      // Prioritise the largest and newest explosions during chain reactions.
      // Smaller hits still get the mesh burst, sparks and physical fragments.
      const cap=ultra?3:2;
      const weakest=this.blasts.reduce((a,b)=>a && a.r/(.3+a.age)<b.r/(.3+b.age)?a:b,null);
      const volume=r>=19 && (this.blasts.length<cap || r/.3>=weakest.r/(.3+weakest.age));
      if(volume){
        if(this.blasts.length>=cap)this.blasts.splice(this.blasts.indexOf(weakest),1);
        this.blasts.push({p,r,hot:fire,soot,near,age:0,seed:rand()*23,center:p.slice()});
      }
      fx.dot(p,HOT,r*(near?.78:1.18),near?.068:.124,[0,0,0],0,true,-r,.82);
      // Cluster impacts still get a compact flash even when the pool is full.
      if(free<14) {
        fx.spray(p,fire,10,r*1.2,3,95,true,.46);
        return;
      }
      const count=min(free,ultra?(big?55:38):(big?33:25)), phase=rand()*TAU;
      const core=volume?0:Math.ceil(count*.25),rays=Math.floor(count*.29),rim=Math.floor(count*.27);
      fx.spray(p,spark,big?63:36,r*2.7,1.53,154,true,.92);
      fx.spray(p,fire,big?36:20,r*1.38,2.4,65,true,.89);
      // Dry, near-black grit cuts across the bright core. No glow on the dirt.
      fx.spray(p,V.lerp(SOOT,palette.debris,.42),big?33:15,min(310,r*4.6),1.27,238,false,.78);
      for(let i=0;i<core;i++) {
        const a=phase+i*2.4, lift=i===0?1.18:.34+.64*rand();
        const d=V.scale(direction(a,0),r*(i===0?.04:.36+rand()*.32));
        d[1]=lift*r;
        this.spawn('fire',p,r*(.39+rand()*.21),1.31+rand()*.58,
          V.lerp(SOOT,palette.dust,.07+.21*rand()),d);
        fx.dot(offset(p,d,.46),i%2?fire:HOT,r*.58,.22,V.scale(d,.5),0,true,-r,.59);
      }
      for(let i=0;i<rays;i++) {
        const angle=phase+TAU*(i+.28*rand())/rays;
        const d=V.norm(direction(angle,i%3===0?1.25+rand():rand()*.73-.17));
        const a=this.spawn('flash',p,r*(1.15+.81*rand()),.13+rand()*.18,
          i%3===0?HOT:spark,d);
        a.n.rot=[Math.asin(d[2]),0,Math.atan2(-d[0],d[1])];
      }
      // Trace against the freshly cut terrain. Airbursts don't leave dust rings.
      const {terrain,turn}=state;
      for(let i=0;i<rim;i++) {
        const d=direction(phase+TAU*i/rim,0);
        const q=offset(p,d,.96*r);
        q[1]+=.49*r;
        const ground=terrain.rayCast(q,DOWN,1.52*r);
        if(!ground || ground.dist===0 || ground.y<=turn.waterLevel)continue;
        d[1]=.13+rand()*.22;
        this.spawn('dust',[q[0],ground.y,q[2]],r*(.22+rand()*.21),.55+rand()*.45,
          V.lerp(palette.dust,SOOT,.32),V.scale(d,(.52+rand()*.56)*r));
      }
      const range=min(r,90);
      for(let i=rim+rays+core;i<count;i++) {
        const d=direction(i*2.4+phase,0), v=V.scale(d,(1.02+rand()*1.86)*range);
        v[1]=44+rand()*2.52*range;
        this.spawn('shard',offset(p,d,.14*r),1.7+rand()*min(4,r*.057),1.18+.48*rand(),
          V.lerp(i%3?palette.debris:palette.dust,SOOT,.33+.42*rand()),v);
      }
    }

    shard(a,dt,t) {
      const {terrain,turn}=this.view.state, {n,v}=a;
      v[1]-=250*dt;
      const next=offset(n.pos,v,dt);
      // Sweep each flight segment. rayCast samples in voxel steps and can
      // miss the last partial step, so also test the end point.
      const speed=V.len(v), dist=speed*dt;
      const hit=dist>terrain.C*.4 && terrain.rayCast(n.pos,V.norm(v),dist);
      if(hit || terrain.solid(...next)) {
        if(++a.bounces>2 || hit?.dist===0 || speed<25)return false;
        const q=hit?[hit.x,hit.y,hit.z]:next, normal=terrain.normal(...q);
        const s=V.dot(v,normal);
        if(s>=0)return false;
        a.v=V.scale(offset(v,normal,-1.69*s),.55);
        n.pos=offset(q,normal,a.size*.7);
        this.view.fx.dot(n.pos,a.color,a.size*1.6,.24,[0,5,0],0,false,5,.54);
      } else n.pos=next;
      if(n.pos[1]<turn.waterLevel) {
        this.view.fx.dot(n.pos,WHITE,a.size*1.4,.31,[0,34,0],80,false,5,.82);
        return false;
      }
      n.rot[0]+=dt*11; n.rot[2]+=dt*a.spin*15;
      n.scale.fill(a.size*(1-smooth(.62,1,t)));
      // The hottest fragments glow briefly at the cut face, then carbonise.
      const heat=(1-smooth(.03,.34,t))*max(0,a.spin);
      n.tint=V.lerp(a.color,FIRE,heat);
      n.alpha=1; n.emissive=.85*heat;
      return true;
    }

    plume(a,t) {
      const {kind,n,size,v,age,start,color}=a;
      const wind=this.view.env.wind;
      if(kind==='flash') {
        const stretch=.17+.83*(1-(1-t)**5), retreat=smooth(.14,1,t);
        const width=size*.028*(1-retreat*.93);
        n.pos=offset(start,v,size*(.21+retreat*.78));
        n.scale=[width,size*stretch*(1-retreat*.91),width];
        n.alpha=.93*(1-smooth(.39,1,t)); n.emissive=.83;
        return;
      }

      const fire=kind==='fire', dust=kind==='dust';
      const progress=fire?1-exp(-age*5):1-(1-t)**3;
      n.pos=offset(start,v,progress);
      n.pos[0]+=wind[0]*age*age*17;
      n.pos[2]+=wind[1]*age*age*17;
      n.rot[0]=a.spin*t*.75; n.rot[2]=a.spin*t*.54;
      const k=size*(.26+.74*progress)*(1-.32*smooth(.77,1,t));
      if(fire) {
        // Offset cooling times to expose patches of live flame through soot.
        const hot=1-smooth(.068,.39+.154*a.spin,age);
        n.pos[1]+=size*(1.71*t+.29*progress);
        n.pos[0]+=size*a.spin*.34*sin(t*5.7);
        n.rot[2]+=a.spin*t*.49;
        n.tint=V.lerp(color,V.lerp(HOT,FIRE,smooth(.018,.21,age)),hot);
        n.emissive=hot*.93+.016;
        n.alpha=(.65+hot*.34)*(1-smooth(.19,1,t));
        n.scale=[k,k*(.76+.66*progress),k];
      } else {
        n.pos[1]+=size*t*.79;
        n.alpha=(dust?.35:.43)*(1-smooth(.07,1,t));
        n.scale=[k,k*(dust?.66:.99),k];
      }
    }

    // Sample by world distance instead of frame count. A transported transverse
    // axis keeps the glowing spiral continuous through turns and vertical dives.
    trail() {
      const {state,objects,fx}=this.view;
      const live=this.trails;
      for(const [id] of live)if(!objects.has(id))live.delete(id);
      let budget=24;
      for(const o of state.objs) {
        if(o.kind!=='proj')continue;
        const yarn=o.type==='yarnRocket', laser=o.type==='laserMissile', fish=o.type==='fish';
        if(!yarn&&!laser&&!fish)continue;
        const p=objects.get(o.id)?.root.pos;
        if(!p)continue;
        const a=live.get(o.id);
        if(!a) {
          live.set(o.id,{prev:p.slice(),next:4,sample:0,side:[0,1,0]});
          continue;
        }
        const start=a.prev, delta=V.sub(p,start), len=V.len(delta);
        a.prev=p.slice();
        if(len<.001)continue;
        if(len>128 || budget<=0){a.ends=null;a.next=0;continue;}
        const d=V.norm(delta), ortho=V.cross(d,a.side);
        const up=V.norm(V.len(ortho)<.05?V.cross(d,Math.abs(d[2])<.9?[0,0,1]:[1,0,0]):ortho);
        a.side=V.cross(up,d);
        const col=fish?[.62,.92,1]:laser?[1,.16,.03]:[1,.16,.31];
        const shade=fish?[.45,.64,.8]:laser?[.33,.25,.31]:[.57,.35,.38];
        const nozzle=offset(p,d,fish?-5:-7);
        const hot=laser?[1,.55,.09]:fish?[.48,.78,1]:[1,.52,.31];
        if(fx.active.length<86){
          const jet=fx.line(nozzle,offset(nozzle,d,-(laser?15:9)),hot,1.44,.055);
          if(jet)jet.n.emissive=1.15;
        }
        fx.dot(nozzle,hot,5.9,.064,[0,0,0],0,true,-4,.56);
        let s=a.next;
        for(;s<len&&budget>0;s+=yarn?5:7,budget--) {
          const q=offset(start,d,s-(fish?5:7));
          const phase=a.sample++*.68;
          const tangential=offset(V.scale(up,cos(phase)),a.side,sin(phase));
          fx.dot(offset(q,tangential,2.4),col,1.47,.36,V.scale(tangential,13),0,true,-1.26,.78);
          // Join exact world-space samples. The yarn stays braided on curved
          // paths and the two hot strands dissipate at different rates.
          const ends=yarn?[offset(q,tangential,2.55),offset(q,tangential,-2.55)]:[q];
          if(a.ends && fx.active.length<91){
            for(let j=0;j<ends.length;j++){
              const strip=fx.line(a.ends[j],ends[j],j?[1,.78,.56]:col,yarn?(j?.51:.85):1.24,j?.29:.35);
              if(strip){strip.n.emissive=laser?.97:.34;strip.opacity=laser?.85:.91;}
            }
          }
          a.ends=ends;
          if(laser && a.sample%3===0){
            fx.dot(q,[1,.27,.065],5.4,.28,[0,4,0],0,true,-5.1,.43);
          } else if(fish && a.sample%4===0 && fx.active.length<108) {
            const edge=offset(q,tangential,3.8);
            const slice=fx.line(edge,offset(edge,d,-13),col,.48,.16,V.scale(tangential,9));
            if(slice)slice.opacity=.62;
          }
          if(a.sample%3===0 && this.trailCount<MAX_TRAIL && this.active.length<MAX_PIECES-42) {
            const v=offset(V.scale(tangential,2),d,-2);
            this.spawn('trail',q,fish?4.7:7.6,.56,shade,v);
          }
        }
        a.next=max(0,s-len);
      }
    }

    step(dt) {
      const {view,active}=this;
      const {pos:eye,target}=view.camera, axis=V.norm(V.sub(target,eye));
      for(let i=this.blasts.length-1;i>=0;i--){
        const b=this.blasts[i];
        b.age+=dt*(b.near&&b.age<.42?1.8:1)/(.81+.22*min(2,b.r/50));
        if(b.age>=1.44||view.quality==='low'){this.blasts.splice(i,1);continue;}
        const rise=.4*(1-exp(-b.age*6.8))+b.age*1.18;
        b.center=[b.p[0]+view.env.wind[0]*b.age*b.age*16,b.p[1]+b.r*rise,b.p[2]+view.env.wind[1]*b.age*b.age*16];
        b.distance=V.dot(V.sub(b.center,eye),axis);
      }
      this.blasts.sort((a,b)=>b.distance-a.distance);
      for(let i=active.length-1;i>=0;i--) {
        const a=active[i], n=a.n;
        a.age+=dt;
        const t=a.age/a.life;
        if(view.quality==='low' || t>=1 || (a.kind==='shard'&&!this.shard(a,dt,t))) {
          view.root.remove(n);
          this.spare.push(n);
          active[i]=active[active.length-1]; active.pop();
          if(a.kind==='trail')this.trailCount--;
          continue;
        }
        if(a.kind!=='shard')this.plume(a,t);
        // Keep the focus clear during close follow shots. Use the actual view
        // direction, including when a cliff pushes the camera into the cloud.
        const rel=V.sub(n.pos,eye), depth=V.dot(rel,axis);
        const radius=max(n.scale[0],n.scale[1],1);
        n.alpha*=smooth(radius*.65,radius*1.6+7,depth);
        if(a.kind!=='flash' && a.kind!=='shard') {
          const dist=V.len(V.cross(rel,axis));
          n.alpha*=1-.76*(1-smooth(.35,1.42,dist/radius))*smooth(.08,.38,a.age);
        }
        n.visible=n.alpha>.01;
      }
      if(view.quality!=='low')this.trail();
      else this.trails.clear();
    }
  }

  const update=CT.View.prototype.update;
  CT.View.prototype.update=function(dt,state,events=[],ui={}) {
    if(this.quality!=='low'&&!this.disposed&&!this.spectacle)this.spectacle=new Spectacle(this);
    update.call(this,dt,state,events,ui);
    if(!this.disposed && this.spectacle)this.spectacle.step(dt);
  };
})(typeof window!=='undefined'?window:globalThis);

'use strict';
// Four real bot seats. Policy wrappers live only in this offline experiment. Same physics and movement keys.
const {Bout,fixture}=require('./League.cjs'),{performance:clock}=require('node:perf_hooks');
const {CT}=globalThis;
const roles=['normal','runner','collector','direct'];
function trial(spec,tideRule='draw',live=false,policies=true){
 const s=clock.now(),b=new Bout(spec,{tideRule});
 const stats={gold:0,picked:0,special:0,used:0,elapsed:0,expired:0,stock:[],turnsByRole:{}};
 const pending=[];
 if(policies)for(let team=0;team<4;team++){
   const role=roles[(spec.shift+team)%4],sim=b.sim;
   sim.cfg.teams[team].persona=b.teams[team].persona=['sniper','brawler','trickster','sniper'][roles.indexOf(role)];
   const bot=new CT.AI(sim,team);
   bot.dice=CT.rng((b.match.botSeed^Math.imul(team+1,0x85ebca6b))>>>0);
   b.teams[team].role=role;
   if(role==='direct')bot._crateMove=()=>null;
   if(role==='runner')bot._crateMove=(cat,ctx)=>{
     const [foe]=bot._targets(cat,ctx);
     return foe?bot._approachMove(cat,foe,ctx):null;
   };
   if(role==='collector'){
     // Check the supply lane twice, even if the first box landed just after the turn opened.
     const plan=bot._planner.bind(bot);
     bot._planner=function*(cat){
       if(!this.moved&&!this._tab(cat)){
         const path=this._crateMove(cat,this._ctx(cat));
         if(path)return {move:path};
         if(this.sim.objs.some(o=>o.kind==='crate'&&!o.landed)&&this.sim.turn.timer>16){
           for(let j=0;j<20;j++)yield;
         }
       }
       return yield* plan(cat);
     };
   }
   b.match.ai.set(team,bot);
 }
 const observe=b.event.bind(b),attack=b.fired.bind(b);
 b.event=e=>{
   observe(e);
   if(e.e==='turn'){
     const key=b.teams[b.sim.turn.team].role||'normal';
     stats.turnsByRole[key]=(stats.turnsByRole[key]||0)+1;
   }
   if(e.e==='crate'&&e.kind==='gold')stats.gold++;
   if(e.e==='pickup'&&e.item){
     const team=b.sim.catById(e.catId).team;
     stats.picked++;if(['gold','epic'].includes(e.kind))stats.special++;
     pending.push({item:e.item,kind:e.kind,turn:b.turns,team});
     stats.stock.push({team,item:e.item,kind:e.kind});
   }
 };
 b.fired=e=>{
   const team=b.sim.catById(e.catId).team;
   const i=pending.findIndex(x=>x.item===e.weapon&&x.team===team);
   if(i>=0){const [p]=pending.splice(i,1);stats.used++;stats.elapsed+=b.turns-p.turn;}
   attack(e);
 };
 if(live){
   // A real frame clock, no synthetic performance.now and no tight loop starving the thinking budget.
   const wait=new Int32Array(new SharedArrayBuffer(4));
   while(!b.done){
     const start=clock.now();
     for(let i=0;i<4&&!b.done;i++)b.tick();
     if(!b.done)Atomics.wait(wait,0,0,Math.max(0,1000/60-(clock.now()-start)));
   }
 }else while(!b.done)b.advance(200);
 stats.unused=pending.length;delete stats.expired;
 const report=b.report('regular',clock.now()-s);
 return {...report,stats,tideRule,live,policy:policies,finished:b.done&&!b.broken};
}
function main(){
 const [kind='league',start='0',total='13']=process.argv.slice(2);
 if(!['tide','league','live','twice'].includes(kind)||![start,total].every(n=>/^\d{1,5}$/.test(n)))throw Error('league, live, twice or tide; start and count');
 for(let i=Number(start);i<Number(start)+Number(total);i++){
   const spec=fixture(i,476);
   spec.scheme=['standard','quick','cratechaos','mayhem','builders'][Math.floor(i/13)%5];
   if(kind==='tide')spec.scheme=i%2?'quick':'standard';
   for(const tide of kind==='tide'?['draw','points']:kind==='twice'?['draw','draw']:['draw']){
     const r=trial(spec,tide,kind==='live',kind!=='tide');
     console.log(JSON.stringify(r));
     if(r.faults.length||!r.finished)process.exitCode=1;
   }
 }
}
module.exports={trial};if(require.main===module)main();

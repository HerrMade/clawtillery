'use strict';
// Four comparable tavern rulesets using the same seeds and the existing league clock.
const {MODES,play,summary,SEEDS}=require('./TurnWait70.cjs')
MODES.zecheKurz={scheme:'quick',rules:{tavernBill:true}}
const count=Number(process.argv[2]||4);
if(!Number.isInteger(count)||count<1||count>SEEDS.length)throw Error('Use 1 to '+SEEDS.length+' paired seeds')
const reports=Object.fromEntries(Object.keys(MODES).map(mode=>[mode,[]]))
for(let n=0;n<count;n++)for(const [mode,rows] of Object.entries(reports)){
 const row=play(mode,n);rows.push(row)
 console.log(JSON.stringify(row))
 if(row.faults.length||!row.sim.finished)process.exitCode=1
}
for(const [mode,rows] of Object.entries(reports))console.log(JSON.stringify(summary(mode,rows)))

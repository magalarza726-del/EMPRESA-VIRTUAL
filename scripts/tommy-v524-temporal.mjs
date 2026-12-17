import fs from 'node:fs';
import {ROOTS,networkCase,actions,search,trials,metrics,SC} from '../src/scientific/temporal.js';
const [arg,out]=process.argv.slice(2),index=Number(arg),pilot=process.env.V524_PILOT==='1';
if(!Number.isInteger(index)||index<0||index>=6||!out)throw Error('Bad controls');
const seed=ROOTS[index%3],sites=[1,3,5,10,2,3][index],years=pilot?1:[1,3,5,10,15,20][index],business=['retail','ecommerce','wholesale'][index%3],workforce=['fixed','adaptive-common','contract-flex'][index%3];
const {c,controls}=networkCase({seed,split:'test',index:100+index,sites,business}),library=actions(c),forecastRoot=seed+1000,evaluationRoot=seed+2000;
const opts={years,workforce,root:forecastRoot,repeats:pilot?1:2,budget:pilot?Math.min(4,library.length):22,scenarios:pilot?[SC[0]]:SC};
const locked=search(c,library,opts);
const choices={static:locked.staticBest.schedule,temporal:locked.temporalBest.schedule,staticPayback:locked.staticPayback.schedule,temporalPayback:locked.temporalPayback.schedule};
fs.writeFileSync(out+'.lock.json',JSON.stringify({seed,index,company:c.companyId,forecastRoot,evaluationRoot,choices,locked}),{flag:'wx'});
const ev={years,workforce,root:evaluationRoot,repeats:pilot?1:4,scenarios:opts.scenarios,forecast:false};
const baseline=trials(c,library,Array(years).fill('keep'),ev),cache=new Map(),result={};
for(const [n,schedule] of Object.entries(choices)){
 const key=schedule.join('|');if(!cache.has(key))cache.set(key,trials(c,library,schedule,{...ev,baseline}));
 const rows=cache.get(key);
 if(rows.some(x=>baseline.some(b=>b.seed===x.seed)&&locked.root===evaluationRoot))throw Error('Seed leakage');
 result[n]={schedule,...metrics(rows,locked.limit),rows:rows.map(({base,...r})=>r)};
}
fs.writeFileSync(out,JSON.stringify({version:'5.24',mode:'temporal',index,seed,company:c.companyId,sites,years,business,workforce,controls,library,forecastRoot,evaluationRoot,locked,result,commit:process.env.GITHUB_SHA??null,industrialCalibration:false,pilot}),{flag:'wx'});console.log('V524_TEMPORAL_OK',index,years,JSON.stringify(Object.fromEntries(Object.entries(result).map(([k,v])=>[k,v.meanDelta]))));

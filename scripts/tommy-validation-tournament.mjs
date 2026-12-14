// V5.8 development validation, not training.
import fs from 'node:fs';
import {design,evaluate,stress,LAB_SEED} from '../src/scientific/outcomes.js';
import {simulationSensitivity} from '../src/scientific/sensitivity.js';
const [mode,ix,out]=process.argv.slice(2),index=Number(ix);
if(!['stress','morris','sobol','convergence','pilot'].includes(mode)||!Number.isInteger(index)||index<0||!out)throw Error('Invalid arguments');
const market=['fixed','random','evidence-informed'][index%3],d=design({index,mode:market});
const meta={version:'5.8',mode,index,seed:LAB_SEED,market,company:d.c.companyId,sku:d.c.profile.skuDistinct,region:d.c.profile.region,state:d.c.state,stratum:d.c.stratum,industrialCalibration:false,confirmatory:false,commit:process.env.GITHUB_SHA??null,portfolio:d.plans.map(p=>({candidate:p.id,labels:p.labels,kind:p.kind}))};
let data;
if(mode==='stress'||mode==='pilot')data=stress(d,{days:mode==='pilot'?7:3650,repeats:2});
else if(mode==='convergence'){
 const experiments=[];
 for(const days of [365,1825,3650]){
  const r=evaluate(d,{}, {days,repeats:8});
  const results=[2,4,8].map(repeats=>{
   const ranking=d.plans.map(p=>{
    const rs=r.results.filter(x=>x.candidate===p.id&&x.rep<repeats),ok=rs.every(x=>x.status==='ok');
    const avg=k=>rs.reduce((a,b)=>a+b[k],0)/rs.length;
    return {candidate:p.id,labels:p.labels,feasible:ok,delta:ok?avg('delta'):0,serviceDelta:ok?avg('serviceDelta'):0,iriDelta:ok?avg('iriDelta'):0};
   });
   return {repeats,ranking,best:ranking.filter(x=>x.feasible).sort((a,b)=>b.delta-a.delta||a.candidate.localeCompare(b.candidate))[0]};
  });
  experiments.push({days,results,replicates:r.results});
 }
 data={experiments};
}else{
 const candidate=['rfid_hand','barcode','manual','drone_rfid'].map(ref=>d.plans.find(p=>p.kind!=='keep'&&p.references.includes(ref))).find(Boolean);
 if(!candidate)throw Error('Missing non-keep plan');
 const limited={...d,plans:[d.plans.find(p=>p.kind==='keep'),candidate]};
 const options={days:mode==='morris'?3650:365,repeats:2};
 if(mode==='morris')data=simulationSensitivity(limited,options,{method:'morris',candidate:candidate.id,trajectories:12,seed:55027+index});
 else data={low:simulationSensitivity(limited,options,{method:'sobol',candidate:candidate.id,n:64,seed:55028+index}),high:simulationSensitivity(limited,options,{method:'sobol',candidate:candidate.id,n:128,seed:55028+index})};
}
fs.writeFileSync(out,JSON.stringify({...meta,data},null,2),{flag:'wx'});
console.log('TOMMY_VALIDATION_TOURNAMENT_OK',JSON.stringify({mode,index,sku:meta.sku,market,plans:meta.portfolio.length}));

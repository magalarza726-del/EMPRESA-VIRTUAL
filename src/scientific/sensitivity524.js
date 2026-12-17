// Expanded sensitivity of a FIXED, available plan vs keep. Independent
// uniform stress inputs, not fitted industrial distributions.
import {ROOTS,networkCase,actions,runSchedule} from './temporal.js';
import {morris,sobol} from './sensitivity.js';
import {validateEquipment,clamp} from '../v33/catalogue.js';
import {derive} from '../v43/design.js';
import {near} from './audit.js';
const sum=a=>a.reduce((s,x)=>s+x,0);
export const FACTORS=[
 ['demand',.7,1.3,'multiplier'],['transactionError',.5,2,'multiplier'],['physicalShrink',.5,2,'multiplier'],['wage',.65,1.5,'multiplier'],['shortagePenalty',.5,2,'multiplier'],['holdingCost',.5,2,'multiplier'],['discountRate',.04,.16,'fraction/year'],
 ['purchasePrice',.5,1.5,'multiplier'],['integration',.5,2,'multiplier'],['recurringCost',.5,2,'multiplier'],['assetLife',.6,1.4,'multiplier'],['effectiveThroughput',.5,1.5,'multiplier'],['readProbability',.65,1,'multiplier'],['coverage',.65,1,'multiplier'],['availability',.8,1,'multiplier'],['range',.5,1.5,'multiplier'],['latency',0,3,'extra days'],['metalLiquidPenalty',.5,1.5,'multiplier']
].map(([id,lo,hi,unit])=>({id,lo,hi,unit,provenance:'engineering stress interval; not empirical distribution'}));
export function vary(c,action,x){
 const q=structuredClone(c),p=q.profile,v=Object.fromEntries(FACTORS.map((f,i)=>[f.id,f.lo+(f.hi-f.lo)*x[i]])),ids=new Set(action.changes.map(d=>d.equipmentId));
 p.laborCost*=v.wage;p.shortageRate=clamp(p.shortageRate*v.shortagePenalty,0,1);p.holdingRateDaily=clamp(p.holdingRateDaily*v.holdingCost,0,1);p.discountRate=v.discountRate;
 for(const w of p.warehouses){w.errorRate=clamp(w.errorRate*v.transactionError,0,1);w.shrinkRate=clamp(w.shrinkRate*v.physicalShrink,0,1);for(const d of w.products)d.demand*=v.demand;}
 q.catalogue=q.catalogue.map(e=>ids.has(e.id)?validateEquipment({...e,price:e.price*v.purchasePrice,integration:e.integration*v.integration,annualMaintenance:e.annualMaintenance*v.recurringCost,annualLicense:e.annualLicense*v.recurringCost,scanPrice:e.scanPrice*v.recurringCost,lifeYears:Math.round(clamp(e.lifeYears*v.assetLife,1,30)),effectiveReadsPerSec:clamp(e.effectiveReadsPerSec*v.effectiveThroughput,.01,e.nominalReadsPerSec),readProbability:e.readProbability*v.readProbability,coverage:e.coverage*v.coverage,availability:e.availability*v.availability,rangeM:clamp(e.rangeM*v.range,.1,1000),latencyDays:clamp(e.latencyDays+v.latency,0,30),metalPenalty:clamp(e.metalPenalty*v.metalLiquidPenalty,0,1),liquidPenalty:clamp(e.liquidPenalty*v.metalLiquidPenalty,0,1)}):e);
 return {q,v};
}
export function sensitivity(index,{method='morris',pilot=false}={}){
 const seed=ROOTS[index%3],{c}=networkCase({seed,split:'validation',index:200+index,sites:[1,3,5,2][index%4],business:['retail','ecommerce','wholesale'][index%3],market:'fixed'}),lib=actions(c),a=lib.find(x=>x.id==='rfid_hand')??lib.find(x=>x.id==='barcode')??lib.find(x=>x.id==='manual');
 if(!a)throw Error('No investment candidate');
 const cache=new Map(),records=[],repeats=pilot?1:method==='morris'?2:1,workforce=['fixed','adaptive-common','contract-flex'][index%3],years=1;
 const response=x=>{
  const key=JSON.stringify(x);if(cache.has(key))return cache.get(key);
  const {q,v}=vary(c,a,x),delta=[],service=[],failed=[];
  for(let rep=0;rep<repeats;rep++){
   const seed=derive(c.seed,'sensitivity524',index,rep),opts={years,seed,workforce,forecast:false};
   const b=runSchedule(q,lib,['keep'],opts);
   try{const r=runSchedule(q,lib,[a.id],opts);near(r.potentialRevenue,b.potentialRevenue,'paired sales');delta.push(r.decisionNpv-b.decisionNpv);service.push(r.service-b.service);}
   catch(e){if(!/^Infeasible transition|^Unavailable equipment/.test(e.message))throw e;failed.push(rep);delta.push(0);service.push(0);}
  }
  const y=failed.length?0:sum(delta)/delta.length;
  cache.set(key,y);records.push({inputs:v,delta:y,feasible:failed.length===0,serviceDelta:failed.length?0:sum(service)/service.length});return y;
 };
 const result=method==='morris'?morris(response,FACTORS.length,{trajectories:pilot?2:6,seed:seed+601}):sobol(response,FACTORS.length,{n:pilot?4:32,seed:seed+602});
 return {version:'5.24',mode:'sensitivity',method,index,company:c.companyId,seed,years,repeats,workforce,candidate:a.id,factors:FACTORS,result,records,uniquePoints:cache.size,pilot,industrialCalibration:false,commit:process.env.GITHUB_SHA??null,scope:'Conditional sensitivity of fixed candidate vs keep under common event seeds; one-year response, independent uniform stress inputs, clipping at physical limits, not field distributions; Sobol N=32 is exploratory, no significance test or convergence guarantee'};
}

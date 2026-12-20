// V5.30: paired verification and sampling with scenario-specific quality guard.
import {design,ROOT,COUNT,YEARS,ARMS} from './labor528.js';
import {derive} from '../v43/design.js';
import {runSchedule,metrics,payback} from './temporal.js';
import {near} from './audit.js';
import {SCENARIOS} from './robust.js';
export {COUNT};
export const CONFIGS=[
 {protocol:'P4',readPolicy:'P4',sampleRate:0,sampleInterval:30},
 {protocol:'P3S',readPolicy:'P3',sampleRate:.05,sampleInterval:30},
 {protocol:'Q0',readPolicy:'Q530',sampleRate:0,sampleInterval:30},
 {protocol:'Q15',readPolicy:'Q530',sampleRate:.025,sampleInterval:15},
 {protocol:'Q30',readPolicy:'Q530',sampleRate:.05,sampleInterval:30},
 {protocol:'Q60',readPolicy:'Q530',sampleRate:.10,sampleInterval:60},
 {protocol:'QHIGH',readPolicy:'Q530',sampleRate:.10,sampleInterval:30}
];
export const CELLS=ARMS.flatMap(a=>CONFIGS.map(c=>({arm:a.id,rate:a.rate,...c})));
export const RATIOS=[1,1.1,1.25,1.5,2,null];
const SC=SCENARIOS.filter(s=>['reference','demand_up'].includes(s.name));
const sum=a=>a.reduce((s,x)=>s+x,0);
const check=(ok,m)=>{if(!ok)throw Error(m);};
const fields=['unservedLabor','hires','releases','paidIdleMinutes','regularCapacityMinutes','overtimeMinutes','externalMinutes','auditMinutes','readMinutes','verificationMinutes','correctionMinutes','skippedAudits','fullRecounts','deferredDiscrepancies','rfidPasses','exceptionCounts','validationRepeats','validationMinutes','unverifiedPosts','inaccuratePosts','postAbsoluteError','worsenedPosts','sampleScheduled','sampleCompleted','sampleSkipped','sampleMinutes','erpBlockedDemand','sampleReplacedReads','stockUnitDays','stockValueDays','exactSkuDays','phantomUnits','hiddenUnits','falseEmptyDays','phantomPositiveDays','skuDays'];
function details(r){
 const m=r.metrics,l=r.ledger;
 return {npv:r.decisionNpv,service:r.service,iri:r.iri,potentialRevenue:r.potentialRevenue,iriValue:m.iriValue/Math.max(1,m.skuDays),relativeIri:m.iri/Math.max(1,m.stockUnitDays),relativeValueIri:m.iriValue/Math.max(1,m.stockValueDays),exactSkuShare:m.exactSkuDays/Math.max(1,m.skuDays),blocked:sum(r.staffing.map(x=>x.blocked)),
  ...Object.fromEntries(fields.map(k=>[k,m[k]??0])),
  payroll:l.payroll,hrCost:l.hrCost,overtimeCost:l.overtimeCost,externalCost:l.externalCost,transition:l.transition,monitoring:l.monitoring,
  staffing:r.staffing,staffEnd:sum(r.annual.at(-1).warehouses.map(w=>w.staff)),cashResidual:r.cashResidual,conservation:r.conservation};
}
function best(xs){return xs.filter(x=>x.eligible).sort((a,b)=>b.utility-a.utility||a.id.localeCompare(b.id))[0]??null;}
// Every scenario must satisfy both error bounds relative to the strict best candidate.
export function guardChoices(cells){
 const strict=cells.find(c=>c.protocol==='P4').selected;
 check(strict,'P4 baseline missing');
 const base=new Map(cells.find(c=>c.protocol==='P4').rows.filter(r=>r.candidate===strict.id).map(r=>[r.scenario,r.observed]));
 const options=cells.flatMap(c=>c.candidates.filter(k=>k.eligible).map(k=>({candidate:k,rows:c.rows.filter(r=>r.candidate===k.id)})));
 const choices=RATIOS.map(ratio=>{
  const xs=options.filter(o=>ratio===null||o.rows.every(r=>r.feasible&&['iri','iriValue'].every(k=>r.observed[k]<=base.get(r.scenario)[k]*ratio+1e-9))).map(o=>o.candidate);
  const k=xs.sort((a,b)=>b.utility-a.utility||a.id.localeCompare(b.id)||a.protocol.localeCompare(b.protocol))[0];
  check(k,'No quality-eligible baseline');
  return {ratio,id:k.id,protocol:k.protocol,reference:k.reference,utility:k.utility};
 });
 return {strict:strict.id,choices};
}
export function experiment(index,{pilot=false}={}){
 const {c,library}=design(index),years=pilot?1:YEARS,scenarios=pilot?[SC[0]]:SC;
 const seeds=Object.fromEntries(scenarios.map(s=>[s.name,derive(ROOT,'labor528-common',index,s.name)]));
 const results=[],potential={};
 for(const arm of ARMS){
  // Fixed common benchmark for comparing policies: strict keep per hiring arm/scenario.
  const baselines=new Map(),optsFor=(s,cell)=>({years,seed:seeds[s.name],scenario:{...s,annualHireRate:arm.rate,qualityAudit530:true,...(cell.sampleRate?{sampleAuditRate:cell.sampleRate,sampleAuditInterval:cell.sampleInterval}:{})},workforce:'adaptive-common',readPolicy:cell.readPolicy,diagnostics:true});
  for(const scenario of scenarios){
   const keep=runSchedule(c,library,Array(years).fill('keep'),optsFor(scenario,CONFIGS[0]));
   if(Object.hasOwn(potential,scenario.name))near(keep.potentialRevenue,potential[scenario.name],'cross-arm potential sales',.001);
   else potential[scenario.name]=keep.potentialRevenue;
   baselines.set(scenario.name,keep);
  }
  for(const cell of CELLS.filter(x=>x.arm===arm.id)){
   const rows=[];
   for(const scenario of scenarios){
    const base=baselines.get(scenario.name),opts=optsFor(scenario,cell);
    for(const p of library){
     try{
      const r=p.id==='keep'&&cell.protocol==='P4'?base:runSchedule(c,library,[p.id,...Array(years-1).fill('keep')],opts);
      near(r.potentialRevenue,base.potentialRevenue,'paired potential sales',.001);check(r.staffing.length===years,'Missing staffing years');
      rows.push({candidate:p.id,reference:p.ref,scenario:scenario.name,feasible:true,delta:r.decisionNpv-base.decisionNpv,serviceDelta:r.service-base.service,iriDelta:r.iri-base.iri,payback:payback(r.annual.map((y,i)=>y.cashFlowNpv-base.annual[i].cashFlowNpv)),observed:details(r)});
     }catch(e){
      if(!/^Infeasible transition|^Unavailable equipment/.test(e.message)||p.id==='keep')throw e;
      rows.push({candidate:p.id,reference:p.ref,scenario:scenario.name,feasible:false,reason:e.message,delta:0,serviceDelta:0,iriDelta:0,payback:null});
     }
    }
   }
   const candidates=library.map(p=>({id:p.id,reference:p.ref,protocol:cell.protocol,...metrics(rows.filter(x=>x.candidate===p.id),Math.min(3,years))}));
   results.push({...cell,candidates,selected:best(candidates),bestManual:best(candidates.filter(x=>x.reference==='manual')),bestRFID:best(candidates.filter(x=>x.reference.includes('rfid'))),rows});
  }
 }
 const p=c.profile;
 return {version:'5.30',kind:'quality-guard-factorial',pilot,index,company:c.companyId,root:ROOT,years,market:c.mode,sector:p.sector,region:p.region,band:c.band,state:c.state,sku:p.skuDistinct,initialStaff:sum(p.warehouses.map(w=>w.staff)),siteCount:p.warehouses.length,initialBudget:p.budget,potentialRevenue:potential,scenarios:scenarios.map(s=>s.name),seeds,library:library.map(({id,ref})=>({id,ref})),results,qualityChoices:Object.fromEntries(ARMS.map(a=>[a.id,guardChoices(results.filter(c=>c.arm===a.id))])),commit:process.env.GITHUB_SHA??null,industrialCalibration:false};
}

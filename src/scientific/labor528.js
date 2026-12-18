// V5.28: paired synthetic firms. Same actual catalogue and candidate set in every arm.
import {makeCase,derive} from '../v43/design.js';
import {portfolio} from './mega525.js';
import {runSchedule,metrics,payback} from './temporal.js';
import {near} from './audit.js';
import {SCENARIOS} from './robust.js';
export const ROOT=528026,COUNT=1000,YEARS=3;
export const ARMS=[{id:'L0',rate:null},{id:'L1',rate:.2},{id:'L2',rate:.1},{id:'L3',rate:.05},{id:'L4',rate:0}];
const SC=SCENARIOS.filter(s=>['reference','demand_up'].includes(s.name));
const sum=a=>a.reduce((s,x)=>s+x,0);
const check=(ok,m)=>{if(!ok)throw Error(m);};
export function design(index){
 check(Number.isInteger(index)&&index>=0&&index<COUNT,'Invalid firm index');
 const mode=['fixed','random','evidence-informed'][Math.floor(index/7)%3];
 const c=makeCase({seed:ROOT,split:'test',index,mode});
 // First-pass catalogue references and symmetric manual/barcode/handheld policy variants,
 // retaining market availability and compatibility. No forced RFID availability.
 const library=portfolio(c).filter(a=>!a.id.includes('-site2')&&(!a.id.endsWith('-all')||['manual-all','barcode-all','rfid_hand-all'].includes(a.id))&&(!a.id.endsWith('-frequent')||['manual-frequent','barcode-frequent','rfid_hand-frequent'].includes(a.id)));
 check(library.some(x=>x.id==='keep')&&library.length>=2,'Invalid candidate library');
 return {c,library};
}
function details(r){
 const m=r.metrics,l=r.ledger;
 return {npv:r.decisionNpv,service:r.service,iri:r.iri,potentialRevenue:r.potentialRevenue,unservedLabor:m.unservedLabor,
  hires:m.hires,releases:m.releases,blocked:sum(r.staffing.map(x=>x.blocked)),paidIdleMinutes:m.paidIdleMinutes,
  regularCapacityMinutes:m.regularCapacityMinutes,overtimeMinutes:m.overtimeMinutes,externalMinutes:m.externalMinutes,
  auditMinutes:m.auditMinutes,readMinutes:m.readMinutes,verificationMinutes:m.verificationMinutes,skippedAudits:m.skippedAudits,
  payroll:l.payroll,hrCost:l.hrCost,overtimeCost:l.overtimeCost,externalCost:l.externalCost,transition:l.transition,monitoring:l.monitoring,
  staffing:r.staffing,staffEnd:sum(r.annual.at(-1).warehouses.map(w=>w.staff)),cashResidual:r.cashResidual,conservation:r.conservation};
}
function best(xs){return xs.filter(x=>x.eligible).sort((a,b)=>b.utility-a.utility||a.id.localeCompare(b.id))[0]??null;}
export function experiment(index,{pilot=false}={}){
 const {c,library}=design(index),years=pilot?1:YEARS,scenarios=pilot?[SC[0]]:SC;
 // Common random numbers across all arms and alternatives; scenarios paired, not independent firms.
 const seeds=Object.fromEntries(scenarios.map(s=>[s.name,derive(ROOT,'labor528-common',index,s.name)]));
 const results=[],potential={};
 for(const arm of ARMS){
  const rows=[];
  for(const scenario of scenarios){
   const opts={years,seed:seeds[scenario.name],scenario:{...scenario,annualHireRate:arm.rate},workforce:'adaptive-common',readPolicy:'R2',diagnostics:true};
   const keep=runSchedule(c,library,Array(years).fill('keep'),opts);
   if(Object.hasOwn(potential,scenario.name))near(keep.potentialRevenue,potential[scenario.name],'cross-arm potential sales',.001);
   else potential[scenario.name]=keep.potentialRevenue;
   for(const p of library){
    try{
     const r=p.id==='keep'?keep:runSchedule(c,library,[p.id,...Array(years-1).fill('keep')],opts);
     near(r.potentialRevenue,keep.potentialRevenue,'paired potential sales',.001);
     check(r.staffing.length===years,'Missing staffing years');
     rows.push({candidate:p.id,reference:p.ref,scenario:scenario.name,feasible:true,delta:r.decisionNpv-keep.decisionNpv,serviceDelta:r.service-keep.service,iriDelta:r.iri-keep.iri,payback:payback(r.annual.map((y,i)=>y.cashFlowNpv-keep.annual[i].cashFlowNpv)),observed:details(r)});
    }catch(e){
     if(!/^Infeasible transition|^Unavailable equipment/.test(e.message)||p.id==='keep')throw e;
     rows.push({candidate:p.id,reference:p.ref,scenario:scenario.name,feasible:false,reason:e.message,delta:0,serviceDelta:0,iriDelta:0,payback:null});
    }
   }
  }
  const candidates=library.map(p=>({id:p.id,reference:p.ref,...metrics(rows.filter(x=>x.candidate===p.id),Math.min(3,years))}));
  results.push({arm:arm.id,rate:arm.rate,candidates,selected:best(candidates),bestManual:best(candidates.filter(x=>x.reference==='manual')),bestRFID:best(candidates.filter(x=>x.reference.includes('rfid'))),rows});
 }
 const p=c.profile;
 return {version:'5.28',kind:'labor-cap-mechanism',pilot,index,company:c.companyId,root:ROOT,years,market:c.mode,sector:p.sector,region:p.region,band:c.band,state:c.state,sku:p.skuDistinct,initialStaff:sum(p.warehouses.map(w=>w.staff)),siteCount:p.warehouses.length,initialBudget:p.budget,potentialRevenue:potential,scenarios:scenarios.map(s=>s.name),seeds,library:library.map(({id,ref})=>({id,ref})),results,commit:process.env.GITHUB_SHA??null,industrialCalibration:false};
}

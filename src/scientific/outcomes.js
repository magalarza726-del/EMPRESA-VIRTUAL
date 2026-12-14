// Controlled actual simulation outcomes, not just predictions.
// Do not use this development lab to tune against the frozen confirmatory cohort.
import {makeCase,derive} from '../v43/design.js';
import {candidatePlans,planFeatures} from '../v403/plans.js';
import {publicCase} from '../v403/design.js';
import {runEpisode} from '../v402/enterprise.js';
import {POLICIES} from '../v402/read-model.js';
import {auditEpisode} from './audit.js';
export const LAB_SEED=55026;
export const FACTORS=Object.freeze([
 {id:'laborMultiplier',lo:.65,hi:1.5,unit:'multiplier'},
 {id:'errorMultiplier',lo:.5,hi:2,unit:'multiplier'},
 {id:'shrinkMultiplier',lo:.5,hi:2,unit:'multiplier'},
 {id:'monitoringCostMultiplier',lo:.7,hi:1.5,unit:'multiplier'},
 {id:'shortageMultiplier',lo:.5,hi:2,unit:'multiplier'},
 {id:'accuracyMultiplier',lo:.65,hi:1,unit:'multiplier'},
 {id:'latencyExtraDays',lo:0,hi:3,unit:'days'},
 {id:'demandMultiplier',lo:.7,hi:1.3,unit:'multiplier'}
]);
export function design({index=0,mode='random'}={}){
 const c=makeCase({seed:LAB_SEED,split:'train',index,mode});
 const all=candidatePlans(c,{profile:'compact',pairMode:'selected',maxPairs:8,strategyMode:'audit'});
 const keep=all.find(p=>p.kind==='keep'),chosen=[keep];
 for(const ref of ['manual','barcode','rfid_hand','drone_rfid']){
  const p=all.find(p=>p.kind==='single'&&p.readPolicy==='R2'&&p.references.includes(ref));
  if(p&&!chosen.some(x=>x.id===p.id))chosen.push(p);
 }
 if(chosen.length<2)throw Error('Insufficient fixed candidates');
 return {c,plans:chosen};
}
export function evaluate(d,multipliers,{days=30,repeats=2,workforce='fixed'}={}){
 if(!Number.isInteger(days)||days<1||days>3650||!Number.isInteger(repeats)||repeats<1||repeats>10)throw Error('Invalid experimental scope');
 for(const [k,v] of Object.entries(multipliers))if(!FACTORS.some(f=>f.id===k)||!Number.isFinite(v)||v<0||(k!=='latencyExtraDays'&&v===0))throw Error('Invalid factor '+k);
 const {c,plans}=d,results=[];
 // Permanent unanticipated demand shift: retain the original replenishment targets.
 const profile=structuredClone(c.profile);
 for(const w of profile.warehouses)for(const p of w.products)p.demand*=multipliers.demandMultiplier??1;
 for(let rep=0;rep<repeats;rep++){
  const seed=derive(LAB_SEED,'scientific-events',c.index,rep);
  let control;
  for(const p of plans){
   try{
    const r=runEpisode(profile,p.plan,{catalogue:c.catalogue,days,seed,workforce,scenario:{...c.correction.flags,...multipliers,readPolicy:POLICIES[p.readPolicy]}});
    auditEpisode(r,profile,days);
    if(p.kind==='keep')control=r;
    if(!control)throw Error('Missing control');
    if(Math.abs(r.potentialRevenue-control.potentialRevenue)>Math.max(.001,Math.abs(control.potentialRevenue)*1e-9))throw Error('Unpaired demand');
    results.push({rep,seed,candidate:p.id,labels:p.labels,status:'ok',delta:r.decisionNpv-control.decisionNpv,serviceDelta:r.service-control.service,iriDelta:r.iri-control.iri,decisionNpv:r.decisionNpv,potentialRevenue:r.potentialRevenue});
   }catch(e){
    if(p.kind==='keep'||!/^Infeasible transition|^Unavailable equipment/.test(e.message))throw e;
    results.push({rep,seed,candidate:p.id,labels:p.labels,status:'infeasible',reason:e.message});
   }
  }
 }
 const ranking=plans.map(p=>{
  const rows=results.filter(r=>r.candidate===p.id),ok=rows.every(r=>r.status==='ok'),avg=k=>rows.reduce((s,r)=>s+r[k],0)/rows.length;
  return {candidate:p.id,labels:p.labels,feasible:ok,failed:rows.filter(r=>r.status!=='ok').length,
   // Predeclared operational fallback to keep for any failed replicate: not a claim of cost-free real failure.
   delta:ok?avg('delta'):0,serviceDelta:ok?avg('serviceDelta'):0,iriDelta:ok?avg('iriDelta'):0};
 });
 const best=ranking.filter(r=>r.feasible).sort((a,b)=>b.delta-a.delta||a.candidate.localeCompare(b.candidate))[0];
 return {days,repeats,workforce,company:c.companyId,mode:c.mode,multipliers,ranking,best,results};
}
export const STRESS_SCENARIOS=Object.freeze({reference:{},wage:{laborMultiplier:1.5},errors:{errorMultiplier:2},shrink:{shrinkMultiplier:2},monitoring:{monitoringCostMultiplier:1.5},shortage:{shortageMultiplier:2},sensor:{accuracyMultiplier:.65,latencyExtraDays:3},demand:{demandMultiplier:1.3},joint:{laborMultiplier:1.5,errorMultiplier:2,shrinkMultiplier:2,monitoringCostMultiplier:1.5,shortageMultiplier:2,accuracyMultiplier:.65,latencyExtraDays:3,demandMultiplier:1.3}});
export function stress(d,opts){
 const scenarios=Object.entries(STRESS_SCENARIOS).map(([name,x])=>({name,...evaluate(d,x,opts)}));
 const original=scenarios[0].best.candidate;
 const {c,plans}=d;
 const referenceRequest={version:'4.0.3',features:{...publicCase(c),decisionContext:{days:opts.days??30,workforce:opts.workforce??'fixed'}},candidates:plans.map(p=>({candidate:p.id,kind:p.kind,labels:p.labels,readPolicy:p.readPolicy,plan:p.plan,features:planFeatures(p,c.catalogue)})),excluded:[]};
 return {selectedUnderReference:original,referenceRequest,scenarios:scenarios.map(s=>{
  const locked=s.ranking.find(r=>r.candidate===original);
  return {...s,locked,regretWithinFixedPortfolio:s.best.delta-locked.delta};
 })};
}

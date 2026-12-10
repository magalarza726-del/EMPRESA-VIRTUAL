import {runEpisode} from '../v402/enterprise.js';
import {POLICIES} from '../v402/read-model.js';
import {keepPlan} from '../v33/experiment.js';
import {quoteTransition,deviceState} from '../v35/transition.js';
import {featureVector,validateEquipment,clamp} from '../v33/catalogue.js';
import {derive,publicCase} from './design.js';
import {planFeatures} from './plans.js';
const finite=(x,name)=>{if(!Number.isFinite(x))throw Error('Nonfinite '+name);return x;};
const near=(a,b)=>Math.abs(a-b)<=Math.max(.001,Math.abs(b)*1e-9);
export function outcome(v){
 const payroll=v.ledger.payroll+v.ledger.overtimeCost+v.ledger.externalCost+v.ledger.hrCost+v.ledger.trainingCost;
 return {value:finite(v.decisionNpv,'decisionNpv'),operatingNpv:finite(v.npv,'npv'),cashFlowNpv:finite(v.cashFlowNpv,'cashFlowNpv'),terminal:v.terminal.total,potentialRevenue:finite(v.potentialRevenue,'potentialRevenue'),service:finite(v.service,'service'),iri:finite(v.iri,'iri'),
  laborCost:payroll,auditHours:v.metrics.auditMinutes/60,verificationHours:v.metrics.verificationMinutes/60,correctionHours:v.metrics.correctionMinutes/60,tagCost:v.metrics.tagCost,paidIdleHours:v.metrics.paidIdleMinutes/60,regularCapacityHours:v.metrics.regularCapacityMinutes/60,contractHours:v.metrics.externalMinutes/60,overtimeHours:v.metrics.overtimeMinutes/60,erpBlockedDemand:v.metrics.erpBlockedDemand,investment:v.ledger.transition,monitoringCost:v.ledger.monitoring,hires:v.metrics.hires,releases:v.metrics.releases,cash:v.cash,conservation:v.conservation,cashResidual:v.cashResidual};
}
export function evaluateCase(c,candidates,{days=3650,repeats=2,workforce='fixed',writeCase=()=>{},writeCandidate=()=>{},writeOutcome=()=>{},writeAnnual=()=>{}}={}){
 if(!Number.isInteger(days)||days<1||days>3650||!Number.isInteger(repeats)||repeats<1||repeats>10)throw Error('Invalid evaluation controls');
 if(new Set(candidates.map(p=>p.id)).size!==candidates.length||candidates.filter(p=>p.kind==='keep'&&p.readPolicy==='R2').length!==1)throw Error('Duplicate candidates or invalid keep baseline');
 const group=c.marketId+'|'+workforce+'|'+days,base=keepPlan(c.profile);
 writeCase({group,split:c.split,companyId:c.companyId,marketId:c.marketId,stratum:c.stratum,state:c.state,mode:c.mode,band:c.band,source:c.calibrationSource,workforce,days,repeats,features:{...publicCase(c),decisionContext:{workforce,days}}});
 const output=new Map(candidates.map(p=>[p.id,[]]));
 for(const candidate of candidates)writeCandidate({group,candidate:candidate.id,labels:candidate.labels,kind:candidate.kind,references:candidate.references??[],scope:candidate.scope??null,readPolicy:candidate.readPolicy,features:planFeatures(candidate,c.catalogue)});
 for(let r=0;r<repeats;r++){
  // Common exogenous event streams across all alternatives, modes and workforce arms.
  const seed=derive(c.seed,'events',c.split,c.index,r),opts={catalogue:c.catalogue,days,seed,workforce,scenario:{...c.correction.flags,readPolicy:POLICIES.R2}};
  const baseline=runEpisode(c.profile,base,opts),control=outcome(baseline);
  for(const candidate of candidates){
   let row={group,candidate:candidate.id,replicate:r,seed,split:c.split};
   try{
    if(!['R2','R4'].includes(candidate.readPolicy))throw Error('Invalid policy');
    const v=candidate.readPolicy==='R2'&&JSON.stringify(candidate.plan)===JSON.stringify(base)?baseline:runEpisode(c.profile,candidate.plan,{...opts,scenario:{...opts.scenario,readPolicy:POLICIES[candidate.readPolicy]}});
    const o=outcome(v);if(!near(o.potentialRevenue,control.potentialRevenue))throw Error('Demand pairing mismatch '+group);
    if(o.conservation!==0||Math.abs(o.cashResidual)>Math.max(.001,Math.abs(o.cash)*1e-9))throw Error('Accounting mismatch '+group);
    row={...row,status:'ok',...o,baselineValue:control.value,baselineService:control.service,baselineIri:control.iri,baselineLaborCost:control.laborCost,delta:o.value-control.value,gain:100*(o.value-control.value)/Math.max(1,control.potentialRevenue)};
    writeAnnual({group,candidate:candidate.id,replicate:r,years:v.annual});
   }catch(e){
    if(!/^Infeasible transition|^Unavailable equipment/.test(e.message))throw e;
    row={...row,status:'infeasible',reason:e.message,reasonCode:/no compatible/.test(e.message)?'physical':/Unavailable/.test(e.message)?'availability':'budget-or-cash'};
   }
   writeOutcome(row);output.get(candidate.id).push(row);
  }
 }
 const mean=(a,k)=>a.reduce((n,x)=>n+x[k],0)/a.length;
 const sd=(a,k)=>a.length>1?Math.sqrt(a.reduce((n,x)=>n+(x[k]-mean(a,k))**2,0)/(a.length-1)):null;
 const ranked=candidates.map(p=>{const rows=output.get(p.id),ok=rows.filter(x=>x.status==='ok');return {candidate:p.id,kind:p.kind,labels:p.labels,references:p.references??[],scope:p.scope??null,readPolicy:p.readPolicy,attempted:rows.length,feasible:ok.length,reasonCodes:rows.filter(x=>x.status!=='ok').map(x=>x.reasonCode),
  ...(ok.length===repeats?{delta:mean(ok,'delta'),deltaSd:sd(ok,'delta'),deltaMin:Math.min(...ok.map(x=>x.delta)),deltaMax:Math.max(...ok.map(x=>x.delta)),gain:mean(ok,'gain'),service:mean(ok,'service'),iri:mean(ok,'iri'),auditHours:mean(ok,'auditHours'),paidIdleHours:mean(ok,'paidIdleHours'),contractHours:mean(ok,'contractHours'),overtimeHours:mean(ok,'overtimeHours'),laborCost:mean(ok,'laborCost'),tagCost:mean(ok,'tagCost'),baselineService:mean(ok,'baselineService')}:{} )};});
 const valid=ranked.filter(x=>x.feasible===repeats).sort((a,b)=>b.delta-a.delta||a.candidate.localeCompare(b.candidate));
 const serviceQualified=valid.filter(x=>x.service>=x.baselineService-.001);
 const best=valid[0],bestService=serviceQualified[0];
 if(!best||!ranked.some(x=>x.kind==='keep'&&x.feasible===repeats&&near(x.delta,0)))throw Error('Missing valid baseline');
 return {group,split:c.split,companyId:c.companyId,marketId:c.marketId,stratum:c.stratum,state:c.state,mode:c.mode,band:c.band,workforce,days,repeats,ranked,best:{candidate:best.candidate,delta:best.delta,labels:best.labels},bestService:bestService?{candidate:bestService.candidate,delta:bestService.delta,labels:bestService.labels}:null};
}

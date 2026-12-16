// V5.9: experimental wrapper. Historical simulator and labels remain unchanged.
import {Enterprise} from '../v402/enterprise.js';
import {makeCase,derive} from '../v43/design.js';
import {candidatePlans,planFeatures} from '../v403/plans.js';
import {publicCase} from '../v403/design.js';
import {POLICIES} from '../v402/read-model.js';
import {auditEpisode,near} from './audit.js';
export const SEED=59026;
export const ARMS=['fixed','adaptive-common','contract-flex'];
export const SCENARIOS=[
 {name:'reference',schedule:'flat'},
 {name:'demand_up',schedule:'up'},
 {name:'demand_down',schedule:'down'},
 {name:'regime_shift',schedule:'shift'},
 {name:'volatile',schedule:'volatile'},
 {name:'sensor',schedule:'flat',accuracyMultiplier:.65,latencyExtraDays:3,errorMultiplier:2},
 {name:'joint',schedule:'up',laborMultiplier:1.5,errorMultiplier:2,shrinkMultiplier:2,monitoringCostMultiplier:1.5,shortageMultiplier:2,accuracyMultiplier:.65,latencyExtraDays:3}
];
export function multiplier(schedule,day,days){
 switch(schedule){
 case 'flat':return 1;
 case 'up':return 1.3;
 case 'down':return .7;
 case 'shift':return day<Math.floor(days/2)?1:1.3;
 case 'volatile':return 1+.3*Math.sin(2*Math.PI*day/90);
 default:throw Error('Unknown demand schedule');
 }
}
class ScheduledEnterprise extends Enterprise{
 step(){
  if(this.day>=this.days)return;
  const m=multiplier(this.scenario.schedule??'flat',this.day,this.days);
  // No forecast leakage: reorder and target remain the original ERP parameters.
  if(m===1)return super.step();
  const ps=this.w.flatMap(w=>w.products),old=ps.map(p=>p.demand);
  try{ps.forEach((p,i)=>p.demand=old[i]*m);super.step();}
  finally{ps.forEach((p,i)=>p.demand=old[i]);}
 }
}
export function design(split,index,workforce=ARMS[index%3]){
 if(!['train','validation','test'].includes(split)||!ARMS.includes(workforce)||!Number.isInteger(index)||index<0)throw Error('Invalid design');
 const mode=['fixed','random','evidence-informed'][Math.floor(index/3)%3];
 const c=makeCase({seed:SEED,split,index,mode});
 const all=candidatePlans(c,{profile:'compact',pairMode:'selected',maxPairs:8,strategyMode:'audit'});
 const selected=new Map(),add=p=>{if(p)selected.set(p.id,p);};
 add(all.find(p=>p.kind==='keep'));
 for(const ref of ['manual','barcode','rfid_hand','drone_rfid','robot_rfid','rfid_gate','scale_bins']){
  add(all.find(p=>p.kind==='single'&&p.readPolicy==='R2'&&p.references.includes(ref)));
 }
 add(all.find(p=>p.kind==='pair'&&p.readPolicy==='R2'&&p.references.includes('rfid_hand')&&p.references.includes('drone_rfid')));
 add(all.find(p=>p.kind==='single'&&p.readPolicy==='R4'&&p.references.includes('rfid_hand')));
 // Explicit multi-site strategy contrast when available.
 add(all.find(p=>p.scope==='all'&&p.readPolicy==='R2'&&p.references.includes('rfid_hand')));
 const plans=[...selected.values()];
 if(plans.length<2||plans[0].kind!=='keep')throw Error('Invalid portfolio');
 const request=days=>({version:'4.0.3',features:{...publicCase(c),decisionContext:{days,workforce}},candidates:plans.map(p=>({candidate:p.id,kind:p.kind,labels:p.labels,references:p.references,readPolicy:p.readPolicy,plan:p.plan,features:planFeatures(p,c.catalogue)})),excluded:[]});
 return {c,plans,workforce,request};
}
function run(d,p,s,seed,days){
 const env=new ScheduledEnterprise(d.c.profile,{plan:p.plan,seed,days,catalogue:d.c.catalogue,workforce:d.workforce,scenario:{...d.c.correction.flags,...s,readPolicy:POLICIES[p.readPolicy]}});
 while(env.day<days)env.advance();
 const r=env.result();auditEpisode(r,d.c.profile,days);
 near(r.annual.reduce((a,y)=>a+y.npv,0),r.npv,'annual NPV',.001);
 near(r.annual.reduce((a,y)=>a+y.cashFlowNpv,0),r.cashFlowNpv,'annual cash NPV',.001);
 return r;
}
export function evaluate(d,s,{days=3650,repeats=4,seedRoot=SEED,onEpisode=null}={}){
 if(!Number.isInteger(days)||days<1||days>3650||!Number.isInteger(repeats)||repeats<1||repeats>32)throw Error('Invalid controls');
 const rows=[];
 for(let rep=0;rep<repeats;rep++){
  const seed=derive(seedRoot,'robust-events',d.c.split,d.c.index,rep);
  let control;
  for(const p of d.plans){
   const t=performance.now();
   try{
    const r=run(d,p,s,seed,days);
    if(p.kind==='keep')control=r;
    if(!control)throw Error('Missing baseline');
    near(r.potentialRevenue,control.potentialRevenue,'paired potential revenue',.001);
    rows.push({candidate:p.id,rep,seed,feasible:true,delta:r.decisionNpv-control.decisionNpv,serviceDelta:r.service-control.service,iriDelta:r.iri-control.iri,service:r.service,baselineService:control.service,potentialRevenue:r.potentialRevenue,paidLabor:r.ledger.payroll+r.ledger.overtimeCost+r.ledger.externalCost+r.ledger.hrCost,baselineLabor:control.ledger.payroll+control.ledger.overtimeCost+control.ledger.externalCost+control.ledger.hrCost,auditMinutes:r.metrics.auditMinutes,baselineAuditMinutes:control.metrics.auditMinutes,unservedLabor:r.metrics.unservedLabor,baselineUnservedLabor:control.metrics.unservedLabor});
   }catch(e){
    if(p.kind==='keep'||!/^Infeasible transition|^Unavailable equipment/.test(e.message))throw e;
    rows.push({candidate:p.id,rep,seed,feasible:false,reason:e.message,delta:0,serviceDelta:0,iriDelta:0});
   }finally{if(onEpisode)onEpisode(p.id,(performance.now()-t)/1000);}
  }
 }
 return {name:s.name,scenario:s,days,repeats,rows};
}
export function report(d,{days=3650,repeats=4,scenarios=SCENARIOS}={}){
 return {version:'5.9',seed:SEED,split:d.c.split,index:d.c.index,company:d.c.companyId,market:d.c.mode,region:d.c.profile.region,sku:d.c.profile.skuDistinct,band:d.c.band,stratum:d.c.stratum,state:d.c.state,workforce:d.workforce,days,repeats,industrialCalibration:false,commit:process.env.GITHUB_SHA??null,request:d.request(days),scenarios:scenarios.map(s=>evaluate(d,s,{days,repeats}))};
}

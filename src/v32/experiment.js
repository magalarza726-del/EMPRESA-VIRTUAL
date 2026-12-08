import {generateCalibratedCompanies} from '../calibration.js';
import {random,hashInt} from '../engine.js';
import {makeProfile,runEpisode} from './enterprise.js';
import {createPolicy,METHODS,TECH_METHODS,VERSION} from './agents.js';
import {summarize as baseSummary} from '../v3/experiment.js';
export {METHODS,TECH_METHODS,VERSION};
export const BANDS=[[10,50],[51,100],[101,200],[201,350],[351,500]];
export const SCENARIOS=[{id:'reference'},{id:'adverse',errorMultiplier:.15,laborMultiplier:7,accuracyMultiplier:.75,coverageMultiplier:.6,shortageMultiplier:.35,latencyExtraDays:2},{id:'high_iri',errorMultiplier:2},{id:'low_error',errorMultiplier:.2},{id:'labor_cost',laborMultiplier:5},{id:'coverage',coverageMultiplier:.5},{id:'equipment_cost',monitoringCostMultiplier:6},{id:'renewable_budget',renewable:true},{id:'fixed_budget',renewable:false},{id:'expanded_devices',maxDevices:5}];
export function cohort(n,seed,split){
 const ranks={train:0,validation:0,test:0};
 return generateCalibratedCompanies(n,seed).map(c=>{const rank=ranks[c.split]++,band=n===10&&c.split!=='train'&&rank===1?4:rank%5,[lo,hi]=BANDS[band],rng=random(hashInt(seed+'|sku|'+c.id));return {...c,id:'V32-'+seed+'-'+c.id,skuCount:rank===0?10:band===4&&(rank===4||n===10)?500:lo+Math.floor(rng()*(hi-lo+1)),skuBand:band,renewableBudget:Math.floor(rank/5)%2===0,maxDevices:3};}).filter(c=>!split||c.split===split);
}
export function profile(c,calibration,split,scenario={}){const d=calibration?.splits?.[split];return makeProfile({...c,renewableBudget:scenario.renewable??c.renewableBudget,maxDevices:scenario.maxDevices??c.maxDevices},{calibration:d?{...d,source:calibration.source}:null});}
export function runFirm(c,method,model,{days=3650,seed=2042,calibration=null,split=c.split||'test',scenario=SCENARIOS[0],training=false,adapt=true}={}){
 const p=profile(c,calibration,split,scenario),policy=createPolicy(method,{model,seed:hashInt(c.id+'|'+seed+'|'+method),training,adapt}),v=runEpisode(p,policy,{days,seed,scenario});
 if(v.conservation!==0||Math.abs(v.cashResidual)>Math.max(1e-4,Math.abs(v.cash)*1e-10))throw Error('Reconciliation '+c.id+' '+v.conservation+' '+v.cashResidual);
 if(v.annual.length!==Math.ceil(days/365)||Math.abs(v.annual.reduce((s,y)=>s+y.npv,0)-v.npv)>Math.max(.001,Math.abs(v.npv)*1e-9))throw Error('Annual reconciliation '+c.id);
 if(Math.abs(v.annual.reduce((s,y)=>s+y.profit,0)-v.profit)>Math.max(.001,Math.abs(v.profit)*1e-9))throw Error('Annual profit reconciliation '+c.id);
 return {v,p,model:policy.exportModel?.()||model};
}
const labor=l=>l.payroll+l.overtimeCost+l.externalCost+l.hrCost+l.trainingCost;
export function evaluate(c,method,model,opts={}){
 const {v,p}=runFirm(c,method,model,opts),b=method==='none'?v:runFirm(c,'none',{},opts).v;
 if(Math.abs(v.potentialRevenue-b.potentialRevenue)>1e-5)throw Error('Demand not paired '+c.id);
 const tech={};for(const a of v.actions){if(!/^(trial|install):/.test(a.action))continue;const [k,id]=a.action.split(':');const x=tech[id]||={trial:0,install:0};x[k]++;}
 const row={company:c.id,split:opts.split||c.split,scale:c.scale,sector:c.sector,sku:p.skuDistinct,skuBand:c.skuBand,weight:c.populationWeight||1,method,seed:opts.seed??2042,scenario:opts.scenario?.id||'reference',days:opts.days??3650,source:p.calibrationSource,
  npv:v.npv,baseNpv:b.npv,delta:v.npv-b.npv,gain:100*(v.npv-b.npv)/Math.max(1,b.potentialRevenue),potentialRevenue:b.potentialRevenue,iri:v.iri,baseIri:b.iri,service:v.service,baseService:b.service,investment:v.ledger.transition,monitoring:v.ledger.monitoring+v.ledger.correction,exceptionCost:v.ledger.exceptionCost,
  labor:labor(v.ledger),baseLabor:labor(b.ledger),auditHours:v.metrics.auditMinutes/60,pickHours:v.metrics.pickMinutes/60,laborUnserved:v.metrics.unservedLabor,
  trials:v.actions.filter(a=>a.action.startsWith('trial:')).length,installs:v.actions.filter(a=>a.action.startsWith('install:')).length,changes:v.actions.filter(a=>a.day>0&&a.action!=='keep').length,tech,profit:v.profit,cash:v.cash};
 return {row,annual:annualRecord(c,method,opts,v,b)};
}
export function annualRecord(c,method,opts,v,b=null){return {company:c.id,scale:c.scale,sector:c.sector,sku:c.skuCount,skuBand:c.skuBand,split:opts.split||c.split,method,seed:opts.seed??2042,scenario:opts.scenario?.id||'reference',years:v.annual.map((y,i)=>({...y,baseline:b?{profit:b.annual[i].profit,npv:b.annual[i].npv,iri:b.annual[i].iri,service:b.annual[i].service,labor:labor(b.annual[i].ledger)}:null}))};}
export function summarize(rows){
 const s=baseSummary(rows,{bootstrap:1000});const mean=k=>rows.reduce((a,r)=>a+r[k]*r.weight,0)/rows.reduce((a,r)=>a+r.weight,0);
 const tech={};for(const r of rows)for(const [id,x] of Object.entries(r.tech||{})){const y=tech[id]||={trials:0,installs:0,episodes:0};y.trials+=x.trial;y.installs+=x.install;y.episodes++;}
 return {...s,meanLabor:mean('labor'),baseLabor:mean('baseLabor'),meanAuditHours:mean('auditHours'),meanPickHours:mean('pickHours'),meanLaborUnserved:mean('laborUnserved'),technology:tech,
 bySku:BANDS.map(([lo,hi],i)=>{const rs=rows.filter(r=>r.skuBand===i);return rs.length?{lo,hi,...baseSummary(rs,{bootstrap:250})}:{lo,hi,evaluations:0};})};
}

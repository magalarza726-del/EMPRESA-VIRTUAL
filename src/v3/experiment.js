import {generateCalibratedCompanies} from '../calibration.js';
import {hashInt} from '../engine.js';
import {makeProfile,runEpisode} from './enterprise.js';
import {createPolicy,newWeights,METHODS} from './agents.js';
export const SCENARIOS=[
 {id:'reference'},{id:'adverse',errorMultiplier:.15,laborMultiplier:7,accuracyMultiplier:.75,coverageMultiplier:.6,shortageMultiplier:.35,latencyExtraDays:2},
 {id:'high_iri',errorMultiplier:2},{id:'labor_cost',laborMultiplier:5},{id:'low_error',errorMultiplier:.2},
 {id:'coverage',coverageMultiplier:.5},{id:'equipment_cost',monitoringCostMultiplier:6}
];
export const cohort=(n,seed,split)=>generateCalibratedCompanies(n,seed).filter(c=>c.split===split).map(c=>({...c,id:'S'+seed+'-'+c.id}));
export function profile(c,sku,calibration,split){
 const data=calibration?.splits?.[split]||null;
 return makeProfile(c,{sku,calibration:data?{...data,source:calibration.source}:null});
}
const avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
export const economicScore=(x,b,potential)=>100*(x-b)/Math.max(1,potential);
const legacyNorm=(x,b)=>100*(x-b)/Math.max(1000,Math.abs(b));
export const MODEL_VERSION='3.1-audit';
function row(c,p,v,b,method,seed,scenario){
 if(v.conservation!==0||b.conservation!==0||Math.abs(v.cashResidual)>1e-4||Math.abs(b.cashResidual)>1e-4)throw Error('Conservation or cash reconciliation failed '+c.id);
 if(v.potentialRevenue!==b.potentialRevenue)throw Error('Unpaired demand '+c.id);
 return {company:c.id,scale:c.scale,sector:c.sector,weight:c.populationWeight||1,method,seed,scenario:scenario.id,source:p.calibrationSource,
  npv:v.npv,baseNpv:b.npv,delta:v.npv-b.npv,gain:economicScore(v.npv,b.npv,b.potentialRevenue),legacyGain:legacyNorm(v.npv,b.npv),potentialRevenue:b.potentialRevenue,baseProfit:b.profit,baseCash:b.cash,cash:v.cash,profit:v.profit,iri:v.iri,baseIri:b.iri,service:v.service,baseService:b.service,
  investment:v.ledger.transition,monitoring:v.ledger.monitoring+v.ledger.correction,exceptionCost:v.ledger.exceptionCost,baseExceptionCost:b.ledger.exceptionCost,exceptions:v.metrics.exceptionCounts,baseExceptions:b.metrics.exceptionCounts,
  trials:v.actions.filter(a=>a.action.startsWith('trial:')).length,installs:v.actions.filter(a=>a.action.startsWith('install:')).length,
  adjustments:v.actions.filter(a=>['remove','frequency_up','frequency_down'].includes(a.action)).length,
  changes:v.actions.filter(a=>a.day>0&&a.action!=='keep').length,transfers:v.metrics.transfers,sku:p.skuPerWarehouse,days:v.history.at(-1)?.day};
}
export function evaluate(c,method,model,{sku=12,days=1825,seed=2026,decisionDays=30,calibration=null,split='test',scenario=SCENARIOS[0],adapt=true}={}){
 const p=profile(c,sku,calibration,split), opts={days,seed,decisionDays,scenario};
 const b=runEpisode(p,createPolicy('none'),opts);
 const v=method==='none'?b:runEpisode(p,createPolicy(method,{model,seed:hashInt(c.id+'|'+seed+'|'+method),adapt}),opts);
 return row(c,p,v,b,method,seed,scenario);
}
export function trainOne(c,method,model,{sku=12,days=1825,seed=2026,decisionDays=30,calibration=null}={}){
 const p=profile(c,sku,calibration,'train'),policy=createPolicy(method,{model,seed:hashInt(c.id+'|'+seed+'|'+method),training:true});
 const out=runEpisode(p,policy,{days,seed,decisionDays});
 if(out.conservation!==0||Math.abs(out.cashResidual)>1e-4)throw Error('Conservation or cash reconciliation failed '+c.id);
 return {model:policy.exportModel(),profit:out.profit,changes:out.actions.filter(a=>a.day>0&&a.action!=='keep').length};
}
export function weighted(rows,key){const n=rows.reduce((s,r)=>s+r.weight,0);return n?rows.reduce((s,r)=>s+r[key]*r.weight,0)/n:0;}
export function summarize(rows,{bootstrap=500,seed=2026}={}){
 if(!rows.length)throw Error('No rows');
 const grouped=new Map();
 for(const r of rows){if(!grouped.has(r.company))grouped.set(r.company,[]);grouped.get(r.company).push(r);}
 const firmRows=[...grouped.values()].map(rs=>({company:rs[0].company,scale:rs[0].scale,weight:rs[0].weight,gain:avg(rs.map(r=>r.gain)),legacyGain:avg(rs.map(r=>r.legacyGain??r.gain)),potential:avg(rs.map(r=>r.potentialRevenue??1)),baseNpv:avg(rs.map(r=>r.baseNpv??0)),delta:avg(rs.map(r=>r.delta)),iri:avg(rs.map(r=>r.iri-r.baseIri)),service:avg(rs.map(r=>r.service-r.baseService)),win:avg(rs.map(r=>r.delta))>0?1:0}));
 const strata=new Map();for(const f of firmRows){if(!strata.has(f.scale))strata.set(f.scale,[]);strata.get(f.scale).push(f);}
 let state=seed>>>0;const rng=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
 const values=[];for(let b=0;b<bootstrap;b++){let s=0,w=0;for(const a of strata.values())for(let i=0;i<a.length;i++){const x=a[Math.floor(rng()*a.length)];s+=x.weight*x.gain;w+=x.weight;}values.push(s/w);}
 values.sort((a,b)=>a-b);
 return {evaluations:rows.length,companies:firmRows.length,gain:weighted(firmRows,'gain'),delta:weighted(firmRows,'delta'),ci95:[values[Math.floor(.025*values.length)],values[Math.min(values.length-1,Math.floor(.975*values.length))]],winRate:avg(firmRows.map(r=>r.win)),weightedWinRate:weighted(firmRows,'win'),legacyGain:weighted(firmRows,'legacyGain'),baseNpv:weighted(firmRows,'baseNpv'),nearZeroOrNegativeBaseline:avg(firmRows.map(r=>r.baseNpv<=Math.max(1000,r.potential*.01)?1:0)),medianGain:[...firmRows].sort((a,b)=>a.gain-b.gain)[Math.floor(firmRows.length/2)].gain,iriDelta:weighted(firmRows,'iri'),serviceDelta:weighted(firmRows,'service'),
  averageInvestment:weighted(rows,'investment'),averageMonitoring:weighted(rows,'monitoring'),averageExceptionCost:weighted(rows.map(r=>({...r,exceptionCost:r.exceptionCost??0})),'exceptionCost'),meanTrials:avg(rows.map(r=>r.trials)),meanInstalls:avg(rows.map(r=>r.installs)),meanLaterChanges:avg(rows.map(r=>r.changes)),
  byScale:[...strata].map(([scale,x])=>({scale,n:x.length,gain:weighted(x,'gain'),winRate:avg(x.map(r=>r.win))}))};
}
export async function trainAcross(firms,method,opts={},progress=()=>{}){
 let model={method,version:MODEL_VERSION,table:{},weights:[1,1,1,1]},changes=0,trained=0;
 // Evolution is a real small evolutionary search using disjoint training firms only.
 if(method==='evolution'||method==='static'){
  const candidates=Array.from({length:8},(_,i)=>({weights:i===0?[1,1,1,1]:newWeights(opts.seed+i),score:0}));
  const sample=[...firms].sort((a,b)=>hashInt(a.id+'|evo')-hashInt(b.id+'|evo')).slice(0,Math.min(24,firms.length));
  for(let g=0;g<3;g++){
   for(const c of candidates){let score=0;for(const f of sample){const r=evaluate(f,method,c,{...opts,split:'train',adapt:false});score+=r.gain;}c.score=score/sample.length;}
   candidates.sort((a,b)=>b.score-a.score);
   for(let i=4;i<candidates.length;i++){const a=candidates[i%4],b=candidates[(i+1)%4],mut=newWeights(opts.seed+100*g+i);candidates[i]={weights:a.weights.map((v,j)=>Math.max(.05,(v+b.weights[j])/2+(mut[j]-1)*.3)),score:0};}
  }
  model.weights=candidates[0].weights;
 }
 for(const c of firms){
  if(!['none','conventional','static'].includes(method)){const x=trainOne(c,method,model,opts);model=x.model;changes+=x.changes;}
  trained++;if(trained%100===0||trained===firms.length){progress({stage:'train',method,trained,total:firms.length,changes});await new Promise(r=>setTimeout(r,0));}
 }
 return {model:{...model,version:MODEL_VERSION},trained,changes};
}
export function recommend(company,method,model,options={}){
 const p=makeProfile(company,options),out=runEpisode(p,createPolicy(method,{model,seed:options.seed||2026,adapt:true}),options);
 const baseline=runEpisode(p,createPolicy('none'),options);
 return {method,scenario:'synthetic what-if, not field-validated',out,baseline,delta:out.npv-baseline.npv};
}
export function recommendBest(company,bundle={},options={}){
 const p=makeProfile(company,options),methods=[...new Set(['none','conventional','static',...Object.keys(bundle).filter(x=>METHODS.includes(x))])];
 const planningSeeds=[(options.seed||2026)+121,(options.seed||2026)+733,(options.seed||2026)+1967];
 const candidates=methods.map(method=>{
  const model=bundle[method]?.model||bundle[method]||{};
  const values=planningSeeds.map(seed=>runEpisode(p,createPolicy(method,{model,seed,adapt:true}),{...options,seed}).npv);
  const mean=avg(values),sd=Math.sqrt(avg(values.map(v=>(v-mean)**2)));
  return {method,meanNpv:mean,riskAdjusted:mean-.25*sd,sd,planningSeeds,trained:!!bundle[method]};
 }).sort((a,b)=>b.riskAdjusted-a.riskAdjusted);
 const method=candidates[0].method,model=bundle[method]?.model||bundle[method]||{},seed=(options.seed||2026)+9973;
 const out=runEpisode(p,createPolicy(method,{model,seed,adapt:true}),{...options,seed});
 const baseline=runEpisode(p,createPolicy('none'),{...options,seed});
 return {method,scenario:'synthetic what-if; choose on planning seeds, independent confirmation seed',out,baseline,delta:out.npv-baseline.npv,candidates,confirmationSeed:seed};
}
export {METHODS};

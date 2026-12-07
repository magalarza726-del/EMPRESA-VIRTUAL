// Full-cohort autonomous experiment: all 1000 synthetic companies are evaluated.
// 600 train / 200 validation / 200 frozen test. The test set cannot select an algorithm.
import {generateCompanies,hashInt,random,simulate} from "./engine.js";
import {generateCalibratedCompanies,sourceCoverageSummary} from "./calibration.js";
import {summarizeExperiment} from "./statistics.js";
import {technologyEvidenceAudit} from "./evidence.js";
import {makeCatalogue,technologyBudgetCost} from "./catalog.js";
import {trainEvolution,trainBayes,trainBandit,pickForModel,banditContext,reward,summarize} from "./trainer.js";

const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
export const AUTO_MODELS=["evolution","bayes","bandit","portfolio"];
export function batchCohorts(companies){
 const groups={train:[],validation:[],test:[]};
 for(const c of companies)if(groups[c.split])groups[c.split].push(c);
 return groups;
}
export function portfolioCandidates(catalogue,seed=2026,maxPairs=18){
 const usable=catalogue.filter(t=>t.id!=="none"&&(t.correction!=="none"||(t.prevention||0)>0));
 const candidates=[[],...usable.map(t=>[t.id])];
 const unique=new Set(candidates.map(a=>a.join("|")));
 // Prefer different observation mechanisms, but retain combinations involving cycle audits.
 const pairs=[];
 for(let i=0;i<usable.length;i++)for(let j=i+1;j<usable.length;j++){
  const a=usable[i],b=usable[j];
  if(a.family===b.family&&a.family!=="audit")continue;
  pairs.push({ids:[a.id,b.id],score:
    1/(1+a.capex+b.capex)+((a.id==="cycle"||b.id==="cycle")?0.8:0)+
    ((a.family!==b.family)?0.3:0)});
 }
 const r=random(seed+927);
 const randomized=pairs.map(p=>({...p,random:r()}))
   .sort((a,b)=>(b.score-a.score)||a.random-b.random);
 // Also search expensive diverse combinations: not only cheap devices.
 const selected=[
   ...randomized.slice(0,Math.max(0,Math.floor(maxPairs*.6))),
   ...pairs.slice().sort((a,b)=>b.ids.map(id=>usable.find(t=>t.id===id)?.coverage||0).reduce((x,y)=>x+y,0)-
                          a.ids.map(id=>usable.find(t=>t.id===id)?.coverage||0).reduce((x,y)=>x+y,0))
     .slice(0,Math.max(0,Math.ceil(maxPairs*.4)))
 ];
 for(const p of selected){
  const ids=p.ids.slice().sort(),key=ids.join("|");
  if(!unique.has(key)){unique.add(key);candidates.push(ids);}
 }
 return candidates;
}
export function feasiblePortfolio(ids,company,catalogue,days){
 let spent=0;
 for(const id of ids){
  const t=catalogue.find(x=>x.id===id);
  if(!t)return false;
  spent+=technologyBudgetCost(t,company,days);
 }
 return spent<=company.budget && ids.length<=3;
}
export function pickPortfolio(company,model){return model?.policies?.[banditContext(company)]||model?.fallback||[];}
export function pickBatchStrategy(company,catalogue,model,opts={}){
 if(!model||model.mode==="none")return [];
 if(model.mode==="portfolio")return pickPortfolio(company,model);
 return pickForModel(company,catalogue,model,opts);
}
function metricsRows(rows){
 const keySet=["improvement","profit","iriMAE","serviceLevel","coveredFraction"];
 const summary=Object.fromEntries(keySet.map(k=>[k,summarize(rows.map(x=>x[k]))]));
 return {n:rows.length,metrics:summary};
}
function compareResult(base,result,company,techIds,method){
 return {
  company:company.id,sector:company.sector,scale:company.scale,split:company.split,method,
  populationWeight:company.populationWeight||1,calibrationSource:company.source||"synthetic",
  budget:company.budget,skuInCompany:company.skuCount,skuSimulated:result.skuCount,days:result.days,seed:result.seed,
  technologyIds:techIds.join("+")||"none",technologiesInstalled:result.technologyIds.length,
  improvement:reward(result,base),profitDelta:result.profit-base.profit,
  profit:result.profit,baselineProfit:base.profit,
  iriMAE:result.iriMAE,baselineIriMAE:base.iriMAE,iriDelta:result.iriMAE-base.iriMAE,
  iriReductionFraction:base.iriMAE>0?(base.iriMAE-result.iriMAE)/base.iriMAE:null,
  serviceLevel:result.serviceLevel,baselineServiceLevel:base.serviceLevel,
  serviceDelta:result.serviceLevel-base.serviceLevel,
  coveredFraction:result.coveredFraction,
  spend:result.cost.monitoring+result.cost.correction,
  cashFlow:result.cashFlow,baselineCashFlow:base.cashFlow
 };
}
// Every company is evaluated in each of the three disjoint cohorts. No external stats are invented.
async function cohortEvaluation(cohort,model,options,baselineCache,stage,progress,control){
 const {catalogue,seed,days,skuLimit}=options;
 const rows=[];
 for(let i=0;i<cohort.length;i++){
  if(i%12===0){if(!(await control()))return {aborted:true,rows};await tick();}
  const firm=cohort[i],key=firm.id;
  const params={company:firm,catalogue,seed:seed+305,days,skuLimit};
  let base=baselineCache.get(key);
  if(!base){base=simulate({...params,technologyIds:[]});baselineCache.set(key,base);}
  const ids=pickBatchStrategy(firm,catalogue,model,{days});
  const result=ids.length?simulate({...params,technologyIds:ids}):base;
  rows.push(compareResult(base,result,firm,result.technologyIds,model?.mode||"none"));
  if((i+1)%20===0||i===cohort.length-1){
   progress({type:"auto-progress",stage,step:i+1,total:cohort.length,
    split:cohort[0]?.split,method:model?.mode||"none"});
  }
 }
 return {rows,summary:metricsRows(rows)};
}
const companySample=(group,count,seed)=>{
 const r=random(seed),copy=group.slice();
 for(let i=copy.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]];}
 return copy.slice(0,Math.min(group.length,count));
};
export async function trainPortfolio(options={},progress=()=>{},control=()=>true){
 const companies=options.companies||generateCalibratedCompanies(options.companyCount||10000,options.seed||2026);
 const catalogue=options.catalogue||makeCatalogue(),seed=options.seed||2026;
 const cohorts=batchCohorts(companies),groups=new Map();
 for(const c of cohorts.train){
  const key=banditContext(c);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(c);
 }
 const candidates=portfolioCandidates(catalogue,seed,options.portfolioPairs??18);
 const policies={},scores={},history=[],contexts=[...groups.keys()].sort();
 let trialCount=0;
 for(let contextIndex=0;contextIndex<contexts.length;contextIndex++){
  if(!(await control()))break;
  const key=contexts[contextIndex],sample=companySample(groups.get(key),options.portfolioSample||6,seed+hashInt(key));
  const baselineCache=new Map();
  const cfg=sample.map(firm=>({
    firm,params:{company:firm,catalogue,seed:seed+107,days:options.days||60,skuLimit:options.skuLimit||24}
  }));
  for(const {firm,params} of cfg)baselineCache.set(firm.id,simulate({...params,technologyIds:[]}));
  let bestIds=[],bestScore=0,runnerUp=0;
  for(let j=0;j<candidates.length;j++){
   const ids=candidates[j];let gains=[];
   for(const {firm,params} of cfg){
    if(!feasiblePortfolio(ids,firm,catalogue,params.days))continue;
    const base=baselineCache.get(firm.id);
    const result=ids.length?simulate({...params,technologyIds:ids}):base;
    gains.push(reward(result,base));
    trialCount++;
   }
   if(!gains.length)continue;
   // Conservative average: do not reward an option unavailable to most firms in this context.
   const score=avg(gains)*(gains.length/cfg.length);
   if(score>bestScore){runnerUp=bestScore;bestScore=score;bestIds=ids;}
   else if(score>runnerUp)runnerUp=score;
   if(j%12===0)await tick();
  }
  policies[key]=bestIds;
  scores[key]={trainGain:bestScore,runnerUp,companiesSampled:sample.length};
  history.push({context:key,train:bestScore,strategiesTested:candidates.length});
  progress({type:"auto-progress",stage:"search",method:"portfolio",step:contextIndex+1,
    total:contexts.length,contextsDone:contextIndex+1,trialCount});
 }
 return {mode:"portfolio",model:{mode:"portfolio",policies,fallback:[],scores},history,
  contexts:contexts.length,candidates:candidates.length,trialCount,trainCount:cohorts.train.length,
  explanation:"Search over feasible individual technologies and hybrid portfolios on training companies only."};
}
export async function runAutoBatch(options={},progress=()=>{},control=()=>true){
 const seed=options.seed??2026,companies=options.companies||
   generateCalibratedCompanies(options.companyCount||10000,seed);
 const catalogue=options.catalogue||makeCatalogue();
 const groups=batchCohorts(companies);
 const nCompanies=companies.length,expected={train:nCompanies*.6,validation:nCompanies*.2,test:nCompanies*.2};
 if(![1000,10000].includes(nCompanies)||Object.keys(expected).some(k=>groups[k].length!==expected[k]))
  throw Error("Modo lote: usar 1000 o 10000 empresas y particion 60/20/20 exacta.");
 const opts={
   companies,catalogue,seed,
   days:Math.max(1,Math.min(365,Math.floor(options.days||60))),
   skuLimit:Math.max(1,Math.min(2000,Math.floor(options.skuLimit||24))),
   generations:Math.max(1,Math.min(300,Math.floor(options.generations||5))),
   population:Math.max(4,Math.min(60,Math.floor(options.population||8))),
   scenarios:Math.max(2,Math.min(60,Math.floor(options.scenarios||10))),
   portfolioSample:Math.max(2,Math.min(20,Math.floor(options.portfolioSample||6))),
   portfolioPairs:Math.max(0,Math.min(120,Math.floor(options.portfolioPairs??18)))
 };
 const models={},discovery={},results={};
 const workerControl=async()=>Boolean(await control());
 progress({type:"auto-progress",stage:"start",step:0,total:nCompanies,companyCount:nCompanies});
 for(const [name,trainer] of [["evolution",trainEvolution],["bayes",trainBayes],["bandit",trainBandit],["portfolio",trainPortfolio]]){
  if(!(await workerControl()))return {aborted:true,stage:"search",discovery};
  progress({type:"auto-progress",stage:"search",method:name,step:0,total:1});
  const trained=await trainer(opts,p=>{
    if(name==="portfolio")progress(p);
    else if(p.type==="progress")progress({type:"auto-progress",stage:"search",method:name,
      step:p.generation,total:p.total,generation:p.generation,validation:p.record.validation});
  },workerControl);
  if(trained.aborted)return {aborted:true,stage:"search",discovery};
  models[name]=trained.model;
  discovery[name]={mode:name,iterations:trained.history.length,
    history:trained.history,config:trained.config||null,
    contexts:trained.contexts||null,candidates:trained.candidates||null};
 }
 const cache=new Map();
 const validations=[];
 // Entire 200-company validation cohort ranks the methods. Test remains sealed.
 for(const name of AUTO_MODELS){
  if(!(await workerControl()))return {aborted:true,stage:"validating"};
  progress({type:"auto-progress",stage:"validating",method:name,step:0,total:groups.validation.length});
  const r=await cohortEvaluation(groups.validation,models[name],opts,cache,"validating",progress,workerControl);
  if(r.aborted)return {aborted:true,stage:"validating"};
  validations.push({method:name,score:r.summary.metrics.improvement.mean,
    weightedScore:summarizeExperiment(r.rows,seed).weighted.improvement,
    iri:r.summary.metrics.iriMAE.mean,service:r.summary.metrics.serviceLevel.mean,
    companies:groups.validation.length});
 }
 validations.push({method:"none",score:0,weightedScore:0,iri:null,service:null,companies:groups.validation.length});
 // Since this cohort deliberately oversamples large firms, select by public size-weighted results.
 validations.sort((a,b)=>b.weightedScore-a.weightedScore);
 const selected=validations[0].method;
 const champion=selected==="none"?{mode:"none"}:models[selected];
 progress({type:"auto-progress",stage:"selected",method:selected,step:0,total:nCompanies});
 // Frozen selection: evaluate exactly all 600 + 200 + 200 companies.
 for(const split of ["train","validation","test"]){
  const r=await cohortEvaluation(groups[split],champion,opts,cache,split,progress,workerControl);
  if(r.aborted)return {aborted:true,stage:split};
  results[split]=r;
 }
 const allRows=[...results.train.rows,...results.validation.rows,...results.test.rows];
 const tally=new Map();
 for(const row of allRows)tally.set(row.technologyIds,(tally.get(row.technologyIds)||0)+1);
 const popular=[...tally].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([technologies,count])=>({technologies,count}));
 const complete={
  version:"2.0.0",seed,days:opts.days,skuLimit:opts.skuLimit,
  companyCount:nCompanies,cohorts:expected,
  calibration:sourceCoverageSummary(companies),
  technologyEvidence:technologyEvidenceAudit(catalogue),
  selected,champion,rankedValidation:validations,models,
  discovery,results,
  summary:{total:metricsRows(allRows),train:results.train.summary,validation:results.validation.summary,test:results.test.summary},
  analysis:{
    total:summarizeExperiment(allRows,seed),
    train:summarizeExperiment(results.train.rows,seed+1),
    validation:summarizeExperiment(results.validation.rows,seed+2),
    test:summarizeExperiment(results.test.rows,seed+3)
  },
  popular,counts:{train:results.train.rows.length,validation:results.validation.rows.length,test:results.test.rows.length,total:allRows.length},
  disclosure:nCompanies+" synthetic firms evaluated. Size strata anchored in 2022 Census SUSB aggregate counts; individual SKU, IRI, demand and technology numbers are NOT real observations. Test was held out until after selection. SKU/day limits apply."
 };
 progress({type:"auto-progress",stage:"done",method:selected,step:nCompanies,total:nCompanies});
 return complete;
}

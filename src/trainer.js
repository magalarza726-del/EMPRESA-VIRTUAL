import {generateCompanies,random,hashInt,simulate} from "./engine.js";
import {makeCatalogue} from "./catalog.js";
import {START_WEIGHTS,selectByWeights,bayesianSelect,updateBeta} from "./selection.js";
const cap=x=>Math.max(-2.5,Math.min(2.5,x));
export function reward(variant,baseline){
 const denominator=Math.max(1000,Math.abs(baseline.profit));
 // Financial reward; inventory accuracy remains an independent report metric.
 return 100*(variant.profit-baseline.profit)/denominator;
}
const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
const se=a=>a.length>1?Math.sqrt(a.reduce((s,v)=>s+(v-mean(a))**2,0)/(a.length-1))/Math.sqrt(a.length):0;
export function summarize(values){return {mean:mean(values),se:se(values),low:mean(values)-1.96*se(values),high:mean(values)+1.96*se(values),n:values.length};}
function evaluateWeights(weights,companies,catalogue,opts,step=0){
 const a=[];let iri=0,srv=0;
 for(const firm of companies){
  const params={company:firm,catalogue,seed:opts.seed+step*11,days:opts.days,skuLimit:opts.skuLimit};
  const base=simulate({...params,technologyIds:[]});
  const ids=selectByWeights(firm,catalogue,weights,{days:opts.days});
  const result=simulate({...params,technologyIds:ids});
  a.push(reward(result,base));iri+=result.iriMAE;srv+=result.serviceLevel;
 }
 return {reward:mean(a),iri:iri/Math.max(1,a.length),service:srv/Math.max(1,a.length)};
}
const sample=(items,n,r)=>{
 const out=[];if(!items.length)return out;
 for(let i=0;i<n;i++)out.push(items[Math.floor(r()*items.length)]);
 return out;
};
export async function trainEvolution(options={},progress=()=>{},control=()=>true){
 const opts={generations:Math.max(1,Math.min(2000,options.generations||18)),
  population:Math.max(4,Math.min(100,options.population||12)),
  scenarios:Math.max(2,Math.min(100,options.scenarios||8)),
  days:options.days||90,skuLimit:options.skuLimit||24,seed:options.seed||2026};
 const r=random(opts.seed);
 const companies=options.companies||generateCompanies(1000,opts.seed);
 const train=companies.filter(x=>x.split==="train");
 const validation=companies.filter(x=>x.split==="validation");
 const catalogue=options.catalogue||makeCatalogue();
 let population=Array.from({length:opts.population},(_,i)=>i===0?[...START_WEIGHTS]:
   START_WEIGHTS.map(x=>cap(x+(r()-.5)*2.5)));
 let history=[],bestModel=null,bestValid=-Infinity,bestTrain=-Infinity;
 for(let generation=1;generation<=opts.generations;generation++){
  if(!(await control()))break;
  const trainingSample=sample(train,opts.scenarios,r),fit=[];
  for(const weights of population){
    const evaluation=evaluateWeights(weights,trainingSample,catalogue,opts,generation);
    fit.push({weights,evaluation});
  }
  fit.sort((a,b)=>b.evaluation.reward-a.evaluation.reward);
  const current=fit[0];
  const valid=evaluateWeights(current.weights,sample(validation,Math.max(4,Math.ceil(opts.scenarios*0.75)),r),catalogue,opts,0);
  if(valid.reward>bestValid||!bestModel){
    bestValid=valid.reward;bestTrain=current.evaluation.reward;
    bestModel={mode:"evolution",weights:current.weights.slice(),generation,validationReward:bestValid,trainReward:bestTrain};
  }
  history.push({generation,train:current.evaluation.reward,validation:valid.reward,bestValidation:bestValid,iri:current.evaluation.iri});
  progress({type:"progress",mode:"evolution",generation,total:opts.generations,
    record:history.at(-1),model:bestModel,history:history.slice()});
  // Selection, crossover and mutation. Seeds and validation data never enter the score of a candidate.
  const next=[fit[0].weights.slice(),fit[1].weights.slice()];
  function pick(){const a=fit[Math.floor(r()*Math.max(2,fit.length/2))];const b=fit[Math.floor(r()*Math.max(2,fit.length/2))];return a.evaluation.reward>b.evaluation.reward?a.weights:b.weights;}
  while(next.length<opts.population){
    const pa=pick(),pb=pick();
    const child=pa.map((v,i)=>cap((r()<0.5?v:pb[i])+(r()<0.24?(r()-.5)*0.85:0)));
    next.push(child);
  }population=next;
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 return {mode:"evolution",model:bestModel,history,config:opts,trainCompanies:train.length,validationCompanies:validation.length};
}
export async function trainBayes(options={},progress=()=>{},control=()=>true){
 const opts={generations:options.generations||18,scenarios:options.scenarios||8,days:options.days||90,skuLimit:options.skuLimit||24,seed:options.seed||2026};
 const r=random(opts.seed+3);
 const companies=options.companies||generateCompanies(1000,opts.seed);
 const train=companies.filter(x=>x.split==="train"),validation=companies.filter(x=>x.split==="validation");
 const catalogue=options.catalogue||makeCatalogue();
 const posteriors={};
 for(const t of catalogue)posteriors[t.id]={a:2,b:2};
 const history=[];
 let best=-Infinity,bestPosterior={};
 for(let generation=1;generation<=opts.generations;generation++){
  if(!(await control()))break;
  // Assume audited calibration samples. Labels are accessible during calibration, not from hidden stock during deployment.
  for(const t of catalogue){
    if(t.id==="none")continue;
    let ok=0,bad=0;
    for(let i=0;i<Math.max(4,opts.scenarios);i++){if(r()<t.accuracy)ok++;else bad++;}
    posteriors[t.id]=updateBeta(posteriors[t.id],ok,bad);
  }
  const selected=sample(train,opts.scenarios,r),rewards=[];
  for(const firm of selected){
    const param={company:firm,catalogue,seed:opts.seed+generation*13,days:opts.days,skuLimit:opts.skuLimit};
    const a=simulate({...param,technologyIds:[]});
    const ids=bayesianSelect(firm,catalogue,posteriors,{days:opts.days});
    const b=simulate({...param,technologyIds:ids});
    rewards.push(reward(b,a));
  }
  const v=[];
  for(const firm of sample(validation,Math.max(4,Math.ceil(opts.scenarios*.75)),r)){
    const param={company:firm,catalogue,seed:opts.seed+11,days:opts.days,skuLimit:opts.skuLimit};
    const a=simulate({...param,technologyIds:[]});
    const b=simulate({...param,technologyIds:bayesianSelect(firm,catalogue,posteriors,{days:opts.days})});
    v.push(reward(b,a));
  }
  const val=mean(v);
  if(val>=best){best=val;bestPosterior=structuredClone(posteriors);}
  history.push({generation,train:mean(rewards),validation:val,bestValidation:best});
  progress({type:"progress",mode:"bayes",generation,total:opts.generations,
    record:history.at(-1),model:{mode:"bayes",posteriors:bestPosterior,validationReward:best},history:history.slice()});
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 return {mode:"bayes",model:{mode:"bayes",posteriors:bestPosterior,validationReward:best},history,config:opts,
  limitation:"Beta-binomial calibration samples are synthetic audited trials; this is a Bayesian technology scorer, not a POMDP."};
}
const BANDIT_ACTIONS=[[],["manual"],["cycle"],["rfid_hand"],["barcode"],["cam_fixed"],["rfid_gate"],["scale_bins"],["cycle","rfid_hand"],["drone_cam"]];
export function banditContext(company){
 return (company.scale==="Pequeña"?"S":company.scale==="Mediana"?"M":"L")+
   (company.errorRate<0.018?"-low":"-high")+"-"+(company.budget<12000?"lowB":company.budget<60000?"medB":"highB");
}
export function selectBandit(company,model){
 const Q=model?.q||{},key=banditContext(company);
 const vals=Q[key]||[];
 let idx=0,best=-Infinity;
 for(let i=0;i<BANDIT_ACTIONS.length;i++){const v=vals[i]??0;if(v>best){idx=i;best=v;}}
 return BANDIT_ACTIONS[idx];
}
export async function trainBandit(options={},progress=()=>{},control=()=>true){
 const opts={generations:options.generations||18,scenarios:options.scenarios||8,days:options.days||90,skuLimit:options.skuLimit||24,seed:options.seed||2026};
 const r=random(opts.seed+9),companies=options.companies||generateCompanies(1000,opts.seed);
 const train=companies.filter(x=>x.split==="train"),validation=companies.filter(x=>x.split==="validation");
 const catalogue=options.catalogue||makeCatalogue(),q={},n={},history=[];
 let bestModel=null,bestValid=-Infinity;
 for(let generation=1;generation<=opts.generations;generation++){
  if(!(await control()))break;
  const rewards=[];
  for(const firm of sample(train,opts.scenarios*3,r)){
    const key=banditContext(firm);
    if(!q[key]){q[key]=Array(BANDIT_ACTIONS.length).fill(0);n[key]=Array(BANDIT_ACTIONS.length).fill(0);}
    const epsilon=Math.max(0.06,0.42*(1-generation/opts.generations));
    const act=r()<epsilon?Math.floor(r()*BANDIT_ACTIONS.length):q[key].indexOf(Math.max(...q[key]));
    const param={company:firm,catalogue,seed:opts.seed+generation*71,days:opts.days,skuLimit:opts.skuLimit};
    const b=simulate({...param,technologyIds:[]});
    const v=simulate({...param,technologyIds:BANDIT_ACTIONS[act]});
    const rew=reward(v,b);n[key][act]++;q[key][act]+=(rew-q[key][act])/n[key][act];rewards.push(rew);
  }
  let vals=[];
  for(const firm of sample(validation,Math.max(4,opts.scenarios),r)){
    const param={company:firm,catalogue,seed:opts.seed+7,days:opts.days,skuLimit:opts.skuLimit};
    const b=simulate({...param,technologyIds:[]});
    const v=simulate({...param,technologyIds:selectBandit(firm,{q})});
    vals.push(reward(v,b));
  }
  const val=mean(vals);if(val>bestValid||!bestModel){bestValid=val;bestModel={mode:"bandit",q:structuredClone(q),counts:structuredClone(n),validationReward:bestValid};}
  history.push({generation,train:mean(rewards),validation:val,bestValidation:bestValid});
  progress({type:"progress",mode:"bandit",generation,total:opts.generations,record:history.at(-1),model:bestModel,history:history.slice()});
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 return {mode:"bandit",model:bestModel,history,config:opts,
 limitation:"Contextual multi-armed bandit: lightweight reinforcement learning, not deep RL or full POMDP."};
}
export function pickForModel(company,catalogue,model,opts={}){
 if(!model)return [];
 if(model.mode==="evolution")return selectByWeights(company,catalogue,model.weights,opts);
 if(model.mode==="bayes")return bayesianSelect(company,catalogue,model.posteriors,opts);
 if(model.mode==="bandit")return selectBandit(company,model);
 return [];
}
export async function validateModel(options={},progress=()=>{},control=()=>true){
 const {companies=generateCompanies(),catalogue=makeCatalogue(),model,split="test"}=options;
 const opts={days:options.days||90,skuLimit:options.skuLimit||24,seed:options.seed||2026,
 sampleLimit:Math.max(1,Math.min(200,options.sampleLimit||80))};
 const population=companies.filter(c=>c.split===split);
 const selected=population.slice(0,opts.sampleLimit);
 const strategies={none:[],manual:["manual"],hybrid:["cycle","rfid_hand"],model:null};
 const raw=Object.fromEntries(Object.keys(strategies).map(k=>[k,[]]));
 for(let idx=0;idx<selected.length;idx++){
  if(!(await control()))break;
  const firm=selected[idx],params={company:firm,catalogue,seed:opts.seed+123,days:opts.days,skuLimit:opts.skuLimit};
  const base=simulate({...params,technologyIds:[]});
  for(const [key,ids] of Object.entries(strategies)){
    const tech=ids===null?pickForModel(firm,catalogue,model,{days:opts.days}):ids;
    const variant=key==="none"?base:simulate({...params,technologyIds:tech});
    raw[key].push({company:firm.id,scale:firm.scale,sector:firm.sector,
      profit:variant.profit,iriMAE:variant.iriMAE,service:variant.serviceLevel,
      improvement:reward(variant,base),technologies:tech});
  }
  if(idx%5===0||idx===selected.length-1)progress({type:"validation-progress",current:idx+1,total:selected.length});
  if(idx%5===0)await new Promise(resolve=>setTimeout(resolve,0));
 }
 const summary=Object.fromEntries(Object.entries(raw).map(([key,rows])=>[key,{
  improvement:summarize(rows.map(x=>x.improvement)),profit:summarize(rows.map(x=>x.profit)),
  iri:summarize(rows.map(x=>x.iriMAE)),service:summarize(rows.map(x=>x.service)),n:rows.length
 }]));
 return {split,sampleSize:selected.length,populationSize:population.length,summary,raw,
   disclosure:"Simulated evaluation. Confidence intervals are normal-approximation 95% intervals across sampled company profiles, not evidence of real-world effects."};
}

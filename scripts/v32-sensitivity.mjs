// Optional secondary experiments; fresh synthetic cohort and no winner selection from test.
import fs from 'node:fs';
import path from 'node:path';
import {cohort,runFirm,evaluate,annualRecord,summarize,TECH_METHODS} from '../src/v32/experiment.js';
import {PERSONAS,BACKENDS} from '../src/v32/agents.js';
const a=process.argv.slice(2),get=(k,d)=>a.includes('--'+k)?a[a.indexOf('--'+k)+1]:d,mode=get('mode','profiles'),n=+get('companies','50'),seed=+get('seed','2077'),days=+get('days','3650'),out=get('out','v32-sensitivity'),cal=get('calibration',''),calibration=cal?JSON.parse(fs.readFileSync(cal,'utf8')):null;
if(n<10||n%10||days<30||days>3650)throw Error('Invalid configuration');fs.mkdirSync(out,{recursive:true});
let treatments=[];
if(mode==='profiles')treatments=Object.keys(PERSONAS).flatMap(p=>BACKENDS.map(backend=>({label:p+'_'+backend,method:'business_'+p,backend,days})));
else if(mode==='exploration')treatments=[0,.5,1,2].flatMap(explorationMultiplier=>[0,.85].map(startingCycleProbability=>({label:'explore_'+explorationMultiplier+'_prior_'+startingCycleProbability,method:'business_adaptive',explorationMultiplier,startingCycleProbability,days})));
else if(mode==='horizon')treatments=[90,365,730,1095,1460,1825,3650].map(d=>({label:'days_'+d,method:get('method','business_adaptive'),days:d}));
else if(mode==='combos'){const ids=get('technologies',TECH_METHODS.map(t=>t.slice(5)).join(',')).split(',');treatments=[...ids.map(id=>({label:'tech_'+id,method:'tech_'+id,days})),...ids.flatMap((id,i)=>ids.slice(i+1).map(other=>({label:'combo_'+id+'+'+other,method:'combo_'+id+'+'+other,days})))];}
else throw Error('Unknown experiment');
const annual=path.join(out,'annual.jsonl');fs.writeFileSync(annual,'');const results=[],all=new Map();
for(const t of treatments){
 let model={method:t.method,table:{},weights:[1,1,1,1],backend:t.backend||'contextual',explorationMultiplier:t.explorationMultiplier??1,startingCycleProbability:t.startingCycleProbability??0};
 const opts={days:t.days,seed,calibration};
 if(t.method.startsWith('business_'))for(const c of cohort(n,seed,'train')){const z=runFirm(c,t.method,model,{...opts,split:'train',training:true});model=z.model;fs.appendFileSync(annual,JSON.stringify({treatment:t.label,...annualRecord(c,t.method,{...opts,split:'train'},z.v)})+'\n');}
 const validation=[],test=[];
 for(const split of ['validation','test'])for(const c of cohort(n,seed,split)){const z=evaluate(c,t.method,model,{...opts,split});(split==='validation'?validation:test).push(z.row);fs.appendFileSync(annual,JSON.stringify({treatment:t.label,...z.annual})+'\n');}
 const record={...t,validation:summarize(validation),test:summarize(test)};results.push(record);all.set(t.label,test);console.log('SENSITIVITY '+JSON.stringify({label:t.label,gain:record.test.gain,delta:record.test.delta}));
}
if(mode==='combos')for(const r of results.filter(r=>r.method.startsWith('combo_'))){const [a,b]=r.method.slice(6).split('+'),rows=all.get(r.label),as=new Map(all.get('tech_'+a).map(x=>[x.company,x])),bs=new Map(all.get('tech_'+b).map(x=>[x.company,x]));
 const pair=rows.map(x=>{const aa=as.get(x.company),bb=bs.get(x.company),best=aa.npv>=bb.npv?aa:bb;return {...x,delta:x.npv-best.npv,gain:100*(x.npv-best.npv)/Math.max(1,x.potentialRevenue),baseNpv:best.npv,baseIri:best.iri,baseService:best.service,baseLabor:best.labor};});r.vsBestIndividual=summarize(pair);}
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({mode,n,seed,results,limitations:'Exploratory synthetic comparison; no multiple-testing correction; no causal or industrial validation. Combination comparisons are policy effects with affordability constraints, not additive physical synergy.'},null,2));

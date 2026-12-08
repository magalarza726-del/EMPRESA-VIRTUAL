import fs from 'node:fs/promises';
import {cohort,trainAcross,evaluate,summarize,METHODS,SCENARIOS,MODEL_VERSION} from '../src/v3/experiment.js';
const a=process.argv.slice(2),get=(k,d)=>{const i=a.indexOf('--'+k);return i<0?d:a[i+1];};
const mode=get('mode','pilot'),method=get('method','qlearning'),n=Number(get('companies','100')),days=Number(get('days','1825')),sku=Number(get('sku','12')),seed=Number(get('seed','2031')),out=get('out','v3-results');
const input=get('calibration',''),calibration=input?JSON.parse(await fs.readFile(input,'utf8')):null;
const opts={days,sku,seed,decisionDays:30,calibration};
const write=(path,x)=>fs.writeFile(path,JSON.stringify(x,null,2));
async function run(){
 await fs.mkdir(out,{recursive:true});
 if(!Number.isInteger(n)||n<10||n%10||!Number.isInteger(days)||days<30||!Number.isInteger(sku)||sku<1)throw Error('Invalid configuration');
 if(!METHODS.includes(method))throw Error('Unknown method');
 if(mode==='train'){
  const train=cohort(n,seed,'train'),valid=cohort(n,seed,'validation');
  const learned=await trainAcross(train,method,opts,p=>console.log(JSON.stringify(p)));
  const rows=[];for(const c of valid)rows.push(evaluate(c,method,learned.model,{...opts,split:'validation'}));
  const stats=summarize(rows,{bootstrap:240});
  await write(out+'/model-'+method+'.json',{method,...learned,validation:stats,config:{n,days,sku,seed,version:MODEL_VERSION,source:calibration?.source||'synthetic',calibrationSha:calibration?.sha256||null},trainIds:train.map(c=>c.id),validationIds:valid.map(c=>c.id)});
  console.log('VALIDATION '+JSON.stringify({method,...stats}));return;
 }
 if(mode==='test'){
  const input=get('model',''),frozen=JSON.parse(await fs.readFile(input,'utf8'));if(frozen.method!==method||frozen.config.n!==n||frozen.config.days!==days||frozen.config.sku!==sku||frozen.config.seed!==seed||frozen.config.source!==(calibration?.source||'synthetic')||frozen.config.version!==MODEL_VERSION||frozen.config.calibrationSha!==(calibration?.sha256||null))throw Error('Frozen model mismatch');
  const firms=cohort(n,seed,'test'),used=new Set([...frozen.trainIds,...frozen.validationIds]);if(firms.some(c=>used.has(c.id)))throw Error('Holdout overlap');
  const scenario=SCENARIOS.find(s=>s.id===get('scenario','reference'));if(!scenario)throw Error('Unknown scenario');
  const shard=Number(get('shard','0')),shards=Number(get('shards','1')),repeats=Number(get('repeats','2'));
  const selected=firms.filter((_,i)=>i%shards===shard);let rows=[];
  for(let r=0;r<repeats;r++)for(const c of selected){rows.push(evaluate(c,method,frozen.model,{...opts,seed:seed+7919*r+305,scenario,split:'test'}));
   if(rows.length%100===0)console.log(JSON.stringify({method,scenario:scenario.id,shard,rows:rows.length,expected:selected.length*repeats}));}
  await write(out+'/test-'+method+'-'+scenario.id+'-'+shard+'.json',{version:MODEL_VERSION,method,scenario:scenario.id,shard,shards,repeats,expected:selected.length*repeats,rows});
  console.log('TEST '+JSON.stringify({method,scenario:scenario.id,shard,...summarize(rows,{bootstrap:100})}));return;
 }
 if(mode==='pilot'){
  const train=cohort(n,seed,'train'),valid=cohort(n,seed,'validation'),test=cohort(n,seed,'test');
  const results=[];
  for(const method of METHODS){
   const m=await trainAcross(train,method,opts);
   const v=valid.map(c=>evaluate(c,method,m.model,{...opts,split:'validation'}));
   const t=test.map(c=>evaluate(c,method,m.model,{...opts,split:'test'}));
   const x={method,validation:summarize(v,{bootstrap:100}),test:summarize(t,{bootstrap:100}),trained:m.trained,changes:m.changes};
   if(!Number.isFinite(x.test.gain)||x.test.companies!==test.length)throw Error('Pilot invalid');results.push(x);console.log('PILOT '+JSON.stringify(x));
  }
  await write(out+'/pilot-'+n+'.json',{n,days,sku,source:calibration?.source||'synthetic',results});return;
 }
 if(mode==='freeze'){
  const dir=get('input','v3-results'),names=(await fs.readdir(dir)).filter(x=>x.startsWith('model-')&&x.endsWith('.json'));
  const models={};for(const name of names){const f=JSON.parse(await fs.readFile(dir+'/'+name,'utf8'));if(f.trained!==n*.6||f.validation.companies!==n*.2||f.config.n!==n||f.config.days!==days||f.config.sku!==sku||f.config.seed!==seed||f.config.source!==(calibration?.source||'synthetic')||f.config.version!==MODEL_VERSION||f.config.calibrationSha!==(calibration?.sha256||null))throw Error('Invalid model '+name);if(models[f.method])throw Error('Duplicate '+name);models[f.method]=f;}
  if(METHODS.some(m=>!models[m]))throw Error('Missing policy');
  const ranking=Object.values(models).sort((a,b)=>b.validation.gain-a.validation.gain).map(f=>({method:f.method,gain:f.validation.gain,ci95:f.validation.ci95}));
  const champion=ranking[0].method;await write(out+'/frozen-bundle.json',{champion,ranking,models,selection:'Validation only; no test results used'});
  console.log('FROZEN '+JSON.stringify({champion,ranking}));return;
 }
 if(mode==='merge'){
  const dir=get('input','v3-results'),names=(await fs.readdir(dir)).filter(x=>x.startsWith('test-')&&x.endsWith('.json'));
  const groups=new Map(),unique=new Set(),expected=Number(get('repeats','2'))*n*.2;
  for(const file of names){const f=JSON.parse(await fs.readFile(dir+'/'+file,'utf8'));if(f.version!==MODEL_VERSION||f.rows.length!==f.expected)throw Error('Incomplete '+file);
   const key=f.method+'|'+f.scenario;if(!groups.has(key))groups.set(key,[]);
   for(const r of f.rows){if(r.days!==days||r.sku>sku||r.sku<1)throw Error('Mixed horizon or SKU count '+file);const k=[r.method,r.scenario,r.company,r.seed].join('|');if(unique.has(k))throw Error('Duplicate '+k);unique.add(k);groups.get(key).push(r);}
  }
  const results=[];const conventional=new Map((groups.get('conventional|reference')||[]).map(r=>[[r.company,r.seed].join('|'),r]));for(const [k,rows] of groups){if(rows.length!==expected||new Set(rows.map(r=>r.company)).size!==n*.2)throw Error('Incomplete coverage '+k);
   const result={key:k,...summarize(rows,{bootstrap:1000})};if(k.endsWith('|reference')){const paired=rows.map(r=>{const b=conventional.get([r.company,r.seed].join('|'));if(!b)throw Error('Missing conventional pair');return {...r,delta:r.npv-b.npv,gain:100*(r.npv-b.npv)/Math.max(1,r.potentialRevenue),iri:r.iri,baseIri:b.iri,service:r.service,baseService:b.service,baseNpv:b.npv};});result.vsConventional=summarize(paired,{bootstrap:1000});}results.push(result);}
  if(results.length!==Number(get('groups','8')))throw Error('Expected groups missing: '+results.length);
  await write(out+'/summary.json',{version:MODEL_VERSION,score:'100 * discounted economic difference / undiscounted potential sales',n,days,sku,seed,results,evaluations:unique.size,limitations:'Synthetic/semisynthetic simulations; clustered bootstrap by firm; not empirical causal evidence.'});
  const flat=['method_scenario,companies,evaluations,gain,delta,ci_low,ci_high,win_rate,iri_delta,service_delta,mean_trials,mean_later_changes,legacy_gain,weighted_win_rate,gain_vs_conventional,delta_vs_conventional',...results.map(r=>[r.key,r.companies,r.evaluations,r.gain,r.delta,...r.ci95,r.winRate,r.iriDelta,r.serviceDelta,r.meanTrials,r.meanLaterChanges,r.legacyGain,r.weightedWinRate,r.vsConventional?.gain??'',r.vsConventional?.delta??''].join(','))].join('\n');
  await fs.writeFile(out+'/summary.csv',flat);console.log('FINAL '+JSON.stringify(results));return;
 }
 throw Error('Invalid mode');
}
run().catch(e=>{console.error(e);process.exitCode=1;});

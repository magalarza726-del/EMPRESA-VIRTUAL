// V3.2 distributed tournament. Annual outputs are real executed episodes, never inferred from aggregate scores.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {once} from 'node:events';
import {createGzip,createGunzip} from 'node:zlib';
import {finished} from 'node:stream/promises';
import {createHash} from 'node:crypto';
import {cohort,runFirm,evaluate,annualRecord,summarize,METHODS,TECH_METHODS,SCENARIOS,VERSION} from '../src/v32/experiment.js';
import {combineModels} from '../src/v32/agents.js';
const argv=process.argv.slice(2),get=(k,d)=>{const flag='--'+k,indices=argv.flatMap((v,i)=>v===flag?[i]:[]);if(indices.length>1)throw Error('Duplicate option '+flag);if(!indices.length)return d;const value=argv[indices[0]+1];if(value===undefined||value.startsWith('--'))throw Error('Missing value for '+flag);return value;};
const mode=get('mode','pilot'),method=get('method','business_adaptive'),n=Number(get('companies','100')),days=Number(get('days','3650')),seed=Number(get('seed','2042')),shard=Number(get('shard','0')),shards=Number(get('shards','8')),repeats=Number(get('repeats','2')),out=get('out','v32-results'),input=get('input','.'),calFile=get('calibration',''),calibration=calFile?JSON.parse(fs.readFileSync(calFile,'utf8')):null;
const scenario=SCENARIOS.find(s=>s.id===get('scenario','reference'));
const config={version:VERSION,n,days,seed,source:calibration?.source||'synthetic',sha256:calibration?.sha256||null,skuMin:10,skuMax:500};
const methods=[...METHODS,...TECH_METHODS];
if(!Number.isInteger(n)||n<10||n%10||!Number.isInteger(days)||days<30||days>3650||!Number.isInteger(shard)||shard<0||shard>=shards||!Number.isInteger(shards)||shards<1||!Number.isInteger(repeats)||repeats<1||!scenario)throw Error('Invalid configuration');
if(!methods.includes(method))throw Error('Unknown policy');
if(calFile&&!calibration?.splits?.test?.profiles?.length)throw Error('Invalid calibration');
fs.mkdirSync(out,{recursive:true});
const write=(name,obj)=>fs.writeFileSync(path.join(out,name),JSON.stringify(obj,null,2));
const load=p=>JSON.parse(fs.readFileSync(p,'utf8'));
function list(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?list(path.join(dir,x.name)):[path.join(dir,x.name)]);}
function append(file,obj){fs.appendFileSync(path.join(out,file),JSON.stringify(obj)+'\n');}
function assertConfig(c){if(JSON.stringify(c)!==JSON.stringify(config))throw Error('Config mismatch');}
const opts={days,seed,calibration,scenario};
const selected=split=>cohort(n,seed,split).filter((_,i)=>i%shards===shard);
const announce=(i,total)=>{if(i%25===0||i===total)console.log(JSON.stringify({mode,method,shard,done:i,total}));};
const clean=file=>{const f=path.join(out,file);if(fs.existsSync(f))fs.unlinkSync(f);};
const modelFile=get('model','');
function frozen(){const m=load(modelFile);assertConfig(m.config);if(m.method!==method)throw Error('Wrong model');return m.model;}
function emptyModel(){return {method,version:VERSION,table:{},weights:[1,1,1,1]};}
function csv(s){return '"'+String(s??'').replaceAll('"','""')+'"';}
const annualKeys=['company','split','method','scenario','seed','scale','sector','sku','year','fromDay','toDay','profit','npv','cash','budget','iri','service','revenue','cogs','holding','shortage','monitoring','correction','transition','payroll','overtimeCost','externalCost','hrCost','trainingCost','loss','transfer','salvage','pickHours','auditHours','overtimeHours','externalHours','laborUnserved','baselineNpv','baselineIri','baselineLabor','decisions','warehouse1Staff','warehouse2Staff','warehouse3Staff','technologies'];
function annualCsv(record,y){const l=y.ledger,m=y.metrics;return [record.company,record.split,record.method,record.scenario,record.seed,record.scale,record.sector,record.sku,y.year,y.fromDay,y.toDay,y.profit,y.npv,y.cash,y.budget,y.iri,y.service,l.revenue,l.cogs,l.holding,l.shortage,l.monitoring,l.correction,l.transition,l.payroll,l.overtimeCost,l.externalCost,l.hrCost,l.trainingCost,l.loss,l.transfer,l.salvage,m.pickMinutes/60,m.auditMinutes/60,m.overtimeMinutes/60,m.externalMinutes/60,m.unservedLabor,y.baseline?.npv,y.baseline?.iri,y.baseline?.labor,y.actions.length,...y.warehouses.map(w=>w.staff),y.warehouses.map(w=>w.id+':'+w.devices.map(d=>d.id).join('|')).join(';')].map(csv).join(',');}
function annualInput(file){const input=fs.createReadStream(file);return file.endsWith('.gz')?input.pipe(createGunzip()):input;}
async function finalizeShard(file,split,expected){
 const src=path.join(out,file),stem=file.replace('.jsonl',''),jsonPath=path.join(out,stem+'.jsonl.gz'),csvPath=path.join(out,stem+'.csv.gz');
 if(!fs.existsSync(src))fs.writeFileSync(src,'');
 const j=createGzip({level:6}),c=createGzip({level:6}),jo=fs.createWriteStream(jsonPath),co=fs.createWriteStream(csvPath);
 j.pipe(jo);c.pipe(co);const put=async(stream,line)=>{if(!stream.write(line))await once(stream,'drain');};
 await put(c,annualKeys.join(',')+'\n');
 const keys=[],seen=new Set();let years=0;
 for await(const line of readline.createInterface({input:fs.createReadStream(src),crlfDelay:Infinity})){
  if(!line)continue;const x=JSON.parse(line),key=[x.split,x.method,x.scenario,x.company,x.seed].join('|');
  if(x.split!==split||x.years.length!==Math.ceil(days/365)||x.years.some((y,i)=>y.year!==i+1||y.fromDay!==365*i||y.toDay!==Math.min(days,365*(i+1)))||seen.has(key))throw Error('Invalid annual record '+key);
  keys.push(key);seen.add(key);await put(j,line+'\n');for(const y of x.years){await put(c,annualCsv(x,y)+'\n');years++;}
 }
 j.end();c.end();await Promise.all([finished(jo),finished(co)]);
 if(keys.length!==expected)throw Error('Shard annual coverage '+keys.length+' expected '+expected);
 async function digest(file){const h=createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex');}
 const artifact='v32-full-'+mode+'-'+method+'-'+scenario.id+'-'+shard;
 write('annual-manifest-'+stem+'.json',{config,mode,method,scenario:scenario.id,shard,artifact,keys,records:keys.length,years,files:[{name:path.basename(jsonPath),bytes:fs.statSync(jsonPath).size,sha256:await digest(jsonPath)},{name:path.basename(csvPath),bytes:fs.statSync(csvPath).size,sha256:await digest(csvPath)}]});
 fs.unlinkSync(src);
}
async function streamAnnual(files,expectedRecords){
 const json=fs.createWriteStream(path.join(out,'full-annual.jsonl')),csvOut=fs.createWriteStream(path.join(out,'full-annual.csv'));
 csvOut.write(annualKeys.join(',')+'\n');let records=0,years=0;const seen=new Set();
 const put=async(s,t)=>{if(!s.write(t))await once(s,'drain');};
 for(const file of files)for await(const line of readline.createInterface({input:annualInput(file),crlfDelay:Infinity})){if(!line)continue;const r=JSON.parse(line),key=[r.split,r.method,r.scenario,r.company,r.seed].join('|');if(seen.has(key))throw Error('Duplicate annual '+key);seen.add(key);
 if(r.years.length!==Math.ceil(days/365)||r.years.at(-1).toDay!==days)throw Error('Incomplete annual '+key);
 await put(json,line+'\n');for(const y of r.years){await put(csvOut,annualCsv(r,y)+'\n');years++;}records++;}
 json.end();csvOut.end();await Promise.all([finished(json),finished(csvOut)]);
 if(expectedRecords!==null&&records!==expectedRecords)throw Error('Annual coverage '+records+' expected '+expectedRecords);
 return {records,years};
}
function collect(files,stage){return files.filter(f=>path.basename(f).startsWith(stage+'-')&&f.endsWith('.json')).map(load);}
function verifyRows(rs,split,expectedRepeat){const ids=new Set(cohort(n,seed,split).map(c=>c.id)),seen=new Set();for(const r of rs){const k=r.company+'|'+r.seed;if(!ids.has(r.company)||seen.has(k)||r.days!==days||r.sku<10||r.sku>500)throw Error('Invalid/duplicate episode '+k);seen.add(k);}
 if(rs.length!==ids.size*expectedRepeat||new Set(rs.map(r=>r.company)).size!==ids.size)throw Error('Incomplete '+split+' '+rs.length);}
async function main(){
 if(mode==='pilot'){
  let ranking=[],allRows=[];const annual='annual-pilot.jsonl';clean(annual);
  for(const m of methods){let model={method:m,table:{},weights:[1,1,1,1]};const trained=cohort(n,seed,'train');
   if(METHODS.includes(m))for(const c of trained){const z=runFirm(c,m,model,{...opts,split:'train',training:true});model=z.model;append(annual,annualRecord(c,m,{...opts,split:'train'},z.v));}
   const vr=[],tr=[];
   for(const split of METHODS.includes(m)?['validation','test']:['test'])for(const c of cohort(n,seed,split)){const z=evaluate(c,m,model,{...opts,split});append(annual,z.annual);(split==='test'?tr:vr).push(z.row);}
   const s={method:m,validation:vr.length?summarize(vr):null,test:summarize(tr)};ranking.push(s);allRows.push(...tr);console.log('PILOT '+JSON.stringify({method:m,gain:s.test.gain,delta:s.test.delta,companies:s.test.companies,years:Math.ceil(days/365)}));
  }
  const coverage=await streamAnnual([path.join(out,annual)],METHODS.length*n+TECH_METHODS.length*n*.2);
  write('pilot-summary.json',{config,ranking,coverage,limitations:'Pilot, not final evidence.'});write('pilot-rows.json',allRows);return;
 }
 if(mode==='train'){
  if(!METHODS.includes(method))throw Error('Technology benchmark needs no training');
  let model=emptyModel();const firms=selected('train'),annual='annual-train-'+method+'-'+shard+'.jsonl';clean(annual);
  for(const [i,c] of firms.entries()){const z=runFirm(c,method,model,{...opts,split:'train',training:true});model=z.model;append(annual,annualRecord(c,method,{...opts,split:'train'},z.v));announce(i+1,firms.length);}
  write('model-shard-'+method+'-'+shard+'.json',{config,method,shard,model,ids:firms.map(c=>c.id)});await finalizeShard(annual,'train',firms.length);return;
 }
 if(mode==='combine'){
  const parts=collect(list(input),'model-shard').filter(m=>m.method===method);if(parts.length!==shards)throw Error('Missing train shards');
  const ids=parts.flatMap(p=>{assertConfig(p.config);return p.ids;}),expected=new Set(cohort(n,seed,'train').map(c=>c.id));if(ids.length!==expected.size||new Set(ids).size!==expected.size||ids.some(id=>!expected.has(id)))throw Error('Train coverage');
  write('model-'+method+'.json',{config,method,model:combineModels(parts.map(p=>p.model),method),trained:ids.length,trainIds:ids});return;
 }
 if(mode==='validate'||mode==='test'){
  const split=mode==='validate'?'validation':'test',model=TECH_METHODS.includes(method)?emptyModel():frozen(),firms=selected(split),rows=[];
  const annual='annual-'+mode+'-'+method+'-'+scenario.id+'-'+shard+'.jsonl';clean(annual);
  for(let r=0;r<(mode==='validate'?1:repeats);r++)for(const c of firms){const z=evaluate(c,method,model,{...opts,split,seed:seed+(mode==='validate'?0:305+r*7919)});rows.push(z.row);append(annual,z.annual);announce(rows.length,firms.length*(mode==='validate'?1:repeats));}
  write(mode+'-'+method+'-'+scenario.id+'-'+shard+'.json',{config,method,scenario:scenario.id,shard,rows});await finalizeShard(annual,split,rows.length);return;
 }
 if(mode==='freeze'){
  const parts=collect(list(input),'validate'),ranking=[];
  for(const m of METHODS){const rs=parts.filter(p=>p.method===m).flatMap(p=>{assertConfig(p.config);return p.rows;});verifyRows(rs,'validation',1);ranking.push({method:m,...summarize(rs)});}
  ranking.sort((a,b)=>b.gain-a.gain);write('selection.json',{config,champion:ranking[0].method,ranking,selection:'Validation only; frozen merged shard model'});console.log('CHAMPION '+ranking[0].method);return;
 }
 if(mode==='report'){
  const files=list(input),parts=collect(files,'test'),selection=load(get('selection','selection.json'));assertConfig(selection.config);
  const groups=new Map();for(const p of parts){assertConfig(p.config);const key=p.method+'|'+p.scenario;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(...p.rows);}
  const keys=[...methods.map(m=>m+'|reference'),...SCENARIOS.filter(s=>s.id!=='reference').map(s=>selection.champion+'|'+s.id)];
  if(groups.size!==keys.length||keys.some(k=>!groups.has(k)))throw Error('Scientific group mismatch: missing='+JSON.stringify(keys.filter(k=>!groups.has(k)))+' unexpected='+JSON.stringify([...groups.keys()].filter(k=>!keys.includes(k))));
  const conventional=new Map(groups.get('conventional|reference').map(r=>[r.company+'|'+r.seed,r]));
  const results=[];
  for(const [key,rows] of groups){verifyRows(rows,'test',repeats);const s={key,...summarize(rows)};
   if(key.endsWith('|reference')){const paired=rows.map(r=>{const b=conventional.get(r.company+'|'+r.seed);if(!b)throw Error('Missing pair');return {...r,delta:r.npv-b.npv,gain:100*(r.npv-b.npv)/Math.max(1,r.potentialRevenue),baseNpv:b.npv,baseIri:b.iri,baseService:b.service,baseLabor:b.labor};});s.vsConventional=summarize(paired);}
   results.push(s);
  }
  const expected=METHODS.length*n*.8+keys.length*n*.2*repeats;
  const manifests=collect(files,'annual-manifest'),required=new Set(),annualSeen=new Set();
  for(const m of METHODS)for(const split of ['train','validation'])for(const c of cohort(n,seed,split))required.add([split,m,'reference',c.id,seed].join('|'));
  for(const [group,rows] of groups)for(const row of rows)required.add(['test',row.method,row.scenario,row.company,row.seed].join('|'));
  let years=0;
  for(const m of manifests){assertConfig(m.config);if(m.records!==m.keys.length||m.years!==m.records*Math.ceil(days/365))throw Error('Bad annual manifest '+m.artifact);
   for(const k of m.keys){if(!required.has(k)||annualSeen.has(k))throw Error('Unexpected annual '+k);annualSeen.add(k);}years+=m.years;}
  if(annualSeen.size!==expected||annualSeen.size!==required.size)throw Error('Incomplete annual coverage');
  const coverage={records:annualSeen.size,years,partitions:manifests.length};
  const run=get('source-run',process.env.GITHUB_RUN_ID||null);if(run!==null&&!/^\d+$/.test(String(run)))throw Error('Invalid source run ID');
  write('full-annual-manifest.json',{config,coverage,run,partitions:manifests.map(({keys,config,...p})=>p)});
  const fullDir=get('full-input','');
  if(fullDir){const z=await streamAnnual(list(fullDir).filter(f=>f.endsWith('.jsonl.gz')),expected);if(z.records!==coverage.records||z.years!==coverage.years)throw Error('Combined coverage mismatch');}
  fs.writeFileSync(path.join(out,'FULL-REPORT.md'),'# Complete annual report\n\n'+coverage.records+' executed episodes; '+coverage.years+' exact year rows. '+coverage.partitions+' compressed partitions.\n\n'+(fullDir?'Consolidated CSV/JSONL included.':'All annual records are distributed across the listed artifacts to avoid runner disk exhaustion. Download partitions by name from this run; they include CSV.gz and JSONL.gz and checksums are in the manifest.')+'\n\n'+(run?'GitHub Actions: https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/'+run+'\n':'')+'\nTo download: gh run download '+(run||'RUN_ID')+' --repo magalarza726-del/EMPRESA-VIRTUAL --pattern "v32-full-*" --dir annual-parts\n');
  const summary={config,champion:selection.champion,validation:selection.ranking,results,coverage,holdoutEvaluations:parts.reduce((s,p)=>s+p.rows.length,0),limitations:'Synthetic/semisynthetic; score is discounted difference/potential sales, not ROI. Independent training shard aggregation; cluster bootstrap by company; no field validation.'};
  write('summary.json',summary);fs.writeFileSync(path.join(out,'summary.csv'),['group,companies,evaluations,gain,ciLow,ciHigh,delta,winRate,iriDelta,serviceDelta,labor,baseLabor,auditHours,pickHours,vsConventional',...results.map(r=>[r.key,r.companies,r.evaluations,r.gain,...r.ci95,r.delta,r.winRate,r.iriDelta,r.serviceDelta,r.meanLabor,r.baseLabor,r.meanAuditHours,r.meanPickHours,r.vsConventional?.gain??''].map(csv).join(','))].join('\n'));
  const fmt=x=>Number.isFinite(x)?x.toFixed(4):'—';
  const md=['# EMPRESA-VIRTUAL V3.2','', 'Champion (validation only): '+selection.champion,'','Actual episodes: '+coverage.records+'; annual records: '+coverage.years+'; holdout evaluations: '+summary.holdoutEvaluations,'',
   '| Group | Firms | Evaluations | Normalized gain % | 95% CI | Mean USD delta | IRI delta | Labor USD | Win rate |','|---|---:|---:|---:|---|---:|---:|---:|---:|',
   ...[...results].sort((a,b)=>b.gain-a.gain).map(r=>'| '+r.key.replace('|',' / ')+' | '+r.companies+' | '+r.evaluations+' | '+fmt(r.gain)+' | '+r.ci95.map(fmt).join(' – ')+' | '+fmt(r.delta)+' | '+fmt(r.iriDelta)+' | '+fmt(r.meanLabor)+' | '+fmt(100*r.winRate)+'% |'),
   '', 'See summary.csv and summary.json for SKU groups, technology counts, labor and paired conventional comparisons. See full-annual-manifest.json and FULL-REPORT.md for every annual record.','',summary.limitations];
  fs.writeFileSync(path.join(out,'SUMMARY.md'),md.join('\n')+'\n');console.log('FINAL '+JSON.stringify({coverage,champion:summary.champion,holdout:summary.holdoutEvaluations}));return;
 }
 throw Error('Unknown mode');
}
await main();

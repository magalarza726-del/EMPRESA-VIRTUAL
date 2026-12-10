import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createGzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {VERSION,SPLITS,MODES,WORKFORCES,makeCase,derive} from '../src/v35/design.js';
import {candidatePlans,compactPlans} from '../src/v35/plans.js';
import {evaluateCase,sensitivity} from '../src/v35/evaluate.js';
import {physicsKey,referenceEquipment} from '../src/v33/catalogue.js';
import {runEpisode} from '../src/v35/enterprise.js';
import {deployment} from '../src/v33/profile.js';
const args=new Map(),allowed=new Set(['out','seed','companies-per-split','days','repeats','modes','workforces','splits','pair-mode','strategy-mode','max-pairs','start-index','calibration','diagnostics','profile']);
for(let i=2;i<process.argv.length;i+=2){const k=process.argv[i].replace(/^--/,'');if(!allowed.has(k)||args.has(k)||!process.argv[i+1]||process.argv[i+1].startsWith('--'))throw Error('Invalid or duplicate argument '+k);args.set(k,process.argv[i+1]);}
const get=(k,d)=>args.get(k)??d;
const int=(k,d,min,max)=>{const v=Number(get(k,d));if(!Number.isInteger(v)||v<min||v>max)throw Error('Invalid '+k);return v;};
const list=(k,d,valid)=>{const a=String(get(k,d.join(','))).split(',');if(!a.length||new Set(a).size!==a.length||a.some(x=>!valid.includes(x)))throw Error('Invalid '+k);return a;};
const config={version:VERSION,seed:int('seed',35026,1,2147483647),companiesPerSplit:int('companies-per-split',7,1,10000),startIndex:int('start-index',0,0,100000),days:int('days',3650,1,3650),repeats:int('repeats',2,1,10),modes:list('modes',MODES,MODES),workforces:list('workforces',['fixed'],WORKFORCES),splits:list('splits',SPLITS,SPLITS),pairMode:get('pair-mode','selected'),strategyMode:get('strategy-mode','audit'),maxPairs:int('max-pairs',8,0,231),diagnostics:get('diagnostics','no'),profile:get('profile','compact')};
if(!['compact','full'].includes(config.profile))throw Error('Invalid profile');
if(!['yes','no'].includes(config.diagnostics))throw Error('Invalid diagnostics');
const root=path.resolve(get('out','v34-output'));if(fs.existsSync(root)&&fs.readdirSync(root).length)throw Error('Output directory must be empty');fs.mkdirSync(root,{recursive:true});
const hash=x=>createHash('sha256').update(x).digest('hex');
const calibration=args.has('calibration')?JSON.parse(fs.readFileSync(args.get('calibration'),'utf8')):null;
if(calibration&&SPLITS.some(x=>!calibration.splits?.[x]))throw Error('Missing calibration split');
config.calibrationDigest=calibration?hash(JSON.stringify(calibration)):null;
config.calibrationSource=calibration?.source??'synthetic';
const summary={config,scope:'exploratory; not field-calibrated or a trained selector',groups:0,companies:0,candidates:0,attempts:0,feasible:0,infeasible:0,annualRows:0,annualRecords:0,bySplit:{},byReference:{},byState:{},byStratum:{},byMode:{},byKind:{},byReason:{},byPair:{},winners:{},diagnostics:[],files:[]};
const firms=new Map(),equipment=new Map(),marketIds=new Set();
function bucket(o,k){return o[k]??=( {attempts:0,feasible:0,infeasible:0,groups:0} );}
function inc(o,k,x){const b=bucket(o,k);b.attempts+=x.attempted;b.feasible+=x.feasible;b.infeasible+=x.attempted-x.feasible;b.groups++;}
function writeLine(fd,o){fs.writeSync(fd,JSON.stringify(o)+'\n');}
for(const split of config.splits){
 const dir=path.join(root,split);fs.mkdirSync(dir);
 const names=['cases','candidates','outcomes','annual','groups','equipment-index'];
 const fds=Object.fromEntries(names.map(n=>[n,fs.openSync(path.join(dir,n+'.jsonl'),'wx')]));
 try{
 for(let i=config.startIndex;i<config.startIndex+config.companiesPerSplit;i++){
  for(const mode of config.modes){
   const c=makeCase({seed:config.seed,split,index:i,mode,calibration});
   if(firms.has(c.companyId)&&firms.get(c.companyId)!==split)throw Error('Firm split leakage');firms.set(c.companyId,split);
   if(marketIds.has(c.marketId))throw Error('Repeated market');marketIds.add(c.marketId);
   for(const e of c.catalogue){
    const digest=hash(physicsKey(e)),shared=mode==='fixed'&&!e.id.startsWith('installed-');
    if(!shared){if(equipment.has(digest)&&equipment.get(digest)!==split)throw Error('Equipment feature leakage');equipment.set(digest,split);}
    writeLine(fds['equipment-index'],{split,marketId:c.marketId,reference:e.referenceId,digest,sharedReference:shared});
   }
   let candidates=candidatePlans(c,{pairMode:config.pairMode,strategyMode:config.strategyMode,maxPairs:config.maxPairs});
   if(config.profile==='compact')candidates=compactPlans(candidates,c.index);
   for(const workforce of config.workforces){
    const g=evaluateCase(c,candidates,{days:config.days,repeats:config.repeats,workforce,writeCase:x=>writeLine(fds.cases,x),writeCandidate:x=>writeLine(fds.candidates,x),writeOutcome:x=>writeLine(fds.outcomes,x),writeAnnual:x=>{writeLine(fds.annual,x);summary.annualRows++;summary.annualRecords+=x.years.length;}});
    writeLine(fds.groups,g);summary.groups++;summary.candidates+=g.ranked.length;
    for(const x of g.ranked){
     summary.attempts+=x.attempted;summary.feasible+=x.feasible;summary.infeasible+=x.attempted-x.feasible;
     inc(summary.bySplit,split,x);inc(summary.byState,g.state,x);inc(summary.byStratum,g.stratum,x);inc(summary.byMode,mode,x);inc(summary.byKind,x.kind,x);
     for(const ref of x.references){inc(summary.byReference,split+'|'+ref,x);}
     if(x.kind==='pair')inc(summary.byPair,split+'|'+x.references.join('+'),x);
     for(const r of x.reasonCodes)summary.byReason[r]=(summary.byReason[r]??0)+1;
    }
    const winner=g.ranked.find(x=>x.candidate===g.best.candidate),k=split+'|'+g.stratum+'|'+mode+'|'+winner.kind+'|'+(winner.references.join('+')||'keep');
    summary.winners[k]=(summary.winners[k]??0)+1;
    console.log('GROUP',JSON.stringify({group:g.group,state:g.state,stratum:g.stratum,candidates:g.ranked.length,feasible:g.ranked.filter(x=>x.feasible===config.repeats).length,best:g.best.labels[0],delta:g.best.delta}));
   }
  }
 }
 }finally{for(const fd of Object.values(fds))fs.closeSync(fd);}
 for(const name of names){const src=path.join(dir,name+'.jsonl'),dst=src+'.gz';await pipeline(fs.createReadStream(src),createGzip({level:6}),fs.createWriteStream(dst,{flags:'wx'}));fs.unlinkSync(src);const sha=createHash('sha256');for await(const chunk of fs.createReadStream(dst))sha.update(chunk);summary.files.push({path:path.relative(root,dst),sha256:sha.digest('hex'),bytes:fs.statSync(dst).size});}
}
summary.companies=firms.size;summary.markets=marketIds.size;summary.distinctVariableEquipment=equipment.size;
summary.coverage=Object.fromEntries(config.splits.map(split=>[split,referenceEquipment().map(e=>({reference:e.id,feasible:summary.byReference[split+'|'+e.id]?.feasible??0,attempted:summary.byReference[split+'|'+e.id]?.attempts??0}))]));
summary.missingCoverage=Object.entries(summary.coverage).flatMap(([split,rows])=>rows.filter(x=>!x.feasible).map(x=>split+'|'+x.reference));
// Diagnostic anchors: explicit 10-year same workload, same site, separate price/label/speed sensitivity.
// Not added to training tables, even if test split is used; these are engineering checks.
if(config.diagnostics==='yes'){
 for(const split of config.splits){
  const c=makeCase({seed:config.seed,split,index:5,mode:'random',anchor:true,calibration});
  const anchor=c.profile.warehouses.find(w=>w.products.some(p=>!p.bulk));
  const refs=['manual','barcode','rfid_hand','drone_rfid','robot_rfid','robot_vision'];
  const cat=c.catalogue.filter(e=>e.available&&refs.includes(e.referenceId)),ids=new Set(),plans=[];
  for(const e of cat){if(ids.has(e.referenceId))continue;ids.add(e.referenceId);const plan=c.profile.warehouses.map(w=>w.id===anchor.id?[deployment(e.id,'cycle',{interval:7,fraction:.28})]:[]);plans.push({id:e.referenceId,labels:[e.referenceId],plan,kind:'equal-work',references:[e.referenceId]});}
  const keep={id:'keep',labels:['keep'],kind:'keep',plan:c.profile.warehouses.map(w=>w.installed.map(d=>({equipmentId:d.equipmentId,strategy:d.strategy})))};
  const result=evaluateCase(c,[keep,...plans],{days:3650,repeats:1,workforce:'adaptive-common'});
  const rf=plans.find(p=>p.id==='rfid_hand');
  const stress=rf?sensitivity(c,rf,{days:365,workforce:'adaptive-common'}):[];
  summary.diagnostics.push({split,case:c.companyId,comparison:result.ranked,sensitivityDays:365,sensitivity:stress});
  console.log('DIAGNOSTIC',JSON.stringify({split,valid:result.ranked.filter(x=>x.feasible).length,rfidSensitivity:stress}));
 }
}
if(summary.attempts!==summary.feasible+summary.infeasible||summary.annualRows!==summary.feasible||summary.annualRecords!==summary.feasible*Math.ceil(config.days/365)||summary.companies!==config.companiesPerSplit*config.splits.length)throw Error('Dataset coverage reconciliation failed');
summary.readiness={horizonComplete:config.days===3650,repeatedSeeds:config.repeats>=2,softwareCoverage:summary.missingCoverage.length===0,scientificMassTraining:false,reason:'Synthetic/evidence-informed priors require family-specific calibration, robust uncertainty and external validation. Pilot does not certify selector performance.'};
fs.writeFileSync(path.join(root,'summary.json'),JSON.stringify(summary,null,2)+'\n');
const md=['# V3.5 — generación experimental de conocimiento','', 'No es un modelo entrenado ni validación industrial.','', '| Indicador | Valor |','|---|---:|', ...['companies','markets','groups','candidates','attempts','feasible','infeasible','annualRecords','distinctVariableEquipment'].map(k=>'| '+k+' | '+summary[k]+' |'),'','Cobertura sin casos factibles: '+(summary.missingCoverage.join(', ')||'ninguna dentro del piloto'),'','Las muestras de cobertura no representan frecuencias de mercado. Los datos de prueba no deben utilizarse para entrenar.','La métrica de decisión compara flujos descontados más valor terminal frente a conservar; no equivale a ROI.'];
fs.writeFileSync(path.join(root,'REPORT.md'),md.join('\n')+'\n');
console.log('V35_DATASET_OK '+JSON.stringify({companies:summary.companies,markets:summary.markets,groups:summary.groups,candidates:summary.candidates,attempts:summary.attempts,feasible:summary.feasible,infeasible:summary.infeasible,annualRecords:summary.annualRecords,distinctVariableEquipment:summary.distinctVariableEquipment,missingCoverage:summary.missingCoverage,byState:summary.byState,byKind:summary.byKind,byReason:summary.byReason}));

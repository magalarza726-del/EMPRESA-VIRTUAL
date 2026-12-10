import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createGunzip} from 'node:zlib';
import readline from 'node:readline';
const [root='shards',out='v35-release',perShardString='1']=process.argv.slice(2);
const perShard=Number(perShardString),splits=['train','validation','test'],modes=['fixed','random','evidence-informed'];
const check=(v,m)=>{if(!v)throw Error(m)};
check(Number.isInteger(perShard)&&perShard>=1,'Invalid shard size');
const dirs=fs.readdirSync(root).filter(n=>n.startsWith('v35-data-')).sort();
check(dirs.length===21,'Expected 21 shards, found '+dirs.length);
fs.mkdirSync(out,{recursive:true});
const totals={companies:0,groups:0,candidates:0,attempts:0,feasible:0,infeasible:0,annualRecords:0},firms=new Map(),markets=new Set(),equipment=new Map(),coverage=new Map(),bySplit={},manifests=[],groupIds=new Set(),pairCoverage=new Map();
async function* rows(file){const r=readline.createInterface({input:fs.createReadStream(file).pipe(createGunzip()),crlfDelay:Infinity});for await(const line of r)if(line.trim())yield JSON.parse(line);}
for(const split of splits)for(let slot=0;slot<7;slot++){
 const name='v35-data-'+split+'-'+slot,dir=path.join(root,name);
 const s=JSON.parse(fs.readFileSync(path.join(dir,'summary.json'),'utf8')),a=JSON.parse(fs.readFileSync(path.join(dir,'DATASET-AUDIT.json'),'utf8'));
 check(s.config.version==='3.5-ready'&&s.config.days===3650&&s.config.repeats>=2&&s.config.companiesPerSplit===perShard&&s.config.startIndex===slot*perShard&&s.config.splits.length===1&&s.config.splits[0]===split,'Shard configuration mismatch '+name);
 check(s.config.modes.length===3&&modes.every(m=>s.config.modes.includes(m)),'Missing experimental mode');
 check(a.splitIsolation&&a.featureLeakageCheck&&a.pairedSeeds&&a.pairedDemand&&a.completeAnnualHistories,'Failed shard audit '+name);
 const expectedWorkforce=['fixed','adaptive-common','contract-flex'][slot%3];check(s.config.workforces.length===1&&s.config.workforces[0]===expectedWorkforce,'Unexpected workforce arm');
 const map=new Map();
 for await(const c of rows(path.join(dir,split,'cases.jsonl.gz'))){
  check(!groupIds.has(c.group),'Duplicate group');groupIds.add(c.group);map.set(c.group,c);
  check(!firms.has(c.companyId)||firms.get(c.companyId)===name,'Repeated company across shards');firms.set(c.companyId,name);markets.add(c.marketId);
 }
 for await(const e of rows(path.join(dir,split,'equipment-index.jsonl.gz'))){
  if(e.sharedReference)continue;
  check(!equipment.has(e.digest)||equipment.get(e.digest)===split,'Cross-split equipment leak');equipment.set(e.digest,split);
 }
 for await(const g of rows(path.join(dir,split,'groups.jsonl.gz'))){
  const c=map.get(g.group);check(c,'Orphan group');
  for(const x of g.ranked){
   if(x.feasible!==g.repeats)continue;
   for(const ref of x.references){const k=split+'|'+g.mode+'|'+ref,companies=coverage.get(k)??new Set();companies.add(c.companyId);coverage.set(k,companies);}
   if(x.kind==='pair'){const k=split+'|'+x.references.slice().sort().join('+');pairCoverage.set(k,(pairCoverage.get(k)??0)+1);}
  }
 }
 for(const f of s.files){
  const target=path.resolve(dir,f.path);check(target.startsWith(path.resolve(dir)+path.sep),'Invalid manifest path');
  const h=createHash('sha256');for await(const chunk of fs.createReadStream(target))h.update(chunk);
  check(h.digest('hex')===f.sha256&&fs.statSync(target).size===f.bytes,'Hash mismatch '+name+'/'+f.path);
 }
 const sum=bySplit[split]??=Object.fromEntries(Object.keys(totals).map(k=>[k,0]));
 for(const k of Object.keys(totals)){totals[k]+=s[k];sum[k]+=s[k];}
 manifests.push({artifact:name,split,slot,sourceRun:process.env.GITHUB_RUN_ID??null,config:s.config,files:s.files});
}
const refs=['manual','barcode','barcode_gate','rfid_hand','rfid_gate','rfid_shelf','qr_mobile','cam_fixed','cam_depth','drone_cam','drone_rfid','robot_rfid','robot_vision','lidar','scale_bins','scale_pallet','ultrasonic','radar','ble','uwb','forklift','picklight'];
const detail=splits.flatMap(split=>modes.flatMap(mode=>refs.map(reference=>({split,mode,reference,independentCompanies:coverage.get(split+'|'+mode+'|'+reference)?.size??0}))));
const missing=detail.filter(x=>x.independentCompanies===0);
check(totals.companies===21*perShard&&firms.size===totals.companies,'Company count mismatch');
check(totals.attempts===totals.feasible+totals.infeasible&&totals.annualRecords===totals.feasible*10,'Episode/year totals mismatch');
const status={technicalDatasetReady:missing.length===0,trainingPrototypeReady:missing.length===0,confirmatoryTrainingReady:false,reason:'Finite synthetic pilot. Industrial calibration and independently reserved confirmation data remain necessary. No minimum sample size for robust models established.'};
const report={version:'3.5-ready',scope:'ten-year exploratory data, not industrial validation',totals,bySplit,markets:markets.size,distinctVariableEquipment:equipment.size,coverage:detail,missingCoverage:missing,pairCoverage:Object.fromEntries(pairCoverage),status,sourceRun:process.env.GITHUB_RUN_ID??null,manifests};
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(report,null,2)+'\n');
fs.writeFileSync(path.join(out,'REPORT.md'),['# V3.5: dataset de diez años','',...Object.entries(totals).map(([k,v])=>'- '+k+': '+v),'','Cobertura faltante: '+JSON.stringify(missing),'','Apto para prototipo V4: '+status.trainingPrototypeReady,'No apto para inferencia industrial confirmatoria. Los shards originales contienen historias anuales y datos separados.'].join('\n')+'\n');
console.log('V35_RELEASE_AUDIT',JSON.stringify({totals,bySplit,markets:markets.size,distinctVariableEquipment:equipment.size,missingCoverage:missing,status}));
check(status.technicalDatasetReady,'Coverage gate failed: '+JSON.stringify(missing));

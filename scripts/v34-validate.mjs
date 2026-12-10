import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createGunzip} from 'node:zlib';
import readline from 'node:readline';
const root=path.resolve(process.argv[2]||'v34-output'),s=JSON.parse(fs.readFileSync(path.join(root,'summary.json'),'utf8'));
function check(v,m){if(!v)throw Error(m);}
const firms=new Map(),eq=new Map(),groups=new Set(),totals={groups:0,candidates:0,attempts:0,feasible:0,infeasible:0,annualRows:0,annualRecords:0};
async function* lines(f){const r=readline.createInterface({input:fs.createReadStream(path.join(root,f)).pipe(createGunzip()),crlfDelay:Infinity});for await(const l of r)if(l.trim())yield JSON.parse(l);}
function noLeak(o){if(Array.isArray(o)){o.forEach(noLeak);return;}if(!o||typeof o!=='object')return;for(const [k,v] of Object.entries(o)){check(!['stock','physical','trueStock','futureDemand','decisionNpv','delta','seed','outcome','annual','serviceActual','name','id','companyId','marketId','referenceId'].includes(k)||k==='id'&&['none','cycle','abc','periodic','continuous','adaptive'].includes(v),'Prohibited predictive feature '+k);noLeak(v);}}
for(const f of s.files){const p=path.resolve(root,f.path);check(p.startsWith(root+path.sep),'Manifest path escape');const h=createHash('sha256');for await(const chunk of fs.createReadStream(p))h.update(chunk);check(h.digest('hex')===f.sha256&&fs.statSync(p).size===f.bytes,'Checksum mismatch '+f.path);}
for(const split of s.config.splits){
 const cases=new Map(),candidates=new Map(),outcomes=new Map(),annual=new Set(),seenGroups=new Set();
 for await(const c of lines(split+'/cases.jsonl.gz')){
  check(c.split===split&&!groups.has(c.group),'Duplicate or foreign group');groups.add(c.group);totals.groups++;
  check(!firms.has(c.companyId)||firms.get(c.companyId)===split,'Company leakage');firms.set(c.companyId,split);noLeak(c.features);
  cases.set(c.group,c);candidates.set(c.group,new Map());
 }
 for await(const e of lines(split+'/equipment-index.jsonl.gz')){check(e.split===split,'Equipment index split mismatch');if(!e.sharedReference){check(!eq.has(e.digest)||eq.get(e.digest)===split,'Variable equipment leakage');eq.set(e.digest,split);}}
 for await(const c of lines(split+'/candidates.jsonl.gz')){
  check(cases.has(c.group),'Orphan candidate');const m=candidates.get(c.group);check(!m.has(c.candidate),'Duplicate candidate');noLeak(c.features);m.set(c.candidate,c);totals.candidates++;
 }
 const base=new Map(),seedByReplicate=new Map(),demandByReplicate=new Map();
 for await(const o of lines(split+'/outcomes.jsonl.gz')){
  check(o.split===split&&candidates.get(o.group)?.has(o.candidate),'Orphan/foreign outcome');
  const c=cases.get(o.group),k=o.group+'|'+o.candidate+'|'+o.replicate,r=o.group+'|'+o.replicate;
  check(Number.isInteger(o.replicate)&&o.replicate>=0&&o.replicate<c.repeats&&!outcomes.has(k),'Duplicate or unexpected replicate');
  if(seedByReplicate.has(r))check(seedByReplicate.get(r)===o.seed,'Nonpaired seed');seedByReplicate.set(r,o.seed);outcomes.set(k,o.status);totals.attempts++;
  if(o.status==='ok'){
   totals.feasible++;check([o.delta,o.value,o.service,o.iri,o.gain,o.potentialRevenue].every(Number.isFinite),'Nonfinite outcome');
   if(demandByReplicate.has(r))check(Math.abs(demandByReplicate.get(r)-o.potentialRevenue)<=Math.max(.001,o.potentialRevenue*1e-9),'Nonpaired demand');demandByReplicate.set(r,o.potentialRevenue);
   check(Math.abs(o.delta-(o.value-o.baselineValue))<.001,'Wrong delta');
   if(candidates.get(o.group).get(o.candidate).kind==='keep'){check(Math.abs(o.delta)<.001,'Nonzero keep baseline');base.set(r,o.value);}
  }else{totals.infeasible++;check(o.status==='infeasible'&&!('delta' in o)&&!!o.reasonCode,'Invalid infeasibility label');}
 }
 for await(const a of lines(split+'/annual.jsonl.gz')){
  const k=a.group+'|'+a.candidate+'|'+a.replicate,c=cases.get(a.group);
  check(outcomes.get(k)==='ok'&&!annual.has(k)&&a.years.length===Math.ceil(c.days/365),'Annual orphan/duplicate/missing year');annual.add(k);totals.annualRows++;totals.annualRecords+=a.years.length;
  for(const [i,y] of a.years.entries())check(y.year===i+1&&Number.isFinite(y.npv)&&Number.isFinite(y.cashFlowNpv),'Invalid annual record');
 }
 for await(const g of lines(split+'/groups.jsonl.gz')){
  check(cases.has(g.group)&&g.split===split&&!seenGroups.has(g.group),'Invalid group summary');seenGroups.add(g.group);
  check(g.ranked.length===candidates.get(g.group).size&&g.best.delta>=-.001,'Invalid candidate ranking');
 }
 check(seenGroups.size===cases.size,'Missing group summary');
 for(const [g,c] of cases)for(let r=0;r<c.repeats;r++){
  check(base.has(g+'|'+r),'Missing baseline');
  for(const id of candidates.get(g).keys()){const k=g+'|'+id+'|'+r;check(outcomes.has(k),'Missing replicate');if(outcomes.get(k)==='ok')check(annual.has(k),'Missing annual history');}
 }
}
for(const [k,v] of Object.entries(totals))check(v===s[k],'Summary count mismatch '+k);
check(firms.size===s.companies&&eq.size===s.distinctVariableEquipment,'Identity totals mismatch');
const audit={version:s.config.version,checksums:s.files.length,splitIsolation:true,featureLeakageCheck:true,pairedSeeds:true,pairedDemand:true,completeAnnualHistories:true,totals,companies:firms.size,variableEquipment: eq.size,missingCoverage:s.missingCoverage,disclaimer:'Structural checks on generated artifacts, not empirical validity.'};
fs.writeFileSync(path.join(root,'DATASET-AUDIT.json'),JSON.stringify(audit,null,2)+'\n');
console.log('V34_DATASET_AUDIT_OK '+JSON.stringify(audit));

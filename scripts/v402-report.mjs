import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {createGunzip} from 'node:zlib';
import {createHash} from 'node:crypto';
import {POLICIES} from '../src/v402/read-model.js';
const root=process.argv[2]??'shards',out=process.argv[3]??'v402-report';
const assert=(v,m)=>{if(!v)throw Error(m)},near=(a,b)=>Math.abs(a-b)<=Math.max(.001,Math.abs(b)*1e-9);
const arms=Object.keys(POLICIES),groups=new Map(),companies=new Map(),demands=new Map(),seen=new Set(),totals={attempted:0,ok:0,infeasible:0,annualRecords:0},manifests=[];
for(let slot=0;slot<21;slot++){
 const dir=path.join(root,'v402-data-'+slot),m=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')),file=path.join(dir,'rows.jsonl.gz'),cohort=slot<14?'replay':'fresh',start=(slot<14?slot:slot-14)*2;
 assert(m.version==='4.0.2'&&m.slot===slot&&m.cohort===cohort&&m.days===3650&&m.repeats===2&&m.seed===(cohort==='replay'?401026:402026)&&m.arms.join()===arms.join()&&m.companies.map(x=>x.index).join()===[start,start+1].join(),'Invalid manifest');
 const h=createHash('sha256');for await(const x of fs.createReadStream(file))h.update(x);
 assert(h.digest('hex')===m.sha256&&fs.statSync(file).size===m.bytes,'Bad digest');
 const local={attempted:0,ok:0,infeasible:0};
 for await(const l of readline.createInterface({input:fs.createReadStream(file).pipe(createGunzip()),crlfDelay:Infinity})){
  if(!l.trim())continue;
  const r=JSON.parse(l),key=r.company+'|'+r.arm+'|'+r.plan,unique=key+'|'+r.replicate;
  assert(r.cohort===cohort&&r.company==='V34-'+m.seed+'-train-'+r.index&&[start,start+1].includes(r.index)&&arms.includes(r.arm)&&[0,1].includes(r.replicate)&&r.days===3650&&!seen.has(unique),'Unexpected outcome');seen.add(unique);companies.set(r.company,cohort);local.attempted++;
  const g=groups.get(key)??[];groups.set(key,g);
  if(r.status==='ok'){
   local.ok++;totals.annualRecords+=r.annual.length;
   assert(r.annual.length===10&&r.conservation===0&&Number.isFinite(r.value)&&near(r.delta,r.value-r.baseline),'Invalid annual outcome');
   if(r.plan==='keep')assert(near(r.delta,0),'Invalid keep');
   const dk=r.company+'|'+r.replicate;assert(!demands.has(dk)||near(demands.get(dk),r.potentialRevenue),'Demand changed');demands.set(dk,r.potentialRevenue);
   if(r.arm!=='R0')assert(r.metrics.rfidPasses>=r.metrics.rfidSessions&&r.metrics.rfidPasses<=3*r.metrics.rfidSessions,'Invalid pass counts');
   g.push({...r,annual:undefined});
  }else{assert(r.status==='infeasible'&&!('delta'in r),'Bad infeasibility label');local.infeasible++;g.push(r);}
 }
 for(const k of Object.keys(local)){assert(local[k]===m.totals[k],'Count mismatch');totals[k]+=local[k];}manifests.push(m);
}
assert(companies.size===42&&totals.attempted===totals.ok+totals.infeasible&&totals.annualRecords===10*totals.ok,'Global coverage failed');
const mean=(a,f)=>a.length?a.reduce((s,x)=>s+f(x),0)/a.length:null,median=a=>{if(!a.length)return null;const x=[...a].sort((a,b)=>a-b);return (x[Math.floor((x.length-1)/2)]+x[Math.ceil((x.length-1)/2)])/2};
const plans=new Map();
for(const [k,rr] of groups){
 assert(rr.length===2&&new Set(rr.map(r=>r.replicate)).size===2,'Missing repeated seed');
 if(rr.some(r=>r.status!=='ok'))continue;const r=rr[0];
 const v={company:r.company,cohort:r.cohort,arm:r.arm,plan:r.plan,sector:r.sector,stratum:r.stratum,workforce:r.workforce,value:mean(rr,r=>r.value),delta:mean(rr,r=>r.delta),service:mean(rr,r=>r.service),iri:mean(rr,r=>r.iri),potentialRevenue:mean(rr,r=>r.potentialRevenue),auditHours:mean(rr,r=>r.metrics.auditMinutes/60),verificationHours:mean(rr,r=>r.metrics.verificationMinutes/60),recounts:mean(rr,r=>r.metrics.fullRecounts??0),targetedChecks:mean(rr,r=>r.metrics.targetedChecks??0),deferrals:mean(rr,r=>r.metrics.deferredDiscrepancies??0),rfidSessions:mean(rr,r=>r.metrics.rfidSessions??0),rfidPasses:mean(rr,r=>r.metrics.rfidPasses??0),extraHours:mean(rr,r=>(r.metrics.rfidExtraMinutes??0)/60),monitoring:mean(rr,r=>r.ledger.monitoring),tags:mean(rr,r=>r.metrics.tagCost),labor:mean(rr,r=>r.ledger.payroll+r.ledger.overtimeCost+r.ledger.externalCost+r.ledger.hrCost+r.ledger.trainingCost)};
 plans.set(k,v);
}
const pairs=[],changes=[],winners=[];
for(const [company,cohort] of companies)for(const arm of arms){
 const rs=[...plans.values()].filter(x=>x.company===company&&x.arm===arm).sort((a,b)=>b.delta-a.delta||a.plan.localeCompare(b.plan));assert(rs.some(x=>x.plan==='keep'),'Missing keep');
 winners.push(rs[0]);const m=plans.get(company+'|'+arm+'|manual'),r=plans.get(company+'|'+arm+'|rfid_hand');
 if(m&&r)pairs.push({company,cohort,arm,manual:m,rfid:r,difference:r.value-m.value,normalizedDifference:(r.value-m.value)/Math.max(1,r.potentialRevenue)});
 for(const x of rs){const b=plans.get(company+'|R0|'+x.plan);if(b&&arm!=='R0')changes.push({company,cohort,arm,plan:x.plan,valueChange:x.value-b.value,deltaChange:x.delta-b.delta,iriChange:x.iri-b.iri,serviceChange:x.service-b.service});}
}
// Strict replay against the previous published T5 comparison (same 25 companies).
const replay=pairs.filter(x=>x.cohort==='replay'&&x.arm==='R0');assert(replay.length===25&&near(mean(replay,x=>x.difference),-2509.2175435904414),'Original T5 replay did not reproduce');
const summary={};
for(const cohort of ['replay','fresh'])for(const arm of arms){
 const rs=pairs.filter(x=>x.cohort===cohort&&x.arm===arm),matched=rs.filter(x=>pairs.some(y=>y.company===x.company&&y.arm==='R0'));
 const win=winners.filter(x=>x.cohort===cohort&&x.arm===arm),outcomes={};for(const x of win)outcomes[x.plan]=(outcomes[x.plan]??0)+1;
 summary[cohort+'|'+arm]={companies:rs.length,rfidWins:rs.filter(x=>x.difference>0).length,meanDifference:mean(rs,x=>x.difference),medianDifference:median(rs.map(x=>x.difference)),normalizedDifference:mean(rs,x=>x.normalizedDifference),matchedR0:matched.length,meanChangeVsR0:mean(matched,x=>x.difference-pairs.find(y=>y.company===x.company&&y.arm==='R0').difference),manualAuditHours:mean(rs,x=>x.manual.auditHours),rfidAuditHours:mean(rs,x=>x.rfid.auditHours),manualVerificationHours:mean(rs,x=>x.manual.verificationHours),rfidVerificationHours:mean(rs,x=>x.rfid.verificationHours),rfidRecounts:mean(rs,x=>x.rfid.recounts),rfidDeferrals:mean(rs,x=>x.rfid.deferrals),rfidPassesPerSession:arm==='R0'?null:mean(rs.filter(x=>x.rfid.rfidSessions>0),x=>x.rfid.rfidPasses/x.rfid.rfidSessions),rfidExtraHours:mean(rs,x=>x.rfid.extraHours),rfidService:mean(rs,x=>x.rfid.service),manualService:mean(rs,x=>x.manual.service),rfidIri:mean(rs,x=>x.rfid.iri),manualIri:mean(rs,x=>x.manual.iri),winners:outcomes};
}
const report={version:'4.0.2',companies:companies.size,totals,originalReplayVerified:true,summary,scope:'synthetic paired reading-policy experiment; fresh cohort separate; no industrial validation or selector retraining; approximate screening, not statistical guarantee',manifests};
fs.mkdirSync(out,{recursive:true});for(const [name,data] of Object.entries({summary:report,pairs,changes,winners}))fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(data,null,2)+'\n');
console.log('V402_REPORT_OK',JSON.stringify({companies:report.companies,totals,originalReplayVerified:true,summary}));

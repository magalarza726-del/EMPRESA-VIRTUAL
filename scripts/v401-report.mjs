import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {createGunzip} from 'node:zlib';
import {createHash} from 'node:crypto';
import {referenceEquipment} from '../src/v33/catalogue.js';
const root=process.argv[2]??'shards',out=process.argv[3]??'v401-report',slots=Number(process.argv[4]??14),n=Number(process.argv[5]??2);
const assert=(x,m)=>{if(!x)throw Error(m)},near=(a,b)=>Math.abs(a-b)<=Math.max(.001,Math.abs(b)*1e-9);
const arms=['T0','T1','T2','T3','T4','T5','T6'],groups=new Map(),companies=new Set(),seen=new Set(),demands=new Map(),manifest=[],totals={attempted:0,ok:0,infeasible:0,annualRecords:0};
for(let slot=0;slot<slots;slot++){
 const dir=path.join(root,'v401-data-'+slot),m=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')),file=path.join(dir,'rows.jsonl.gz');
 assert(m.slot===slot&&m.n===n&&m.seed===401026&&m.days===3650&&m.repeats===2&&m.arms.join()===arms.join(),'Bad shard configuration');
 const h=createHash('sha256');for await(const x of fs.createReadStream(file))h.update(x);
 assert(h.digest('hex')===m.sha256&&fs.statSync(file).size===m.bytes,'Bad digest');
 for(const c of m.companies){assert(!companies.has(c.id),'Duplicate company');companies.add(c.id);}
 const local={attempted:0,ok:0,infeasible:0};
 const lines=readline.createInterface({input:fs.createReadStream(file).pipe(createGunzip()),crlfDelay:Infinity});
 for await(const l of lines){
  if(!l.trim())continue;const r=JSON.parse(l),key=r.company+'|'+r.arm+'|'+r.plan,unique=key+'|'+r.replicate;
  assert(m.companies.some(c=>c.id===r.company&&c.index===r.index)&&arms.includes(r.arm)&&!seen.has(unique)&&[0,1].includes(r.replicate)&&r.days===3650,'Unexpected row');seen.add(unique);local.attempted++;
  const g=groups.get(key)??[];g.push(r);groups.set(key,g);
  if(r.status==='ok'){
   local.ok++;totals.annualRecords+=r.annual.length;
   assert(r.annual.length===10&&r.conservation===0&&Number.isFinite(r.value)&&near(r.delta,r.value-r.baseline),'Invalid outcome');
   if(r.plan==='keep')assert(near(r.delta,0),'Invalid keep');
   const k=r.company+'|'+r.replicate;assert(!demands.has(k)||near(demands.get(k),r.potentialRevenue),'Demand changed');demands.set(k,r.potentialRevenue);
  }else{assert(r.status==='infeasible'&&!('delta' in r),'Bad infeasible label');local.infeasible++;}
 }
 for(const k of Object.keys(local)){assert(local[k]===m.totals[k],'Count mismatch');totals[k]+=local[k];}
 manifest.push(m);
}
assert(companies.size===slots*n&&totals.attempted===totals.ok+totals.infeasible&&totals.annualRecords===10*totals.ok,'Incomplete global coverage');
const mean=(a,f)=>a.length?a.reduce((s,x)=>s+f(x),0)/a.length:null;
const median=a=>{if(!a.length)return null;const x=a.slice().sort((a,b)=>a-b);return (x[Math.floor((x.length-1)/2)]+x[Math.ceil((x.length-1)/2)])/2;};
const plans=new Map(),byArm=Object.fromEntries(arms.map(a=>[a,{attemptedPlans:0,feasiblePlans:0,companies:0,winners:{},rfidWinners:0}]));
for(const [k,rr] of groups){
 assert(rr.length===2&&new Set(rr.map(r=>r.replicate)).size===2,'Missing matched repeat');
 const r=rr[0],b=byArm[r.arm];b.attemptedPlans++;
 if(rr.some(x=>x.status!=='ok'))continue;b.feasiblePlans++;
 const x={company:r.company,arm:r.arm,plan:r.plan,references:r.references,stratum:r.stratum,sector:r.sector,band:r.band,mode:r.mode,workforce:r.workforce,delta:mean(rr,r=>r.delta),value:mean(rr,r=>r.value),service:mean(rr,r=>r.service),iri:mean(rr,r=>r.iri),labor:mean(rr,r=>r.ledger.payroll+r.ledger.overtimeCost+r.ledger.externalCost+r.ledger.hrCost+r.ledger.trainingCost),monitoring:mean(rr,r=>r.ledger.monitoring),tags:mean(rr,r=>r.metrics.tagCost),auditHours:mean(rr,r=>r.metrics.auditMinutes/60),verificationHours:mean(rr,r=>r.metrics.verificationMinutes/60),idleHours:mean(rr,r=>r.metrics.paidIdleMinutes/60),recounts:mean(rr,r=>r.metrics.fullRecounts??0),targetedChecks:mean(rr,r=>r.metrics.targetedChecks??0)};
 plans.set(k,x);
}
const winners=[],pairs=[],changes=[];
for(const c of companies)for(const arm of arms){
 const rr=[...plans.values()].filter(x=>x.company===c&&x.arm===arm).sort((a,b)=>b.delta-a.delta||a.plan.localeCompare(b.plan));
 assert(rr.some(x=>x.plan==='keep'),'Missing keep '+c+' '+arm);
 const best=rr[0],b=byArm[arm];b.companies++;b.winners[best.plan]=(b.winners[best.plan]??0)+1;if(best.references.some(x=>x.includes('rfid')))b.rfidWinners++;winners.push(best);
 const m=plans.get(c+'|'+arm+'|manual'),r=plans.get(c+'|'+arm+'|rfid_hand');
 if(m&&r)pairs.push({company:c,arm,stratum:m.stratum,sector:m.sector,workforce:m.workforce,manual:m,rfid:r,rfidMinusManual:r.value-m.value});
 for(const x of rr){const base=plans.get(c+'|T0|'+x.plan);if(base&&arm!=='T0')changes.push({company:c,arm,plan:x.plan,deltaChange:x.delta-base.delta,serviceChange:x.service-base.service,iriChange:x.iri-base.iri});}
}
const refs=referenceEquipment().map(e=>e.id),coverage={};
for(const arm of ['T0','T5','T6'])coverage[arm]=Object.fromEntries(refs.map(ref=>[ref,new Set([...plans.values()].filter(x=>x.arm===arm&&x.plan===ref).map(x=>x.company)).size]));
const pairedSummary=Object.fromEntries(arms.map(arm=>{const rows=pairs.filter(p=>p.arm===arm),matched=rows.filter(p=>pairs.some(q=>q.company===p.company&&q.arm==='T0'));return [arm,{companies:rows.length,rfidWins:rows.filter(x=>x.rfidMinusManual>0).length,meanDifference:mean(rows,x=>x.rfidMinusManual),medianDifference:median(rows.map(x=>x.rfidMinusManual)),matchedT0Companies:matched.length,meanChangeVsT0:mean(matched,x=>x.rfidMinusManual-pairs.find(q=>q.company===x.company&&q.arm==='T0').rfidMinusManual),manualAuditHours:mean(rows,x=>x.manual.auditHours),rfidAuditHours:mean(rows,x=>x.rfid.auditHours),manualVerificationHours:mean(rows,x=>x.manual.verificationHours),rfidVerificationHours:mean(rows,x=>x.rfid.verificationHours),manualLabor:mean(rows,x=>x.manual.labor),rfidLabor:mean(rows,x=>x.rfid.labor),manualTagCost:mean(rows,x=>x.manual.tags),rfidTagCost:mean(rows,x=>x.rfid.tags)}];}));
const report={version:'4.0.1',seed:401026,companies:companies.size,totals,byArm,coverage,pairedSummary,missingCoverage:Object.entries(coverage).flatMap(([a,v])=>Object.entries(v).filter(([k,n])=>n===0).map(([k])=>a+'|'+k)),scope:'synthetic ablation, not empirical calibration; best among finite plans; T6 optimistic stress only; different arms can have different feasible sets',sourceRun:process.env.GITHUB_RUN_ID??null,manifest};
fs.mkdirSync(out,{recursive:true});
for(const [name,data] of Object.entries({summary:report,winners,pairs,changes}))fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(data,null,2)+'\n');
console.log('V401_REPORT_OK',JSON.stringify({companies:report.companies,totals,byArm,coverage,pairedSummary,missingCoverage:report.missingCoverage}));
assert(report.missingCoverage.length===0,'Incomplete all-family coverage: '+report.missingCoverage.join(','));

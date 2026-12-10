import fs from 'node:fs';
import {pilot,pairedEvaluation,samePlan,keepPlan} from '../src/v33/experiment.js';
import {referenceEquipment,sampleEquipment,REFERENCES,STRATEGIES} from '../src/v33/catalogue.js';
import {buildProfile} from '../src/v33/profile.js';
import {cohort} from '../src/v32/experiment.js';
import {task} from '../src/v33/physics.js';
const out=process.argv[2]||'v33-audit',seed=2042;
fs.mkdirSync(out,{recursive:true});
const rows=[],selective=[];
for(const mode of ['fixed','random','evidence-informed']){
 const results=pilot({n:10,days:90,seed,mode});
 rows.push(...results.map(r=>({...r,mode})));
 console.log('PILOT',mode,JSON.stringify({candidates:results.length,feasible:results.filter(r=>r.status==='ok').length,infeasible:results.filter(r=>r.status!=='ok').length}));
}
for(const mode of ['fixed','random','evidence-informed']){
 const result=pilot({n:10,days:90,seed,mode,scope:'single'});selective.push(...result.map(r=>({...r,mode,scope:'single'})));console.log('SELECTIVE',mode,JSON.stringify({attempted:result.length,feasible:result.filter(r=>r.status==='ok').length}));
}
const c={...cohort(10,seed)[0],budget:1e7,workingCapital:1e8,initialIri:0,region:'EC',warehouseOverrides:[{rackHeightM:9,droneAllowed:true,staff:8},{rackHeightM:9,droneAllowed:true,staff:8},{rackHeightM:9,droneAllowed:true,staff:8}]};
const p=buildProfile(c,{seed}),cat=referenceEquipment(),m=cat.find(x=>x.id==='manual'),r=cat.find(x=>x.id==='rfid_hand');
const w=p.warehouses[0],sku={...w.products[0],stock:300,record:300,heightM:1,tags:{'rfid|unit':1}};
const controlled={manual:task(m,sku,w),rfid:task(r,sku,w)};
const equalWork=[];
for(const days of [90,3650])for(const workforce of ['fixed','flexible','adaptive-common'])for(const e of [m,r]){
 const row=pairedEvaluation(p,cat,samePlan(p,e.id,'cycle',{interval:7,fraction:.28}),{seed,days,workforce});
 equalWork.push({equipment:e.id,days,workforce,status:row.status,delta:row.delta,iri:row.iri,baseIri:row.baseIri,auditHours:row.metrics?.auditMinutes/60,verificationHours:row.metrics?.verificationMinutes/60,correctionHours:row.metrics?.correctionMinutes/60,tagCost:row.metrics?.tagCost,service:row.service});
}
const summary={version:'3.3-parametric',coverage:{referenceConfigurations:REFERENCES.length,equipmentTemplates:cat.length,strategies:Object.keys(STRATEGIES).length,syntheticCompanies:10,days:90,candidates:rows.length,feasible:rows.filter(r=>r.status==='ok').length,infeasible:rows.filter(r=>r.status!=='ok').length},controlled,equalWork,selective:{attempted:selective.length,feasible:selective.filter(r=>r.status==='ok').length,byMode:['fixed','random','evidence-informed'].map(mode=>({mode,attempted:selective.filter(r=>r.mode===mode).length,feasible:selective.filter(r=>r.mode===mode&&r.status==='ok').length})),byReference:REFERENCES.map(ref=>({reference:ref.id,attempted:selective.filter(r=>r.reference===ref.id).length,feasible:selective.filter(r=>r.reference===ref.id&&r.status==='ok').length}))},
 byMode:['fixed','random','evidence-informed'].map(mode=>({mode,attempted:rows.filter(r=>r.mode===mode).length,feasible:rows.filter(r=>r.mode===mode&&r.status==='ok').length})),
 caveat:'Diagnostic engineering pilot, not ranking evidence. Synthetic firms, assumptions, no empirical industrial validation. Infeasible alternatives not counted as zero gain. Different configurations are not identical workloads except equalWork.'};
fs.writeFileSync(out+'/summary.json',JSON.stringify(summary,null,2));
fs.writeFileSync(out+'/rows.jsonl',[...rows,...selective].map(r=>JSON.stringify(r)).join('\n')+'\n');
console.log('V33_AUDIT_OK '+JSON.stringify(summary));

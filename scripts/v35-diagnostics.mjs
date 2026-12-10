import fs from 'node:fs';
import {makeCase,derive} from '../src/v35/design.js';
import {candidatePlans} from '../src/v35/plans.js';
import {sensitivity,evaluateCase} from '../src/v35/evaluate.js';
import {referenceEquipment} from '../src/v33/catalogue.js';
import {deployment} from '../src/v33/profile.js';
import {keepPlan} from '../src/v33/experiment.js';
import {compatible,passage} from '../src/v33/physics.js';
const out=process.argv[2]||'v35-diagnostics';fs.mkdirSync(out,{recursive:true});
const rows=[],seed=35127;
for(const index of [5,6]){
 const c=makeCase({seed,split:'train',index,mode:'random',anchor:true});
 const w=c.profile.warehouses[0],seen=new Set();
 for(const e of c.catalogue){
  if(!e.available||seen.has(e.referenceId)||!w.products.some(p=>compatible(e,p,w)))continue;seen.add(e.referenceId);
  const plan=keepPlan(c.profile);plan[w.id]=[deployment(e.id,passage(e)||['ble','uwb'].includes(e.family)?'continuous':'cycle')];
  const p={id:e.referenceId,plan,labels:[e.referenceId],kind:'single',references:[e.referenceId]};
  const v=sensitivity(c,p,{days:90,workforce:'contract-flex',seed:derive(seed,index,'stress')});
  rows.push({index,reference:e.referenceId,baseline:'keep',days:90,workforce:'contract-flex',conditions:v});
 }
 console.log('STRESS_ANCHOR',index,seen.size);
}
const references=referenceEquipment().map(e=>e.id),coverage=Object.fromEntries(references.map(ref=>[ref,rows.filter(x=>x.reference===ref&&x.conditions[0].status==='ok').length]));
if(Object.values(coverage).some(n=>n!==2))throw Error('Missing all-family sensitivity coverage '+JSON.stringify(coverage));
const report={scope:'Engineering sensitivity; not empirical estimates',references:references.length,anchors:2,scenarios:rows.reduce((n,x)=>n+x.conditions.length,0),coverage,rows};
fs.writeFileSync(out+'/sensitivity.json',JSON.stringify(report,null,2)+'\n');
console.log('V35_SENSITIVITY_OK',JSON.stringify({references:report.references,anchors:report.anchors,scenarios:report.scenarios,coverage}));

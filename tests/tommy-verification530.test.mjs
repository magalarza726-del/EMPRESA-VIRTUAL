import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcile530} from '../src/v402/verification530.js';
import {CELLS,guardChoices} from '../src/scientific/verification530.js';
import {design} from '../src/scientific/labor528.js';
import {runSchedule} from '../src/scientific/temporal.js';
import {sampleAudit529} from '../src/v402/operations.js';
const obs={record:100,cost:1,grain:1,kind:'quantity-estimate',quality:.98,first:96,second:97,day:20};
test('near readings accept bounded adjustment; absence, package granularity and high risk do not',()=>{
 assert.equal(reconcile530(obs).decision,'post');
 assert.equal(reconcile530({...obs,first:0,second:0}).decision,'defer');
 assert.equal(reconcile530({...obs,grain:2}).decision,'defer');
 assert.equal(reconcile530({...obs,cost:300}).decision,'verify');
 assert.equal(reconcile530({...obs,quality:.7,prior:2}).decision,'verify');
 assert.equal(reconcile530({...obs,second:60}).decision,'defer');
 assert.equal(reconcile530({...obs,kind:'count',quality:.9,first:89,second:90}).target,99);
});
test('uses recorded movements excluding balance corrections when comparing prior evidence',()=>{
 const x={...obs,quality:.9,first:96,second:97,correctionTotal:5,history:{target:92,record:90,correctionTotal:0,day:10}};
 assert.equal(reconcile530(x).decision,'post');
 assert.equal(reconcile530({...x,history:{...x.history,day:-20}}).decision,'defer');
});
test('quality guard checks both scenarios and monetary error, not only unit error',()=>{
 const cell=(protocol,utility,iriValue,iri=2)=>{const id=protocol,selected={id,reference:protocol,protocol,eligible:true,utility};return {protocol,selected,candidates:[selected],rows:['reference','demand_up'].map(s=>({scenario:s,candidate:id,feasible:true,observed:{iri,iriValue:s==='reference'?1:iriValue}}))}};
 const r=guardChoices([cell('P4',10,3),cell('Q30',20,3),cell('Q60',40,4,1)]);
 assert.equal(CELLS.length,35);assert.equal(r.choices[0].protocol,'Q30');assert.equal(r.choices.at(-1).protocol,'Q60');
});
test('diagnostic metrics do not affect old P4/P3S; Q530 honors freeze and error accounting',()=>{
 const {c,library}=design(0),opts={years:1,seed:528026,workforce:'adaptive-common',scenario:{name:'reference',schedule:'flat',annualHireRate:0},diagnostics:true};
 for(const [policy,sample] of [['P4',{}],['P3',{sampleAuditRate:.05}]]){
  const a=runSchedule(c,library,['keep'],{...opts,readPolicy:policy,scenario:{...opts.scenario,...sample}});
  const b=runSchedule(c,library,['keep'],{...opts,readPolicy:policy,scenario:{...opts.scenario,...sample,qualityAudit530:true}});
  for(const k of ['decisionNpv','service','iri','ledger','staffing'])assert.deepEqual(a[k],b[k]);
 }
 const q=runSchedule(c,library,['keep'],{...opts,readPolicy:'Q530',scenario:{...opts.scenario,qualityAudit530:true,sampleAuditRate:.05,sampleAuditInterval:15}});
 assert.equal(q.metrics.hires,0);assert.equal(q.conservation,0);
 assert.equal(q.metrics.phantomUnits+q.metrics.hiddenUnits,q.metrics.iri);
 assert.equal(q.metrics.sampleScheduled,q.metrics.sampleCompleted+q.metrics.sampleSkipped);
 assert.ok(q.metrics.iriValue>=0);
});

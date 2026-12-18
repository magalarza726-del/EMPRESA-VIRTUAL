import test from 'node:test';
import assert from 'node:assert/strict';
import {decideVerification} from '../src/v402/verification529.js';
import {POLICIES} from '../src/v402/read-model.js';
import {count,sampleAudit529} from '../src/v402/operations.js';
import {referenceEquipment,strategy} from '../src/v33/catalogue.js';
import {design} from '../src/scientific/labor528.js';
import {CELLS} from '../src/scientific/verification529.js';
import {runSchedule} from '../src/scientific/temporal.js';
const x={record:100,cost:1,grain:1,quality:.97,first:98,second:98,prior:0};
test('decisions only use declared observations; tolerance, risk, uncertainty and bounded deferral',()=>{
 assert.equal(decideVerification({...x,id:'P0',second:null,quality:0}),'post');
 assert.equal(decideVerification({...x,id:'P1'}),'post');
 assert.equal(decideVerification({...x,id:'P1',second:97}),'defer');
 assert.equal(decideVerification({...x,id:'P1',first:0,second:0}),'defer');
 assert.equal(decideVerification({...x,id:'P2',grain:2}),'verify');
 assert.equal(decideVerification({...x,id:'P2'}),'post');
 assert.equal(decideVerification({...x,id:'P2',first:92,second:92}),'verify');
 assert.equal(decideVerification({...x,id:'P3',quality:.5}),'defer');
 assert.equal(decideVerification({...x,id:'P3',quality:.5,prior:2}),'verify');
 assert.equal(decideVerification({...x,id:'P3',cost:500}),'verify');
 for(const id of ['P0','P1','P2','P3'])assert.equal(decideVerification({...x,id,first:null}),'unavailable');
 assert.equal(CELLS.length,26);
});
function mock(id,budget=500){
 const t={...referenceEquipment().find(e=>e.id==='manual'),readProbability:0,falsePositiveRate:0,latencyDays:0};
 const p={stock:100,record:100,cost:1,skuIndex:0,occlusion:0,heightM:0,pack:1,palletUnits:1,bulk:false,tags:{}};
 const w={id:0,products:[p],minutes:budget,routeDistanceM:1,trainingLevel:0,overtime:0,today:{audits:0},knownError:0,knownSamples:0};
 const m=new Proxy({}, {get(o,k){return o[k]??0;}});
 const a={id:t.id,strategy:strategy('continuous'),activeFrom:0,workingToday:true};
 const env={day:0,scenario:{readPolicy:POLICIES[id]},metrics:m,workforce:'fixed',profile:{laborPolicy:{shiftMinutes:480}},getTech:()=>t,shock:()=>.5,consume(w,n){if(n>w.minutes)return false;w.minutes-=n;return true;},logCost(){},periodOps:[{audits:0}],pending:[],correct(p,d){p.record+=d;}};
 return {env,w,p,a,m};
}
test('P0 can worsen ERP without changing true stock; P1 defers; P2 pays a physical recount',()=>{
 for(const id of ['P0','P1','P2']){
  const {env,w,p,a,m}=mock(id);count(env,w,a);
  assert.equal(p.stock,100);
  if(id==='P0'){assert.equal(p.record,0);assert.equal(m.verificationMinutes,0);assert.equal(m.worsenedPosts,1);assert.equal(m.inaccuratePosts,1);}
  if(id==='P1'){assert.equal(p.record,100);assert.equal(m.fullRecounts,0);assert.equal(m.deferredDiscrepancies,1);assert.equal(m.validationRepeats,1);}
  if(id==='P2'){assert.equal(p.record,100);assert.equal(m.fullRecounts,1);assert.ok(m.verificationMinutes>0);}
 }
});
test('independent sample consumes labor and does not assume perfect count or unlimited capacity',()=>{
 const {env,w,p,m}=mock('P3');env.day=29;env.scenario.sampleAuditRate=1;p.record=80;sampleAudit529(env,w);assert.equal(p.record,100);assert.equal(m.sampleCompleted,1);assert.ok(m.sampleMinutes>0);
 w.minutes=0;p.record=80;sampleAudit529(env,w);assert.equal(p.record,80);assert.equal(m.sampleSkipped,1);assert.equal(m.sampleScheduled,2);
});
test('P4 strictly reproduces R2 including labor and economics; all policies respect hiring freeze',()=>{
 const {c,library}=design(0);
 const opts={years:1,seed:528026,workforce:'adaptive-common',scenario:{name:'reference',schedule:'flat',annualHireRate:0},diagnostics:true};
 const plan=[library.find(p=>p.ref==='manual')?.id??'keep'];
 const a=runSchedule(c,library,plan,{...opts,readPolicy:'R2'}),b=runSchedule(c,library,plan,{...opts,readPolicy:'P4'});
 assert.deepEqual(a,b);
 for(const id of ['P0','P1','P2','P3']){
  const r=runSchedule(c,library,plan,{...opts,readPolicy:id});
  assert.equal(r.metrics.hires,0);assert.equal(r.conservation,0);
  if(id==='P0'||id==='P1')assert.equal(r.metrics.verificationMinutes,0);
 }
});

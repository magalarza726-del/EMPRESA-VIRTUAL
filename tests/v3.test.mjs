import test from 'node:test';
import assert from 'node:assert/strict';
import {generateCalibratedCompanies} from '../src/calibration.js';
import {makeProfile,Enterprise,runEpisode,CATALOGUE} from '../src/v3/enterprise.js';
import {createPolicy,METHODS} from '../src/v3/agents.js';
import {evaluate,trainAcross,summarize,cohort,recommendBest,economicScore} from '../src/v3/experiment.js';
const firm=generateCalibratedCompanies(100,2026)[8];
const p=()=>makeProfile({...firm,budget:30000,workingCapital:1e6},{sku:8});
const opts={days:90,decisionDays:30,seed:101};
test('3 independent warehouses and 6 locations; nonnegative stocks, capacity, conservation',()=>{
 const f=p();assert.equal(f.warehouses.length,3);assert.equal(new Set(f.warehouses[0].products.map(x=>x.zone)).size,6);
 const x=runEpisode(f,createPolicy('conventional'),opts);
 assert.equal(x.conservation,0);assert.equal(x.history.length,3);assert.equal(x.actions.length,9);
 assert.ok(x.warehouseSummary.every(w=>w.physical>=0&&w.recorded>=0&&w.occupied<=w.capacity+1e-8));
 assert.ok(Number.isFinite(x.npv));assert.ok(x.service>=0&&x.service<=1);
});
test('agent observation has no hidden physical stock, true error rate, true IRI or future shocks',()=>{
 const env=new Enterprise(p(),opts);const o=env.observe(0);
 for(const k of ['physical','stock','errorRate','iri','products','future'])assert.equal(k in o,false);
 assert.equal(o.auditedError,null);assert.ok(o.actions.includes('keep'));
});
test('pilot, upgrade, frequency and removal affect a persistent episode',()=>{
 const env=new Enterprise(p(),opts);const b=env.investmentBudget;
 assert.equal(env.act(0,'trial:rfid_hand'),'trial:rfid_hand');assert.ok(env.investmentBudget<b);
 env.advance();assert.equal(env.day,30);
 assert.equal(env.act(0,'install:rfid_hand'),'install:rfid_hand');
 env.advance();assert.equal(env.day,60);assert.ok(env.observe(0).devices.some(d=>d.id==='rfid_hand'&&d.kind==='install'));
 assert.equal(env.act(0,'frequency_up'),'frequency_up');
 assert.equal(env.act(0,'remove'),'remove');env.advance();
 assert.equal(env.result().conservation,0);assert.ok(env.result().ledger.transition>0);
});
test('shared capital does not permit unaffordable investment, including stress price',()=>{
 const f=p();f.budget=200;const e=new Enterprise(f,{...opts,scenario:{monitoringCostMultiplier:6}});
 assert.equal(e.act(0,'install:rfid_hand'),'keep');assert.equal(e.investmentBudget,200);
 assert.ok(!e.available(1).includes('install:rfid_hand'));
});
test('paired demand schedule independent of technology; deterministic replay',()=>{
 const f=p(),a=runEpisode(f,createPolicy('none'),opts),b=runEpisode(f,createPolicy('conventional'),opts);
 assert.equal(a.metrics.demand,b.metrics.demand);assert.deepEqual(a,runEpisode(f,createPolicy('none'),opts));assert.equal(b.conservation,0);
});
test('coverage multiplier applies to rotating audits and fixed technology',()=>{
 for(const id of ['cycle','cam_fixed']){
  const f=p(),cat=CATALOGUE.map(t=>t.id===id?{...t,coverage:1,frequencyDays:1}:t);
  const execute=m=>{const e=new Enterprise(f,{...opts,days:15,catalogue:cat,scenario:{coverageMultiplier:m}});e.act(0,'install:'+id);e.advance();const metrics=e.result().metrics;return metrics.audits-metrics.exceptionCounts;};
  const full=execute(1),half=execute(.5),zero=execute(0);assert.ok(full>half&&half>zero,id+' coverage: '+[full,half,zero].join('/'));assert.equal(zero,0);
 }
});
test('high IRI creates differentiated errors and cash costs',()=>{
 const e=new Enterprise(p(),{...opts,scenario:{errorMultiplier:100,shrinkMultiplier:100}});e.advance();
 const x=e.result();assert.ok(x.metrics.transactionErrors>0);assert.ok(x.metrics.theft+x.metrics.merma+x.metrics.damaged+x.metrics.misplaced>0);assert.equal(x.conservation,0);
});
test('train/test IDs disjoint and dynamic policy can learn after the first period',async()=>{
 const train=cohort(10,2026,'train'),val=cohort(10,2026,'validation'),held=cohort(10,2026,'test');
 assert.equal(train.length,6);assert.equal(val.length,2);assert.equal(held.length,2);
 assert.equal(new Set([...train,...val,...held].map(x=>x.id)).size,10);
 const m=await trainAcross(train,'qlearning',{days:60,sku:3,seed:2026});
 assert.equal(m.trained,6);assert.ok(Object.keys(m.model.table).length>0);
 const frozen=JSON.stringify(m.model);const x=evaluate(held[0],'qlearning',m.model,{days:60,sku:3,seed:2026});
 assert.equal(JSON.stringify(m.model),frozen);assert.ok(Number.isFinite(x.gain));assert.equal(x.days,60);
});
test('all policy modes support episode execution',()=>{
 for(const method of METHODS){const x=runEpisode(p(),createPolicy(method,{training:true}),{...opts,days:60});assert.equal(x.conservation,0);assert.equal(x.actions.length,6);}
});
test('cluster inference counts firms, not seed rows',()=>{
 const r=[{company:'A',scale:'S',weight:1,gain:1,delta:1,iri:1,baseIri:2,service:.9,baseService:.8,investment:0,monitoring:0,trials:0,installs:0,changes:0},{company:'B',scale:'S',weight:1,gain:3,delta:3,iri:1,baseIri:2,service:.9,baseService:.8,investment:0,monitoring:0,trials:0,installs:0,changes:0}];
 const s=summarize([...r,...r],{bootstrap:100});assert.equal(s.evaluations,4);assert.equal(s.companies,2);assert.equal(s.gain,2);
});
test('calibrated profiles actually change generated product behavior',()=>{
 const f=p(),q=makeProfile({...firm,budget:30000},{sku:8,calibration:{source:'fixture',mean:1,profiles:[{mean:2,cv:2,weekly:[1,1,1,1,1,1,1]}]}});
 assert.equal(q.calibrationSource,'fixture');assert.equal(q.warehouses[0].products[0].cv,2);assert.ok(q.warehouses[0].products[0].demand>f.warehouses[0].products[0].demand);
});

test('recommendation compares policies on planning seeds, confirms on different seed',()=>{
 const r=recommendBest({...firm,budget:10000,warehouseOverrides:[{staff:2,demandMultiplier:1.2},{staff:1},{staff:3}]},{qlearning:{model:{table:{}}}},{days:60,sku:3,seed:5});
 assert.ok(r.candidates.length>=4);assert.equal(r.method,r.candidates[0].method);
 assert.ok(!r.candidates[0].planningSeeds.includes(r.confirmationSeed));assert.equal(r.out.conservation,0);
});

test('five-year episode reaches exact horizon and fixed policy renews without switching',()=>{
 const f=makeProfile({...firm,budget:1e6,workingCapital:1e6},{sku:2});
 const x=runEpisode(f,createPolicy('static',{model:{weights:[10,10,.01,.01]}}),{days:1825,decisionDays:30,seed:101});
 assert.equal(x.history.at(-1).day,1825);assert.equal(x.history.length,61);assert.equal(x.actions.length,183);assert.equal(x.conservation,0);
 for(let w=0;w<3;w++){const installs=x.actions.filter(a=>a.warehouse===w&&a.action.startsWith('install:'));assert.ok(installs.length>=2,'fixed renewal must occur in warehouse '+w);assert.equal(new Set(installs.map(a=>a.action)).size,1);assert.ok(installs[1].day>=1095);}
});

test('economic score is bounded by exposure scale, not near-zero reference profit',()=>{
 assert.equal(economicScore(10001,1,100000),10);
 assert.equal(economicScore(10000,0,100000),10);
 assert.equal(economicScore(9999,-1,100000),10);
});
test('failed picks trigger paid routine investigation even without added monitoring',()=>{
 const e=new Enterprise(p(),{...opts,days:30});
 const pr=e.w[0].products[0];e.units.initial-=pr.stock;pr.stock=0;pr.record=100000;pr.demand=100;
 e.step();e.step();
 assert.ok(e.metrics.exceptionCounts>=1);assert.ok(pr.record<100000);assert.ok(e.ledger.exceptionCost>0);
 assert.equal(e.result().conservation,0);assert.ok(Math.abs(e.result().cashResidual)<1e-6);
});
test('overlapping delayed audit deltas do not double-correct the same discrepancy',()=>{
 const e=new Enterprise(p(),opts),pr=e.w[0].products[0];pr.record=100;
 e.pending=[{w:0,i:0,delta:-10,observed:0,due:2,cost:1,correctionAtObservation:0},{w:0,i:0,delta:-10,observed:1,due:3,cost:1,correctionAtObservation:0}];
 e.day=2;e.receive();assert.equal(pr.record,90);
 e.day=3;e.receive();assert.equal(pr.record,90);
 assert.equal(e.ledger.correction,2);
});
test('long horizon preserves cash and paired potential sales, bounded distinct trials',()=>{
 const f=makeProfile({...firm,budget:50000,workingCapital:1e6},{sku:4});
 const o={days:1825,decisionDays:30,seed:101};
 const b=runEpisode(f,createPolicy('none'),o),v=runEpisode(f,createPolicy('bandit',{training:true}),o);
 assert.equal(b.potentialRevenue,v.potentialRevenue);assert.ok(Math.abs(v.cashResidual)<1e-4);assert.equal(v.conservation,0);
 for(let w=0;w<3;w++){const trials=v.actions.filter(a=>a.warehouse===w&&a.action.startsWith('trial:'));assert.ok(trials.length<=4);assert.equal(new Set(trials.map(a=>a.action)).size,trials.length);for(let i=1;i<trials.length;i++)assert.ok(trials[i].day-trials[i-1].day>=90);}
});
test('audited synthetic cohort has new identity and isolated splits',()=>{
 const a=cohort(10,2026,'test'),b=cohort(10,2031,'test');
 assert.equal(a.length,2);assert.equal(b.length,2);assert.ok(a.every(x=>!b.some(y=>x.id===y.id)));
});

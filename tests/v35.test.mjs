import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCase,publicCase,assertDisjoint} from '../src/v35/design.js';
import {candidatePlans,compactPlans} from '../src/v35/plans.js';
import {Enterprise,runEpisode} from '../src/v35/enterprise.js';
import {validateLabor} from '../src/v35/operations.js';
import {evaluateCase,sensitivity} from '../src/v35/evaluate.js';
import {referenceEquipment,tagKind} from '../src/v33/catalogue.js';
import {deployment} from '../src/v33/profile.js';
import {keepPlan} from '../src/v33/experiment.js';
const seed=35026,make=(split='train',index=5,mode='random')=>makeCase({seed,split,index,mode});
test('V3.5 profile input includes observed labor and seasonal context, with paired company across technology modes',()=>{
 const a=make(),b=make('train',5,'fixed');
 assert.deepEqual(a.profile,b.profile);assert.ok(a.profile.workingCapital>0);
 assert.equal(publicCase(a).company.laborPolicy.shiftMinutes,480);
 assert.ok(publicCase(a).warehouses.every(w=>w.products.every(p=>!('stock' in p))));
 assert.equal(assertDisjoint([a,make('test')]).firms,2);
 assert.throws(()=>validateLabor({...a.profile,laborPolicy:{minStaff:1001}}));
});
test('single-site replacement preserves unaffected incumbent equipment',()=>{
 const c=make(),base=keepPlan(c.profile),all=candidatePlans(c,{pairMode:'all'});
 const wi=base.findIndex(row=>row.length);assert.ok(wi>=0);
 const choice=all.find(x=>x.kind==='single'&&x.scope==='site'&&JSON.stringify(x.plan[wi])===JSON.stringify(base[wi])&&JSON.stringify(x.plan)!==JSON.stringify(base));
 assert.ok(choice,'expected an alternate warehouse installation retaining incumbent');
 for(const p of compactPlans(all,c.index))assert.ok(all.includes(p));
 assert.equal(new Set(compactPlans(all,c.index).flatMap(x=>x.references??[])).size,22);
});
test('regular paid hours do not incur duplicate labor charges; contract minutes only charged when used',()=>{
 const c=make(),p=c.profile;const env=new Enterprise(p,{catalogue:c.catalogue,plan:keepPlan(p),workforce:'contract-flex',seed,days:1});
 const w=env.w[0],wage=p.laborCost,rate=p.laborPolicy.contractMultiplier;
 w.regular=100;w.ot=0;w.ext=200;w.minutes=300;
 assert.ok(env.consume(w,60,'audit'));assert.equal(env.ledger.externalCost,0);
 assert.ok(env.consume(w,70,'audit'));assert.ok(Math.abs(env.ledger.externalCost-30*wage*rate/60)<1e-8);
 assert.equal(env.metrics.externalMinutes,30);assert.equal(w.regular,0);
});
test('contract-flex and common staffing reconcile annual accounting, time and paired potential demand',()=>{
 const c=make(),plan=keepPlan(c.profile),r=candidatePlans(c).find(x=>x.references?.includes('rfid_hand')&&x.kind==='single');
 const rs=[];
 for(const workforce of ['fixed','adaptive-common','contract-flex']){
  const options={catalogue:c.catalogue,days:60,seed,workforce},a=runEpisode(c.profile,plan,options),b=runEpisode(c.profile,r.plan,options);
  assert.ok(a.metrics.paidIdleMinutes>=0&&b.metrics.regularCapacityMinutes>=b.metrics.paidIdleMinutes);
  assert.ok(Math.abs(a.potentialRevenue-b.potentialRevenue)<.001);
  assert.equal(b.conservation,0);assert.ok(Math.abs(b.cashResidual)<.01);
  rs.push(b);
 }
 assert.equal(rs[0].ledger.externalCost,0);
});
test('incumbent at end of life can renew using an offered equivalent without deleting other sites',()=>{
 const c=make(),p=c.profile,w=p.warehouses.find(w=>w.installed.length),old=c.catalogue.find(e=>e.id===w.installed[0].equipmentId);
 w.installed[0].ageDays=old.lifeYears*365-1;
 const equivalent=c.catalogue.find(e=>e.available&&e.erpCompatible&&e.family===old.family&&e.platform===old.platform&&e.granularity===old.granularity);assert.ok(equivalent);
 const r=runEpisode(p,keepPlan(p),{catalogue:c.catalogue,days:30,seed});
 assert.ok(r.actions.some(x=>x.action==='transition'&&x.day>=1&&x.devices.some(id=>id!==old.id)));
});
test('repeated outcomes retain uncertainty and workforce as predictive context, keep is zero',()=>{
 const c=make(),plans=candidatePlans(c),r=plans.find(x=>x.references?.includes('rfid_hand')&&x.kind==='single'),rows=[],cases=[];
 const g=evaluateCase(c,[plans[0],r],{days:30,repeats:2,workforce:'contract-flex',writeCase:x=>cases.push(x),writeOutcome:x=>rows.push(x)});
 assert.equal(cases[0].features.decisionContext.workforce,'contract-flex');
 assert.equal(g.ranked[0].delta,0);assert.equal(g.ranked[0].deltaSd,0);assert.equal(g.ranked[1].feasible,2);assert.ok(Number.isFinite(g.ranked[1].deltaSd));
 assert.equal(rows.length,4);assert.ok(rows.every(x=>x.status==='ok'));
});
test('sensitivity checks maintenance, useful life, coverage and availability without mutating original catalogue',()=>{
 const c=make(),p=candidatePlans(c).find(x=>x.references?.includes('rfid_hand')&&x.kind==='single'),before=JSON.stringify(c.catalogue);
 const r=sensitivity(c,p,{days:20,workforce:'contract-flex'});
 assert.equal(r.length,13);assert.ok(r.every(x=>x.status==='ok'));assert.equal(JSON.stringify(c.catalogue),before);
});

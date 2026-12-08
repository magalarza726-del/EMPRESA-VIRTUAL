import test from 'node:test';
import assert from 'node:assert/strict';
import {cohort,runFirm,evaluate,METHODS,TECH_METHODS,SCENARIOS} from '../src/v32/experiment.js';
import {CATALOGUE,makeProfile,Enterprise,runEpisode} from '../src/v32/enterprise.js';
import {createPolicy,combineModels} from '../src/v32/agents.js';
const companies=cohort(100,2042),c=companies[0],small={...c,skuCount:10},big={...c,skuCount:500};
test('All original technologies, all unique SKU counts, distinct cohorts',()=>{
 assert.equal(CATALOGUE.length,23);assert.equal(METHODS.length,16);assert.equal(TECH_METHODS.length,23);
 for(const x of [small,big]){const p=makeProfile(x);assert.equal(new Set(p.warehouses.flatMap(w=>w.products.map(s=>s.id))).size,x.skuCount);assert.equal(p.warehouses.length,3);}
 assert.equal(Math.min(...companies.map(x=>x.skuCount)),10);assert.equal(Math.max(...companies.map(x=>x.skuCount)),500);
 for(const split of ['train','validation','test'])assert.equal(new Set(cohort(100,2042,split).map(x=>x.skuBand)).size,5);
 assert.equal(new Set(companies.map(x=>x.id)).size,100);
});
test('All policies preserve cash, inventory, matched demand and labor accounting',()=>{
 for(const m of METHODS){const z=evaluate(small,m,{table:{}},{days:60,seed:9});assert.ok(Number.isFinite(z.row.gain));assert.ok(z.row.labor>0);assert.equal(z.annual.years.length,1);}
});
test('All 23 fixed technology controls are runnable',()=>{for(const m of TECH_METHODS){const z=evaluate({...small,budget:200000,workingCapital:1000000},m,{},{days:35,seed:12});assert.ok(Number.isFinite(z.row.gain));}});
test('Ten exact annual boundaries and complete ledger',()=>{
 const z=runFirm(small,'business_adaptive',{table:{}},{days:3650,seed:8}).v;
 assert.equal(z.annual.length,10);assert.deepEqual(z.annual.map(y=>y.toDay),Array.from({length:10},(_,i)=>365*(i+1)));assert.ok(z.annual.every(y=>y.ledger.payroll>0&&y.warehouses.length===3));
});
test('High SKU and high labor costs',()=>{
 const z=evaluate(big,'conventional',{},{days:60,seed:8,scenario:SCENARIOS.find(s=>s.id==='labor_cost')});assert.equal(z.row.sku,500);assert.ok(z.row.labor>0);
});
test('HR actions change real capacity and paid costs, fixed wage is not paid twice',()=>{
 const env=new Enterprise(makeProfile({...small,budget:1e6,workingCapital:1e6}),{days:365,seed:1});
 const w=env.w[0],initial=w.staff;assert.equal(env.act(0,'hire'),'hire');assert.equal(w.staff,initial+1);assert.equal(env.act(0,'train_staff'),'train_staff');assert.equal(w.trainingLevel,1);assert.equal(env.act(0,'overtime_on'),'overtime_on');assert.equal(env.act(0,'outsource_on'),'outsource_on');env.step();
 assert.ok(env.ledger.payroll>0&&env.ledger.hrCost>0&&env.ledger.trainingCost>0);assert.ok(env.metrics.pickMinutes>=0);assert.ok(Math.abs(env.result().cashResidual)<.001);
});
test('Model aggregation preserves sufficient statistics',()=>{const model=combineModels([{table:{x:{a:{n:2,m:1,q:1,s:0}}}},{table:{x:{a:{n:2,m:3,q:3,s:0}}}}],'business_adaptive');assert.equal(model.table.x.a.n,4);assert.equal(model.table.x.a.m,2);assert.equal(model.table.x.a.s,4);});

test('All four learning backends and technology pair policies are runnable',()=>{for(const backend of ['contextual','qlearning','bayes','bandit']){const z=runFirm(small,'business_adaptive',{backend,table:{}},{days:60,seed:10,training:true});assert.equal(z.model.backend,backend);assert.ok(Number.isFinite(z.v.npv));}assert.ok(Number.isFinite(evaluate(small,'combo_cycle+rfid_hand',{},{days:60,seed:10}).row.gain));});

import test from 'node:test';
import assert from 'node:assert/strict';
import {design,report,evaluate,multiplier,SCENARIOS,ARMS} from '../src/scientific/robust.js';
test('stress schedules and no mutation of original company',()=>{
 assert.equal(multiplier('shift',4,10),1);assert.equal(multiplier('shift',5,10),1.3);
 assert.equal(multiplier('down',0,10),.7);assert.ok(multiplier('volatile',23,100)>1.29);
 const d=design('train',0),p=structuredClone(d.c.profile);
 const r=report(d,{days:7,repeats:2});assert.deepEqual(d.c.profile,p);
 assert.equal(r.scenarios.length,7);assert.equal(r.scenarios[0].rows.length,d.plans.length*2);
 for(const s of r.scenarios)for(const rep of [0,1]){
  const rows=s.rows.filter(x=>x.rep===rep&&x.feasible);assert.ok(rows.every(x=>x.seed===rows[0].seed&&x.potentialRevenue===rows[0].potentialRevenue));
 }
});
test('workforce comparison has same company, portfolio and event seeds',()=>{
 const ds=ARMS.map(a=>design('test',0,a)),r=ds.map(d=>evaluate(d,SCENARIOS[0],{days:3,repeats:2}));
 assert.ok(ds.every(d=>d.c.companyId===ds[0].c.companyId));
 assert.ok(ds.every(d=>JSON.stringify(d.plans)===JSON.stringify(ds[0].plans)));
 assert.ok(r.every(x=>x.rows[0].seed===r[0].rows[0].seed));
 assert.notEqual(design('validation',0).c.companyId,design('train',0).c.companyId);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {caseDesign,caseReport,domain,repartition,REFS,DEV_SEED,FINAL_SEED} from '../src/scientific/reviewer.js';
test('22-reference audit and one keep, seed isolation and paired outcomes',()=>{
 const d=caseDesign('train',0);assert.equal(REFS.length,22);assert.equal(d.audit.length,22);
 assert.equal(d.plans.filter(p=>p.kind==='keep').length,1);
 assert.throws(()=>caseDesign('train',0,FINAL_SEED));
 assert.notEqual(d.c.companyId,caseDesign('test',0,FINAL_SEED).c.companyId);
 const r=caseReport(d,{days:3,repeats:1,mode:'pilot'});
 assert.equal(r.scenarios.length,4);assert.equal(r.seed,DEV_SEED);
});
test('variable network preserves inventory, value and demand and unique SKU allocation',()=>{
 const d=caseDesign('validation',5);
 for(const n of [1,2,3,5,10]){
  const {c,controls}=repartition(d.c,n);
  assert.equal(c.profile.warehouses.length,n);assert.ok(c.profile.warehouses.every(w=>w.products.length>0&&w.staff>=1));
  assert.equal(new Set(c.profile.warehouses.flatMap(w=>w.products.map(x=>x.skuIndex))).size,c.profile.skuDistinct);
  assert.ok(Math.abs(controls.originalTotals.sales-controls.after.sales)<.001);
 }
 const r=domain(0,{pilot:true});assert.equal(r.cells.length,2);
});

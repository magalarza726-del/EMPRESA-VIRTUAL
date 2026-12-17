import test from 'node:test';
import assert from 'node:assert/strict';
import {controls,scaleCase,armCase,probabilityAnyMiss} from '../src/scientific/rfid526.js';
import {near} from '../src/scientific/audit.js';
import {observableRead,reconciliationDecision,physicalVerificationMinutes} from '../src/v402/read-model.js';
test('paired volume keeps SKU, scales stock, capacity and capital',()=>{
 const {c,library}=controls(0),q=scaleCase(c,4);
 assert.equal(q.profile.skuDistinct,c.profile.skuDistinct);
 near(q.profile.budget,4*c.profile.budget,'capital');
 for(let i=0;i<c.profile.warehouses.length;i++){
  const a=c.profile.warehouses[i],b=q.profile.warehouses[i];
  near(b.staff,a.staff*4,'staff');near(b.usedVolume,4*a.usedVolume,'stock volume');near(b.capacity,4*a.capacity,'capacity');
 }
 assert.ok(library.some(x=>x.id==='manual')&&library.some(x=>x.id==='rfid_hand'));
});
test('read protocol and costs are distinct, baseline unchanged',()=>{
 const {c}=controls(0),a=armCase(c,'base'),b=armCase(c,'r4'),d=armCase(c,'no_scan_fee'),s=armCase(c,'source_tag');
 assert.deepEqual(a.c,b.c);assert.equal(a.policy,'R2');assert.equal(b.policy,'R4');
 assert.ok(d.c.catalogue.every(e=>e.scanPrice===0));
 assert.ok(s.c.profile.warehouses.every(w=>w.products.every(p=>p.supplierTags['rfid|unit']===.95)));
 assert.ok(probabilityAnyMiss(.97,100)>.95);assert.equal(probabilityAnyMiss(1,100),0);
});

test('exact probability endpoints',()=>{
 assert.equal(probabilityAnyMiss(0,0),0);assert.equal(probabilityAnyMiss(0,10),1);
 assert.equal(probabilityAnyMiss(1,100),0);near(probabilityAnyMiss(.97,100),1-.97**100,'miss probability');
});
test('R7 decision view does not expose hidden tag fraction, stock or actual sensor probability',()=>{
 const {c}=controls(0),w=c.profile.warehouses[0],p=w.products[0],e=c.catalogue.find(x=>x.referenceId==='rfid_hand');
 const o={kind:'count',measured:100,grain:1,passes:3,probability:.2,tagFraction:.1};
 const a=observableRead(o,e,p,w,.99),b=observableRead({...o,probability:1,tagFraction:1},e,{...p,stock:p.stock+500,tags:{}},w,.99);
 assert.deepEqual(a,b);assert.equal(a.tagFraction,.99);assert.equal(a.measured,100);
 const ambiguous={kind:'count',measured:97,grain:1,passes:2,probability:.98,tagFraction:.99};
 assert.equal(reconciliationDecision(ambiguous,e,100,0),'defer');
 assert.equal(reconciliationDecision(ambiguous,e,100,2),'verify');
 assert.equal(reconciliationDecision({...ambiguous,measured:100},e,100,2),'verify');
 assert.equal(reconciliationDecision({...ambiguous,tagFraction:.5},e,100,0),'verify');
 assert.ok(physicalVerificationMinutes(100)>physicalVerificationMinutes(10));
});
test('fleet capacity requires paid acquisition and recurring costs for all portable families',()=>{
 const {c}=controls(0),a=armCase(c,'base'),b=armCase(c,'paid_fleet',{volume:4});
 for(const e of a.c.catalogue.filter(e=>e.platform==='human'&&['manual','barcode','rfid'].includes(e.family))){
  const q=b.c.catalogue.find(x=>x.id===e.id);
  assert.equal(q.fleetSize,4);near(q.price,4*e.price,'fleet acquisition');near(q.annualMaintenance,4*e.annualMaintenance,'fleet maintenance');
 }
});

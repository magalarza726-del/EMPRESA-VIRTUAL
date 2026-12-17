import test from 'node:test';
import assert from 'node:assert/strict';
import {controls,scaleCase,armCase,probabilityAnyMiss} from '../src/scientific/rfid526.js';
import {near} from '../src/scientific/audit.js';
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

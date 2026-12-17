import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {design,portfolio,SC,COUNTS,ROOTS} from '../src/scientific/mega525.js';
import {cashRoundoffTolerance} from '../src/scientific/audit.js';
const profile=JSON.parse(fs.readFileSync(process.env.MEGA525_PROFILES??'m5/profiles.json','utf8'));
test('MEGA exact splits and three scenarios',()=>{
 assert.deepEqual(COUNTS,{train:600,validation:200,test:200});assert.deepEqual(SC.map(s=>s.name),['reference','demand_up','joint']);assert.equal(ROOTS.length,5);
});
test('observable capped portfolio and independent generation',()=>{
 for(const i of [0,1,4,5,17,39]){
  const a=design('train',i,profile),b=design('test',i,profile);
  assert.notEqual(a.c.companyId,b.c.companyId);
  assert.equal(a.library[0].id,'keep');assert.ok(a.library.length<=32&&a.library.length>=2);
  assert.equal(new Set(a.library.map(x=>x.id)).size,a.library.length);
  assert.ok(a.library.every(x=>x.changes.every(d=>d.site>=0&&d.site<a.sites)));
  assert.ok([1,3,5,10,15,20].includes(a.years));
  assert.equal(a.legacy,Math.floor(i/5)%5===0);
 }
});
test('small-account residual floor retained',()=>{
 assert.equal(cashRoundoffTolerance({cash:100,ledger:{revenue:100}},{budget:100,workingCapital:100,warehouses:[{products:[{}]}]},365),.001);
 assert.ok(cashRoundoffTolerance({cash:1e7,ledger:{revenue:1e9}},{budget:1e6,workingCapital:1e6,warehouses:[{products:Array(500).fill({})}]},7300)>=.01);
});

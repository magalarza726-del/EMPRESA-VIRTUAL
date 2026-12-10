import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCase,publicCase,equipmentKey} from '../src/v403/design.js';
import {candidatePlans,planFeatures,expandPolicies} from '../src/v403/plans.js';
import {evaluateCase} from '../src/v403/evaluate.js';
import {prepare} from '../scripts/v403-prepare.mjs';
const base=makeCase({seed:403026,split:'train',index:5,mode:'random'});
test('policy expansion preserves a single keep and paired equipment configurations',()=>{
 const c=structuredClone(base),plans=candidatePlans(c,{profile:'compact'});
 assert.equal(plans.filter(x=>x.kind==='keep').length,1);
 const by=new Map(plans.map(x=>[x.id,x]));
 assert.equal(by.size,plans.length);
 const r4=plans.filter(x=>x.readPolicy==='R4');assert.ok(r4.length>0);
 for(const p of r4){const orig=by.get(p.id.slice(0,-3));assert.ok(orig);assert.deepEqual(p.plan,orig.plan);assert.equal(orig.readPolicy,'R2');}
 const fleet=plans.find(p=>p.kind==='fleet');assert.ok(fleet);assert.ok(planFeatures(fleet,c.catalogue).flat().some(x=>x.equipment.fleetSize===2));
});
test('paired policies use same keep baseline, demand and complete histories',()=>{
 const c=structuredClone(base),all=candidatePlans(c,{profile:'compact'}),a=all.find(p=>p.readPolicy==='R4'&&p.kind==='single'&&p.references.includes('rfid_hand')),p=all.find(p=>p.id===a.id.slice(0,-3));
 const rows=[],years=[],g=evaluateCase(c,[all.find(p=>p.kind==='keep'),p,a],{days:30,repeats:2,workforce:'fixed',writeOutcome:x=>rows.push(x),writeAnnual:x=>years.push(x)});
 assert.equal(rows.length,6);assert.equal(g.ranked.length,3);
 for(const rep of [0,1]){
  const q=rows.filter(x=>x.replicate===rep&&x.status==='ok');assert.ok(q.length>=1);assert.ok(q.every(x=>x.seed===q[0].seed&&x.potentialRevenue===q[0].potentialRevenue&&x.baselineValue===q[0].baselineValue));
 }
 assert.ok(years.every(x=>x.years.length===1));assert.ok(g.best.delta>=0);
});
test('fixed corrected manual equipment identical in disjoint splits',()=>{
 const a=makeCase({seed:403026,split:'train',index:5,mode:'fixed'}),b=makeCase({seed:403026,split:'test',index:5,mode:'fixed'});
 assert.equal(equipmentKey(a.catalogue.find(e=>e.referenceId==='manual'&&!e.id.startsWith('installed-'))),equipmentKey(b.catalogue.find(e=>e.referenceId==='manual'&&!e.id.startsWith('installed-'))));
});
test('offline preparation preserves explicit policy and never reads hidden stock',()=>{
 const c=structuredClone(base),company=c.profile;
 for(const w of company.warehouses)w.capacity=Math.max(w.capacity,w.products.reduce((s,p)=>s+p.record*p.volume,0)*1.2);
 const input={company,catalogue:c.catalogue,workforce:'fixed'},a=prepare(input);
 assert.equal(a.version,'4.0.3');assert.ok(a.candidates.some(p=>p.readPolicy==='R4'));assert.equal(a.candidates.filter(p=>p.kind==='keep').length,1);
 for(const w of company.warehouses)for(const p of w.products)p.stock=999999;
 assert.deepEqual(a,prepare(input));
});

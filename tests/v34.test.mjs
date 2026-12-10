import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCase,assertDisjoint,publicCase,SPLITS,MODES} from '../src/v34/design.js';
import {candidatePlans,planFeatures} from '../src/v34/plans.js';
import {evaluateCase,sensitivity} from '../src/v34/evaluate.js';
import {availableEquipment,physicsKey} from '../src/v33/catalogue.js';
const seed=34026;
const make=(split='train',index=5,mode='random')=>makeCase({seed,split,index,mode});
test('independent firms and actual numeric equipment profiles across splits, shared fixed reference marked',()=>{
 const cases=SPLITS.flatMap(split=>MODES.map(mode=>make(split,5,mode)));
 const a=assertDisjoint(cases);assert.equal(a.firms,3);assert.equal(a.markets,9);assert.ok(a.distinctVariableEquipment>200);
 assert.notEqual(physicsKey(make('train').catalogue[0]),physicsKey(make('test').catalogue[0]));
 assert.equal(physicsKey(make('train',5,'fixed').catalogue[0]),physicsKey(make('test',5,'fixed').catalogue[0]));
 const leak=structuredClone(make('test'));leak.catalogue[0]={...make('train').catalogue[0]};assert.throws(()=>assertDisjoint([make('train'),leak]),/leakage/);
});
test('reproducible, same company conditions across modes, separate installed equipment from offers',()=>{
 const a=make(),b=make('train',5,'fixed');assert.deepEqual(a,make());
 assert.equal(a.companyId,b.companyId);assert.equal(a.profile.skuDistinct,b.profile.skuDistinct);assert.deepEqual(a.profile,b.profile);
 assert.equal(a.state,'brownfield');assert.equal(make('train',0).state,'greenfield');
 assert.ok(a.catalogue.some(e=>!e.available&&e.id.startsWith('installed-')));
});
test('all five SKU bands, no hidden stock or commercial identity in predictive features',()=>{
 const cases=Array.from({length:5},(_,i)=>make('train',i));
 assert.deepEqual(cases.map(c=>c.band),[0,1,2,3,4]);
 for(const c of cases){const f=publicCase(c);assert.ok(f.company.sku>=10&&f.company.sku<=500);
  assert.ok(f.warehouses.every(w=>w.products.every(p=>!('stock' in p)&&!('id' in p))));
  assert.ok(f.market.every(e=>!('id' in e.equipment)&&!('name' in e.equipment)));
 }
});
test('market mask respected, all 22 references accessible in deliberate coverage anchor',()=>{
 const c=make(),plans=candidatePlans(c,{pairMode:'all'}),refs=new Set(plans.flatMap(p=>p.references??[]));
 assert.equal(refs.size,22);
 assert.ok(plans.some(p=>p.kind==='keep'));assert.ok(plans.some(p=>p.kind==='remove'));assert.ok(plans.some(p=>p.kind==='complement'));assert.ok(plans.some(p=>p.kind==='pair'));assert.ok(plans.some(p=>p.kind==='mixed'));
 const market=new Set(availableEquipment(c.catalogue,c.profile.region).map(e=>e.id));
 for(const p of plans)for(const [i,row] of p.plan.entries())for(const d of row)assert.ok(market.has(d.equipmentId)||c.profile.warehouses[i].installed.some(e=>e.equipmentId===d.equipmentId));
 const m=make('test',1),masked=new Set(availableEquipment(m.catalogue,m.profile.region).map(e=>e.id));
 for(const p of candidatePlans(m))for(const [i,row] of p.plan.entries())for(const d of row)assert.ok(masked.has(d.equipmentId)||m.profile.warehouses[i].installed.some(e=>e.equipmentId===d.equipmentId));
});
test('plan features exclude model IDs, output uses separate inputs and outcomes, repeats paired',()=>{
 const c=make(),all=candidatePlans(c,{pairMode:'selected'}),chosen=[all[0],...all.filter(p=>p.references?.includes('rfid_hand')&&p.kind==='single').slice(0,2)];
 const rows=[],cases=[],plans=[],years=[];
 const g=evaluateCase(c,chosen,{days:30,repeats:2,writeCase:x=>cases.push(x),writeCandidate:x=>plans.push(x),writeOutcome:x=>rows.push(x),writeAnnual:x=>years.push(x)});
 assert.equal(cases.length,1);assert.equal(plans.length,chosen.length);assert.equal(rows.length,chosen.length*2);assert.equal(years.length,rows.filter(r=>r.status==='ok').length);
 assert.equal(g.ranked[0].delta,0);assert.ok(g.best.delta>=0);assert.ok(g.bestService.delta>=0);
 for(const p of plans)for(const row of p.features)for(const d of row)assert.ok(!('id' in d.equipment)&&!('name' in d.equipment));
 for(let r=0;r<2;r++){const ok=rows.filter(x=>x.replicate===r&&x.status==='ok');assert.equal(new Set(ok.map(x=>x.seed)).size,1);assert.ok(ok.every(x=>Math.abs(x.potentialRevenue-ok[0].potentialRevenue)<.001));}
});
test('brownfield baseline keeps asset, replacement and complement are distinct; impossible budget explicitly labelled',()=>{
 const c=make(),p=candidatePlans(c),keep=p[0],rf=p.find(x=>x.kind==='single'&&x.references?.includes('rfid_hand'));
 assert.ok(keep.plan.some(row=>row.some(d=>d.equipmentId.startsWith('installed-'))));
 c.profile.budget=0;c.profile.workingCapital=100;for(const w of c.profile.warehouses)for(const p of w.products)for(const k of Object.keys(p.tags))p.tags[k]=1;
 const rows=[];evaluateCase(c,[keep,rf],{days:15,repeats:1,writeOutcome:x=>rows.push(x)});
 assert.equal(rows[0].status,'ok');assert.equal(rows[1].status,'infeasible');assert.equal(rows[1].reasonCode,'budget-or-cash');assert.ok(!('delta' in rows[1]));
});
test('controlled sensitivity does not mutate equipment and reports feasibility',()=>{
 const c=make(),p=candidatePlans(c).find(x=>x.kind==='single'&&x.references?.includes('rfid_hand')),before=JSON.stringify(c.catalogue);
 const r=sensitivity(c,p,{days:30});assert.equal(r.length,9);assert.equal(JSON.stringify(c.catalogue),before);assert.equal(r[0].status,'ok');
});

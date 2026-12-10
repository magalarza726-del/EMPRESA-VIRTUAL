import test from 'node:test';
import assert from 'node:assert/strict';
import {referenceEquipment,REFERENCES,STRATEGIES,sampleEquipment,validateEquipment,availableEquipment,featureVector,tagKind,strategy} from '../src/v33/catalogue.js';
import {buildProfile,deployment,validatePlan} from '../src/v33/profile.js';
import {task,measurement,correctionEffort,selectedProducts,compatible} from '../src/v33/physics.js';
import {runEpisode,Enterprise} from '../src/v33/enterprise.js';
import {quoteTransition} from '../src/v33/transition.js';
import {keepPlan,samePlan,initialFeatures,pairedEvaluation} from '../src/v33/experiment.js';
import {cohort} from '../src/v32/experiment.js';
const cat=referenceEquipment(),eq=id=>cat.find(e=>e.id===id),seed=33;
const company={...cohort(10,seed)[0],budget:1e7,workingCapital:1e8,region:'EC',initialIri:0,renewableBudget:true,warehouseOverrides:[{staff:8,rackHeightM:9,routeDistanceM:80,droneAllowed:true},{staff:8,rackHeightM:9,routeDistanceM:80,droneAllowed:true},{staff:8,rackHeightM:9,routeDistanceM:80,droneAllowed:true}]};
const fresh=()=>buildProfile(company,{seed}),perfect=e=>({...e,readProbability:1,falsePositiveRate:0,metalPenalty:0,liquidPenalty:0,occlusionPenalty:0,relativeMeasurementError:0,availability:1,coverage:1});
const approx=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<=Math.max(tol,Math.abs(b)*1e-9),a+' != '+b);
test('23 historical configurations map to 22 equipment templates and 6 independent counting policies',()=>{
 assert.equal(REFERENCES.length,23);assert.equal(cat.length,22);assert.equal(Object.keys(STRATEGIES).length,6);
 assert.equal(REFERENCES.find(x=>x.id==='cycle').equipmentId,'manual');
 assert.equal(REFERENCES.find(x=>x.id==='manual').equipmentId,'manual');
 assert.notEqual(REFERENCES.find(x=>x.id==='cycle').strategy,REFERENCES.find(x=>x.id==='manual').strategy);
});
test('randomized equipment respects constraints and seed reproducibility',()=>{
 for(const base of cat)for(let i=0;i<50;i++){
  const a=sampleEquipment(base,seed,i,{mode:'random',region:'EC'});validateEquipment(a);
  assert.deepEqual(a,sampleEquipment(base,seed,i,{mode:'random',region:'EC'}));
  assert.ok(a.effectiveReadsPerSec<=a.nominalReadsPerSec);assert.equal(a.family,base.family);
 }
 assert.notEqual(sampleEquipment(eq('rfid_hand'),seed,1).price,sampleEquipment(eq('rfid_hand'),seed,2).price);
});
test('evidence-informed RFID equipment remains bounded and nominal is distinct from effective',()=>{
 for(let i=0;i<100;i++){const e=sampleEquipment(eq('rfid_hand'),seed,i,{mode:'evidence-informed'});assert.ok(e.rangeM>=2&&e.rangeM<=29);assert.ok(e.effectiveReadsPerSec>=.4&&e.effectiveReadsPerSec<=3);assert.ok(e.price>=541&&e.price<=6000);}
});
test('invalid equipment numbers and unsupported physical combinations are rejected',()=>{
 for(const patch of [{price:-1},{readProbability:1.1},{effectiveReadsPerSec:2000},{family:'unknown'},{platform:'portal',granularity:'unit'},{price:NaN}])assert.throws(()=>validateEquipment({...eq('rfid_hand'),...patch}));
});
test('market availability excludes unavailable, incompatible ERP and wrong-region products',()=>{
 const a=eq('rfid_hand');assert.deepEqual(availableEquipment([{...a,id:'a',region:'EC'},{...a,id:'b',region:'PE'},{...a,id:'c',available:false},{...a,id:'d',erpCompatible:false}], 'EC').map(e=>e.id),['a']);
});
test('manual and RFID use exactly same strategy workload; RFID can exploit parallel reading',()=>{
 const p=fresh(),w=p.warehouses[0],x={...w.products[0],stock:300,record:300,heightM:1};
 const t=task(perfect(eq('manual')),x,w),r=task(perfect(eq('rfid_hand')),x,w);
 assert.equal(t.reads,r.reads);assert.ok(r.operatorMinutes<t.operatorMinutes);
});
test('without discrepancies no correction or verification work is booked',()=>{
 const p=fresh(),w=p.warehouses[0],x={...w.products[0],stock:50,record:50,heightM:1,tags:{'rfid|unit':1}};
 const o=measurement(perfect(eq('rfid_hand')),x,w,()=>.5);
 assert.equal(o.measured,50);assert.deepEqual(correctionEffort(eq('rfid_hand'),x,o),{verification:0,correction:0});
});
test('missed RFID labels cannot be treated as true missing items without verification',()=>{
 const p=fresh(),w=p.warehouses[0],x={...w.products[0],stock:100,record:100,heightM:1,tags:{'rfid|unit':.5}};
 const e=perfect(eq('rfid_hand')),o=measurement(e,x,w,()=>.5);
 assert.equal(o.measured,50);assert.ok(o.requiresVerify);assert.ok(correctionEffort(e,x,o).verification>0);
});
test('case and pallet grain come from the SKU rather than a universal constant',()=>{
 const w=fresh().warehouses[0],p={...w.products[0],stock:120,pack:20,palletUnits:120};
 assert.equal(task(eq('drone_rfid'),p,w).grain,20);assert.equal(task(eq('scale_pallet'),p,w).grain,120);
});
test('locations and portals cannot magically count static stock',()=>{
 const w=fresh().warehouses[0],p=w.products[0];for(const id of ['rfid_gate','barcode_gate','ble','uwb','forklift','picklight'])assert.equal(measurement(eq(id),p,w,()=>.5).measured,null);
});
test('drone, weight and bulk compatibility are distinct',()=>{
 const w=fresh().warehouses[0],p={...w.products[0],bulk:false,uniformWeight:false};assert.equal(compatible(eq('drone_rfid'),p,{...w,droneAllowed:false}),false);
 assert.equal(compatible(eq('scale_bins'),p,w),false);assert.equal(compatible(eq('radar'),p,w),false);
 assert.equal(compatible(eq('radar'),{...p,bulk:true,levelMeasurable:true},w),true);
});
test('cycle and ABC cover all SKUs over repeated visits',()=>{
 const w=fresh().warehouses[0],d={activeFrom:0};
 for(const id of ['cycle','abc']){const seen=new Set();for(let day=0;day<365;day+=7)for(const x of selectedProducts(w,strategy(id),day,d))seen.add(x.i);assert.equal(seen.size,w.products.length);}
});
test('initial features do not encode equipment brand/name or hidden physical stock',()=>{
 const p=fresh(),a=eq('manual'),b={...a,id:'new-name',name:'unseen commercial model'};
 assert.deepEqual(featureVector(a),featureVector(b));
 const f=initialFeatures(p,[a],samePlan(p,a.id));
 assert.ok(!('stock' in f.warehouses[0].products[0]));assert.ok(!('id' in f.warehouses[0].proposed[0].equipment));
});
test('keeping installed equipment does not recharge sunk purchase or pre-existing labels',()=>{
 const p=fresh(),e=eq('rfid_hand');p.warehouses[0].installed=[{equipmentId:e.id,ageDays:100,strategy:strategy('cycle')}];
 for(const x of p.warehouses[0].products)x.tags[tagKind(e)]=1;
 const env=new Enterprise(p,{catalogue:cat,plan:keepPlan(p),days:30,seed});
 assert.equal(env.ledger.transition,0);assert.equal(env.ledger.trainingCost,0);assert.equal(env.w[0].devices[0].age,100);
});
test('replacement pays hardware, integration, tuition, removal net of salvage; labels shared only by compatible granularity',()=>{
 const p=fresh(),e=eq('rfid_hand'),b={...e,id:'rfid-other',price:3500,trainingFee:300};
 p.warehouses[0].installed=[{equipmentId:e.id,ageDays:100,strategy:strategy('cycle')}];
 for(const x of p.warehouses[0].products)x.tags[tagKind(e)]=1;
 const catalogue=[...cat,b],env=new Enterprise(p,{catalogue,plan:keepPlan(p),days:30,seed});
 const q=quoteTransition(env.w[0],[deployment(b.id)],env.equipment);
 assert.equal(q.tagCost,0);assert.ok(q.salvage>0);assert.equal(q.hardware,b.price+b.integration);approx(q.net,q.hardware+q.tuition+q.removal-q.salvage);
 const r=runEpisode(p,[[deployment(b.id)],[],[]],{catalogue,days:60,seed});assert.ok(r.ledger.transition>0&&r.ledger.trainingCost>=300);
});
test('impossible budget is explicitly infeasible, not silently treated as no investment',()=>{
 const p=fresh();p.budget=0;p.workingCapital=100;
 const plan=samePlan(p,'rfid_hand');assert.throws(()=>runEpisode(p,plan,{catalogue:cat,days:30,seed}),/Infeasible transition/);
 assert.equal(pairedEvaluation(p,cat,plan,{days:30,seed}).status,'infeasible');
});
test('identical specifications yield identical paired financial and inventory outcomes despite model name',()=>{
 const p=fresh(),e=eq('rfid_hand'),b={...e,id:'other',name:'Other brand'},catalogue=[e,b],days=60;
 const a=runEpisode(p,samePlan(p,e.id),{catalogue,days,seed}),z=runEpisode(p,samePlan(p,b.id),{catalogue,days,seed});
 approx(a.decisionNpv,z.decisionNpv);approx(a.iri,z.iri);assert.deepEqual(a.metrics,z.metrics);assert.deepEqual(a.ledger,z.ledger);
});
test('all 23 reference configurations conserve units/cash and have matched demand in a short run',()=>{
 const p=fresh();for(const w of p.warehouses)for(const [i,x] of w.products.entries()){x.bulk=i===0;x.levelMeasurable=i===0;x.uniformWeight=true;x.regularGeometry=true;}const options={catalogue:cat,days:60,seed},baseline=runEpisode(p,keepPlan(p),options);
 for(const x of REFERENCES){
  const plan=samePlan(p,x.equipmentId,x.strategy),r=runEpisode(p,plan,options);
  assert.equal(r.conservation,0,x.id);approx(r.cashResidual,0,.001);approx(r.potentialRevenue,baseline.potentialRevenue);assert.ok(Number.isFinite(r.decisionNpv),x.id);
  for(const y of r.annual){assert.ok(Number.isFinite(y.iri));assert.ok(Number.isFinite(y.cashFlowNpv));}
 }
});
test('two compatible equipment variants can coexist; tag infrastructure is not repurchased',()=>{
 const p=fresh(),a=eq('rfid_hand'),b={...a,id:'second',price:3000},catalogue=[a,b];
 const plan=[[deployment(a.id),deployment(b.id)],[],[]],env=new Enterprise(p,{catalogue,days:30,seed,plan});
 const q=env.actions[0].quote;assert.equal(q.install.length,2);
 assert.ok(q.tagCost<=p.warehouses[0].products.reduce((n,x)=>n+x.stock*a.tagPrice,0)+1e-6);
 assert.equal(env.w[0].devices.length,2);
});
test('equipment lifespan renewal and 10-year annual accounting reconcile',()=>{
 const p=fresh(),a={...eq('rfid_hand'),lifeYears:1},catalogue=[a],days=3650;
 const r=runEpisode(p,samePlan(p,a.id),{catalogue,days,seed});
 assert.equal(r.annual.length,10);assert.ok(r.actions.filter(x=>x.action==='transition').length>3);approx(r.annual.reduce((n,y)=>n+y.cashFlowNpv,0),r.cashFlowNpv);
});

test('supplier pre-labels avoid repeated RFID label charges',()=>{
 const p=fresh(),e=eq('rfid_hand'),key=tagKind(e);
 for(const w of p.warehouses)for(const x of w.products){x.bulk=false;x.tags[key]=1;x.supplierTags[key]=1;}
 const labelled=runEpisode(p,samePlan(p,e.id),{catalogue:cat,days:60,seed});
 assert.equal(labelled.metrics.tagCost,0);
 const q=structuredClone(p);for(const w of q.warehouses)for(const x of w.products)x.supplierTags[key]=0;
 const unlabelled=runEpisode(q,samePlan(q,e.id),{catalogue:cat,days:60,seed});
 assert.ok(unlabelled.metrics.tagCost>0);
});
test('common adaptive staff decisions reconcile and do not use equipment identity',()=>{
 const p=fresh(),e=eq('rfid_hand'),b={...e,id:'another',name:'Another'},catalogue=[e,b];
 const opts={catalogue,days:120,seed,workforce:'adaptive-common'};
 const a=runEpisode(p,samePlan(p,e.id),opts),z=runEpisode(p,samePlan(p,b.id),opts);
 approx(a.decisionNpv,z.decisionNpv);assert.deepEqual(a.metrics,z.metrics);
 assert.ok(a.metrics.hires+a.metrics.releases>0);assert.equal(a.conservation,0);approx(a.cashResidual,0,.001);
});

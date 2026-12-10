import test from 'node:test';
import assert from 'node:assert/strict';
import {makeBase,configure} from '../src/v401/design.js';
import {combinedDetection,task,measurement,correctionEffort} from '../src/v401/read-model.js';
import {plansFor,runCase} from '../src/v401/experiment.js';
import {runEpisode} from '../src/v401/enterprise.js';
import {runEpisode as oldRun} from '../src/v35/enterprise.js';
import {keepPlan} from '../src/v33/experiment.js';
const base=makeBase(5,401026,'random'),near=(a,b)=>assert.ok(Math.abs(a-b)<=Math.max(.001,Math.abs(b)*1e-9),a+' != '+b);
test('ablation controls preserve demand and old input; manual not universally zero; sector mixture is bounded',()=>{
 const before=JSON.stringify(base);
 const variants=Array.from({length:8},(_,i)=>configure(makeBase(i,401026,'random'),'T1'));
 assert.ok(variants.some(c=>c.catalogue.some(e=>e.family==='manual'&&e.price>0)));
 assert.ok(variants.every(c=>c.catalogue.filter(e=>e.family==='manual').every(e=>e.annualMaintenance>0)));
 const a=configure(base,'T3');
 for(const [i,w] of a.profile.warehouses.entries())for(const [j,p] of w.products.entries()){
  assert.equal(p.demand,base.profile.warehouses[i].products[j].demand);
  assert.equal(p.stock,base.profile.warehouses[i].products[j].stock);
  assert.ok(p.metalFraction+p.liquidFraction<=1.1);
 }
 assert.equal(JSON.stringify(base),before);
});
test('repeat read union monotonic but persistent misses remain; paid extra dwell; targeted corrections not full stock oracle',()=>{
 assert.equal(combinedDetection(0),0);assert.equal(combinedDetection(1),1);
 assert.ok(combinedDetection(.97)>.97&&combinedDetection(.97)<1);
 const e={...base.catalogue.find(e=>e.referenceId==='rfid_hand'),rangeM:100,readProbability:.999,falsePositiveRate:0,metalPenalty:0,liquidPenalty:0,occlusionPenalty:0};
 const w=base.profile.warehouses[0],p={...w.products[0],stock:100,record:90,heightM:1,tags:{'rfid|unit':1}};
 assert.ok(task(e,p,w,{readModel:true}).operatorMinutes>task(e,p,w,{}).operatorMinutes);
 const o=measurement(e,p,w,()=>.5,1,true);
 assert.ok(o.targeted);assert.ok(o.measured<=p.stock);
 const q=correctionEffort(e,p,o,true);
 assert.ok(q.targeted&&q.verification>0&&q.verification<100*(1/.22+4)/60);
 const low=measurement({...e,readProbability:.5},p,w,()=>.5,1,true);
 assert.equal(low.targeted,false);assert.ok(correctionEffort(e,p,low,true).verification>0);
});
test('corrected engine with all flags off reproduces original financial and physical results',()=>{
 const opts={catalogue:base.catalogue,days:30,seed:999,workforce:'fixed'};
 const plans=plansFor(base),p=plans.find(x=>x.id==='rfid_hand');
 for(const plan of [keepPlan(base.profile),p.plan]){
  const x=oldRun(base.profile,plan,opts),y=runEpisode(base.profile,plan,opts);
  near(x.decisionNpv,y.decisionNpv);near(x.iri,y.iri);near(x.service,y.service);assert.deepEqual(x.ledger,y.ledger);
 }
});
test('all correction arms reconcile, retain paired demand, distinguish unavailable from losses, and include fleets',()=>{
 const rows=[],s=runCase(base,{days:30,repeats:1,write:r=>rows.push(r)});
 assert.equal(rows.length,s.attempted);assert.equal(s.ok+s.infeasible,s.attempted);
 assert.ok(rows.some(r=>r.arm==='T5'&&r.plan==='rfid_hand+drone_rfid'));
 assert.ok(rows.some(r=>r.arm==='T5'&&r.plan==='rfid_hand-fleet2'));
 const ok=rows.filter(r=>r.status==='ok');assert.ok(ok.length>30);
 for(const r of ok){assert.equal(r.conservation,0);assert.ok(Number.isFinite(r.value));assert.equal(r.annual.length,1);near(r.potentialRevenue,ok[0].potentialRevenue);}
 for(const arm of ['T0','T1','T2','T3','T4','T5','T6'])assert.ok(ok.some(r=>r.arm===arm&&r.plan==='keep'&&r.delta===0));
});

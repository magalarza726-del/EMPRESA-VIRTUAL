import test from 'node:test';
import assert from 'node:assert/strict';
import {makeBase,configure} from '../src/v401/design.js';
import {plansFor} from '../src/v401/experiment.js';
import {runEpisode as oldRun} from '../src/v401/enterprise.js';
import {runEpisode} from '../src/v402/enterprise.js';
import {probability,beginScan,nextScan,observation,shouldRepeat,evidence,verification,extraTask,POLICIES} from '../src/v402/read-model.js';
import {runCase} from '../src/v402/experiment.js';
const base=makeBase(5,401026,'random'),c=configure(base,'T5'),w=c.profile.warehouses[0],p={...w.products[0],stock:100,record:100,heightM:1,tags:{'rfid|unit':1}},e={...c.catalogue.find(e=>e.referenceId==='rfid_hand'),rangeM:100,readProbability:1,falsePositiveRate:0,metalPenalty:0,liquidPenalty:0,occlusionPenalty:0};
test('no duplicate detection, no unnecessary pass on perfect agreement, repeat time positive',()=>{
 const s=beginScan(e,p,w,()=>.5),o=observation(s);assert.equal(o.measured,100);assert.equal(shouldRepeat(o,e,100),false);
 nextScan(s,()=>.5);nextScan(s,()=>.5);assert.equal(observation(s).measured,100);assert.throws(()=>nextScan(s,()=>.5));
 assert.ok(probability(.9,3)>.9&&probability(.9,3)<1);assert.ok(extraTask(e,p,w).operatorMinutes>0);
});
test('repeat scan cannot gain more distinct tags than existing; evidence ignores hidden stock',()=>{
 const s=beginScan({...e,readProbability:.7},p,w,()=>.4);const first=observation(s).measured;nextScan(s,()=>.4);nextScan(s,()=>.4);assert.ok(observation(s).measured>=first&&observation(s).measured<=100);
 const o={measured:97,grain:1,tagFraction:1,probability:.97,passes:2};
 assert.deepEqual(evidence(o,e,100),evidence({...o,stock:9999},e,100));
 assert.equal(verification(e,p,o,POLICIES.R5).defer,true);
 assert.equal(verification(e,{...p,readDeferrals:2},o,POLICIES.R5).defer,false);
 assert.ok(verification(e,{...p,readDeferrals:2},o,POLICIES.R5).verification>0);
});
test('old T5 engine reproduces exactly under R0; common recount independent of reader',()=>{
 const plan=plansFor(base).find(x=>x.id==='rfid_hand').plan,opts={catalogue:c.catalogue,days:30,seed:999,workforce:'fixed',scenario:{...c.correction.flags,readPolicy:POLICIES.R0}};
 const a=oldRun(c.profile,plan,opts),b=runEpisode(c.profile,plan,opts);
 assert.equal(a.decisionNpv,b.decisionNpv);assert.deepEqual(a.ledger,b.ledger);
 const o={measured:98,requiresVerify:true};assert.equal(verification(e,p,o,POLICIES.R2).verification,verification({...e,verifySeconds:900},p,o,POLICIES.R2).verification);
});
test('all seven policies preserve paired demand and reconcile with real paid time',()=>{
 const rows=[],s=runCase(5,{days:30,repeats:1,write:r=>rows.push(r)});
 assert.equal(rows.length,s.attempted);assert.equal(s.attempted,s.ok+s.infeasible);
 const ok=rows.filter(r=>r.status==='ok');assert.ok(ok.length>20);
 for(const r of ok){assert.equal(r.conservation,0);assert.ok(Math.abs(r.potentialRevenue-ok[0].potentialRevenue)<.001);assert.equal(r.annual.length,1);if(r.arm!=='R0'){assert.ok(r.metrics.rfidPasses>=r.metrics.rfidSessions);assert.ok(r.metrics.rfidPasses<=3*r.metrics.rfidSessions);}}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {staffingYear,canRecruit,recordStaffChange,verifyStaffing} from '../src/v402/staffing.js';
import {adjustStaff} from '../src/v402/operations.js';
import {design,ARMS,COUNT} from '../src/scientific/labor528.js';
import {runSchedule} from '../src/scientific/temporal.js';
function mock(rate){
 const last={periodDays:30,pickMinutes:1e6};
 const w=[{id:0,staff:5,last,trainingLevel:0,devices:[],trainingRemaining:0},{id:1,staff:5,last,trainingLevel:0,devices:[],trainingRemaining:0}];
 return {day:0,w,workforce:'adaptive-common',scenario:{annualHireRate:rate},profile:{laborCost:10,discountRate:.08,laborPolicy:{minStaff:1,targetUtilization:.8,shiftMinutes:480,pickMinutesPerUnit:1,hireHours:40,releaseHours:20}},cash:1e9,metrics:{hires:0,releases:0},actions:[],logCost(){},discounted:0,yearNpv:0,cashFlowNpv:0,yearCashNpv:0};
}
test('annual quota is shared by all warehouses and gross hires cannot be refunded by releases',()=>{
 const e=mock(.2);adjustStaff(e,e.w[0]);e.day=30;
 adjustStaff(e,e.w[0]);adjustStaff(e,e.w[1]);
 assert.deepEqual(e.w.map(w=>w.staff),[6,6]);
 e.day=60;adjustStaff(e,e.w[1]);assert.equal(e.w[1].staff,6);
 e.w[0].last={periodDays:30,pickMinutes:0};adjustStaff(e,e.w[0]);
 e.w[0].last={periodDays:30,pickMinutes:1e6};e.day=90;adjustStaff(e,e.w[0]);
 assert.equal(e.w[0].staff,5);assert.equal(e.staffingAudit[0].blocked,2);
 e.day=365;adjustStaff(e,e.w[0]);assert.equal(e.w[0].staff,6);
 assert.deepEqual(verifyStaffing(e).map(r=>[r.initialStaff,r.quota,r.hires,r.releases,r.blocked,r.endingStaff]),[[10,2,2,1,2,11],[11,2,1,0,0,12]]);
});
test('integer cap, zero hiring, unbounded control and invalid rate',()=>{
 for(const [rate,quota] of [[.05,0],[.1,1],[0,0],[null,null]]){
  const e=mock(rate),r=staffingYear(e);assert.equal(r.quota,quota);assert.equal(canRecruit(r),quota!==0);
  if(quota!==0){recordStaffChange(r,1);assert.equal(r.hires,1);}
 }
 assert.throws(()=>staffingYear(mock(-.1)),/Invalid annual hire rate/);
 const e=mock(.2);e.workforce='fixed';assert.throws(()=>staffingYear(e),/requires adaptive/);
 const no=mock(.2);delete no.scenario.annualHireRate;assert.equal(staffingYear(no),null);
});
test('L0 is exactly equivalent to original adaptive-common in economic and labor outcomes',()=>{
 const {c,library}=design(0);
 const o={years:1,seed:528026,workforce:'adaptive-common',diagnostics:true};
 const a=runSchedule(c,library,['keep'],o),b=runSchedule(c,library,['keep'],{...o,scenario:{name:'reference',schedule:'flat',annualHireRate:null}});
 for(const k of ['decisionNpv','cashFlowNpv','service','iri','ledger','metrics','annual','potentialRevenue'])assert.deepEqual(a[k],b[k]);
 assert.ok(b.staffing);assert.equal(a.staffing,undefined);
});
test('paired 1000-company cohort actual availability, same three warehouses and valid controls',()=>{
 assert.equal(COUNT,1000);assert.deepEqual(ARMS.map(x=>x.rate),[null,.2,.1,.05,0]);
 const ids=new Set();
 for(let i=0;i<COUNT;i++){
  const {c,library}=design(i);
  assert.equal(c.profile.warehouses.length,3);
  assert.ok(!ids.has(c.companyId));ids.add(c.companyId);
  assert.equal(new Set(library.map(x=>x.id)).size,library.length);
  assert.ok(library.some(x=>x.id==='keep'));
 }
});

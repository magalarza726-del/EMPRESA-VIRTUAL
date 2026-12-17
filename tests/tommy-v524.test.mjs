import test from 'node:test';
import assert from 'node:assert/strict';
import {deterministicCase,near} from '../src/scientific/audit.js';
import {runSchedule,payback,validateSchedule,metrics,networkCase,actions} from '../src/scientific/temporal.js';
import {referenceEquipment,strategy} from '../src/v33/catalogue.js';
import {derive} from '../src/v43/design.js';
test('payback defined without terminal liquidation',()=>{
 assert.equal(payback([-10,12,-1]),2);assert.equal(payback([-10,5,1]),null);assert.equal(payback([0,0]),0);assert.equal(payback([-10,11,-5,8]),4);
});
test('continuous two-year state and discounted annual transition accounting',()=>{
 const c=deterministicCase(),p=c.profile;const e={...referenceEquipment().find(e=>e.id==='manual'),id:'test-v524-manual',region:p.region,price:100,integration:20,trainingFee:10,trainingHoursPerWorker:0,installDays:0,annualMaintenance:0,annualLicense:0,scanPrice:0,tagPrice:0,lifeYears:30,removalCost:0,salvageFraction:.2};
 c.catalogue.push(e);const lib=[{id:'keep',changes:[]},{id:'manual',changes:[{site:0,equipmentId:e.id,strategy:strategy('none')}]}];
 const opts={years:2,seed:123,workforce:'fixed'},b=runSchedule(c,lib,['keep','keep'],opts),s=runSchedule(c,lib,['keep','manual'],opts);
 near(s.cashFlowNpv-b.cashFlowNpv,-130/(1+p.discountRate),'year-two acquisition PV',.001);
 near(s.annual[0].cashFlowNpv,b.annual[0].cashFlowNpv,'identical first year',.001);
 assert.equal(s.annual[1].transitions,120);assert.equal(s.annual[1].training,10);
 assert.equal(s.annual[1].warehouses[0].devices[0].age,365);
 assert.equal(s.planned[1].startDay,365);
 assert.throws(()=>validateSchedule(['keep'],lib,2));
});
test('variable sites preserve topology totals, valid action sites',()=>{
 const {c,controls}=networkCase({seed:524026,index:6,sites:7,business:'wholesale'});
 assert.equal(c.profile.warehouses.length,7);near(controls.originalTotals.units,controls.after.units,'units');
 assert.ok(actions(c).every(a=>a.changes.every(d=>d.site>=0&&d.site<7)));
});
test('forecast and evaluation seed namespaces',()=>assert.notEqual(derive(525026,524026,'test',0,'v524-events',0),derive(526026,524026,'test',0,'v524-events',0)));

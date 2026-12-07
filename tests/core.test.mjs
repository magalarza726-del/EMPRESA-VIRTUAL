import test from "node:test";
import assert from "node:assert/strict";
import {generateCompanies,simulate,baselineComparison} from "../src/engine.js";
import {makeCatalogue,mixWithinBudget} from "../src/catalog.js";
import {FEATURES,START_WEIGHTS,featureVector,selectByWeights,updateBeta,formulaString} from "../src/selection.js";
import {trainEvolution,trainBayes,trainBandit,validateModel} from "../src/trainer.js";
import {parseCSV,inferDemandCSV,flattenCSV} from "../src/data.js";
const companies=generateCompanies(1000,2026),catalogue=makeCatalogue();

test("1000 profiles: exact 600/200/200 partition",()=>{
 assert.equal(companies.length,1000);
 assert.equal(companies.filter(x=>x.split==="train").length,600);
 assert.equal(companies.filter(x=>x.split==="validation").length,200);
 assert.equal(companies.filter(x=>x.split==="test").length,200);
 assert.ok(companies.every(x=>x.source==="synthetic"));
});
test("generators are deterministic, with different company budgets",()=>{
 assert.deepEqual(generateCompanies(10,2026),generateCompanies(10,2026));
 assert.notDeepEqual(generateCompanies(10,2026),generateCompanies(10,2027));
 assert.notEqual(companies[0].budget,companies[1].budget);
});
test("technology catalogue schema and budget guards",()=>{
 assert.ok(catalogue.length>=20);
 for(const t of catalogue){
   for(const k of ["frequencyDays","accuracy","latencyDays","coverage","granularity","correction","capex"])assert.ok(k in t,k);
   assert.ok(t.accuracy>=0&&t.accuracy<=1);
   assert.ok(t.coverage>=0&&t.coverage<=1);
 }
 assert.deepEqual(mixWithinBudget(["rfid_gate"],catalogue,companies[0],0,90),[]);
});
test("simulation deterministic, financially finite, has real and recorded states",()=>{
 const opts={company:companies[10],catalogue,days:70,skuLimit:15,seed:17,technologyIds:["cycle"]};
 const a=simulate(opts),b=simulate(opts);
 assert.deepEqual(a,b);
 assert.ok(a.metrics.unitsDemanded>=a.metrics.unitsSold);
 assert.ok(a.iriMAE>=0&&Number.isFinite(a.profit));
 assert.ok(a.serviceLevel>=0&&a.serviceLevel<=1);
 assert.equal(a.history.at(-1).day,70);
});
test("transaction errors separate physical and ERP quantities",()=>{
 const firm={...companies[25],errorRate:.7,shrinkRate:.03,budget:20000};
 const v=simulate({company:firm,days:65,skuLimit:15,technologyIds:[],seed:17,includeProducts:true});
 assert.ok(v.iriMAE>0);
 assert.ok(v.observedProducts.some(p=>p.physical!==p.recorded));
});
test("monitoring produces observations and is refused if over budget",()=>{
 const firm={...companies[25],budget:70000,errorRate:.12,shrinkRate:.01};
 const v=simulate({company:firm,catalogue,days:60,skuLimit:16,technologyIds:["rfid_shelf"],seed:20});
 assert.ok(v.technologyIds.includes("rfid_shelf"));
 assert.ok(v.metrics.observations>0&&v.cost.monitoring>0);
 const blocked=simulate({company:firm,catalogue,days:60,skuLimit:16,budget:100,technologyIds:["rfid_shelf"],seed:20});
 assert.deepEqual(blocked.technologyIds,[]);
});
test("baseline alternatives share seeds and number six",()=>{
 const out=baselineComparison(companies[15],catalogue,{days:40,skuLimit:9,seed:123});
 assert.equal(out.length,6);
 assert.ok(out.every(x=>x.seed===123&&x.days===40));
});
test("feature weights and calibration are interpretable",()=>{
 const t=catalogue.find(x=>x.id==="rfid_hand");
 assert.equal(FEATURES.length,12);
 assert.equal(START_WEIGHTS.length,12);
 assert.equal(featureVector(t,companies[1]).length,12);
 assert.ok(selectByWeights(companies[1],catalogue,START_WEIGHTS).length<=2);
 assert.ok(formulaString(START_WEIGHTS).includes("U(j|empresa)"));
 assert.deepEqual(updateBeta({a:2,b:3},5,1),{a:7,b:4});
});
test("local CSV extraction does not infer hidden IRI",()=>{
 const rows=parseCSV("Store,Item,Date,Sales\nA,SKU1,2026-01-01,14\nA,SKU1,2026-01-02,16\n");
 const x=inferDemandCSV(rows);
 assert.equal(x.storeCount,1);assert.equal(x.series[0].meanDemand,15);
 assert.match(x.disclaimer,/no/i);
 assert.ok(flattenCSV([{a:1,b:"hello"}]).includes("hello"));
});
test("evolution, Bayes, contextual bandit train and evaluate",async()=>{
 const testCompanies=generateCompanies(40,200),opts={companies:testCompanies,catalogue,generations:2,population:4,scenarios:2,days:20,skuLimit:6,seed:200};
 for(const fn of [trainEvolution,trainBayes,trainBandit]){
   const result=await fn(opts);
   assert.equal(result.history.length,2);
   assert.ok(result.model&&["evolution","bayes","bandit"].includes(result.model.mode));
   const v=await validateModel({...opts,model:result.model,split:"test",sampleLimit:4});
   assert.ok(v.sampleSize>0);
   assert.ok(Number.isFinite(v.summary.model.iri.mean));
 }
});

test("same demand shock sequence across monitoring strategies",()=>{
 const firm={...companies[22],budget:100000,errorRate:.3};
 const params={company:firm,catalogue,seed:321,days:110,skuLimit:22};
 const unmonitored=simulate({...params,technologyIds:[]});
 const monitored=simulate({...params,technologyIds:["manual","rfid_shelf"]});
 assert.equal(unmonitored.metrics.unitsDemanded,monitored.metrics.unitsDemanded);
});
test("profit uses COGS rather than treating inventory purchases as expenses twice",()=>{
 const x=simulate({company:companies[18],catalogue,seed:123,days:42,skuLimit:12,technologyIds:["cycle"]});
 const expected=x.revenue-x.cost.goodsSold-x.cost.holding-x.cost.shortage-x.cost.monitoring-x.cost.correction-x.cost.shrink;
 assert.ok(Math.abs(x.profit-expected)<0.05);
 assert.ok(Number.isFinite(x.cashFlow));
 assert.ok(x.endingInventoryValue>=0);
});
test("fixed sensor blind spots persist, while rotating cycle counting covers new products",()=>{
 const firm={...companies[23],budget:100000};
 const base=catalogue.find(t=>t.id==="cycle");
 const t={...base,id:"test-fixed",family:"vision",coverage:.22,frequencyDays:1,accuracy:1,latencyDays:0,capex:0,dailyCost:0,scanCost:0};
 const fixed=simulate({company:firm,catalogue:[t],days:60,skuLimit:60,seed:17,technologyIds:["test-fixed"]});
 const rotated=simulate({company:firm,catalogue:[{...t,id:"test-cycle",family:"audit"}],days:60,skuLimit:60,seed:17,technologyIds:["test-cycle"]});
 assert.ok(fixed.coveredFraction<.45);
 assert.ok(rotated.coveredFraction>.95);
});
test("perfect immediate unit counting drives end-of-day IRI to zero",()=>{
 const firm={...companies[33],budget:100000,errorRate:.5,shrinkRate:.03};
 const t={...catalogue.find(x=>x.id==="manual"),id:"perfect",accuracy:1,coverage:1,frequencyDays:1,latencyDays:0,
   capex:0,dailyCost:0,scanCost:0,tagCost:0,correction:"automatic"};
 const x=simulate({company:firm,catalogue:[t],days:45,skuLimit:14,seed:10,technologyIds:["perfect"]});
 assert.equal(x.iriMAE,0);
 assert.equal(x.countAccuracy,1);
 assert.equal(x.coveredFraction,1);
});
test("non-correcting error-prevention technology may be selected",()=>{
 const firm={...companies[22],budget:100000};
 const t=catalogue.find(x=>x.id==="picklight");
 assert.ok(t.prevention>0);
 const ids=selectByWeights(firm,[t],START_WEIGHTS,{days:100});
 assert.deepEqual(ids,["picklight"]);
});


test("stress factors change economics without changing demand shock schedule",()=>{
 const firm={...companies[25],budget:150000};
 const params={company:firm,catalogue,days:90,skuLimit:25,seed:37,technologyIds:["manual","cycle"]};
 const a=simulate(params);
 const b=simulate({...params,scenario:{id:"cost-stress",laborMultiplier:8,monitoringCostMultiplier:2}});
 assert.equal(a.metrics.unitsDemanded,b.metrics.unitsDemanded);
 assert.ok(b.cost.monitoring>a.cost.monitoring);
 assert.ok(b.profit<a.profit);
});
test("no-monitoring baseline is invariant under technology cost/accuracy stress",()=>{
 const firm=companies[15],params={company:firm,catalogue,days:45,skuLimit:20,seed:41,technologyIds:[]};
 const a=simulate(params);
 const b=simulate({...params,scenario:{monitoringCostMultiplier:7,accuracyMultiplier:0.2,coverageMultiplier:0.1}});
 assert.equal(a.profit,b.profit);
 assert.equal(a.iriMAE,b.iriMAE);
});
test("audit capacity is bounded by staff-time and correction rate is not magically unlimited",()=>{
 const firm={...companies[3],scale:"Pequeña",skuCount:300,budget:200000};
 const t={...catalogue.find(x=>x.id==="manual"),frequencyDays:1};
 const r=simulate({company:firm,catalogue:[t],days:1,skuLimit:250,seed:12,technologyIds:["manual"],
  scenario:{inspectionCapacityMultiplier:0.2}});
 assert.ok(r.metrics.observations<250);
});

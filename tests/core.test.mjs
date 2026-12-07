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

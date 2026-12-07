import test from "node:test";
import assert from "node:assert/strict";
import {generateCompanies} from "../src/engine.js";
import {makeCatalogue} from "../src/catalog.js";
import {runAutoBatch,batchCohorts,portfolioCandidates,feasiblePortfolio,pickBatchStrategy} from "../src/batch.js";

const companies=generateCompanies(1000,2026),catalogue=makeCatalogue();
const opts={companies,catalogue,seed:2026,days:3,skuLimit:2,generations:1,population:4,scenarios:2,portfolioSample:2,portfolioPairs:3};

test("auto mode enforces all 1000 companies and reserved 600/200/200 cohorts",async()=>{
 const result=await runAutoBatch(opts);
 assert.equal(result.counts.total,1000);
 assert.deepEqual(result.counts,{train:600,validation:200,test:200,total:1000});
 assert.equal(result.rankedValidation.length,5);
 assert.deepEqual(result.rankedValidation.map(x=>x.method).sort(),["bandit","bayes","evolution","none","portfolio"].sort());
 assert.equal(result.summary.total.n,1000);
 const all=["train","validation","test"].flatMap(x=>result.results[x].rows);
 assert.equal(new Set(all.map(x=>x.company)).size,1000);
 assert.equal(all.filter(x=>x.split==="test").length,200);
 assert.ok(all.every(x=>Number.isFinite(x.profit)&&Number.isFinite(x.iriMAE)));
 assert.ok(all.every(x=>typeof x.technologyIds==="string"));
 assert.ok(result.counts.total===companies.length);
});
test("portfolio search proposes singles, hybrids, and no-monitoring baseline",()=>{
 const options=portfolioCandidates(catalogue,2026,10);
 assert.ok(options.some(x=>x.length===0));
 assert.ok(options.some(x=>x.length===1));
 assert.ok(options.some(x=>x.length===2));
 assert.ok(feasiblePortfolio([],companies[0],catalogue,3));
 assert.equal(feasiblePortfolio(["rfid_shelf"],companies[0],catalogue,3),false);
});
test("the champion cannot be selected using held-out test company performance",async()=>{
 // Alter only the sealed test firms. The chosen agent and validation ranking must stay unchanged.
 const first=await runAutoBatch(opts);
 const changed=companies.map(c=>c.split!=="test"?c:{...c,sector:"NEW TEST SECTOR",demandIndex:c.demandIndex*7,
   budget:10,errorRate:0.4,shrinkRate:0.12});
 const second=await runAutoBatch({...opts,companies:changed});
 assert.equal(second.selected,first.selected);
 assert.deepEqual(second.rankedValidation,first.rankedValidation);
 assert.equal(second.counts.test,200);
});

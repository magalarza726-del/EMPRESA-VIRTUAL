import test from "node:test";
import assert from "node:assert/strict";
import {generateCalibratedCompanies,POPULATION_SHARES,SAMPLE_SHARES,CENSUS_SUSB_2022} from "../src/calibration.js";
import {makeCatalogue} from "../src/catalog.js";
import {technologyEvidenceAudit} from "../src/evidence.js";
import {analyzeTechnologyTrialCSV} from "../src/technology-trials.js";
import {summarizeExperiment,wilsonInterval} from "../src/statistics.js";
import {makeScientificPdf,pdfFileName} from "../src/pdf.js";
import {runAutoBatch} from "../src/batch.js";

const firms=generateCalibratedCompanies(10000,2026);
const tech=makeCatalogue();
test("10000 synthetic enterprises: exact 6000/2000/2000, deterministic and provenance-rich",()=>{
 assert.equal(firms.length,10000);assert.equal(new Set(firms.map(x=>x.id)).size,10000);
 const split=k=>firms.filter(c=>c.split===k).length;
 assert.deepEqual([split("train"),split("validation"),split("test")],[6000,2000,2000]);
 assert.deepEqual(generateCalibratedCompanies(3,2026),firms.slice(0,3));
 assert.ok(firms.every(c=>c.source==="synthetic-susb-size-stratified"&&c.calibration?.source==="Census SUSB 2022"));
 assert.ok(firms.every(c=>c.populationWeight>0));
});
test("size weights recover official aggregate shares within sampling noise",()=>{
 for(const [scale,share] of Object.entries(POPULATION_SHARES)){
  const sampleCount=firms.filter(x=>x.scale===scale).length;
  assert.ok(Math.abs(sampleCount/10000-SAMPLE_SHARES[scale])<.025);
  const mass=firms.filter(x=>x.scale===scale).reduce((sum,c)=>sum+c.populationWeight,0);
  assert.ok(Math.abs(mass/10000-share)<.045);
 }
 assert.equal(CENSUS_SUSB_2022.year,2022);
});
test("seven technology parameters audited and no numerical false verification",()=>{
 const a=technologyEvidenceAudit(tech);
 assert.equal(a.catalogueCount,24);assert.equal(a.totalAuditedFields,168);
 assert.equal(a.numericalValuesEmpiricallyVerified,0);
 assert.ok(a.rows.some(x=>x.sourceIds.includes("impinj")));
 assert.ok(a.rows.every(x=>Object.values(x.factors).every(y=>y.validated===false)));
});
test("field trial measurements calculate actual count agreement and coverage",()=>{
 const rows=[
 {technology:"rfid_hand",sku:"a",physicalQty:"10",observedQty:"10",observed:"1",eligible:"1",observedAt:"2026-01-01T00:00:00Z",erpAt:"2026-01-01T01:00:00Z",costPerObservation:"0.3",granularity:"unit",correction:"manual"},
 {technology:"rfid_hand",sku:"b",physicalQty:"10",observedQty:"9",observed:"1",eligible:"1",observedAt:"2026-01-02T00:00:00Z",erpAt:"2026-01-02T02:00:00Z",costPerObservation:"0.3",granularity:"unit",correction:"manual"},
 {technology:"rfid_hand",sku:"c",physicalQty:"10",observedQty:"",observed:"0",eligible:"1",observedAt:"",erpAt:"",costPerObservation:"",granularity:"unit",correction:"manual"}
 ];
 const a=analyzeTechnologyTrialCSV(rows).technologies[0];
 assert.equal(a.observed,2);assert.equal(a.eligible,3);assert.equal(a.correct,1);
 assert.equal(a.accuracy,.5);assert.ok(Math.abs(a.coverage-2/3)<1e-6);
 assert.equal(a.frequencyDays,1);assert.ok(Math.abs(a.latencyDays-.0625)<1e-6);
 assert.equal(a.validationStatus,"insufficient-sample");
 assert.ok(a.coverageCI.low>=0&&a.coverageCI.high<=1);
});
test("stratified bootstrap reproducible with paired gains and IRI deltas",()=>{
 const rows=Array.from({length:80},(_,i)=>({
  scale:i%3?"Pequeña":"Grande",sector:"R",improvement:1+i*.01,profitDelta:100+i,
  iriDelta:-.4-i*.01,serviceDelta:.001,populationWeight:i%3?1.2:.4
 }));
 const a=summarizeExperiment(rows,2026),b=summarizeExperiment(rows,2026);
 assert.deepEqual(a,b);assert.ok(a.intervals.improvement.low<a.intervals.improvement.high);
 assert.ok(a.intervals.iriDelta.high<0);assert.equal(a.wins,80);
 assert.equal(a.iriImprovedCount,80);assert.ok(wilsonInterval(80,80).low>0);
});
test("PDF is valid, six pages, includes synthetic-data warning",()=>{
 const batch={selected:"portfolio",counts:{train:6000,validation:2000,test:2000,total:10000},
  companyCount:10000,days:30,skuLimit:12,seed:2026,version:"2.0.0",
  analysis:{test:summarizeExperiment([{scale:"Pequeña",sector:"Retail",improvement:1,profitDelta:1,iriDelta:-2,serviceDelta:0,populationWeight:1}])},
  rankedValidation:[{method:"portfolio",score:.03,companies:2000}],popular:[{technologies:"cycle+manual",count:100}]
 };
 const pdf=makeScientificPdf(batch,{sources:[CENSUS_SUSB_2022],evidence:technologyEvidenceAudit(tech)});
 const content=new TextDecoder().decode(pdf);
 assert.ok(content.startsWith("%PDF-1.4"));assert.match(content,/%%EOF\s*$/);
 assert.ok((content.match(/\/Type \/Page /g)||[]).length>=6);
 assert.ok(content.includes("10,000"));assert.ok(content.includes("NO VALIDACION EMPIRICA"));
 assert.equal(pdfFileName(batch),"IRL_reporte_10000_empresas.pdf");
});
test("autonomous 10k complete batch produces paired baselines and size-weighted validation",async()=>{
 const result=await runAutoBatch({
  companies:firms,catalogue:tech,seed:2026,generations:1,population:4,
  scenarios:2,portfolioSample:2,portfolioPairs:2,days:2,skuLimit:1
 });
 assert.deepEqual(result.counts,{train:6000,validation:2000,test:2000,total:10000});
 assert.equal(result.results.test.rows.length,2000);
 const first=result.results.test.rows[0];
 assert.ok(Number.isFinite(first.profitDelta)&&Number.isFinite(first.baselineIriMAE));
 assert.ok(Number.isFinite(first.iriDelta));
 assert.ok(first.budget>=0&&first.skuInCompany>=first.skuSimulated);
 assert.equal(result.calibration.aggregate.year,2022);
 assert.equal(result.technologyEvidence.totalAuditedFields,168);
 assert.ok(result.analysis.test.intervals.improvement.replicates>=200);
 assert.ok(result.rankedValidation.every(x=>x.companies===2000));
});

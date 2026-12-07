#!/usr/bin/env node
import {writeFile} from "node:fs/promises";
import {generateCompanies} from "../src/engine.js";
import {makeCatalogue} from "../src/catalog.js";
import {trainEvolution,trainBayes,trainBandit,validateModel} from "../src/trainer.js";
import {runAutoBatch} from "../src/batch.js";
import {generateCalibratedCompanies,CENSUS_SUSB_2022,PUBLIC_DEMAND_SOURCES} from "../src/calibration.js";
import {technologyEvidenceAudit,EVIDENCE_SOURCES} from "../src/evidence.js";
import {makeScientificPdf} from "../src/pdf.js";
import {flattenCSV} from "../src/data.js";

const args=process.argv.slice(2);
function val(flag,def){const i=args.indexOf("--"+flag);return i<0||!args[i+1]?def:args[i+1];}
const opts={
 mode:String(val("mode","evolution")),generations:Number(val("generations","18")),
 population:Number(val("population","12")),scenarios:Number(val("scenarios","8")),
 days:Number(val("days","90")),skuLimit:Number(val("sku","24")),
 seed:Number(val("seed","2026")),companyCount:Number(val("companies","10000"))
};
if(!["auto","evolution","bayes","bandit"].includes(opts.mode))throw Error("--mode: auto | evolution | bayes | bandit");
if(!(opts.companyCount>=30&&opts.companyCount<=20000))throw Error("--companies must be 30..20000");
const companies=opts.mode==="auto"?generateCalibratedCompanies(opts.companyCount,opts.seed):generateCompanies(opts.companyCount,opts.seed),catalogue=makeCatalogue();
console.log("Inventory Research Lab 1.0 / "+opts.mode+" / "+opts.companyCount+" synthetic companies.");
if(opts.mode==="auto" && ![1000,10000].includes(opts.companyCount))throw Error("El modo auto requiere exactamente 1000 o 10000 empresas.");
const trainer={evolution:trainEvolution,bayes:trainBayes,bandit:trainBandit}[opts.mode];
const result=opts.mode==="auto"?
 await runAutoBatch({...opts,companies,catalogue},p=>{
   if(p.stage==="search"&&p.method)console.log("SEARCH "+p.method+" "+(p.step||0)+"/"+(p.total||1));
   if(["train","validation","test","validating"].includes(p.stage)&&p.step%40===0)
     console.log("BATCH "+p.stage+" "+(p.step||0)+"/"+p.total+" · "+(p.method||""));
   if(p.stage==="selected")console.log("WINNING STRATEGY "+p.method);
 }):
 await trainer({...opts,companies,catalogue},function(p){
   if(p.type==="progress")console.log("Generation "+p.generation+"/"+p.total+" | train "+p.record.train.toFixed(2)+"% | validation "+p.record.validation.toFixed(2)+"%");
 });
const out={version:opts.mode==="auto"?"2.0.0":"1.0",created:new Date().toISOString(),training:result,disclosure:"Synthetic company profiles and assumed technology parameters."};
if(opts.mode!=="auto"&&args.includes("--test")){
 const n=Number(val("test-sample","80"));
 out.test=await validateModel({companies,catalogue,model:result.model,split:"test",
    sampleLimit:n,days:opts.days,skuLimit:opts.skuLimit,seed:opts.seed});
 console.log("Final holdout evaluated. Do not tune the selected model on these results.");
}
const filename=String(val("output","training.json"));
await writeFile(filename,JSON.stringify(out,null,2));
console.log("Saved "+filename);
if(opts.mode==="auto"){
 const stem=filename.replace(/\.json$/i,"");
 const report=makeScientificPdf(result,{sources:[CENSUS_SUSB_2022,...PUBLIC_DEMAND_SOURCES,...EVIDENCE_SOURCES],
   evidence:technologyEvidenceAudit(catalogue)});
 const rows=["train","validation","test"].flatMap(split=>result.results[split]?.rows||[]);
 await writeFile(stem+".pdf",report);
 await writeFile(stem+".csv",flattenCSV(rows));
 console.log("Saved "+stem+".pdf and "+stem+".csv (rows: "+rows.length+")");
}

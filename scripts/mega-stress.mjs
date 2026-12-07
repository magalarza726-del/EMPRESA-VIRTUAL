#!/usr/bin/env node
// Resource-bounded, sharded sensitivity analysis for the frozen 10k-company winner.
// Rows are written incrementally; partial shards are explicitly identified.
import {readFile,writeFile,appendFile} from "node:fs/promises";
import {generateCalibratedCompanies} from "../src/calibration.js";
import {makeCatalogue} from "../src/catalog.js";
import {simulate} from "../src/engine.js";
import {pickBatchStrategy} from "../src/batch.js";
import {reward} from "../src/trainer.js";

export const SCENARIOS=[
  {id:"reference",label:"Original assumptions"},
  {id:"low_iri_20pct",label:"20 percent of baseline transaction error",errorMultiplier:.20},
  {id:"low_iri_05pct",label:"5 percent of baseline transaction error",errorMultiplier:.05},
  {id:"labor_x5",label:"5x audit labor cost",laborMultiplier:5},
  {id:"labor_x12",label:"12x audit labor cost",laborMultiplier:12},
  {id:"accuracy_70pct",label:"70 percent nominal reading accuracy",accuracyMultiplier:.70},
  {id:"coverage_50pct",label:"50 percent accessible coverage",coverageMultiplier:.50},
  {id:"latency_plus_5d",label:"5-day additional reconciliation latency",latencyExtraDays:5},
  {id:"shortage_cost_20pct",label:"20 percent baseline stockout penalty",shortageMultiplier:.20},
  {id:"monitoring_cost_x6",label:"6x installed and monitoring cost",monitoringCostMultiplier:6},
  {id:"combined_adverse",label:"Low IRI; costly labor; weaker sensing; lower shortage penalty",
    errorMultiplier:.15,laborMultiplier:7,accuracyMultiplier:.75,coverageMultiplier:.60,
    shortageMultiplier:.35,latencyExtraDays:2},
  {id:"high_iri_x2",label:"Double transaction error",errorMultiplier:2}
];
function opt(k,d){const args=process.argv.slice(2),i=args.indexOf("--"+k);return i<0?d:args[i+1]||d;}
async function main(){
 const shard=Number(opt("shard","0")),shards=Number(opt("shards","8")),seed=Number(opt("seed","2026"));
 const days=Number(opt("days","365")),skuLimit=Number(opt("sku","96"));
 const repetitions=Number(opt("repetitions","2")),maxMinutes=Number(opt("max-minutes","315"));
 const selectedFile=String(opt("model","frozen-model.json"));
 const prefix=String(opt("output","stress-shard-"+shard));
 if(!Number.isInteger(shard)||shard<0||shard>=shards||shards>32)throw Error("Invalid shard/shards.");
 const champion=JSON.parse(await readFile(selectedFile,"utf8"));
 if(!champion.model||champion.version!=="2.1.0")throw Error("Missing or incompatible frozen model.");
 const firms=generateCalibratedCompanies(10000,seed).filter(c=>c.split==="test")
   .filter((_,i)=>i%shards===shard);
 const catalogue=makeCatalogue();
 const start=Date.now(),budgetMs=maxMinutes*60000,expected=firms.length*SCENARIOS.length*repetitions;
 let count=0,batch=[],complete=true,done=[];
 const path=prefix+".ndjson",metaPath=prefix+".meta.json";
 await writeFile(path,"");
 console.log("IRL mega-stress v2.1.0; shard "+shard+"/"+shards+"; "+firms.length+" firms; "+
   SCENARIOS.length+" scenarios; "+repetitions+" seeds; "+days+" days; "+skuLimit+" SKU;");
 async function flush(){
  if(!batch.length)return;
  await appendFile(path,batch.join("\n")+"\n");batch=[];
 }
 // First run covers every adverse scenario; second run gives independent-seed replicates when time permits.
 outer: for(let repetition=0;repetition<repetitions;repetition++){
   const trialSeed=seed+repetition*7919;
   for(const scenario of SCENARIOS){
     let observed=0,wins=0,sum=0;
     for(const company of firms){
       if(Date.now()-start>budgetMs){complete=false;break outer;}
       const params={company,catalogue,days,skuLimit,seed:trialSeed+305,scenario};
       const baseline=simulate({...params,technologyIds:[]});
       const picks=pickBatchStrategy(company,catalogue,champion.model,{days});
       const outcome=picks.length?simulate({...params,technologyIds:picks}):baseline;
       const profitDelta=outcome.profit-baseline.profit,improvement=reward(outcome,baseline);
       const row={company:company.id,scale:company.scale,sector:company.sector,populationWeight:company.populationWeight,
         scenario:scenario.id,scenarioLabel:scenario.label,repetition:repetition+1,seed:params.seed,
         days,skuSimulated:outcome.skuCount,skuInCompany:company.skuCount,budget:company.budget,
         technologies:outcome.technologyIds.join("+")||"none",
         baselineProfit:baseline.profit,profit:outcome.profit,profitDelta,improvement,
         baselineIri:baseline.iriMAE,iri:outcome.iriMAE,iriDelta:outcome.iriMAE-baseline.iriMAE,
         baselineService:baseline.serviceLevel,service:outcome.serviceLevel,
         serviceDelta:outcome.serviceLevel-baseline.serviceLevel,
         monitoringCost:outcome.cost.monitoring+outcome.cost.correction,
         auditObservations:outcome.metrics.observations};
       batch.push(JSON.stringify(row));count++;observed++;sum+=improvement;if(profitDelta>0)wins++;
       if(batch.length>=30)await flush();
       if(count%50===0)console.log(JSON.stringify({stage:"stress",shard,count,expected,scenario:scenario.id,repetition:repetition+1,elapsedSeconds:Math.floor((Date.now()-start)/1000)}));
     }
     done.push({scenario:scenario.id,repetition:repetition+1,n:observed,meanImprovement:observed?sum/observed:null,wins});
     await flush();
     await writeFile(metaPath,JSON.stringify({shard,shards,seed,days,skuLimit,complete:false,processed:count,expected,
       scenariosCompleted:done,elapsedSeconds:Math.floor((Date.now()-start)/1000)},null,2));
   }
 }
 await flush();
 await writeFile(metaPath,JSON.stringify({shard,shards,seed,days,skuLimit,complete,processed:count,expected,
   scenariosCompleted:done,elapsedSeconds:Math.floor((Date.now()-start)/1000),
   limitations:"Synthetic simulated firms and technology parameters; 2000 held-out test firms split across shards; this does not prove empirical performance."},null,2));
 console.log("DONE "+JSON.stringify({shard,processed:count,expected,complete,elapsedMinutes:((Date.now()-start)/60000).toFixed(1)}));
}
main().catch(err=>{console.error(err.stack||String(err));process.exitCode=1;});

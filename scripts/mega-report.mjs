#!/usr/bin/env node
import {readdir,readFile,writeFile} from "node:fs/promises";
import {summarizeExperiment} from "../src/statistics.js";
const folder=process.argv[2]||"stress-results",dest=process.argv[3]||"mega-resumen";
const files=(await readdir(folder)).filter(x=>x.endsWith(".ndjson"));
if(!files.length)throw Error("No shard result files to aggregate.");
const scenarios=new Map(),records=[],seen=new Set();
for(const name of files){
 const input=(await readFile(folder+"/"+name,"utf8")).trim();
 if(!input)continue;
 for(const line of input.split("\n")){
  const r=JSON.parse(line),key=[r.scenario,r.company,r.repetition].join("|");
  if(seen.has(key))throw Error("Duplicate evaluation "+key);
  seen.add(key);records.push(r);
  if(!scenarios.has(r.scenario))scenarios.set(r.scenario,[]);
  scenarios.get(r.scenario).push(r);
 }
}
if(!records.length)throw Error("No evaluation rows.");
const metas=(await Promise.all((await readdir(folder)).filter(x=>x.endsWith(".meta.json")).map(async x=>JSON.parse(await readFile(folder+"/"+x,"utf8")))));
const header=["scenario","repetition","company","scale","sector","technologies","improvement","profitDelta","iriDelta","baselineIri","iri","baselineService","service","monitoringCost","skuSimulated","days","populationWeight"];
function csvVal(x){return '"'+String(x??"").replaceAll('"','""')+'"';}
const csv=[header.join(","),...records.map(r=>header.map(k=>csvVal(r[k])).join(","))].join("\n");
const table=[];
for(const [id,rows] of scenarios){
 const stat=summarizeExperiment(rows,2026),firms=new Set(rows.map(r=>r.company));
 table.push({scenario:id,evaluations:rows.length,uniqueFirms:firms.size,repeats:[...new Set(rows.map(x=>x.repetition))].sort(),meanGain:stat.means.improvement,weightedGain:stat.weighted.improvement,
  ciLow:stat.intervals.improvement.low,ciHigh:stat.intervals.improvement.high,
  winRate:stat.winRate,weightedProfitDelta:stat.weighted.profitDelta,weightedIriDelta:stat.weighted.iriDelta,
  meanMonitoringCost:rows.reduce((s,r)=>s+r.monitoringCost,0)/rows.length});
}
const summary={version:"2.1.0",created:new Date().toISOString(),shards:metas,
 expectedPerScenarioPerSeed:2000,allShardsComplete:metas.length===8&&metas.every(m=>m.complete),
 totalEvaluations:records.length,distinctScenarioCompanyRep:seen.size,table,
 limitation:"Comparisons use frozen champion from baseline model; all figures are simulated, no empirical IRI calibration. Incomplete shards must not be treated as complete."};
let md="# IRL — Mega stress experiment / scientific limitations\n\n";
md+="**"+records.length+" simulated paired evaluations** across "+metas.length+" shard reports. Complete: **"+summary.allShardsComplete+"**.\n\n";
md+="Frozen AI strategy, tested on a separate 2,000-company synthetic holdout. Results apply to selected SKU and days only, not field validation.\n\n";
md+="| Stress scenario | Paired evaluations | Firms | Weighted profit gain | CI 95% (simulated) | Win rate | Weighted IRI delta |\n";
md+="|---|---:|---:|---:|---:|---:|---:|\n";
for(const x of table)md+="| "+x.scenario+" | "+x.evaluations+" | "+x.uniqueFirms+" | "+x.weightedGain.toFixed(3)+"% | ["+x.ciLow.toFixed(3)+", "+x.ciHigh.toFixed(3)+"]% | "+(100*x.winRate).toFixed(1)+"% | "+x.weightedIriDelta.toFixed(3)+" |\n";
md+="\n## How to interpret\n\nThe test set remains fixed after selecting a champion on training and validation. Each stress scenario changes stated model assumptions (transaction errors, labor and monitoring costs, sensing performance, latency, and shortage penalty) on both treatment and no-monitoring control. A robust policy should have nonnegative performance in multiple scenarios, not only under favorable original assumptions. Bootstrap intervals summarize synthetic heterogeneity; they do not measure real-world prediction uncertainty.\n";
md+="\n**Coverage warning:** Rows are directly counted; for each stress scenario, the expected coverage is 2,000 test companies per repetition. If any shard stopped early, report the incomplete coverage explicitly.\n";
await writeFile(dest+".json",JSON.stringify(summary,null,2));
await writeFile(dest+".csv",csv);
await writeFile(dest+".md",md);
console.log("MEGA SUMMARY: "+JSON.stringify({rows:records.length,complete:summary.allShardsComplete,scenarioCount:table.length,
 reference:table.find(x=>x.scenario==="reference"),adverse:table.find(x=>x.scenario==="combined_adverse")}));

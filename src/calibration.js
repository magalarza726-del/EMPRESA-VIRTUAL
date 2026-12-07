// Public aggregate evidence is not the same as observing 10,000 enterprise ERP histories.
import {generateCompanies,hashInt,random} from "./engine.js";
export const CENSUS_SUSB_2022={
 name:"U.S. Census Bureau — Statistics of U.S. Businesses 2022",
 url:"https://www.census.gov/programs-surveys/susb/data/tables.html",
 corroboration:"https://mainstreetdatabook.com/answers/how-many-small-businesses-in-the-us",
 year:2022,unit:"Employer firms by enterprise employment size",
 firmCounts:{under5:4029041,from5to9:1034135,from10to19:656917,from20to99:561160,from100to499:93341,above500:21041},
 disclaimer:"Public aggregated firm counts calibrate employment-size composition ONLY, not inventory, budgets, IRI or monitoring accuracy."
};
const count=CENSUS_SUSB_2022.firmCounts;
const total=Object.values(count).reduce((a,b)=>a+b,0);
export const POPULATION_SHARES={
 Pequeña:(count.under5+count.from5to9+count.from10to19)/total,
 Mediana:count.from20to99/total,
 Grande:(count.from100to499+count.above500)/total
};
// Deliberate oversampling of medium and large companies for meaningful tests.
export const SAMPLE_SHARES={Pequeña:0.45,Mediana:0.35,Grande:0.20};
export const PUBLIC_DEMAND_SOURCES=[
 {id:"rossmann",name:"Rossmann Store Sales",units:"1,115 stores; one retail chain",
  url:"https://www.kaggle.com/competitions/rossmann-store-sales/data",
  fields:["daily sales","promotions","store characteristics"],notAvailable:["ERP/physical discrepancy","RFID accuracy","individual item inventory"]},
 {id:"m5",name:"Walmart M5",units:"30,490 store-item series; 10 stores; one chain",
  url:"https://www.kaggle.com/competitions/m5-forecasting-accuracy/data",
  fields:["daily item demand","selling price","calendar"],notAvailable:["physical/recorded inventory comparisons","tech costs"]},
 {id:"favorita",name:"Corporacion Favorita Store Sales",units:"54 stores; 33 product families; one chain",
  url:"https://www.kaggle.com/competitions/store-sales-time-series-forecasting/data",
  fields:["sales","family","promotions","date"],notAvailable:["physical counts","IRI","tech read rates"]},
 {id:"uci",name:"UCI Online Retail II",units:"1,067,371 transactions; one UK retailer",
  url:"https://archive.ics.uci.edu/dataset/502/online+retail+ii",
  fields:["quantity","unit price","invoice date","stock code"],notAvailable:["true inventory","ERP discrepancies","installed tech characteristics"]}
];
function pickSize(i,seed){
 const r=random(hashInt("SUSB|"+seed+"|"+i))();
 return r<SAMPLE_SHARES.Pequeña?"Pequeña":r<SAMPLE_SHARES.Pequeña+SAMPLE_SHARES.Mediana?"Mediana":"Grande";
}
export function generateCalibratedCompanies(n=10000,seed=2026){
 const base=generateCompanies(n,seed);
 return base.map((c,i)=>{
  const scale=pickSize(i,seed),r=random(hashInt("enterprise-profile|"+seed+"|"+i));
  const skuCount=scale==="Pequeña"?30+Math.floor(r()*171):
    scale==="Mediana"?220+Math.floor(r()*781):1050+Math.floor(r()*3951);
  const budgetBase=scale==="Pequeña"?4500:scale==="Mediana"?28000:110000;
  const vol=scale==="Pequeña"?.85:scale==="Mediana"?2.4:5.8;
  return {...c,id:"EV-"+String(i+1).padStart(5,"0"),index:i+1,name:"Empresa virtual "+String(i+1).padStart(5,"0"),
   scale,skuCount,budget:Math.round(budgetBase*(.45+r()*1.8)),
   demandIndex:+(vol*(.6+r()*1.1)).toFixed(3),
   source:"synthetic-susb-size-stratified",populationWeight:POPULATION_SHARES[scale]/SAMPLE_SHARES[scale],
   calibration:{field:"employment-size distribution",source:"Census SUSB 2022",year:2022,
    sampled:"size stratum oversampled; normalized with populationWeight",
    simulated:["individual employee counts","SKU","budgets","demand","IRI","shrinkage","lead time","sector"]}};
 });
}
export function sourceCoverageSummary(companies){
 const grouped={};
 for(const c of companies){const k=c.scale;(grouped[k]??={count:0,weight:0}).count++;grouped[k].weight+=c.populationWeight||1;}
 return {count:companies.length,aggregate:CENSUS_SUSB_2022,groups:grouped,
  observedSourceFields:["firm size class frequency, U.S. employer population, 2022"],
  unobservedSourceFields:["individual firms","inventory movement","physical stock","IRI","sensor error","technology purchase price"],
  purpose:"A stratified synthetic experimental cohort weighted toward public employment-size aggregates."};
}

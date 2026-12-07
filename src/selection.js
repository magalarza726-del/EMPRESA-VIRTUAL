import {technologyBudgetCost,mixWithinBudget} from "./catalog.js";
import {safe} from "./engine.js";
export const FEATURES=[
 {id:"frequency",label:"Frecuencia",term:"f",help:"Observaciones/día"},
 {id:"accuracy",label:"Exactitud",term:"a",help:"Probabilidad de una medición correcta"},
 {id:"latency",label:"Inversa de latencia",term:"1/(1+ℓ)",help:"Ventaja por registrar pronto"},
 {id:"coverage",label:"Cobertura",term:"c",help:"Fracción efectiva de ubicaciones observadas"},
 {id:"granularity",label:"Granularidad",term:"g",help:"Resolución de unidades"},
 {id:"correction",label:"Corrección",term:"r",help:"Capacidad de conciliación"},
 {id:"affordability",label:"Asequibilidad",term:"1−k/B",help:"Costo relativo al presupuesto"},
 {id:"size",label:"Tamaño empresa",term:"s",help:"Normalizado de SKU"},
 {id:"iriRisk",label:"Riesgo de IRI",term:"e",help:"Probabilidad histórica/sintética de error"},
 {id:"variability",label:"Variabilidad",term:"v",help:"Variación de demanda"},
 {id:"freqAccuracy",label:"Frecuencia × exactitud",term:"fa",help:"Interacción tecnológica"},
 {id:"riskCoverage",label:"Riesgo × cobertura",term:"ec",help:"Interacción contextual"}
];
export const START_WEIGHTS=[0.3,0.65,0.35,0.5,0.22,0.35,0.8,0.05,0.28,0.12,0.18,0.3];
export function featureVector(tech,company,days=120){
 const freq=Math.min(1,1/Math.max(1,tech.frequencyDays)), a=tech.accuracy,
 latency=1/(1+Math.max(0,tech.latencyDays)), coverage=tech.coverage;
 const g=tech.granularity==="unit"?1:tech.granularity==="case"?0.68:tech.granularity==="pallet"?0.28:0.6;
 const corr=tech.correction==="automatic"?1:tech.correction==="manual"?0.88:tech.correction==="drone"?0.75:0;
 const expense=technologyBudgetCost(tech,company,days);
 const affordability=1-Math.min(3,expense/Math.max(1,company.budget));
 const size=Math.log10(1+company.skuCount)/4.2,err=Math.min(1,company.errorRate/0.06),v=company.volatility;
 return [freq,a,latency,coverage,g,corr,affordability,size,err,v,freq*a,err*coverage];
}
export function utility(tech,company,weights=START_WEIGHTS,days=120){
 const x=featureVector(tech,company,days);
 return x.reduce((sum,v,i)=>sum+v*(weights[i]??0),0);
}
export function selectByWeights(company,catalogue,weights=START_WEIGHTS,opts={}){
 const days=opts.days||120,budget=opts.budget??company.budget,limit=Math.max(0,Math.min(3,opts.maxTechnologies??2));
 const filtered=catalogue.filter(t=>t.id!=="none"&&(t.correction!=="none"||(t.prevention||0)>0)&&technologyBudgetCost(t,company,days)<=budget);
 const ranked=filtered.map(t=>({t,score:utility(t,company,weights,days)})).sort((a,b)=>b.score-a.score);
 const chosen=[];let spent=0;
 for(const v of ranked){
   const cost=technologyBudgetCost(v.t,company,days);
   if(spent+cost>budget||chosen.length>=limit||v.score<=0)continue;
   // Avoid duplicate high-capex families in a small firm unless strongly justified.
   if(chosen.some(t=>t.id===v.t.id))continue;
   chosen.push(v.t);spent+=cost;
 }
 return chosen.map(t=>t.id);
}
export function bayesianSelect(company,catalogue,posteriors={},opts={}){
 const days=opts.days||120,budget=opts.budget??company.budget;
 const ranked=catalogue.filter(t=>t.id!=="none"&&(t.correction!=="none"||(t.prevention||0)>0)).map(t=>{
   const q=posteriors[t.id]||{a:2+t.accuracy*30,b:2+(1-t.accuracy)*30};
   const expectedAcc=q.a/(q.a+q.b),uncertainty=Math.sqrt((q.a*q.b)/((q.a+q.b)**2*(q.a+q.b+1)));
   const cost=technologyBudgetCost(t,company,days);
   const potential=company.errorRate*company.demandIndex*company.skuCount*company.valueIndex*150;
   const correctionValue=t.correction!=="none"?
     expectedAcc*Math.min(1,days/Math.max(1,t.frequencyDays))/days:0;
   const preventionValue=(t.prevention||0)*0.4;
   const info=potential*t.coverage*(correctionValue+preventionValue);
   const score=info+uncertainty*potential*0.06-cost/Math.max(1,days);
   return {t,score,expectedAcc,uncertainty};
 }).filter(v=>technologyBudgetCost(v.t,company,days)<=budget).sort((a,b)=>b.score-a.score);
 const ids=ranked.filter(v=>v.score>0).slice(0,2).map(v=>v.t.id);
 return mixWithinBudget(ids,catalogue,company,budget,days).map(t=>t.id);
}
// Calibration must be from a separately audited reference sample.
// Never use the simulator's hidden inventory as an agent observation.
export function updateBeta(prior,successes,failures){
 return {a:Math.max(1,(prior?.a||2)+Math.max(0,successes)),
   b:Math.max(1,(prior?.b||2)+Math.max(0,failures))};
}
export function formulaString(weights=START_WEIGHTS){
 return "U(j|empresa) = "+weights.map((w,i)=>(w>=0?"+ ":"− ")+Math.abs(w).toFixed(3)+"·"+FEATURES[i].term).join(" ").replace(/^\+ /,"");
}

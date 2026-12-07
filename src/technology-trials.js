import {wilsonInterval} from "./statistics.js";
// Imported empirical audit observations; no simulated row is accepted as field validation.
const validDate=x=>{const d=new Date(x);return Number.isFinite(d.getTime())?d.getTime():null;};
const number=x=>x===""||x==null?null:Number(String(x).replace(",","."));
const yes=x=>["1","true","yes","si","sí"].includes(String(x).toLowerCase().trim());
export function analyzeTechnologyTrialCSV(records){
 if(!Array.isArray(records)||!records.length)throw Error("No se recibieron observaciones.");
 const fields=["technology","sku","physicalQty","observedQty","observed","eligible","observedAt","erpAt"];
 for(const k of fields)if(!(k in records[0]))throw Error("Columna obligatoria faltante: "+k);
 const byTech=new Map();
 for(const raw of records){
  const id=String(raw.technology||"").trim();
  if(!id)continue;
  if(!byTech.has(id))byTech.set(id,[]);
  byTech.get(id).push(raw);
 }
 const findings=[];
 for(const [id,rows] of byTech){
  let eligible=0,observed=0,validRead=0,correct=0,latencies=[],costs=[],events=new Set(),corrections=new Set(),granularities=new Set();
  for(const row of rows){
   if(!yes(row.eligible))continue;
   eligible++;
   const reportedObserved=yes(row.observed);
   if(!reportedObserved)continue;
   observed++;
   const actual=number(row.physicalQty),reading=number(row.observedQty);
   if(actual!==null&&reading!==null&&Number.isFinite(actual)&&Number.isFinite(reading)&&actual>=0&&reading>=0){
     validRead++;if(actual===reading)correct++;
   }
   const stamp=validDate(row.observedAt),arrival=validDate(row.erpAt);
   if(stamp!==null){events.add(stamp);if(arrival!==null&&arrival>=stamp)latencies.push((arrival-stamp)/86400000);}
   const amt=number(row.costPerObservation);
   if(Number.isFinite(amt)&&amt>=0)costs.push(amt);
   if(row.granularity)granularities.add(String(row.granularity));
   if(row.correction)corrections.add(String(row.correction));
  }
  const sorted=[...events].sort((a,b)=>a-b),gaps=[];
  for(let i=1;i<sorted.length;i++)gaps.push((sorted[i]-sorted[i-1])/86400000);
  const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
  findings.push({id,eligible,observed,validRead,correct,
    coverage:eligible?observed/eligible:null,
    coverageCI:eligible?wilsonInterval(observed,eligible):null,
    accuracy:validRead?correct/validRead:null,
    accuracyCI:validRead?wilsonInterval(correct,validRead):null,
    latencyDays:mean(latencies),frequencyDays:mean(gaps),
    meanCostPerObservation:mean(costs),
    granularities:[...granularities],corrections:[...corrections],
    validationStatus:eligible>=30&&validRead>=30?"limited-site-estimate":"insufficient-sample",
    note:"Physical ground truth and complete eligible item lists must be independently audited. Do not transfer rates to other sites or brands."});
 }
 return {rowsRead:records.length,technologies:findings,
   disclosure:"Self-reported field trial CSV: not independently verified by IRL. Site-specific measurements, not universal sensor capabilities."};
}

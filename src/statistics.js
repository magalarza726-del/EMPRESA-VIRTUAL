// Paired, stratified validation metrics. No normal-theory confidence claims about real companies.
import {hashInt,random} from "./engine.js";
const finite=x=>Number.isFinite(x)?x:0;
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
export function median(a){if(!a.length)return null;const s=a.slice().sort((a,b)=>a-b);const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}
function q(a,p){if(!a.length)return null;const s=a.slice().sort((a,b)=>a-b),k=(s.length-1)*p,l=Math.floor(k),h=Math.ceil(k);return s[l]+(s[h]-s[l])*(k-l);}
const weightedMean=(rows,key)=>{let sum=0,w=0;for(const r of rows){const wt=Math.max(0,r.populationWeight||1);sum+=wt*finite(r[key]);w+=wt;}return w?sum/w:0;};
export function stratifiedBootstrap(rows,key="improvement",seed=2026,iterations=240){
 if(!rows.length)return {low:null,high:null,estimate:null,replicates:0};
 const groups=new Map();
 for(const r of rows){const g=r.scale||"unknown";if(!groups.has(g))groups.set(g,[]);groups.get(g).push(r);}
 const rand=random(hashInt("bootstrap-"+seed+"-"+key+"-"+rows.length));
 const sims=[];
 for(let b=0;b<iterations;b++){
  let sx=0,sw=0;
  for(const group of groups.values()){
   for(let i=0;i<group.length;i++){
    const item=group[Math.floor(rand()*group.length)];
    const wt=Math.max(0,item.populationWeight||1);sx+=finite(item[key])*wt;sw+=wt;
   }
  }
  sims.push(sw?sx/sw:0);
 }
 return {low:q(sims,.025),high:q(sims,.975),estimate:weightedMean(rows,key),replicates:iterations,
  method:"stratified paired firm-level bootstrap; size strata are fixed"};
}
export function wilsonInterval(wins,n,z=1.96){
 if(!n)return {low:0,high:0};
 const p=wins/n,denom=1+z*z/n,center=(p+z*z/(2*n))/denom;
 const hw=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n)/denom;
 return {low:Math.max(0,center-hw),high:Math.min(1,center+hw)};
}
export function summarizeExperiment(rows,seed=2026){
 const metrics=["improvement","profitDelta","iriDelta","serviceDelta"];
 const intervals=Object.fromEntries(metrics.map(k=>[k,stratifiedBootstrap(rows,k,seed,240)]));
 const wins=rows.filter(r=>r.profitDelta>0.005).length,losses=rows.filter(r=>r.profitDelta<-.005).length;
 const improvedIri=rows.filter(r=>r.iriDelta<-.000001).length;
 const groupSummary=field=>{
  const groups=new Map();for(const r of rows){const k=String(r[field]??"unknown");if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
  return [...groups].map(([name,vals])=>({name,n:vals.length,meanProfitDelta:mean(vals.map(x=>x.profitDelta)),
   meanImprovement:mean(vals.map(x=>x.improvement)),weightedImprovement:weightedMean(vals,"improvement"),
   meanIriDelta:mean(vals.map(x=>x.iriDelta)),winRate:vals.filter(x=>x.profitDelta>.005).length/vals.length}))
   .sort((a,b)=>b.n-a.n);
 };
 return {n:rows.length,means:{improvement:mean(rows.map(r=>r.improvement)),profitDelta:mean(rows.map(r=>r.profitDelta)),
   iriDelta:mean(rows.map(r=>r.iriDelta)),serviceDelta:mean(rows.map(r=>r.serviceDelta))},
  medianImprovement:median(rows.map(r=>r.improvement)),
  weighted:{improvement:weightedMean(rows,"improvement"),profitDelta:weightedMean(rows,"profitDelta"),iriDelta:weightedMean(rows,"iriDelta")},
  intervals,wins,losses,ties:rows.length-wins-losses,winRate:rows.length?wins/rows.length:0,
  winRateInterval:wilsonInterval(wins,rows.length),
  iriImprovedCount:improvedIri,iriImprovedRate:rows.length?improvedIri/rows.length:0,
  byScale:groupSummary("scale"),bySector:groupSummary("sector"),
  warning:"Paired comparisons are synthetic; bootstrap intervals describe simulated-profile variability, not real-world causal effects."};
}

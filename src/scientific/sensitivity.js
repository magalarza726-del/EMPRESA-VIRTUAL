// Morris elementary effects and Jansen pick-freeze Sobol estimators.
import {FACTORS,evaluate} from './outcomes.js';
export function rng(seed=55027){let x=seed>>>0;return ()=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296;};}
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const variance=a=>{const m=mean(a);return mean(a.map(x=>(x-m)**2));};
function shuffled(n,r){const a=Array.from({length:n},(_,i)=>i);for(let i=n-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
export function morris(fn,k,{trajectories=12,levels=4,seed=55027}={}){
 if(!Number.isInteger(k)||k<1||!Number.isInteger(trajectories)||trajectories<2||!Number.isInteger(levels)||levels<4||levels%2)throw Error('Invalid Morris controls');
 const r=rng(seed),delta=levels/(2*(levels-1)),effects=Array.from({length:k},()=>[]);let evaluations=0;
 const run=x=>{evaluations++;const y=fn(x);if(!Number.isFinite(y))throw Error('Invalid response');return y;};
 for(let t=0;t<trajectories;t++){
  let x=Array.from({length:k},()=>Math.floor(r()*(levels/2))/(levels-1));
  const signs=Array.from({length:k},()=>r()<.5?-1:1);
  x=x.map((v,i)=>signs[i]<0?v+delta:v);let y=run(x);
  for(const i of shuffled(k,r)){const q=[...x];q[i]+=signs[i]*delta;const z=run(q);effects[i].push((z-y)/(signs[i]*delta));x=q;y=z;}
 }
 return {method:'Morris',trajectories,levels,delta,evaluations,effects:effects.map(a=>({mu:mean(a),muStar:mean(a.map(Math.abs)),sigma:Math.sqrt(variance(a)*a.length/(a.length-1)),samples:a}))};
}
export function sobol(fn,k,{n=256,seed=55028}={}){
 if(!Number.isInteger(n)||n<4||!Number.isInteger(k)||k<1)throw Error('Invalid Sobol controls');
 const r=rng(seed),matrix=()=>Array.from({length:n},()=>Array.from({length:k},()=>r())),A=matrix(),B=matrix();let evaluations=0;
 const run=x=>{evaluations++;const y=fn(x);if(!Number.isFinite(y))throw Error('Invalid response');return y;};
 const a=A.map(run),b=B.map(run),v=variance([...a,...b]);
 const indices=Array.from({length:k},(_,i)=>{
  const ab=A.map((row,j)=>run(row.map((x,q)=>q===i?B[j][i]:x)));
  return {first:v>0?1-mean(b.map((y,j)=>(y-ab[j])**2))/(2*v):null,total:v>0?mean(a.map((y,j)=>(y-ab[j])**2))/(2*v):null};
 });
 return {method:'Jansen Sobol',n,evaluations,variance:v,indices,independentUniformInputs:true,warning:'Monte Carlo estimates may exceed [0,1]; do not clip. Check convergence at larger N. Zero response variance is undefined.'};
}
export function simulationSensitivity(d,opts,controls){
 const reference=evaluate(d,{},opts);
 const selected=controls.candidate?reference.ranking.find(p=>p.candidate===controls.candidate||p.labels.some(l=>l===controls.candidate||l.startsWith(controls.candidate+':'))):reference.best;
 if(!selected)throw Error('Unknown fixed candidate; inspect stress report for candidate IDs');
 const locked=selected.candidate;
 const cache=new Map(),ledger=[];
 const fn=x=>{
  const key=JSON.stringify(x);
  if(!cache.has(key)){
   const multipliers=Object.fromEntries(FACTORS.map((f,i)=>[f.id,f.lo+(f.hi-f.lo)*x[i]]));
   const s=evaluate(d,multipliers,opts),p=s.ranking.find(p=>p.candidate===locked);
   cache.set(key,p.delta);ledger.push({multipliers,candidate:locked,delta:p.delta,feasible:p.feasible,regretWithinFixedPortfolio:s.best.delta-p.delta,serviceDelta:p.serviceDelta,iriDelta:p.iriDelta});
  }
  return cache.get(key);
 };
 const result=controls.method==='morris'?morris(fn,FACTORS.length,controls):sobol(fn,FACTORS.length,controls);
 return {response:'incremental decision NPV of locked plan, failed plan falls back to keep',lockedCandidate:locked,lockedLabels:selected.labels,referenceSelected:reference.best.candidate,factors:FACTORS,options:opts,result,ledger,uniqueSimulatedPoints:cache.size,scope:'conditional on selected synthetic firm, fixed candidate portfolio and common random numbers; independent uniform exploratory ranges, NOT industrial distributions'};
}

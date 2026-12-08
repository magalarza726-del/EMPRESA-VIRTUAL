// Transfer learning across firms with local updates within an episode. No physical stock exposed.
import {random,hashInt} from '../engine.js';
import {CATALOGUE} from './enterprise.js';
const map=new Map(CATALOGUE.map(t=>[t.id,t])),mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const val=(o,k,d=0)=>o[k]??d;
export const METHODS=['none','conventional','static','evolution','bayes','bandit','qlearning','belief'];
export function context(o){
 const err=o.auditedError==null?'unknown':o.auditedError<1?'low':o.auditedError<4?'mid':'high';
 const budget=o.budget<1000?'low':o.budget<10000?'mid':'high';
 const stage=o.day<60?'early':o.day<180?'mid':'late';
 const active=o.devices.length?o.devices.map(d=>d.id).sort().join('+'):'none';
 return [o.scale,err,budget,stage,active,o.service<.95?'lowS':'highS'].join('|');
}
function compact(o){return [o.scale,o.auditedError==null?'unknown':o.auditedError<1?'low':'high',o.budget<1000?'low':o.budget<10000?'mid':'high',o.devices.length].join('|');}
function priorScore(o,a,weights=[1,1,1,1]){
 const [kind,id]=a.split(':'),t=map.get(id),risk=o.auditedError==null?2:o.auditedError;
 if(a==='keep')return o.devices.length?.35:0;
 if(a==='remove')return o.service>.99&&risk<.4?.2:-.6;
 if(a==='frequency_up')return risk>2?.18:-.3;
 if(a==='frequency_down')return risk<.5?.12:-.2;
 if(!t)return -10;
 const effective=t.accuracy*t.coverage/(1+t.latencyDays)*Math.min(1,7/t.frequencyDays);
 const cost=(kind==='trial'?Math.max(50,t.capex*.04):t.capex)/Math.max(500,o.initialBudget);
 return weights[0]*effective*(.3+Math.min(2,risk*.2))+weights[1]*(t.granularity==='unit'?.2:0)-weights[2]*cost-weights[3]*(kind==='install'?.15:0)-(o.devices.length?.3:0);
}
function entry(table,k,a){const row=table[k]||(table[k]={});return row[a]||(row[a]={n:0,m:0,q:0,s:0});}
function lookup(table,k,a){return table[k]?.[a]||{n:0,m:0,q:0,s:0};}
const clone=x=>structuredClone(x||{});
export function createPolicy(method,{model={},seed=2026,training=false,adapt=true}={}){
 const rng=random(seed),global=training?(model.table||{}):(model.table||{}),local={},history={},fixed={},weights=model.weights||[1,1,1,1];let steps=0;
 const use=method==='qlearning'?context:compact;
 const dynamic=!['none','conventional','static'].includes(method);
 function choose(o){
  if(method==='none')return 'keep';
  if(method==='conventional')return !o.devices.length&&o.actions.includes('install:cycle')?'install:cycle':'keep';
  if(method==='static'){if(o.day===0){fixed[o.warehouse]=o.actions.filter(a=>a==='keep'||a.startsWith('install:')).sort((a,b)=>priorScore(o,b,weights)-priorScore(o,a,weights))[0]||'keep';}const a=fixed[o.warehouse]||'keep';return !o.devices.length&&o.actions.includes(a)?a:'keep';}
  const actions=o.actions.filter(a=>!a.startsWith('trial:')||o.horizon-o.day>=30);
  const key=use(o);let best='keep',score=-Infinity;
  const explore=training?.23:adapt?.08:0;
  if(dynamic&&rng()<explore)return actions[Math.floor(rng()*actions.length)];
  for(const a of actions){
   const g=lookup(global,key,a),l=lookup(local,key,a),p=priorScore(o,a,weights);
   const count=g.n+l.n;const m=(g.m*g.n+l.m*l.n)/(Math.max(1,count));
   let v=p*.25;
   if(method==='qlearning')v+=g.q+(l.n?l.q*.65:0);
   else if(method==='bayes'){const priorN=3;v+=(g.m*g.n+l.m*l.n+priorN*p)/(count+priorN)+ (training?.25:adapt?.08:0)/Math.sqrt(count+1);}
   else if(method==='bandit')v+=m+(training?.35:adapt?.10:0)*Math.sqrt(Math.log(2+steps)/(1+count));
   else if(method==='evolution')v+=p+(.5*m);
   else if(method==='belief'){const b=history[o.warehouse]||{mean:o.auditedError??2,n:0};const [kind,id]=a.split(':');const t=map.get(id);
    const information=t?Math.min(2,b.mean)*t.coverage*t.accuracy/(1+t.latencyDays):0;
    v+=m+information*(kind==='trial'?.22:kind==='install'?.15:0)+(kind==='remove'&&b.mean<.5?.4:0);
   }
   // Trial followed by evidence-driven install or removal is allowed; keep always competes.
   if(v>score){score=v;best=a;}
  }
  return best;
 }
 function learn(before,a,reward,after,done){
  if(!dynamic||(!training&&!adapt))return;
  steps++;const k=use(before),k2=use(after);
  // Normalize using observed revenue scale, not the hidden simulator's true inventory.
  const r=Math.max(-5,Math.min(5,reward/Math.max(1000,before.demandEstimate*before.meanPrice*30)));
  const update=table=>{const e=entry(table,k,a);e.n++;const d=r-e.m;e.m+=d/e.n;e.s+=d*(r-e.m);
   const future=done?0:Math.max(0,...after.actions.map(x=>lookup(table,k2,x).q));
   e.q+=(.25/Math.sqrt(e.n))*(r+.92*future-e.q);};
  update(local);if(training)update(global);
  if(method==='belief'&&after.auditSamples>before.auditSamples){const b=history[before.warehouse]||{mean:2,n:2};const n=after.auditSamples-before.auditSamples;
   const observed=after.auditedError??b.mean;history[before.warehouse]={mean:(b.mean*b.n+observed*n)/(b.n+n),n:b.n+n};}
 }
 return {choose,learn,begin(){for(const k of Object.keys(local))delete local[k];for(const k of Object.keys(history))delete history[k];for(const k of Object.keys(fixed))delete fixed[k];},
  exportModel(){return {method,weights:[...weights],table:global};}};
}
export function newWeights(seed){const r=random(seed);return Array.from({length:4},()=>.2+r()*1.8);}

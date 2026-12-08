// Audited v3.1: bounded exploration, stable economic rewards, contextual transfer.
import {random,hashInt} from '../engine.js';
import {CATALOGUE} from './enterprise.js';
const map=new Map(CATALOGUE.map(t=>[t.id,t]));
export const METHODS=['none','conventional','static','evolution','bayes','bandit','qlearning','belief'];
export const POLICY_VERSION='3.1-audit';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const cheap=new Set(['manual','cycle','barcode','qr_mobile']);
const phase=o=>o.day<90?'early':o.horizon-o.day<365?'late':'middle';
const risk=o=>o.auditedError==null?'unknown':o.auditedError<1?'low':o.auditedError<4?'mid':'high';
const budget=o=>o.budget<1000?'low':o.budget<10000?'mid':'high';
const equipment=o=>o.devices.some(d=>d.kind==='install'&&d.id==='cycle')?'cycle':o.devices.some(d=>d.kind==='install')?'other':'none';
const service=o=>o.service<.8?'low':o.service<.97?'mid':'high';
export function context(o){return [o.scale,risk(o),budget(o),phase(o),equipment(o),service(o)].join('|');}
function broad(o){return [o.scale,risk(o),equipment(o),service(o)].join('|');}
function entry(table,k,a){const row=table[k]||(table[k]={});return row[a]||(row[a]={n:0,m:0,q:0,s:0});}
const empty={n:0,m:0,q:0,s:0};
function lookup(table,k,a){return table[k]?.[a]||empty;}
function priorScore(o,a,weights=[1,1,1,1]){
 const [kind,id]=a.split(':'),t=map.get(id),err=o.auditedError??2;
 const daily=Math.max(1,o.potentialDailyRevenue??o.demandEstimate*o.meanPrice),remaining=Math.max(1,o.horizon-o.day);
 if(a==='keep')return .08;
 if(a==='remove')return o.devices[0]?.id==='cycle'?-0.4:-.03;
 if(a==='frequency_up')return err>2&&o.service<.97?.035:-.04;
 if(a==='frequency_down')return err<.5?.035:-.04;
 if(!t)return -10;
 const eff=t.accuracy*t.coverage*Math.min(1,7/t.frequencyDays)/(1+t.latencyDays);
 const initial=kind==='trial'?Math.max(50,t.capex*.04):Math.max(100,t.capex);
 const labor=['audit','identification'].includes(t.family)?(o.laborCost??10)*o.skuCount*t.coverage/Math.max(1,t.frequencyDays)*.08:0;
 const horizon=kind==='trial'?Math.min(30,remaining):Math.min(1095,remaining);
 const cost=(initial+t.tagCost*o.skuCount)/horizon+t.dailyCost+t.scanCost*o.skuCount*t.coverage/Math.max(1,t.frequencyDays)+labor;
 const benefit=eff*clamp(err/8+(1-o.service),.02,1)*(t.correction==='none'?.3:1);
 return weights[0]*benefit*.15+weights[1]*(t.granularity==='unit'?.015:0)-weights[2]*cost/daily-weights[3]*(kind==='trial'?.035:.01)-(o.devices.length?.035:0);
}
function stateFor(memory,w){return memory[w]||(memory[w]={trials:new Set(),evidence:{},lastTrial:-Infinity,lastChange:-Infinity,belief:2,beliefN:2});}
// Restrict expensive and repetitive experiments, but never force the winner from old experiments.
export function guardedActions(o,mem,{training=false}={}){
 const actions=o.actions.filter(a=>{
  const [kind,id]=a.split(':');
  if(kind==='trial')return o.horizon-o.day>=90&&o.day-mem.lastTrial>=90&&mem.trials.size<4&&!mem.trials.has(id);
  if(kind==='install')return cheap.has(id)||mem.evidence[id]?.gain>0;
  if(kind==='remove'||kind.startsWith('frequency_'))return o.day-mem.lastChange>=60;
  return true;
 });
 return actions.length?actions:['keep'];
}
export function createPolicy(method,{model={},seed=2026,training=false,adapt=true}={}){
 const rng=random(seed),global=model.table||{},local={},memory={},fixed={},weights=model.weights||[1,1,1,1];let steps=0;
 const dynamic=!['none','conventional','static'].includes(method);
 function choose(o){
  if(method==='none')return 'keep';
  if(method==='conventional')return !o.devices.length&&o.actions.includes('install:cycle')?'install:cycle':'keep';
  if(method==='static'){
   if(o.day===0){const score=a=>a==='keep'?0:priorScore(o,a,weights);fixed[o.warehouse]=o.actions.filter(a=>a==='keep'||a.startsWith('install:')).sort((a,b)=>score(b)-score(a))[0]||'keep';}
   const a=fixed[o.warehouse]||'keep';return !o.devices.length&&o.actions.includes(a)?a:'keep';
  }
  const m=stateFor(memory,o.warehouse),actions=guardedActions(o,m,{training}),k=context(o),kBroad=broad(o);
  // A low-cost count is an explicit starting prior, not a forced permanent choice.
  if(o.day===0&&o.actions.includes('install:cycle')&&rng()<(training?.65:.85))return 'install:cycle';
  const explore=training?Math.max(.025,.13/(1+o.day/365)):adapt?Math.max(.008,.035/(1+o.day/365)):0;
  if(rng()<explore){const candidates=actions.filter(a=>a==='keep'||a.startsWith('trial:')||a.startsWith('install:'));return candidates[Math.floor(rng()*candidates.length)]||'keep';}
  let best='keep',score=-Infinity;
  for(const a of actions){
   const g=lookup(global,k,a),b=lookup(global,'b|'+kBroad,a),l=lookup(local,k,a),p=priorScore(o,a,weights);
   const n=g.n+l.n,gn=Math.min(20,g.n),bn=Math.min(12,b.n),ln=Math.min(20,l.n)*2;
   const avg=(gn*g.m+bn*b.m+ln*l.m+3*p)/(gn+bn+ln+3);
   const uncertainty=Math.sqrt(Math.log(2+steps)/(1+n+b.n));
   let v=avg+p*.5;
   if(method==='qlearning')v=(gn*g.q+bn*b.q+ln*l.q)/(Math.max(1,gn+bn+ln))*.4+avg*.6+p*.5;
   else if(method==='bayes')v=avg+(training?.04:adapt?.012:0)/Math.sqrt(1+n)+p*.4;
   else if(method==='bandit')v=avg+(training?.025:adapt?.006:0)*uncertainty+p*.4;
   else if(method==='evolution')v=p+avg*.4;
   else if(method==='belief'){const [kind,id]=a.split(':'),t=map.get(id);
    v=avg+p*.4+(kind==='trial'&&t?clamp(m.belief/8,0,1)*t.coverage*t.accuracy*.025:0);}
   if(a.startsWith('install:')&&m.evidence[a.split(':')[1]])v+=clamp(m.evidence[a.split(':')[1]].gain,-.15,.15);
   if(a==='keep')v+=.012;
   if(v>score){score=v;best=a;}
  }
  return best;
 }
 function learn(before,a,reward,after,done){
  if(!dynamic)return;
  steps++;const m=stateFor(memory,before.warehouse),k=context(before),k2=context(after),b=broad(before),b2=broad(after);
  const elapsed=Math.max(1,after.day-before.day),daily=Math.max(1,before.potentialDailyRevenue??before.demandEstimate*before.meanPrice);
  const margin=reward/(daily*elapsed);
  const prior=before.lastPeriodDays?before.lastProfit/(daily*before.lastPeriodDays):margin;
  const improvement=clamp(margin-prior,-1,1);
  const r=clamp(.65*margin+.35*improvement,-2,2);
  const update=(table,key,next)=>{const e=entry(table,key,a);e.n++;const d=r-e.m;e.m+=d/e.n;e.s+=d*(r-e.m);
   const future=done?0:Math.max(0,...after.actions.map(x=>lookup(table,next,x).q));
   const discount=Math.pow(1.08,-elapsed/365);e.q+=(.18/Math.sqrt(e.n))*(r+discount*future-e.q);};
  if(training||adapt)update(local,k,k2);if(training){update(global,k,k2);update(global,'b|'+b,'b|'+b2);}
  const [kind,id]=a.split(':');
  if(kind==='trial'){m.trials.add(id);m.lastTrial=before.day;m.evidence[id]={gain:improvement,margin,day:before.day};}
  if(a!=='keep')m.lastChange=before.day;
  if(after.auditSamples>before.auditSamples){
   const n=after.auditSamples-before.auditSamples,observed=Number.isFinite(after.auditTotal-before.auditTotal)?(after.auditTotal-before.auditTotal)/n:(after.auditedError??m.belief);
   m.belief=(m.belief*m.beliefN+observed*n)/(m.beliefN+n);m.beliefN=Math.min(100,m.beliefN+n);
  }
 }
 return {choose,learn,begin(){for(const obj of [local,memory,fixed])for(const k of Object.keys(obj))delete obj[k];steps=0;},exportModel(){return {method,version:POLICY_VERSION,weights:[...weights],table:global};}};
}
export function newWeights(seed){const r=random(seed);return Array.from({length:4},()=>.2+r()*1.8);}

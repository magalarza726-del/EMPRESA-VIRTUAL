import {verifyStaffing} from '../v402/staffing.js';
// V5.21 experimental open-loop annual investment policies on a single continuous state.
import {Enterprise} from '../v402/enterprise.js';
import {applyPlan} from '../v35/transition.js';
import {validatePlan,deployment} from '../v33/profile.js';
import {keepPlan} from '../v33/experiment.js';
import {availableEquipment} from '../v33/catalogue.js';
import {compatible,passage} from '../v33/physics.js';
import {derive,makeCase} from '../v43/design.js';
import {publicCase} from '../v403/design.js';
import {repartition} from './reviewer.js';
import {auditEpisode,near} from './audit.js';
import {SCENARIOS,ARMS,multiplier} from './robust.js';
import {POLICIES} from '../v402/read-model.js';
export const YEARS=[1,3,5,10,15,20];
export const ROOT=524026, ROOTS=[524026,524126,524226];
export const SC=SCENARIOS.filter(s=>['reference','joint'].includes(s.name));
const sum=a=>a.reduce((s,x)=>s+x,0),mean=a=>sum(a)/a.length;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function check(v,m){if(!v)throw Error(m);}
export function networkCase({seed=ROOT,split='test',index=0,sites=3,business='retail',market='evidence-informed',calibration=null}={}){
 const raw=makeCase({seed,split,index,mode:market,calibration});
 const before=raw.profile.skuDistinct;
 check(Number.isInteger(sites)&&sites>=1&&sites<=20&&sites<=before,'Network size exceeds SKU domain');
 const {c,controls}=repartition(raw,sites,{extended:true}),p=c.profile;
 // Operational archetypes are controlled scenarios, not empirical business distributions.
 // Repartition always starts greenfield; keep a separate original brownfield arm.
 if(business==='legacy'&&sites===3)return {c:raw,controls:{scope:'Original network, no repartition'},business};
 if(business==='retail'){
  for(const w of p.warehouses){w.customerMix=[.85,.15];w.reserve=.12;}
 }else if(business==='ecommerce'){
  p.laborPolicy.pickSetupMinutes*=1.5;p.laborPolicy.erpConstrainedFraction=.9;
  for(const w of p.warehouses){w.customerMix=[.95,.05];w.reserve=.20;for(const x of w.products)x.cv=clamp(x.cv*1.3,0,5);}
 }else if(business==='wholesale'){
  p.laborPolicy.pickMinutesPerUnit*=.75;p.laborPolicy.pickSetupMinutes*=.7;
  for(const w of p.warehouses){w.customerMix=[.35,.65];w.reserve=.08;for(const x of w.products)x.cv=clamp(x.cv*.75,0,5);}
 }else throw Error('Unsupported operational archetype');
 return {c,controls,business};
}
export function actions(c){
 const out=[{id:'keep',ref:'keep',changes:[]}],p=c.profile,market=availableEquipment(c.catalogue,p.region);
 const refs=['manual','barcode','rfid_hand','drone_rfid','rfid_gate','robot_rfid','scale_bins'];
 for(const ref of refs){
  const e=market.find(e=>e.referenceId===ref);if(!e)continue;
  const ws=p.warehouses.filter(w=>w.products.some(x=>compatible(e,x,w))).sort((a,b)=>sum(b.products.map(x=>x.record*x.cost))-sum(a.products.map(x=>x.record*x.cost))||a.id-b.id);
  if(!ws.length)continue;
  const st=passage(e)||['fixed','portal','shelf'].includes(e.platform)?'continuous':'cycle';
  out.push({id:ref,ref,changes:[{site:ws[0].id,...deployment(e.id,st)}]});
  if(['manual','rfid_hand'].includes(ref)&&st==='cycle')out.push({id:ref+'-frequent',ref,changes:[{site:ws[0].id,...deployment(e.id,st,{interval:3,fraction:.28})}]});
 }
 // A portfolio is deliberately finite. Include one multi-site deployment when compatible.
 const hand=market.find(e=>e.referenceId==='rfid_hand');
 if(hand){const changes=p.warehouses.filter(w=>w.products.some(x=>compatible(hand,x,w))).map(w=>({site:w.id,...deployment(hand.id,'cycle')}));
  if(changes.length>1)out.push({id:'rfid-all',ref:'rfid_hand',changes});
 }
 return out;
}
function reconstruct(profile){
 const p=structuredClone(profile);let adjustment=0;
 for(const w of p.warehouses){
  const v=sum(w.products.map(x=>x.record*x.volume)),ratio=v>w.capacity?w.capacity/v:1;
  for(const x of w.products){x.stock=Math.floor(x.record*ratio);adjustment+=x.record-x.stock;}
  w.usedVolume=sum(w.products.map(x=>x.stock*x.volume));
 }
 return {p,adjustment};
}
class AnnualEnterprise extends Enterprise{
 step(){
  const m=multiplier(this.scenario.schedule??'flat',this.day,this.days);
  if(m===1)return super.step();
  const ps=this.w.flatMap(w=>w.products),old=ps.map(p=>p.demand);
  try{ps.forEach((p,i)=>p.demand=old[i]*m);super.step();}
  finally{ps.forEach((p,i)=>p.demand=old[i]);}
 }
}
export function validateSchedule(schedule,library,years){
 check(Array.isArray(schedule)&&schedule.length===years,'One action per year required');
 const ids=new Set(library.map(a=>a.id));check(schedule.every(a=>ids.has(a)),'Unknown annual action');
 return [...schedule];
}
export function runSchedule(c,library,schedule,{years,seed,scenario=SC[0],workforce='fixed',forecast=false,readPolicy='R2',diagnostics=false}){
 validateSchedule(schedule,library,years);
 check(Object.hasOwn(POLICIES,readPolicy),'Unknown read policy');
 const rec=forecast?reconstruct(c.profile):{p:structuredClone(c.profile),adjustment:0},p=rec.p,days=365*years;
 const env=new AnnualEnterprise(p,{plan:keepPlan(p),seed,days,catalogue:c.catalogue,workforce,extendedHorizon:true,scenario:{...c.correction.flags,...scenario,readPolicy:POLICIES[readPolicy]}});
 const planned=[];
 for(let y=0;y<years;y++){
  check(env.day===y*365,'Annual clock drift');
  const a=library.find(x=>x.id===schedule[y]);
  // Preserve state, other sites, asset ages and outstanding receipts. A keep action
  // is no intervention; automatic lifecycle renewal is still active.
  if(a.changes.length){
   const desired=env.w.map(w=>w.devices.map(d=>({equipmentId:d.id,strategy:d.strategy})));
   for(const d of a.changes){desired[d.site]=[{equipmentId:d.equipmentId,strategy:d.strategy}];}
   const current={...env.profile,warehouses:env.w.map(w=>({...w,installed:w.devices.map(d=>({equipmentId:d.id,strategy:d.strategy,ageDays:d.age}))}))};
   const checked=validatePlan(current,c.catalogue,desired);
   // Apply only changed sites; no re-tagging / accidental replacement elsewhere.
   for(const d of a.changes)applyPlan(env,d.site,checked[d.site]);
  }
  planned.push({year:y+1,action:a.id,startDay:env.day,cash:env.cash,budget:env.investmentBudget,assets:env.w.map(w=>w.devices.map(d=>({id:d.id,age:d.age})))});
  const end=(y+1)*365;
  while(env.day<end)env.advance(end);
 }
 const r=env.result();auditEpisode(r,p,days);
 const staffing=verifyStaffing(env);
 near(sum(r.annual.map(y=>y.npv)),r.npv,'temporal NPV',.001);
 near(sum(r.annual.map(y=>y.cashFlowNpv)),r.cashFlowNpv,'temporal cash-flow NPV',.001);
 return {...(staffing?{staffing}:{}),...(diagnostics?{ledger:r.ledger,metrics:r.metrics,profit:r.profit,cashResidual:r.cashResidual,conservation:r.conservation}:{}),decisionNpv:r.decisionNpv,cashFlowNpv:r.cashFlowNpv,terminal:r.terminal,service:r.service,iri:r.iri,potentialRevenue:r.potentialRevenue,cash:r.cash,budget:r.budget,planned,observedAdjustment:rec.adjustment,
  annual:r.annual.map(y=>({year:y.year,cashFlowNpv:y.cashFlowNpv,npv:y.npv,cash:y.cash,budget:y.budget,service:y.service,iri:y.iri,transitions:y.ledger.transition,training:y.ledger.trainingCost,salvage:y.ledger.salvage,warehouses:y.warehouses.map(w=>({id:w.id,staff:w.staff,devices:w.devices.map(d=>({id:d.id,age:d.age,reference:env.equipment.get(d.id)?.referenceId??d.id}))}))}))};
}
export function payback(annual){
 // Discounted incremental cash-flow payback at year end, maintained to horizon;
 // no terminal liquidation is credited. Keep is classified separately.
 let total=0;const c=annual.map(x=>total+=x);
 return c.every(x=>Math.abs(x)<1e-8)?0:(c.findIndex((x,i)=>x>=0&&c.slice(i).every(z=>z>=0))+1||null);
}
export function trials(c,library,schedule,{years,root,repeats,scenarios=SC,workforce,forecast,baseline=null}){
 const rows=[];
 for(const s of scenarios)for(let rep=0;rep<repeats;rep++){
  const seed=derive(root,c.seed,c.split,c.index,'v524-events',rep);
  const base=baseline?.find(r=>r.scenario===s.name&&r.rep===rep)?.base??runSchedule(c,library,Array(years).fill('keep'),{years,seed,scenario:s,workforce,forecast});
  try{
   const r=schedule.every(a=>a==='keep')?base:runSchedule(c,library,schedule,{years,seed,scenario:s,workforce,forecast});
   near(r.potentialRevenue,base.potentialRevenue,'paired potential sales',.001);
   const annual=r.annual.map((a,i)=>a.cashFlowNpv-base.annual[i].cashFlowNpv);
   rows.push({scenario:s.name,rep,seed,feasible:true,delta:r.decisionNpv-base.decisionNpv,serviceDelta:r.service-base.service,iriDelta:r.iri-base.iri,payback:payback(annual),annualDeltaCashFlow:annual,annual:r.annual,planned:r.planned,base});
  }catch(e){
   if(!/^Infeasible transition|^Unavailable equipment/.test(e.message))throw e;
   rows.push({scenario:s.name,rep,seed,feasible:false,reason:e.message,delta:0,serviceDelta:0,iriDelta:0,payback:null,base});
  }
 }
 return rows;
}
export function metrics(rows,limit){
 const names=[...new Set(rows.map(r=>r.scenario))],ok=rows.every(r=>r.feasible),vs=names.map(n=>mean(rows.filter(r=>r.scenario===n).map(r=>r.delta)));
 const vals=ok?vs:vs.map(()=>0),loss=vals.map(x=>Math.max(0,-x)).sort((a,b)=>b-a);
 const service=ok?Math.min(...names.map(n=>mean(rows.filter(r=>r.scenario===n).map(r=>r.serviceDelta)))):0;
 const pb=ok&&rows.every(r=>r.payback!==null&&r.payback<=limit);
 return {feasible:ok,meanDelta:mean(vals),utility:mean(vals)-.5*mean(loss.slice(0,2)),minService:service,paybackPass:pb,eligible:ok&&service>=-.005,eligiblePayback:ok&&service>=-.005&&pb,lossRate:mean(vals.map(v=>+(v<0)))};
}
export function request(c,library,years,workforce,business){
 const features={...publicCase(c),decisionContext:{days:years*365,workforce,business}};
 const cat=new Map(c.catalogue.map(e=>[e.id,e]));
 const candidates=library.map(a=>({candidate:a.id,kind:a.id==='keep'?'keep':'single',references:[a.ref],changes:a.changes.map(d=>({site:d.site,strategy:d.strategy,equipment:cat.get(d.equipmentId)}))}));
 return {features,candidates};
}
export function staticReport({seed=ROOT,split,index,sites,business,years,workforce,market,calibration,root,repeats=2,forecast=false}){
 const {c,controls}=networkCase({seed,split,index,sites,business,market,calibration}),library=actions(c);
 const baseline=trials(c,library,Array(years).fill('keep'),{years,root,repeats,workforce,forecast});
 const rows=library.map(a=>{
  const schedule=[a.id,...Array(years-1).fill('keep')];
  const rs=a.id==='keep'?baseline:trials(c,library,schedule,{years,root,repeats,workforce,forecast,baseline});
  return {candidate:a.id,metrics:metrics(rs,Math.min(3,years)),rows:rs.map(({base,annual,planned,...r})=>r)};
 });
 return {version:'5.24',kind:'network',seed,split,index,company:c.companyId,sites,years,business,workforce,market,root,repeats,forecast,controls,request:request(c,library,years,workforce,business),rows,commit:process.env.GITHUB_SHA??null,industrialCalibration:false};
}
export function search(c,library,{years,workforce,root,repeats=2,budget=24,limit=Math.min(3,years),scenarios=SC}){
 const cache=new Map(),trace=[];
 const baseline=trials(c,library,Array(years).fill('keep'),{years,root,repeats,workforce,forecast:true,scenarios});
 function inspect(schedule){
  const key=schedule.join('|');if(cache.has(key))return cache.get(key);
  if(cache.size>=budget)return null;
  const t=performance.now(),rs=schedule.every(x=>x==='keep')?baseline:trials(c,library,schedule,{years,root,repeats,workforce,forecast:true,baseline,scenarios});
  const v={schedule:[...schedule],...metrics(rs,limit),seconds:(performance.now()-t)/1000};
  cache.set(key,v);trace.push(v);return v;
 }
 for(const a of library)inspect([a.id,...Array(years-1).fill('keep')]);
 const best=(list,pb=false)=>[...list].filter(x=>pb?x.eligiblePayback:x.eligible).sort((a,b)=>b.utility-a.utility||a.schedule.join('|').localeCompare(b.schedule.join('|')))[0];
 const staticBest=best(trace),staticPayback=best(trace,true);
 check(staticBest&&staticPayback,'Keep baseline missing');
 // Bounded coordinate search. All annual positions are eligible, not exhaustive.
 // Early, middle, late positions are interleaved; carry best complete path forward.
 const order=Array.from({length:years},(_,i)=>i).sort((a,b)=>Math.min(a,years-1-a)-Math.min(b,years-1-b)||a-b);
 const ranked=[...trace].sort((a,b)=>b.utility-a.utility).map(x=>x.schedule[0]);
 for(let pass=0;pass<2&&cache.size<budget;pass++){
  for(const y of order){for(const a of ranked.slice(0,4)){for(const pb of [false,true]){
   const incumbent=best(trace,pb),s=[...incumbent.schedule];s[y]=a;inspect(s);if(cache.size>=budget)break;
  }if(cache.size>=budget)break;}if(cache.size>=budget)break;}
 }
 return {staticBest,staticPayback,temporalBest:best(trace),temporalPayback:best(trace,true),trace,uniqueForecastSchedules:cache.size,forecastEpisodes:cache.size*scenarios.length*repeats,forecastSeeds:[...new Set(baseline.map(x=>x.seed))],root,limit};
}

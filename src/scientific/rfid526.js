// V5.26 matched causal stress experiment; unchanged V5.25 defaults.
import {makeCase,derive} from '../v43/design.js';
import {repartition} from './reviewer.js';
import {runSchedule,metrics,payback} from './temporal.js';
import {referenceEquipment,availableEquipment,validateEquipment} from '../v33/catalogue.js';
import {deployment} from '../v33/profile.js';
import {compatible,passage} from '../v33/physics.js';
import {near} from './audit.js';
import {SCENARIOS} from './robust.js';
const sum=a=>a.reduce((s,x)=>s+x,0);
export const ROOT=526826,CASES=[0,1,2,3,4,6,7,8],VOLUMES=[1,4,16],ARMS=['base','r4','r5','source_tag','no_scan_fee','field_rate_stress','adaptive_labor','combined','r7','paid_fleet','combined_r7'];
const SC=SCENARIOS.filter(x=>['reference','joint'].includes(x.name));
const check=(x,m)=>{if(!x)throw Error(m);};
export function controls(index){
 check(CASES.includes(index),'Invalid case');
 const raw=makeCase({seed:ROOT,split:'validation',index,mode:'fixed'});
 const {c}=repartition(raw,3,{extended:true});
 // Only use cases with a common compatible RFID/barcode/physical-count site.
 // Controlled offer arm: make core offers accessible in every matched firm. This removes market availability as a confound, not hardware downtime or financial feasibility.
 c.catalogue=c.catalogue.map(e=>['manual','barcode','rfid_hand'].includes(e.referenceId)?validateEquipment({...e,available:true,erpCompatible:true}):e);
 const offers=availableEquipment(c.catalogue,c.profile.region);
 const refs=['manual','barcode','rfid_hand','rfid_gate','rfid_shelf','drone_rfid'];
 const equip=Object.fromEntries(refs.map(ref=>[ref,offers.find(e=>e.referenceId===ref)]));
 check(equip.manual&&equip.barcode&&equip.rfid_hand,'Core offer unavailable');
 const common=c.profile.warehouses.filter(w=>['manual','barcode','rfid_hand'].every(ref=>w.products.some(p=>compatible(equip[ref],p,w))));
 check(common.length,'No common site');
 const site=common.sort((a,b)=>sum(b.products.map(p=>p.record*p.cost))-sum(a.products.map(p=>p.record*p.cost))||a.id-b.id)[0].id;
 const lib=[{id:'keep',ref:'keep',changes:[]}];
 for(const ref of refs){
  const e=equip[ref];if(!e||!c.profile.warehouses[site].products.some(p=>compatible(e,p,c.profile.warehouses[site])))continue;
  const mode=passage(e)||['fixed','shelf','portal'].includes(e.platform)?'continuous':'cycle';
  lib.push({id:ref,ref,changes:[{site,...deployment(e.id,mode)}]});
  if(['manual','barcode','rfid_hand'].includes(ref))lib.push({id:ref+'-frequent',ref,changes:[{site,...deployment(e.id,'cycle',{interval:3,fraction:.28})}]});
 }
 return {c,site,library:lib};
}
export function scaleCase(original,volume){
 check(VOLUMES.includes(volume),'Invalid volume');
 const c=structuredClone(original),p=c.profile;p.budget*=volume;p.workingCapital*=volume;
 for(const w of p.warehouses){
  w.capacity*=volume;w.staff*=volume;check(w.staff<=1000,'Staff outside engine domain');
  for(const x of w.products){for(const k of ['stock','record','target','reorder','demand'])x[k]*=volume;}
  w.usedVolume=sum(w.products.map(x=>x.stock*x.volume));
 }
 return c;
}
export function armCase(original,arm,{volume=1}={}){
 check(ARMS.includes(arm),'Invalid arm');
 const c=structuredClone(original),p=c.profile,combo=arm==='combined'||arm==='combined_r7',fleet=arm==='paid_fleet';
 // Supplier labeling: already-present tags treated as sunk; receipt tags transferred to suppliers.
 // Not a societal total cost: compare focal firm's economics.
 if(arm==='source_tag'||combo)for(const w of p.warehouses)for(const x of w.products)for(const k of ['rfid|unit','rfid|case','rfid|pallet']){
  x.tags[k]=.95;x.supplierTags[k]=.95;
 }
 c.catalogue=c.catalogue.map(e=>{
  let q={...e};
  if(arm==='no_scan_fee'||combo)q.scanPrice=0; // separate reading fees from tag and software costs
  if((arm==='field_rate_stress'||combo)&&e.platform==='human'&&e.granularity==='unit'&&['rfid','barcode'].includes(e.family)){
   // Bloomingdale's observed end-to-end counted items/hour are NOT raw RF rates.
   // Stress scenario uses their reciprocal as a read+handling time before our own travel,
   // setup, labeling and verification; not a claim of calibrated net productivity.
   const rate=(e.family==='rfid'?4767:209)/3600;
   q.effectiveReadsPerSec=rate;q.nominalReadsPerSec=Math.max(q.nominalReadsPerSec,rate);q.handlingSeconds=0;
  }
  // Purchased portable fleets, not free capacity. One count kit/reader per parallel lane.
  // Throughput is still constrained by the shared real staff-minute budget.
  if(fleet&&q.platform==='human'&&['manual','barcode','rfid'].includes(q.family)){
   const n=volume;q.fleetSize=n;
   for(const k of ['price','integration','annualMaintenance','annualLicense','trainingFee','removalCost'])q[k]*=n;
  }
  return validateEquipment(q);
 });
 return {c,workforce:arm==='adaptive_labor'||combo?'adaptive-common':'fixed',policy:arm==='r7'||arm==='combined_r7'?'R7':arm==='r4'?'R4':arm==='r5'||combo?'R5':'R2',tagEstimate:arm==='combined_r7'?.99:.9};
}
export function probabilityAnyMiss(q,n){check(q>=0&&q<=1&&Number.isInteger(n)&&n>=0,'Invalid probability');if(n===0||q===1)return 0;if(q===0)return 1;return -Math.expm1(n*Math.log(q));}
function details(r){
 const m=r.metrics,l=r.ledger;
 return {decisionNpv:r.decisionNpv,cashFlowNpv:r.cashFlowNpv,service:r.service,iri:r.iri,terminal:r.terminal,potentialRevenue:r.potentialRevenue,ledger:l,metrics:m,staffEnd:r.annual.at(-1).warehouses.reduce((s,w)=>s+w.staff,0),cashResidual:r.cashResidual,conservation:r.conservation};
}
export function experiment(index,volume,{pilot=false,years=3}={}){
 const {c,site,library}=controls(index),scaled=scaleCase(c,volume),repeats=pilot?1:2,scenarios=pilot?[SC[0]]:SC,arms=pilot?['base','r4','r7','combined_r7']:ARMS;
 const results=[];
 for(const arm of arms){
  const a=armCase(scaled,arm,{volume}),rows=[];
  for(const scenario of scenarios)for(let rep=0;rep<repeats;rep++){
   const seed=derive(ROOT,'rfid526-common',index,rep);
   const opts={years,seed,scenario:{...scenario,rfidTagEstimate:a.tagEstimate},workforce:a.workforce,readPolicy:a.policy,diagnostics:true};
   const keep=runSchedule(a.c,library,Array(years).fill('keep'),opts);
   for(const plan of library){
    try{
     const r=plan.id==='keep'?keep:runSchedule(a.c,library,[plan.id,...Array(years-1).fill('keep')],opts);
     near(r.potentialRevenue,keep.potentialRevenue,'paired potential sales',.001);
     rows.push({candidate:plan.id,reference:plan.ref,scenario:scenario.name,rep,seed,feasible:true,delta:r.decisionNpv-keep.decisionNpv,serviceDelta:r.service-keep.service,iriDelta:r.iri-keep.iri,payback:payback(r.annual.map((y,i)=>y.cashFlowNpv-keep.annual[i].cashFlowNpv)),observed:details(r)});
    }catch(e){if(!/^Infeasible transition|^Unavailable equipment/.test(e.message))throw e;rows.push({candidate:plan.id,reference:plan.ref,scenario:scenario.name,rep,seed,feasible:false,reason:e.message,delta:0,serviceDelta:0,iriDelta:0,payback:null});}
   }
  }
  const candidates=library.map(p=>({id:p.id,reference:p.ref,...metrics(rows.filter(x=>x.candidate===p.id),Math.min(3,years))}));
  const best=xs=>xs.filter(x=>x.eligible).sort((a,b)=>b.utility-a.utility||a.id.localeCompare(b.id))[0]??null;
  results.push({arm,workforce:a.workforce,policy:a.policy,candidates,selected:best(candidates),bestManual:best(candidates.filter(x=>x.reference==='manual')),bestRFID:best(candidates.filter(x=>x.reference.includes('rfid'))),rows});
 }
 const p=scaled.profile;
 return {version:'5.27',kind:'rfid-mechanism',pilot,index,company:c.companyId,volume,site,years,root:ROOT,repeats,scenarios:scenarios.map(x=>x.name),sku:p.skuDistinct,sector:p.sector,wage:p.laborCost,staff:sum(p.warehouses.map(w=>w.staff)),stock:sum(p.warehouses.flatMap(w=>w.products.map(x=>x.stock))),dailyDemand:sum(p.warehouses.flatMap(w=>w.products.map(x=>x.demand))),budget:p.budget,library,results,commit:process.env.GITHUB_SHA??null,industrialCalibration:false};
}

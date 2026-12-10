import {makeBase,configure,ARMS} from './design.js';
import {runEpisode as legacyRun} from '../v35/enterprise.js';
import {runEpisode as correctedRun} from './enterprise.js';
import {derive} from '../v35/design.js';
import {keepPlan} from '../v33/experiment.js';
import {deployment} from '../v33/profile.js';
import {compatible,passage} from '../v33/physics.js';
import {availableEquipment,validateEquipment} from '../v33/catalogue.js';
const selectedRefs=['manual','barcode','rfid_hand','rfid_gate','rfid_shelf','drone_rfid','drone_cam','robot_rfid','robot_vision'];
const broad=new Set(['T0','T5','T6']);
export function plansFor(base){
 const {profile:p,catalogue}=base,keep=keepPlan(p),byRef=new Map();
 for(const e of availableEquipment(catalogue,p.region)){if(!byRef.has(e.referenceId))byRef.set(e.referenceId,e);}
 const eligible=(w,e)=>w.products.some(x=>compatible(e,x,w));
 const score=w=>w.products.reduce((z,x)=>z+x.record*x.cost,0);
 const ws=[...p.warehouses].sort((a,b)=>score(b)-score(a)||a.id-b.id);
 const manual=byRef.get('manual'),rfid=byRef.get('rfid_hand');
 const site=ws.find(w=>manual&&rfid&&eligible(w,manual)&&eligible(w,rfid))??ws[0];
 const all=[{id:'keep',references:[],plan:keep}];
 function add(id,entries,refs){
  const plan=structuredClone(keep);
  for(const [w,ds] of entries)plan[w.id]=ds;
  all.push({id,references:refs,plan});
 }
 for(const [ref,e] of byRef){
  const w=eligible(site,e)?site:ws.find(w=>eligible(w,e));if(!w)continue;
  const st=passage(e)||['fixed','shelf','portal'].includes(e.platform)?'continuous':'cycle';
  add(ref,[[w,[deployment(e.id,st)]]],[ref]);
  if(['manual','barcode','rfid_hand','drone_rfid','drone_cam'].includes(ref)){
   for(const interval of [3,14])add(ref+'-cycle-'+interval,[[w,[deployment(e.id,'cycle',{interval,fraction:.28})]]],[ref]);
   add(ref+'-all',ws.filter(z=>eligible(z,e)).map(z=>[z,[deployment(e.id,'cycle')]]),[ref]);
  }
 }
 // A same-family complementary pair previously screened out by the candidate generator.
 for(const [a,b] of [['rfid_hand','drone_rfid'],['rfid_hand','rfid_gate'],['drone_rfid','manual'],['drone_cam','rfid_hand']]){
  const x=byRef.get(a),y=byRef.get(b);if(!x||!y)continue;
  const w=ws.find(w=>eligible(w,x)&&eligible(w,y));if(!w)continue;
  add(a+'+'+b,[[w,[deployment(x.id,passage(x)?'continuous':'cycle'),deployment(y.id,passage(y)?'continuous':'cycle')]]],[a,b]);
 }
 return all;
}
function addFleets(c,plans){
 const byId=new Map(c.catalogue.map(e=>[e.id,e]));
 for(const p of plans.filter(p=>['manual','rfid_hand','barcode','drone_rfid','robot_rfid'].includes(p.id))){
  const row=p.plan.find(r=>r.some(d=>byId.get(d.equipmentId)?.referenceId===p.id&&!d.equipmentId.startsWith('installed-')));
  if(!row)continue;
  const d=row.find(d=>byId.get(d.equipmentId)?.referenceId===p.id&&!d.equipmentId.startsWith('installed-')),e=byId.get(d.equipmentId);
  const fleet=validateEquipment({...e,id:e.id+'-fleet2',fleetSize:2,price:e.price*2,integration:e.integration*2,annualMaintenance:e.annualMaintenance*2,annualLicense:e.annualLicense*2,trainingFee:e.trainingFee*2,removalCost:e.removalCost*2});
  c.catalogue.push(fleet);
  const plan=p.plan.map(r=>r.map(d=>d.equipmentId===e.id?{...d,equipmentId:fleet.id}:d));
  plans.push({id:p.id+'-fleet2',references:p.references,plan});
 }
}
const near=(a,b)=>Math.abs(a-b)<=Math.max(.001,Math.abs(b)*1e-9);
export function compact(v){
 return {value:v.decisionNpv,service:v.service,iri:v.iri,potentialRevenue:v.potentialRevenue,ledger:v.ledger,metrics:v.metrics,cashResidual:v.cashResidual,conservation:v.conservation,annual:v.annual.map(y=>({year:y.year,npv:y.npv,cashFlowNpv:y.cashFlowNpv,ledger:y.ledger,metrics:y.metrics,iri:y.iri,service:y.service}))};
}
export function runCase(base,{days=3650,repeats=2,arms=Object.keys(ARMS),write=()=>{}}={}){
 const original=plansFor(base),workforce=['fixed','adaptive-common','contract-flex'][base.index%3],totals={attempted:0,ok:0,infeasible:0},expectedDemand=new Map();
 for(const arm of arms){
  const c=configure(base,arm),flags=c.correction.flags,run=arm==='T0'?legacyRun:correctedRun;
  let plans=structuredClone(broad.has(arm)?original:original.filter(p=>p.id==='keep'||selectedRefs.includes(p.id)));
  if(arm==='T5'||arm==='T6')addFleets(c,plans);
  for(let r=0;r<repeats;r++){
   const seed=derive(base.seed,'correction-events',base.index,r),opts={seed,days,workforce,catalogue:c.catalogue,scenario:flags};
   const control=run(c.profile,keepPlan(c.profile),opts);
   if(expectedDemand.has(r)&&!near(control.potentialRevenue,expectedDemand.get(r)))throw Error('Exogenous demand changed across arms');
   expectedDemand.set(r,control.potentialRevenue);
   for(const p of plans){
    const row={company:base.companyId,index:base.index,sector:c.profile.sector,band:base.band,stratum:base.stratum,state:base.state,mode:base.mode,workforce,arm,plan:p.id,references:p.references,replicate:r,seed,days};
    totals.attempted++;
    try{
     const v=p.id==='keep'?control:run(c.profile,p.plan,opts);
     if(!near(v.potentialRevenue,control.potentialRevenue))throw Error('Demand mismatch');
     if(v.annual.length!==Math.ceil(days/365)||!Number.isFinite(v.decisionNpv))throw Error('Invalid annual coverage');
     write({...row,status:'ok',delta:v.decisionNpv-control.decisionNpv,baseline:control.decisionNpv,...compact(v)});totals.ok++;
    }catch(e){if(!/^Infeasible transition|^Unavailable equipment/.test(e.message))throw e;write({...row,status:'infeasible',reason:e.message});totals.infeasible++;}
   }
  }
 }
 return totals;
}

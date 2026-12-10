import {candidatePlans as oldPlans,compactPlans} from '../v35/plans.js';
import {availableEquipment,validateEquipment,featureVector} from '../v33/catalogue.js';
import {compatible,passage} from '../v33/physics.js';
import {deployment} from '../v33/profile.js';
import {keepPlan} from '../v33/experiment.js';
export function candidatePlans(c,opts={}){
 const raw=oldPlans(c,opts),plans=opts.profile==='full'?raw:compactPlans(raw,c.index);
 const byId=new Map(c.catalogue.map(e=>[e.id,e])),market=availableEquipment(c.catalogue,c.profile.region);
 const base=keepPlan(c.profile),seen=new Set(plans.map(p=>JSON.stringify(p.plan)));
 function add(plan,label,refs,kind){
  const k=JSON.stringify(plan);if(seen.has(k))return;seen.add(k);
  plans.push({id:'X'+String(plans.length).padStart(4,'0'),labels:[label],references:refs,kind,plan});
 }
 const bestSite=(a,b)=>c.profile.warehouses.filter(w=>w.products.some(p=>compatible(a,p,w))&&(!b||w.products.some(p=>compatible(b,p,w)))).sort((x,y)=>y.products.reduce((s,p)=>s+p.record*p.cost,0)-x.products.reduce((s,p)=>s+p.record*p.cost,0)||x.id-y.id)[0];
 const get=ref=>market.find(e=>e.referenceId===ref);
 for(const [a,b] of [['rfid_hand','drone_rfid'],['rfid_hand','rfid_gate'],['drone_rfid','manual']]){
  const x=get(a),y=get(b);if(!x||!y)continue;const w=bestSite(x,y);if(!w)continue;
  const plan=structuredClone(base);plan[w.id]=[deployment(x.id,passage(x)?'continuous':'cycle'),deployment(y.id,passage(y)?'continuous':'cycle')];add(plan,'pair:'+a+'+'+b,[a,b],'pair');
 }
 for(const ref of ['manual','barcode','rfid_hand','drone_rfid','robot_rfid']){
  const e=get(ref);if(!e)continue;const w=bestSite(e);if(!w)continue;
  const fleet=validateEquipment({...e,id:e.id+'-fleet2',fleetSize:2,price:e.price*2,integration:e.integration*2,annualMaintenance:e.annualMaintenance*2,annualLicense:e.annualLicense*2,trainingFee:e.trainingFee*2,removalCost:e.removalCost*2});
  c.catalogue.push(fleet);byId.set(fleet.id,fleet);
  const plan=structuredClone(base);plan[w.id]=[deployment(fleet.id,'cycle')];add(plan,ref+':fleet2',[ref],'fleet');
 }
 return expandPolicies(plans,c.catalogue);
}
export function expandPolicies(plans,catalogue){
 const byId=new Map(catalogue.map(e=>[e.id,e]));
 const output=[];
 for(const p of plans){
  // One common keep reference; changing policy on unchanged installed hardware is a separate candidate.
  output.push({...p,references:p.references??[],readPolicy:'R2'});
  const hasDirect=p.plan.flat().some(d=>{const e=byId.get(d.equipmentId);return e?.family==='rfid'&&!passage(e)});
  if(hasDirect)output.push({...p,references:p.references??[...new Set(p.plan.flat().map(d=>byId.get(d.equipmentId)?.referenceId).filter(Boolean))],id:p.id+'-R4',labels:[...p.labels,'R4'],kind:p.kind==='keep'?'policy':p.kind,readPolicy:'R4'});
 }
 return output;
}
export function planFeatures(p,catalogue){
 const byId=new Map(catalogue.map(e=>[e.id,e]));
 return p.plan.map(row=>row.map(d=>{const e=byId.get(d.equipmentId);return {strategy:{...d.strategy},equipment:{...featureVector(e),fleetSize:e.fleetSize??1}}}));
}

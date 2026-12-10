import {buildProfile,deployment} from './profile.js';
import {referenceEquipment,REFERENCES,featureVector,sampleEquipment,availableEquipment} from './catalogue.js';
import {runEpisode} from './enterprise.js';
import {cohort} from '../v32/experiment.js';
import {compatible} from './physics.js';
export const keepPlan=p=>p.warehouses.map(w=>w.installed.map(d=>({equipmentId:d.equipmentId,strategy:d.strategy})));
export const samePlan=(p,equipmentId,s='cycle',overrides={})=>p.warehouses.map(()=>[deployment(equipmentId,s,overrides)]);
export function initialFeatures(p,catalogue,plan){
 // Only observable inputs: no future sales, incidents or hidden true stock.
 const byId=new Map(catalogue.map(e=>[e.id,e]));
 return {company:{sector:p.sector,scale:p.scale,region:p.region,sku:p.skuDistinct,budget:p.budget,workingCapital:p.workingCapital??null,wage:p.laborCost,discountRate:p.discountRate,holdingRateDaily:p.holdingRateDaily,shortageRate:p.shortageRate,renewableBudget:!!p.renewableBudget},
 warehouses:p.warehouses.map((w,i)=>({staff:w.staff,capacity:w.capacity,rackHeightM:w.rackHeightM,routeDistanceM:w.routeDistanceM,fixedReadDistanceM:w.fixedReadDistanceM,mobileAccess:w.mobileAccess,droneAllowed:w.droneAllowed,leadTimeDays:w.leadTimeDays,estimatedErrorRate:w.errorRate,estimatedShrinkRate:w.shrinkRate,trainingLevel:w.trainingLevel,reserve:w.reserve,
  products:w.products.map(x=>({sku:x.id,record:x.record,price:x.price,cost:x.cost,demandEstimate:x.demand,cv:x.cv,volume:x.volume,pack:x.pack,palletUnits:x.palletUnits,zone:x.zone,heightM:x.heightM,metalFraction:x.metalFraction,liquidFraction:x.liquidFraction,occlusion:x.occlusion,weightVariation:x.weightVariation,bulk:x.bulk,uniformWeight:x.uniformWeight,regularGeometry:x.regularGeometry,levelMeasurable:x.levelMeasurable,tagFractions:{...x.tags},supplierTagFractions:{...x.supplierTags}})),
  installed:w.installed.map(d=>({ageDays:d.ageDays,strategy:d.strategy,equipment:featureVector(byId.get(d.equipmentId))})),
  proposed:plan[i].map(d=>({strategy:d.strategy,equipment:featureVector(byId.get(d.equipmentId))}))}))};
}
export function pairedEvaluation(p,catalogue,plan,{seed=2042,days=3650,workforce='fixed',scenario={},baseline=null}={}){
 const options={catalogue,seed,days,workforce,scenario},control=baseline??runEpisode(p,keepPlan(p),options);
 try{
  const v=runEpisode(p,plan,options);
  if(Math.abs(v.potentialRevenue-control.potentialRevenue)>Math.max(1e-5,control.potentialRevenue*1e-10))throw Error('Unpaired potential demand');
  return {status:'ok',company:p.id,seed,days,decisionNpv:v.decisionNpv,baseDecisionNpv:control.decisionNpv,delta:v.decisionNpv-control.decisionNpv,gain:100*(v.decisionNpv-control.decisionNpv)/Math.max(1,control.potentialRevenue),iri:v.iri,baseIri:control.iri,service:v.service,baseService:control.service,ledger:v.ledger,metrics:v.metrics,annual:v.annual,actions:v.actions,features:initialFeatures(p,catalogue,plan)};
 }catch(e){if(/^Infeasible transition|^Unavailable equipment/.test(e.message))return {status:'infeasible',company:p.id,seed,reason:e.message,features:initialFeatures(p,catalogue,plan)};throw e;}
}
export function pilot({n=10,days=90,seed=2042,mode='fixed',calibration=null,scope='all'}={}){
 const firms=cohort(n,seed),rows=[];
 for(const [i,c] of firms.entries()){
  const p=buildProfile(c,{calibration:calibration?.splits?.[c.split]?{...calibration.splits[c.split],source:calibration.source}:null,seed});
  const cat=referenceEquipment().map(e=>mode==='fixed'?e:sampleEquipment(e,seed+83,i,{mode,region:p.region}));
  const options={seed:seed+907,days,catalogue:cat};
  const baseline=runEpisode(p,keepPlan(p),options);
  for(const [j,ref] of REFERENCES.entries()){
   const original=referenceEquipment().findIndex(x=>x.id===ref.equipmentId),e=cat[original];
   if(!availableEquipment([e],p.region).length||!p.warehouses.some(w=>w.products.some(x=>compatible(e,x,w)))){rows.push({company:p.id,reference:ref.id,status:'infeasible',reason:'no compatible products or unavailable'});continue;}
   const eligible=p.warehouses.filter(w=>w.products.some(x=>compatible(e,x,w))).sort((a,b)=>b.products.reduce((z,x)=>z+x.record*x.cost,0)-a.products.reduce((z,x)=>z+x.record*x.cost,0)||a.id-b.id);
   const selected=new Set((scope==='single'?eligible.slice(0,1):eligible).map(w=>w.id));
   const plan=p.warehouses.map(w=>selected.has(w.id)?[deployment(e.id,ref.strategy)]:[]);
   rows.push({...pairedEvaluation(p,cat,plan,{...options,baseline}),reference:ref.id,mode,scope});
  }
 }
 return rows;
}

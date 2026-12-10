import {makeProfile as oldProfile} from '../v32/enterprise.js';
import {compatible} from './physics.js';
import {hashInt,random} from '../engine.js';
import {validateEquipment,strategy,clamp,tagKind,availableEquipment} from './catalogue.js';
const number=(v,name,lo=0,hi=Infinity)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<lo||v>hi)throw Error('Invalid '+name);return v;};
const integer=(v,name,lo=0,hi=Infinity)=>{number(v,name,lo,hi);if(!Number.isInteger(v))throw Error('Noninteger '+name);return v;};
const bool=(v,name)=>{if(typeof v!=='boolean')throw Error('Invalid '+name);return v;};
const sum=a=>a.reduce((x,y)=>x+y,0);
export function buildProfile(company,{calibration=null,synthetic=true,seed=2042}={}){
 if(!company||typeof company.id!=='string'||!company.id)throw Error('Company ID required');
 number(company.budget,'budget');number(company.laborCost,'laborCost');
 const region=company.region??'UNSPECIFIED',discountRate=number(company.discountRate??.08,'discountRate',0,1);
 // Explicit real inputs must contain product-level stock/ERP estimates and spatial information.
 if(!synthetic){
  if(!Array.isArray(company.warehouses)||!company.warehouses.length||company.warehouses.length>20)throw Error('Explicit warehouse profiles required');
  number(company.workingCapital,'workingCapital');number(company.holdingRateDaily,'holdingRateDaily',0,1);number(company.shortageRate,'shortageRate',0,1);
  const skuIds=new Map(),warehouses=company.warehouses.map((w,wi)=>{
   if(!Array.isArray(w.products)||!w.products.length)throw Error('Products required');
   const local=new Set(),products=w.products.map(p=>{
    if(typeof p.id!=='string'||!p.id||local.has(p.id))throw Error('Invalid or duplicate SKU');local.add(p.id);if(!skuIds.has(p.id))skuIds.set(p.id,skuIds.size);
    const skuIndex=skuIds.get(p.id);integer(p.stock,'stock');integer(p.record,'record');number(p.price,'price',.01);number(p.cost,'cost');number(p.demand,'demand');number(p.volume,'volume',.000001);integer(p.pack,'pack',1);integer(p.palletUnits,'palletUnits',p.pack);integer(p.zone,'zone',0);number(p.heightM,'heightM',0,w.rackHeightM);
    for(const k of ['metalFraction','liquidFraction','occlusion','weightVariation'])number(p[k],k,0,1);
    for(const k of ['bulk','levelMeasurable','uniformWeight','regularGeometry'])bool(p[k],k);
    for(const v of [...Object.values(p.tags??{}),...Object.values(p.supplierTags??{})])number(v,'tag fraction',0,1);
    const lead=integer(w.leadTimeDays,'leadTimeDays',1,365);
    return {...p,skuIndex,group:skuIndex%4,cv:number(p.cv,'cv',0,5),reorder:Math.ceil(p.demand*(lead+4)),target:Math.ceil(p.demand*(lead+16)),ordered:0,lastCorrection:-1,correctionTotal:0,failedPicks:0,tags:{...(p.tags??{})},supplierTags:{...(p.supplierTags??{})}};
   });
   return makeWarehouse(w,products,wi);
  });
  if(skuIds.size<10||skuIds.size>500)throw Error('V3.3 supported domain: 10–500 distinct SKUs');
  return {...company,region,discountRate,warehouses,skuDistinct:skuIds.size,calibrationSource:'user-input',synthetic:false,skuPerWarehouse:Math.max(...warehouses.map(w=>w.products.length))};
 }
 const base=oldProfile(company,{calibration}),warehouses=base.warehouses.map(w=>{
  const rng=random(hashInt(seed+'|geometry|'+company.id+'|'+w.id)),r=(a,b)=>a+(b-a)*rng(),o=company.warehouseOverrides?.[w.id]??{};
  const rackHeightM=o.rackHeightM??r(2,12),routeDistanceM=o.routeDistanceM??r(20,300),initialIri=number(o.initialIri??company.initialIri??r(0,.12),'initialIri',0,1);
  const products=w.products.map(p=>({...p,record:Math.max(0,p.stock+Math.round(p.stock*initialIri*r(-1,1))),palletUnits:p.pack*Math.round(r(4,12)),heightM:r(.2,rackHeightM),metalFraction:r(0,1),liquidFraction:r(0,1),occlusion:r(0,.8),weightVariation:r(0,.1),levelMeasurable:p.bulk,uniformWeight:rng()<.8,regularGeometry:rng()<.8,tags:{'rfid|unit':o.existingTagFraction??0,'barcode|unit':o.existingBarcodeFraction??r(.6,1),'barcode|case':o.existingCaseBarcodeFraction??r(.4,1)},supplierTags:{'rfid|unit':o.supplierRfidFraction??0,'barcode|unit':o.supplierBarcodeFraction??.8,'barcode|case':o.supplierCaseBarcodeFraction??.7}}));
  return makeWarehouse({...w,...o,rackHeightM,routeDistanceM,fixedReadDistanceM:o.fixedReadDistanceM??r(1,6),mobileAccess:o.mobileAccess??true,droneAllowed:o.droneAllowed??rackHeightM>3,leadTimeDays:o.leadTimeDays??company.leadTimeDays},products,w.id);
 });
 return {...base,region,discountRate,holdingRateDaily:company.holdingRateDaily??.00038,shortageRate:company.shortageRate??.12,warehouses,synthetic:true};
}
function makeWarehouse(w,products,id){
 const usedVolume=sum(products.map(p=>p.stock*p.volume));number(w.capacity,'capacity',usedVolume);integer(w.staff,'staff',1,1000);number(w.errorRate,'errorRate',0,1);number(w.shrinkRate,'shrinkRate',0,1);
 number(w.rackHeightM,'rackHeightM',.1,100);number(w.routeDistanceM,'routeDistanceM',0,100000);number(w.fixedReadDistanceM,'fixedReadDistanceM',.1,100);bool(w.mobileAccess,'mobileAccess');bool(w.droneAllowed,'droneAllowed');
 const lead=integer(w.leadTimeDays,'leadTimeDays',1,365);
 const installed=(w.installed??[]).map(d=>{if(typeof d.equipmentId!=='string'||!d.equipmentId)throw Error('Invalid installed equipment');number(d.ageDays,'ageDays',0);return {...d,strategy:strategy(d.strategy.id,d.strategy)};});
 if(new Set(installed.map(d=>d.equipmentId)).size!==installed.length)throw Error('Duplicate installed asset');
 return {...w,id,products,usedVolume,skuLookup:Object.fromEntries(products.map((p,i)=>[p.skuIndex,i])),staff:w.staff,capacity:w.capacity,installed,trainingLevel:integer(w.trainingLevel??0,'trainingLevel',0,3),overtime:0,external:0,reserve:number(w.reserve??.12,'reserve',0,.5),regular:0,ot:0,ext:0,devices:[],counts:[],auditCursor:0,knownError:0,knownSamples:0,trainingRemaining:0,minutes:0,last:{sales:0,service:1,profit:0,audits:0,discrepancy:0},suppliers:[{lead,reliability:.94,price:1},{lead:lead+3,reliability:.98,price:.97}],customerMix:[.7,.3]};
}
export function validatePlan(profile,items,plan){
 const catalogue=new Map(items.map(e=>[e.id,validateEquipment(e)]));if(catalogue.size!==items.length)throw Error('Duplicate equipment ID');
 const avail=new Set(availableEquipment(items,profile.region).map(e=>e.id));
 if(!Array.isArray(plan)||plan.length!==profile.warehouses.length)throw Error('Plan required for every warehouse');
 return plan.map((row,i)=>{
  if(!Array.isArray(row)||row.length>3)throw Error('At most three deployments per warehouse in V3.3');
  if(new Set(row.map(x=>x.equipmentId)).size!==row.length)throw Error('Duplicate deployment');
  return row.map(x=>{const e=catalogue.get(x.equipmentId);if(!e||(!avail.has(e.id)&&!profile.warehouses[i].installed.some(d=>d.equipmentId===e.id)))throw Error('Unavailable equipment '+x.equipmentId);if(!profile.warehouses[i].installed.some(d=>d.equipmentId===e.id)&&!profile.warehouses[i].products.some(p=>compatible(e,p,profile.warehouses[i])))throw Error('Infeasible transition: no compatible products for '+e.id);return {equipmentId:e.id,strategy:strategy(x.strategy.id,x.strategy)};});
 });
}
export const deployment=(equipmentId,id='cycle',overrides={})=>({equipmentId,strategy:strategy(id,overrides)});

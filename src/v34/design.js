// V3.4 experimental design. Synthetic strata are deliberate coverage controls, not population estimates.
import {generateCompanies,random,hashInt} from '../engine.js';
import {buildProfile,deployment} from '../v33/profile.js';
import {referenceEquipment,sampleEquipment,validateEquipment,physicsKey,tagKind,availableEquipment,featureVector,clamp} from '../v33/catalogue.js';
import {compatible,passage} from '../v33/physics.js';
export const VERSION='3.4-knowledge';
export const SPLITS=['train','validation','test'];
export const MODES=['fixed','random','evidence-informed'];
export const BANDS=[[10,50],[51,100],[101,200],[201,350],[351,500]];
export const REGIONS=['EC','PE','MX','CO','BR'];
export const STRATA=['market','coverage-anchor'];
export const WORKFORCES=['fixed','adaptive-common'];
export const derive=(...keys)=>hashInt(keys.join('|'));
const bases=referenceEquipment();
const keyOf=e=>physicsKey(e);
const refOf=e=>e.referenceId;
function check(v,msg){if(!v)throw Error(msg);}
export function makeCase({seed=34026,split,index,mode='random',calibration=null,anchor=index%7>=5}){
 check(SPLITS.includes(split)&&MODES.includes(mode)&&Number.isInteger(index)&&index>=0,'Invalid case');
 const identity=derive(seed,'firm',split,index),rng=random(identity),region=REGIONS[(index+SPLITS.indexOf(split))%REGIONS.length],band=index%7===5?0:index%7===6?4:index%7;
 const [lo,hi]=BANDS[band],sku=anchor?(band===4?400:Math.min(40,lo+10)):lo+Math.floor(rng()*(hi-lo+1));
 const raw=generateCompanies(1,identity)[0],marketId='market-'+seed+'-'+split+'-'+index+'-'+mode,companyId='V34-'+seed+'-'+split+'-'+index;
 const high=index%5===4;
 const company={...raw,id:companyId,split,region,skuCount:sku,skuBand:band,populationWeight:1,
  scale:anchor&&band===4?'Grande':raw.scale,demandIndex:anchor&&band===4?6:raw.demandIndex,budget:anchor?2000000:Math.round(raw.budget*(high?4:.7+2*rng())),
  laborCost:anchor?20:Math.round((3+27*rng())*100)/100,
  initialIri:.02+.16*rng(),renewableBudget:index%2===0,discountRate:.04+.12*rng(),
  workingCapital:undefined,warehouseOverrides:Array.from({length:3},(_,w)=>({rackHeightM:anchor?10:2+10*rng(),routeDistanceM:anchor?180:30+350*rng(),droneAllowed:anchor||rng()>.3,mobileAccess:anchor||rng()>.15,supplierRfidFraction:index%3===0?.8:index%3===1?.2:0,existingTagFraction:0}))};
 const state=index%2===1?'brownfield':'greenfield';
 // Split-specific parameter seeds, not merely different names. Fixed arm is a shared reference intentionally.
 const marketSeed=derive(seed,'equipment',split,index,mode);
 const market=[];
 for(const base of bases){
  const availability=anchor||base.family==='manual'||base.family==='barcode'||random(derive(seed,'availability',split,index,base.id))()>.22;
  for(let variant=0;variant<(mode==='fixed'?1:2);variant++){
   const sampled=sampleEquipment(base,marketSeed,variant,{mode,region});
   // One published nominal anchor for high-bay robotics is documented, not substituted for effective unit throughput.
   market.push(validateEquipment({...sampled,referenceId:base.id,available:availability,erpCompatible:anchor||variant===0||random(derive(seed,'erp',split,index,base.id))()>.1,region}));
  }
 }
 const d=calibration?.splits?.[split];
 const p=buildProfile(company,{seed:identity,calibration:d?{...d,source:calibration.source}:null});
 // Coverage anchors explicitly include measurable bulk, standard packages and accessible racks.
 // No hidden future quantities are consulted by the candidate generator.
 if(anchor)for(const w of p.warehouses){for(const [j,x] of w.products.entries()){
  x.bulk=j===0;x.levelMeasurable=j===0;x.uniformWeight=true;x.regularGeometry=true;x.pack=Math.max(1,x.pack);x.palletUnits=Math.max(x.pack,x.palletUnits);
 }}
 if(state==='brownfield'){
  const installedBases=['manual','barcode','rfid_hand','rfid_gate','scale_bins'];
  const ref=installedBases[Math.floor(index/2)%installedBases.length];
  const base=bases.find(e=>e.id===ref),old=validateEquipment({...sampleEquipment(base,derive(seed,'installed',split,index),0,{mode:'random',region}),id:'installed-'+companyId,referenceId:ref,available:false,erpCompatible:true});
  const w=p.warehouses.find(w=>w.products.some(x=>compatible(old,x,w)));
  if(w){
   const st=passage(old)?'continuous':'cycle';
   w.installed=[{equipmentId:old.id,ageDays:Math.min(365+index*17,old.lifeYears*365-1),strategy:deployment(old.id,st).strategy}];
   const k=tagKind(old);if(k)for(const x of w.products)if(compatible(old,x,w))x.tags[k]=1;
   market.push(old);
  }
 }
 return {version:VERSION,split,index,mode,seed,companyId,marketId,state:p.warehouses.some(w=>w.installed.length)?'brownfield':'greenfield',stratum:anchor?'coverage-anchor':'market',profile:p,catalogue:market,band,marketSeed,calibrationSource:p.calibrationSource,weight:null};
}
export function equipmentFingerprints(c){
 return c.catalogue.filter(e=>!e.id.startsWith('installed-')).map(e=>({key:keyOf(e),split:c.split,mode:c.mode,reference:e.referenceId}));
}
export function assertDisjoint(cases){
 const firms=new Map(),keys=new Map(),markets=new Set();
 for(const c of cases){
  check(!markets.has(c.marketId),'Duplicate market '+c.marketId);markets.add(c.marketId);
  check(!firms.has(c.companyId)||firms.get(c.companyId)===c.split,'Firm leakage '+c.companyId);firms.set(c.companyId,c.split);
  for(const e of c.catalogue){
   if(c.mode==='fixed'&&!e.id.startsWith('installed-'))continue;
   const k=keyOf(e);check(!keys.has(k)||keys.get(k)===c.split,'Equipment feature leakage across splits: '+e.referenceId);keys.set(k,c.split);
  }
 }
 return {firms:firms.size,markets:markets.size,distinctVariableEquipment:keys.size};
}
export function publicCase(c){
 const p=c.profile,cat=new Map(c.catalogue.map(e=>[e.id,e]));
 return {company:{sector:p.sector,scale:p.scale,region:p.region,sku:p.skuDistinct,budget:p.budget,workingCapital:p.workingCapital??null,wage:p.laborCost,discountRate:p.discountRate,holdingRateDaily:p.holdingRateDaily,shortageRate:p.shortageRate,renewableBudget:!!p.renewableBudget,initialIriEstimate:p.initialIri??null},
  warehouses:p.warehouses.map(w=>({staff:w.staff,capacity:w.capacity,rackHeightM:w.rackHeightM,routeDistanceM:w.routeDistanceM,fixedReadDistanceM:w.fixedReadDistanceM,mobileAccess:w.mobileAccess,droneAllowed:w.droneAllowed,leadTimeDays:w.leadTimeDays,errorRate:w.errorRate,shrinkRate:w.shrinkRate,trainingLevel:w.trainingLevel,reserve:w.reserve,
   products:w.products.map(x=>({skuKey:x.skuIndex,record:x.record,price:x.price,cost:x.cost,demandEstimate:x.demand,cv:x.cv,volume:x.volume,pack:x.pack,palletUnits:x.palletUnits,zone:x.zone,heightM:x.heightM,metalFraction:x.metalFraction,liquidFraction:x.liquidFraction,occlusion:x.occlusion,weightVariation:x.weightVariation,bulk:x.bulk,uniformWeight:x.uniformWeight,regularGeometry:x.regularGeometry,levelMeasurable:x.levelMeasurable,tagFractions:{...x.tags},supplierTagFractions:{...x.supplierTags}})),
   installed:w.installed.map(d=>({ageDays:d.ageDays,strategy:d.strategy,equipment:featureVector(cat.get(d.equipmentId))}))})),
  market:c.catalogue.map(e=>({equipment:featureVector(e),available:e.available,erpCompatible:e.erpCompatible,region:e.region}))};
}

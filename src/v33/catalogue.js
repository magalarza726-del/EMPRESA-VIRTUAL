// V3.3: equipment != counting strategy. All unmeasured values are explicit engineering priors.
import {makeCatalogue} from '../catalog.js';
import {hashInt,random} from '../engine.js';
export const VERSION='3.3-parametric';
export const STRATEGIES=Object.freeze({
 none:{id:'none',interval:30,fraction:0},
 periodic:{id:'periodic',interval:30,fraction:1},
 cycle:{id:'cycle',interval:7,fraction:.28},
 abc:{id:'abc',interval:7,fraction:.28},
 continuous:{id:'continuous',interval:1,fraction:1},
 adaptive:{id:'adaptive',interval:7,fraction:.28}
});
const legacy=makeCatalogue().filter(t=>t.id!=='none');
const MAP={
 manual:['manual','human','unit','periodic'],cycle:['manual','human','unit','cycle'],
 barcode:['barcode','human','unit','cycle'],barcode_gate:['barcode','portal','case','continuous'],
 rfid_hand:['rfid','human','unit','cycle'],rfid_gate:['rfid','portal','case','continuous'],rfid_shelf:['rfid','shelf','unit','continuous'],
 qr_mobile:['vision','human','case','cycle'],cam_fixed:['vision','fixed','unit','continuous'],cam_depth:['depth','fixed','case','continuous'],
 drone_cam:['vision','drone','case','cycle'],drone_rfid:['rfid','drone','case','cycle'],robot_rfid:['rfid','robot','case','cycle'],robot_vision:['depth','robot','case','cycle'],
 lidar:['lidar','robot','pallet','cycle'],scale_bins:['weight','shelf','unit','continuous'],scale_pallet:['weight','human','pallet','cycle'],
 ultrasonic:['ultrasonic','fixed','bulk','continuous'],radar:['radar','fixed','bulk','continuous'],
 ble:['ble','fixed','pallet','continuous'],uwb:['uwb','fixed','pallet','continuous'],forklift:['rfid','forklift','pallet','cycle'],picklight:['confirmation','shelf','unit','continuous']
};
export const FAMILIES=[...new Set(Object.values(MAP).map(x=>x[0]))];
export const PLATFORMS=[...new Set(Object.values(MAP).map(x=>x[1]))];
export const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
const fixed=new Set(['portal','shelf','fixed']);
export const isFixed=e=>fixed.has(e.platform);
export const isTag=e=>e.family==='rfid'||e.family==='barcode'||e.family==='ble'||e.family==='uwb';
export const isLocation=e=>['ble','uwb','confirmation'].includes(e.family);
export const tagKind=e=>isTag(e)?e.family+'|'+e.granularity:null;
const fields={
 price:[0,1e8],integration:[0,1e8],annualMaintenance:[0,1e7],annualLicense:[0,1e7],tagPrice:[0,1000],scanPrice:[0,1000],
 lifeYears:[1,30],nominalReadsPerSec:[.01,100000],effectiveReadsPerSec:[.01,100000],rangeM:[.1,1000],readProbability:[0,1],falsePositiveRate:[0,1],availability:[0,1],coverage:[0,1],
 setupMinutes:[0,480],handlingSeconds:[0,3600],verifySeconds:[0,3600],correctionMinutes:[0,480],travelMps:[.01,20],autonomyMinutes:[1,1440],rechargeMinutes:[0,1440],operatorFraction:[0,1],
 trainingHoursPerWorker:[0,1000],trainingFee:[0,1e7],installDays:[0,365],removalCost:[0,1e7],salvageFraction:[0,1],latencyDays:[0,30],prevention:[0,1],metalPenalty:[0,1],liquidPenalty:[0,1],occlusionPenalty:[0,1],relativeMeasurementError:[0,1],locationErrorM:[0,100],tagSeconds:[0,3600]
};
export function validateEquipment(e){
 if(!e||typeof e.id!=='string'||!e.id.trim()||!FAMILIES.includes(e.family)||!PLATFORMS.includes(e.platform)||!['unit','case','pallet','bulk'].includes(e.granularity))throw Error('Invalid equipment identity');
 if(!Object.values(MAP).some(x=>x[0]===e.family&&x[1]===e.platform&&x[2]===e.granularity))throw Error('Unsupported physical deployment: '+e.id);
 for(const [k,[lo,hi]] of Object.entries(fields))if(typeof e[k]!=='number'||!Number.isFinite(e[k])||e[k]<lo||e[k]>hi)throw Error('Invalid '+k+' for '+e.id);
 if(e.effectiveReadsPerSec>e.nominalReadsPerSec)throw Error('Effective read rate exceeds nominal');
 if(typeof e.available!=='boolean'||typeof e.erpCompatible!=='boolean'||typeof e.region!=='string'||!e.region.trim())throw Error('Explicit availability, region and ERP compatibility required');
 return e;
}
export function referenceEquipment(){
 return legacy.filter(t=>t.id!=='cycle').map(t=>{
  const [family,platform,granularity]=MAP[t.id],auto=fixed.has(platform),rf=family==='rfid',motion=['drone','robot'].includes(platform),manual=family==='manual';
  const speed=rf?1.5:family==='barcode'?.45:manual?.22:family==='vision'||family==='depth'?.65:.5;
  return validateEquipment({id:t.id,name:t.name,family,platform,granularity,region:'UNSPECIFIED',available:true,erpCompatible:true,price:t.capex,integration:t.capex*.15,annualMaintenance:t.capex*.035,annualLicense:t.dailyCost*365*.5,tagPrice:t.tagCost,scanPrice:t.scanCost,
 lifeYears:manual?30:5,nominalReadsPerSec:rf?1300:speed*4,effectiveReadsPerSec:speed,rangeM:rf?6:motion?4:auto?5:1.5,readProbability:manual?.995:rf?.97:t.accuracy,falsePositiveRate:.002,availability:.994,coverage:auto?t.coverage:1,
 setupMinutes:auto?1:motion?5:3,handlingSeconds:manual?4:rf?.2:family==='barcode'?1:1.5,verifySeconds:manual?4:5,correctionMinutes:2,travelMps:motion?.8:1,autonomyMinutes:platform==='drone'?25:platform==='robot'?240:480,rechargeMinutes:motion?30:0,operatorFraction:auto?.03:motion?.25:1,
 trainingHoursPerWorker:manual?2:8,trainingFee:t.capex*.02,installDays:manual?0:Math.max(1,Math.ceil(t.capex/5000)),removalCost:t.capex*.03,salvageFraction:.2,latencyDays:t.latencyDays,prevention:t.prevention||0,metalPenalty:rf?.25:.02,liquidPenalty:rf?.25:.02,occlusionPenalty:['vision','depth','barcode','lidar'].includes(family)?.35:.05,relativeMeasurementError:['weight','radar','ultrasonic','lidar','depth'].includes(family)?.02:0,locationErrorM:family==='uwb'?.3:family==='ble'?2:0,tagSeconds:2,provenance:'engineering-prior; see data/v33-evidence.json'});
 });
}
export const REFERENCES=Object.freeze(legacy.map(t=>({id:t.id,equipmentId:t.id==='cycle'?'manual':t.id,strategy:MAP[t.id][3]})));
export function strategy(id,overrides={}){
 const s={...STRATEGIES[id],...overrides,id};
 if(!STRATEGIES[id]||!Number.isInteger(s.interval)||s.interval<1||s.interval>365||!Number.isFinite(s.fraction)||s.fraction<0||s.fraction>1||(id==='none'&&s.fraction!==0))throw Error('Invalid counting strategy');
 return s;
}
// Equipment-specific identities deliberately do not affect the underlying physical random draws.
export function physicsKey(e){return JSON.stringify([e.family,e.platform,e.granularity,...Object.keys(fields).map(k=>e[k])]);}
export function featureVector(e){validateEquipment(e);return Object.fromEntries([['family',e.family],['platform',e.platform],['granularity',e.granularity],...Object.keys(fields).map(k=>[k,e[k]])]);}
export function sampleEquipment(base,seed,index,{mode='random',region='UNSPECIFIED'}={}){
 validateEquipment(base);if(!['fixed','random','evidence-informed'].includes(mode))throw Error('Unknown sampling mode');
 const rng=random(hashInt(seed+'|'+base.id+'|'+index)),f=(lo,hi)=>lo+(hi-lo)*rng(),e={...base,id:base.id+'@'+seed+'-'+index,region,provenance:mode==='fixed'?'reference-prior':'synthetic variant; not a commercial quote'};
 if(mode!=='fixed'){
  // Independent conditional ranges; no enforced price-quality correlation.
  for(const k of ['price','integration','annualMaintenance','annualLicense','tagPrice','scanPrice','trainingFee','removalCost'])e[k]*=f(.45,2.4);
  e.nominalReadsPerSec*=f(.3,1.1);e.effectiveReadsPerSec=Math.min(e.nominalReadsPerSec,e.effectiveReadsPerSec*f(.35,2.4));
  e.rangeM*=f(.5,2);e.lifeYears=Math.round(clamp(e.lifeYears*f(.6,1.6),1,30));
  for(const k of ['readProbability','availability','coverage'])e[k]=clamp(e[k]+f(-.12,.04),.05,1);
  for(const k of ['falsePositiveRate','metalPenalty','liquidPenalty','occlusionPenalty','relativeMeasurementError','locationErrorM','prevention'])e[k]=clamp(e[k]*f(.5,1.5),fields[k][0],fields[k][1]);
  for(const k of ['setupMinutes','handlingSeconds','verifySeconds','correctionMinutes','travelMps','autonomyMinutes','rechargeMinutes','operatorFraction','trainingHoursPerWorker','installDays','salvageFraction','latencyDays','tagSeconds'])e[k]=clamp(e[k]*f(.5,1.5),fields[k][0],fields[k][1]);
  // Field evidence is only a conditional anchor; no claim that these distributions are calibrated.
  if(mode==='evidence-informed'&&e.family==='rfid'&&e.platform==='human'){e.price=f(541,6000);e.nominalReadsPerSec=f(200,1300);e.effectiveReadsPerSec=Math.min(e.nominalReadsPerSec,f(.4,3));e.rangeM=f(2,29);}
 }
 return validateEquipment(e);
}
export function availableEquipment(items,region){
 const ids=new Set();for(const e of items){validateEquipment(e);if(ids.has(e.id))throw Error('Duplicate equipment '+e.id);ids.add(e.id);}
 return items.filter(e=>e.available&&e.erpCompatible&&(e.region===region||e.region==='GLOBAL'||e.region==='UNSPECIFIED'));
}

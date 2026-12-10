// Approximate task physics, not a calibrated RF propagation or robotics simulator.
import {clamp,isFixed,isTag,isLocation,tagKind} from './catalogue.js';
export const passage=e=>e.platform==='portal'||e.platform==='forklift'||e.family==='confirmation';
export function compatible(e,p,w){
 if(['ultrasonic','radar'].includes(e.family))return p.bulk&&p.levelMeasurable;
 if(p.bulk)return e.family==='manual';
 if(e.family==='weight'&&!p.uniformWeight)return false;
 if(['lidar','depth'].includes(e.family)&&!p.regularGeometry)return false;
 if(['drone','robot'].includes(e.platform)&&!w.mobileAccess)return false;
 if(e.platform==='drone'&&!w.droneAllowed)return false;
 if(e.granularity==='case'&&p.pack<1||e.granularity==='pallet'&&p.palletUnits<1)return false;
 return true;
}
export function unitsPerRead(e,p){return e.granularity==='case'?p.pack:e.granularity==='pallet'?p.palletUnits:e.granularity==='bulk'?Math.max(1,p.stock):1;}
export function detection(e,p,w){
 const rf=e.family==='rfid',metal=rf?p.metalFraction:0,liquid=rf?p.liquidFraction:0;
 const distance=e.platform==='drone'?Math.min(2,p.heightM):isFixed(e)?w.fixedReadDistanceM:Math.max(.5,p.heightM-1.5);
 const reach=e.family==='manual'||e.family==='weight'||['radar','ultrasonic'].includes(e.family)?1:clamp(e.rangeM/Math.max(.1,distance),0,1);
 const occlusion=rf?p.occlusion*.3:p.occlusion;
 return clamp(e.readProbability*reach*(1-metal*e.metalPenalty)*(1-liquid*e.liquidPenalty)*(1-occlusion*e.occlusionPenalty),0,1);
}
export function task(e,p,w,{training=0,first=false}={}){
 const grain=unitsPerRead(e,p),reads=Math.max(1,Math.ceil(p.stock/grain)),factor=1+.12*training;
 // Effective UNIQUE read rate already includes duplicated reads, scanning dwell and sensor throughput.
 const readSeconds=reads/e.effectiveReadsPerSec+reads*e.handlingSeconds;
 const travel=isFixed(e)?0:w.routeDistanceM/Math.max(1,w.products.length)/e.travelMps+(e.platform==='human'?Math.max(0,p.heightM-2)*18:e.platform==='forklift'?Math.max(0,p.heightM-2)*5:e.platform==='drone'?p.heightM*2:0);
 const activeMinutes=(readSeconds+travel)/60/factor+(first?e.setupMinutes:0);
 const charge=['drone','robot'].includes(e.platform)?activeMinutes*e.rechargeMinutes/e.autonomyMinutes:0;
 return {reads,grain,activeMinutes,elapsedMinutes:activeMinutes+charge,operatorMinutes:activeMinutes*e.operatorFraction,tagKind:tagKind(e)};
}
function binomial(n,q,draw){
 n=Math.max(0,Math.floor(n));q=clamp(q,0,1);if(q===0||!n)return 0;if(q===1)return n;
 if(n<=30){let k=0;for(let i=0;i<n;i++)if(draw('b'+i)<q)k++;return k;}
 // Normal approximation for large counts, bounded to a physical quantity.
 const z=Math.sqrt(-2*Math.log(Math.max(1e-12,draw('n1'))))*Math.cos(2*Math.PI*draw('n2'));
 return clamp(Math.round(n*q+z*Math.sqrt(n*q*(1-q))),0,n);
}
export function measurement(e,p,w,draw,accuracyMultiplier=1){
 const q=clamp(detection(e,p,w)*accuracyMultiplier,0,1),grain=unitsPerRead(e,p);
 if(isLocation(e)||passage(e))return {kind:'event-only',measured:null,requiresVerify:false};
 if(['weight','radar','ultrasonic','depth','lidar'].includes(e.family)){
  if(draw('valid')>=q)return {kind:'quantity-estimate',measured:null,requiresVerify:false,probability:q};
  const rel=e.relativeMeasurementError*(1+p.weightVariation+p.occlusion);
  const measured=Math.max(0,Math.round(p.stock*(1+(2*draw('measure')-1)*rel)));
  return {kind:'quantity-estimate',measured,requiresVerify:measured!==p.record&&rel>0,probability:q};
 }
 const full=Math.floor(p.stock/grain),remainder=p.stock%grain;
 const tagged=isTag(e)?Math.floor(full*(p.tags[tagKind(e)]??0)):full;
 const hits=binomial(tagged,q,draw),falseHits=binomial(full,e.falsePositiveRate,k=>draw('fp'+k));
 // Incomplete read is evidence, not proof that missing items do not exist. Partial packages need verification.
 const measured=(hits+falseHits)*grain;
 return {kind:'count',measured,requiresVerify:measured!==p.record&&(q<1||tagged<full||grain>1||e.falsePositiveRate>0),probability:q};
}
export function correctionEffort(e,p,observation){
 if(observation.measured===null||observation.measured===p.record)return {verification:0,correction:0};
 return {verification:observation.requiresVerify?Math.max(1,p.stock)*e.verifySeconds/60:0,correction:e.correctionMinutes};
}
export function selectedProducts(w,s,day,device){
 if(s.id==='none'||(day-device.activeFrom)%s.interval!==0)return [];
 const all=w.products.map((p,i)=>({p,i}));const n=Math.min(all.length,Math.max(0,Math.ceil(all.length*s.fraction)));
 if(s.id==='abc'){
  // ABC weighted rotation, including low-priority classes; no permanent exclusion.
  const ordered=all.sort((a,b)=>b.p.demand*b.p.cost-a.p.demand*a.p.cost||a.i-b.i);
  const tick=Math.floor((day-device.activeFrom)/s.interval),groups=[ordered.slice(0,Math.ceil(all.length*.2)),ordered.slice(Math.ceil(all.length*.2),Math.ceil(all.length*.5)),ordered.slice(Math.ceil(all.length*.5))];
  const quotas=[Math.ceil(n*.5),Math.floor(n*.3),Math.max(0,n-Math.ceil(n*.5)-Math.floor(n*.3))];if(n<4){const g=tick%5<2?0:tick%5===2?1:2;quotas.fill(0);quotas[g]=n;}
  const out=[],seen=new Set();for(let g=0;g<3;g++){const a=groups[g],k=Math.min(a.length,quotas[g]);for(let j=0;j<k;j++){const x=a[(tick*k+j)%a.length];out.push(x);seen.add(x.i);}}
  for(let j=0;out.length<n&&j<all.length;j++){const x=ordered[(tick+j)%all.length];if(!seen.has(x.i)){out.push(x);seen.add(x.i);}}
  return out;
 }
 if(s.id==='adaptive')return all.sort((a,b)=>(b.p.failedPicks||0)-(a.p.failedPicks||0)||(a.p.lastAudit??-1)-(b.p.lastAudit??-1)||a.i-b.i).slice(0,n);
 const start=(Math.floor((day-device.activeFrom)/s.interval)*n)%Math.max(1,all.length);
 return Array.from({length:n},(_,i)=>all[(i+start)%all.length]);
}
export function eventEffect(e,p,w){if(!compatible(e,p,w))return 0;return clamp(detection(e,p,w)*Math.max(e.prevention,.45),0,.95);}
export function locationEffect(e,p,w){if(!['ble','uwb'].includes(e.family)||!compatible(e,p,w))return 0;return clamp(detection(e,p,w)/(1+e.locationErrorM),0,.95);}

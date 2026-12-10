// Repeated unique-tag detection with residual correlated misses. Not a calibrated RF emulator.
import {task as legacyTask,measurement as legacyMeasurement,correctionEffort as legacyEffort,detection,unitsPerRead} from '../v33/physics.js';
import {clamp,tagKind} from '../v33/catalogue.js';
export function combinedDetection(q,passes=3,persistent=.05){
 q=clamp(q,0,1);return clamp(1-(1-q)*(persistent+(1-persistent)*Math.pow(1-q,passes-1)),0,1);
}
function binomial(n,q,draw){
 n=Math.max(0,Math.floor(n));q=clamp(q,0,1);
 if(q===0||n===0)return 0;if(q===1)return n;
 if(n<=30){let k=0;for(let i=0;i<n;i++)if(draw('b'+i)<q)k++;return k;}
 const z=Math.sqrt(-2*Math.log(Math.max(1e-12,draw('n1'))))*Math.cos(2*Math.PI*draw('n2'));
 return clamp(Math.round(n*q+z*Math.sqrt(n*q*(1-q))),0,n);
}
export function task(e,p,w,opts={}){
 const t=legacyTask(e,p,w,opts);
 if(!opts.readModel||e.family!=='rfid')return t;
 // Two additional overlapping sweeps. No free speed: add sensor dwell plus path/handling overhead.
 const rereadMinutes=2*.35*(t.activeMinutes-(opts.first?e.setupMinutes:0));
 const elapsed=rereadMinutes*(1+(['drone','robot'].includes(e.platform)?e.rechargeMinutes/e.autonomyMinutes:0));
 return {...t,activeMinutes:t.activeMinutes+rereadMinutes,elapsedMinutes:t.elapsedMinutes+elapsed,operatorMinutes:t.operatorMinutes+rereadMinutes*e.operatorFraction,passes:3};
}
export function measurement(e,p,w,draw,accuracyMultiplier=1,readModel=false){
 if(!readModel||e.family!=='rfid'||['portal','forklift'].includes(e.platform))return legacyMeasurement(e,p,w,draw,accuracyMultiplier);
 const grain=unitsPerRead(e,p),n=Math.floor(p.stock/grain),fraction=clamp(p.tags[tagKind(e)]??0,0,1),tagged=Math.floor(n*fraction);
 const q=clamp(detection(e,p,w)*accuracyMultiplier,0,1),combined=combinedDetection(q);
 // Count the UNION of detected tags, never sum duplicate hits across sweeps.
 const hits=binomial(tagged,combined,k=>draw('union:'+k));
 const falseHits=binomial(n,e.falsePositiveRate,k=>draw('fp:'+k));
 const measured=(hits+falseHits)*grain;
 // This confidence rule uses process assumptions and known labeling coverage, not physical truth.
 // It may make a wrong correction. Incomplete packs and insufficient coverage require a full recount.
 const targeted=grain===1&&fraction>=.98&&combined>=.99&&e.falsePositiveRate<=.005;
 return {kind:'count',measured,requiresVerify:measured!==p.record,targeted,probability:combined,passes:3};
}
export function correctionEffort(e,p,o,readModel=false){
 if(!readModel)return legacyEffort(e,p,o);
 if(o.measured===null||o.measured===p.record)return {verification:0,correction:0,targeted:false};
 if(o.targeted){
  // Reconcile observed discrepant IDs/records, not magically access the actual stock.
  const discrep=Math.max(1,Math.abs(o.measured-p.record));
  return {verification:2+discrep*e.verifySeconds/60,correction:e.correctionMinutes,targeted:true};
 }
 return {verification:o.requiresVerify?Math.max(1,p.stock)*(1/.22+4)/60:0,correction:e.correctionMinutes,targeted:false};
}
export function exceptionMinutes(p){return 3+Math.max(1,p.stock)*(1/.22+4)/60;}

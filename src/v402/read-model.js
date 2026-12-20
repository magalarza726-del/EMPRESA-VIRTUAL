// V4.0.2: sequential deduplicated reads and explicit uncertainty. Engineering priors, not RF calibration.
import {task as legacyTask,measurement as legacyMeasurement,correctionEffort as legacyEffort,detection,unitsPerRead} from '../v33/physics.js';
import {clamp,tagKind} from '../v33/catalogue.js';
import {task as oldTask,measurement as oldMeasurement,correctionEffort as oldEffort} from '../v401/read-model.js';
export {exceptionMinutes} from '../v401/read-model.js';
export const POLICIES={
 R0:{legacy401:true}, // exact T5
 R1:{legacyReads:true,recount:'legacy'},
 R2:{legacyReads:true,recount:'common'},
 R3:{adaptive:true,recount:'legacy'},
 R4:{adaptive:true,recount:'common'},
 R5:{adaptive:true,recount:'common',triage:true},
 R6:{adaptive:true,recount:'common',triage:true,conservative:true},
 R7:{adaptive:true,recount:'common',observableReconciliation:true,conservative:true},
 P0:{legacyReads:true,verification529:'P0'},
 P1:{legacyReads:true,verification529:'P1'},
 P2:{legacyReads:true,verification529:'P2'},
 P3:{legacyReads:true,verification529:'P3'},
 P4:{legacyReads:true,recount:'common'},
 Q530:{legacyReads:true,verification530:true}
};
export function binomial(n,q,draw){
 n=Math.max(0,Math.floor(n));q=clamp(q,0,1);if(n===0||q===0)return 0;if(q===1)return n;
 if(n<=30){let k=0;for(let i=0;i<n;i++)if(draw('b'+i)<q)k++;return k;}
 const z=Math.sqrt(-2*Math.log(Math.max(1e-12,draw('n1'))))*Math.cos(2*Math.PI*draw('n2'));
 return clamp(Math.round(n*q+z*Math.sqrt(n*q*(1-q))),0,n);
}
export function probability(q,passes,persistent=.05){
 return clamp(1-(1-q)*(persistent+(1-persistent)*Math.pow(1-q,passes-1)),0,1);
}
export function task(e,p,w,opts={}){
 if(opts.policy?.legacy401)return oldTask(e,p,w,{...opts,readModel:true});
 return legacyTask(e,p,w,opts);
}
export function extraTask(e,p,w,opts={}){
 // Repositioning/reacquisition is not a free read or a full duplicate route.
 // Unmeasured dwell and repositioning fractions bracketed in R6.
 const t=legacyTask(e,p,w,{...opts,first:false});
 const factor=opts.policy?.conservative?.6:.25;
 return {operatorMinutes:t.operatorMinutes*factor,elapsedMinutes:t.elapsedMinutes*factor,reads:Math.ceil(t.reads*factor)};
}
export function beginScan(e,p,w,draw,accuracy=1,policy={}){
 const grain=unitsPerRead(e,p),n=Math.floor(p.stock/grain),fraction=clamp(p.tags[tagKind(e)]??0,0,1);
 const tagged=Math.floor(n*fraction),q=clamp(detection(e,p,w)*accuracy,0,1);
 const hits=binomial(tagged,q,k=>draw('first:'+k));
 const persistent=policy.conservative?.15:.05;
 const blocked=binomial(tagged-hits,persistent,k=>draw('persistent:'+k));
 const falseHits=binomial(n,e.falsePositiveRate,k=>draw('false:'+k));
 // Hidden simulation state is used only by the sensor emulator, never by the stop/correct rule.
 return {grain,n,fraction,q,hits,remaining:tagged-hits-blocked,falseHits,persistent,passes:1};
}
export function nextScan(s,draw){
 if(s.passes>=3)throw Error('Maximum three passes');
 const gained=binomial(s.remaining,s.q,k=>draw('repeat:'+s.passes+':'+k));
 s.hits+=gained;s.remaining-=gained;s.passes++;return s;
}
export function observation(s){
 const q=probability(s.q,s.passes,s.persistent);
 return {kind:'count',measured:(s.hits+s.falseHits)*s.grain,probability:q,passes:s.passes,grain:s.grain,tagFraction:s.fraction};
}
export function evidence(o,e,record,policy={}){
 // Decision uses only observed count, nominal/effective calibrated read probability,
 // estimated labeling coverage and ERP record, never actual stock or missed-tag state.
 if(o.grain!==1||o.tagFraction<.98||o.probability<.5)return {uncertain:true,lower:0,upper:Infinity,precise:false};
 const q=clamp(o.probability*o.tagFraction,1e-6,1),n=Math.max(0,o.measured);
 const est=n/(q+e.falsePositiveRate);
 const sigma=Math.sqrt(Math.max(1,est*q*(1-q)+est*e.falsePositiveRate));
 const z=policy.conservative?3:2.58;
 const err=z*sigma/(q+e.falsePositiveRate)+1;
 const lower=Math.max(0,Math.floor(est-err)),upper=Math.ceil(est+err);
 // Approximate, deliberately conservative screening band; not validated confidence interval.
 return {lower,upper,uncertain:record>=lower&&record<=upper,precise:false};
}
export function shouldRepeat(o,e,record,policy={}){
 if(o.passes>=3)return false;
 // No re-read merely because the device is RFID: agree with ERP -> stop unless
 // expected detection/coverage is low. No future information used.
 if(o.measured===record&&o.probability*o.tagFraction>=.98)return false;
 if(o.probability>=.999&&o.tagFraction>=.98)return false;
 // Repeated RF sweeps cannot repair unlabeled goods or partial-case ambiguity.
 if(o.tagFraction<.9||o.probability<.25)return false;
 return true;
}
export function initialObservation(e,p,w,draw,accuracy,policy){
 return policy.legacy401?oldMeasurement(e,p,w,draw,accuracy,true):legacyMeasurement(e,p,w,draw,accuracy);
}
export function verification(e,p,o,policy={}){
 if(policy.legacy401)return oldEffort(e,p,o,true);
 if(o.measured===null||o.measured===p.record)return {verification:0,correction:0,targeted:false,defer:false};
 if(policy.triage&&o.passes&&o.grain===1){
  const band=evidence(o,e,p.record,policy);
  // Do not substitute a count estimate for the true count. Ambiguous cases stay unchanged.
  // After two prior deferrals on this SKU, a discrepancy receives a full recount.
  if(band.uncertain&&Number.isFinite(band.upper)&&(p.readDeferrals??0)<2)return {verification:0,correction:0,targeted:false,defer:true};
 }
 // Any correction from uncertain RFID evidence needs a paid physical recount.
 // The common process is independent of sensor family; legacy rate is isolated.
 const needs=o.passes?true:o.requiresVerify;
 if(policy.recount==='common')return {verification:needs?3+Math.max(1,p.stock)*(1/.22+4)/60:0,correction:e.correctionMinutes,targeted:false,defer:false};
 if(o.passes)return {verification:Math.max(1,p.stock)*e.verifySeconds/60,correction:e.correctionMinutes,targeted:false,defer:false};
 return {...legacyEffort(e,p,o),targeted:false,defer:false};
}

// R7 is an experimental observable-only policy, NOT a calibrated confidence interval.
// Geometry/material properties and tag coverage estimate are declared inputs.
// Never expose actual hidden stock, actual tag fraction or realized sensor shock.
export function observableRead(o,e,p,w,tagEstimate=.9){
 if(!Number.isFinite(tagEstimate)||tagEstimate<0||tagEstimate>1)throw Error('Invalid declared RFID tag coverage estimate');
 return {kind:o.kind,measured:o.measured,grain:o.grain,passes:o.passes,
  probability:probability(detection(e,p,w),o.passes,.15),tagFraction:tagEstimate};
}
export function reconciliationDecision(o,e,record,priorDeferrals=0){
 if(o.measured===null)return 'unavailable';
 if(!Number.isInteger(priorDeferrals)||priorDeferrals<0)throw Error('Invalid deferral counter');
 if(o.grain!==1||o.tagFraction<.98||o.probability<.5)return 'verify';
 if(o.measured===record&&o.probability*o.tagFraction>=.995&&priorDeferrals===0)return 'agree';
 const band=evidence(o,e,record,{conservative:true});
 // No count estimate is ever written into ERP. Uncertainty permits two
 // deferred discrepancies, then requires physical evidence even on agreement.
 if(band.uncertain&&Number.isFinite(band.upper)&&priorDeferrals<2)return 'defer';
 return 'verify';
}
export function physicalVerificationMinutes(stock){
 if(!Number.isFinite(stock)||stock<0)throw Error('Invalid physical workload');
 return 3+Math.max(1,stock)*(1/.22+4)/60;
}

// V5.29 opt-in experimental policies. Thresholds are engineering assumptions,
// not proof of sensor accuracy. No true inventory or realized tag coverage in decisions.
import {detection} from '../v33/physics.js';
import {isTag} from '../v33/catalogue.js';
export const VERIFICATION_IDS=['P0','P1','P2','P3','P4'];
export const THRESHOLDS=Object.freeze({tagEstimate:.95,minimumQuality:.90,maxUnitsFraction:.02,maxValue:100,riskValue:250,riskPersistence:2});
export function visibleQuality(t,p,w){
 // Only declared device capability, product geometry and nominal tag-completeness estimate.
 return detection(t,p,w)*(isTag(t)?THRESHOLDS.tagEstimate:1);
}
export function decideVerification({id,record,cost,grain,quality,first,second=null,prior=0}){
 if(!VERIFICATION_IDS.includes(id)||id==='P4')throw Error('Invalid opt-in verification protocol');
 if(first===null)return 'unavailable';
 if(first===record)return 'agree';
 if(id==='P0')return 'post';
 const diff=Math.abs(first-record),value=diff*cost;
 // Two consistent observations are not independent ground truth. Partial packaging,
 // empty reads and low nominal quality cannot establish an exact new balance.
 const confident=grain===1&&quality>=THRESHOLDS.minimumQuality&&first>0&&second===first;
 const small=diff<=Math.max(1,Math.floor(record*THRESHOLDS.maxUnitsFraction))&&value<=THRESHOLDS.maxValue;
 if(id==='P1')return confident?'post':'defer';
 if(id==='P2')return confident&&small?'post':'verify';
 if(id==='P3'){
  if(confident&&small)return 'post';
  if(value>=THRESHOLDS.riskValue||prior>=THRESHOLDS.riskPersistence||cost>=THRESHOLDS.riskValue)return 'verify';
  return confident?'post':'defer';
 }
 throw Error('Invalid verification decision');
}

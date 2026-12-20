// Engineering priors: observable reconciliation, not a calibrated confidence model.
// No physical stock, realized read probability or actual tag availability in this API.
export const RECONCILIATION530=Object.freeze({minQuality:.80,smallQuality:.88,maxSpread:.03,smallFraction:.03,maxFraction:.08,smallValue:100,maxValue:250,maxAge:30,priorLimit:2});
export function reconcile530({record,cost,grain,kind,quality,falsePositiveRate=0,tagged=false,first,second=null,day,correctionTotal=0,history=null,prior=0}){
 const {minQuality,smallQuality,maxSpread,smallFraction,maxFraction,smallValue,maxValue,maxAge,priorLimit}=RECONCILIATION530;
 if(first===null)return {decision:'unavailable',target:null,evidence:null};
 if(first===record)return {decision:'agree',target:record,evidence:null};
 const risk=Math.abs(first-record)*cost;
 const fallback=(evidence=null,target=null)=>({decision:risk>=maxValue||cost>=maxValue||prior>=priorLimit?'verify':'defer',target,evidence});
 // No absence assertion from a zero read, partial packaging or low nominal reliability.
 if(grain!==1||first<=0||second===null||second<=0||quality<minQuality||!['count','quantity-estimate'].includes(kind))return fallback();
 const spread=Math.max(2,Math.ceil(maxSpread*Math.max(first,second)));
 if(Math.abs(first-second)>spread)return fallback();
 // Count sensors miss units; valid analog estimates are already in units.
 // Nominal detection and declared labeling estimate, not actual stock, are used.
 const factor=kind==='count'?Math.min(1.05,quality+Math.max(0,falsePositiveRate)):1;
 const target=Math.max(1,Math.round((first+second)/(2*factor)));
 const diff=Math.abs(target-record),value=diff*cost;
 const radius=Math.max(2,Math.ceil(2*Math.sqrt(Math.max(1,target*(1-quality)))+(tagged?.03*target:0)));
 const evidence={target,record,day,correctionTotal};
 if(diff===0)return {decision:'agree',target:record,evidence:null};
 // A previous unresolved observation projected using recorded net movements
 // (excluding balance corrections) is corroboration, not independent ground truth.
 const age=history?day-history.day:Infinity;
 const projected=history?history.target+(record-history.record)-(correctionTotal-history.correctionTotal):NaN;
 const corroborated=age>0&&age<=maxAge&&projected>0&&Math.abs(projected-target)<=Math.max(2,Math.ceil(.02*target));
 const small=diff<=Math.max(2,Math.ceil(smallFraction*Math.max(1,record)))&&value<=smallValue;
 const bounded=diff<=Math.max(3,Math.ceil(maxFraction*Math.max(1,record)))&&value<maxValue;
 // Stable near readings can support a limited adjustment. Larger adjustments
 // additionally need prior movement consistency and separation from a nominal noise band.
 if(cost>=maxValue||value>=maxValue||risk>=maxValue)return {decision:'verify',target,evidence};
 if(quality>=smallQuality&&small&&(diff>radius||corroborated||quality>=.97))return {decision:'post',target,evidence};
 if(bounded&&corroborated&&diff>radius)return {decision:'post',target,evidence};
 return fallback(evidence,target);
}

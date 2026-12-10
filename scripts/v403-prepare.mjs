// Prepare candidate plans from observable company data only. Never run an episode.
import fs from 'node:fs';
import {referenceEquipment,validateEquipment} from '../src/v33/catalogue.js';
import {buildProfile,validatePlan} from '../src/v33/profile.js';
import {validateLabor} from '../src/v35/operations.js';
import {publicCase} from '../src/v35/design.js';
import {candidatePlans,planFeatures,expandPolicies} from '../src/v403/plans.js';
import {keepPlan} from '../src/v33/experiment.js';
import {quoteTransition,deviceState} from '../src/v35/transition.js';
export function prepare(input){
 const raw=structuredClone(input.company),workforce=input.workforce??'fixed';
 if(!['fixed','adaptive-common','contract-flex'].includes(workforce))throw Error('Unsupported workforce');
 if(raw.warehouses?.length!==3)throw Error('V4.0 training domain requires three warehouses; other counts need validation');
 raw.id='inference-input';
 for(const w of raw.warehouses)for(const p of w.products)p.stock=p.record; // observed proxy only; never read true inventory
 const profile=buildProfile(raw,{synthetic:false});
 profile.laborPolicy=validateLabor(profile);
 const refs=referenceEquipment();
 const catalogue=input.catalogue.map(x=>{const e=validateEquipment({...x});const r=refs.find(t=>t.family===e.family&&t.platform===e.platform&&t.granularity===e.granularity);if(!r)throw Error('Unknown deployment type');return {...e,referenceId:r.id};});
 const byId=new Map(catalogue.map(e=>[e.id,e]));if(byId.size!==catalogue.length)throw Error('Duplicate commercial ID');
 for(const w of profile.warehouses)for(const d of w.installed){const e=byId.get(d.equipmentId);if(!e||d.ageDays>=e.lifeYears*365)throw Error('Invalid existing asset: '+d.equipmentId);}
 const c={profile,catalogue,state:profile.warehouses.some(w=>w.installed.length)?'brownfield':'greenfield',index:0};
 const keep={id:'keep',labels:['keep'],kind:'keep',plan:keepPlan(profile)};
 const candidates=input.plans?expandPolicies([keep,...input.plans.map((plan,i)=>({id:'custom-'+i,labels:['custom-'+i],kind:'custom',plan}))],catalogue):candidatePlans(c,{pairMode:'selected',maxPairs:8,strategyMode:'audit',profile:'compact'});
 for(const e of catalogue)byId.set(e.id,e);
 // Reject unavailable or physically incompatible devices before ML. Budget quote uses ERP estimate, not hidden stock.
 const accepted=[],excluded=[];
 for(const p of candidates){
  try{
   p.plan=validatePlan(profile,catalogue,p.plan);
   let estimated=0,hardGross=0,maxSalvage=0;
   for(const w of profile.warehouses){
    const copy={...w,devices:w.installed.map(d=>deviceState(byId.get(d.equipmentId),d.strategy,d.ageDays,0)),shiftMinutes:profile.laborPolicy.shiftMinutes};
    const q=quoteTransition(copy,p.plan[w.id],byId);
    estimated+=q.net;hardGross+=q.hardware+q.tuition+q.removal;maxSalvage+=q.salvage;
   }
   if(p.kind!=='keep'&&hardGross-maxSalvage>profile.budget+1e-8)throw Error('Mandatory transition cost exceeds budget');
   accepted.push({candidate:p.id,kind:p.kind,labels:p.labels,readPolicy:p.readPolicy,plan:p.plan,estimatedTransitionCost:estimated,features:planFeatures(p,catalogue)});
  }catch(e){if(p.kind==='keep')throw e;excluded.push({candidate:p.id,reason:e.message});}
 }
 return {version:'4.0.3',features:{...publicCase(c),decisionContext:{workforce,days:3650}},candidates:accepted,excluded};
}
if(process.argv[1]?.endsWith('v403-prepare.mjs')){
 const input=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 const out=JSON.stringify(prepare(input),null,2);
 if(process.argv[3])fs.writeFileSync(process.argv[3],out);else console.log(out);
}

import {makeBase,configure} from '../v401/design.js';
import {plansFor,compact} from '../v401/experiment.js';
import {runEpisode as oldRun} from '../v401/enterprise.js';
import {runEpisode} from './enterprise.js';
import {POLICIES} from './read-model.js';
import {derive} from '../v35/design.js';
import {keepPlan} from '../v33/experiment.js';
const selected=new Set(['keep','manual','barcode','rfid_hand','rfid_shelf','rfid_gate','drone_rfid','robot_rfid','drone_cam']);
const near=(a,b)=>Math.abs(a-b)<=Math.max(.001,Math.abs(b)*1e-9);
export function runCase(index,{cohort='replay',days=3650,repeats=2,arms=Object.keys(POLICIES),write=()=>{}}={}){
 const base=makeBase(index,cohort==='replay'?401026:402026,index%2===0?'fixed':'random');
 const c=configure(base,'T5'),plans=plansFor(base).filter(p=>selected.has(p.id));
 const workforce=['fixed','adaptive-common','contract-flex'][index%3],demands=new Map(),totals={attempted:0,ok:0,infeasible:0};
 for(const arm of arms){
  const policy=POLICIES[arm];if(!policy)throw Error('Unknown policy');
  const run=arm==='R0'?oldRun:runEpisode;
  for(let replicate=0;replicate<repeats;replicate++){
   const seed=derive(base.seed,'correction-events',base.index,replicate),opts={seed,days,workforce,catalogue:c.catalogue,scenario:{...c.correction.flags,readPolicy:policy}};
   const control=run(c.profile,keepPlan(c.profile),opts);
   if(demands.has(replicate)&&!near(demands.get(replicate),control.potentialRevenue))throw Error('Unpaired demand');demands.set(replicate,control.potentialRevenue);
   for(const p of plans){
    const row={company:c.companyId,cohort,index,sector:c.profile.sector,stratum:base.stratum,band:base.band,workforce,mode:base.mode,arm,plan:p.id,replicate,seed,days};
    totals.attempted++;
    try{
     const v=p.id==='keep'?control:run(c.profile,p.plan,opts);
     if(!near(v.potentialRevenue,control.potentialRevenue)||v.annual.length!==Math.ceil(days/365))throw Error('Unpaired simulation');
     write({...row,status:'ok',baseline:control.decisionNpv,delta:v.decisionNpv-control.decisionNpv,...compact(v)});totals.ok++;
    }catch(e){if(!/^Infeasible transition|^Unavailable equipment/.test(e.message))throw e;write({...row,status:'infeasible',reason:e.message});totals.infeasible++;}
   }
  }
 }
 return totals;
}

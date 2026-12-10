import {makeCase as v34Case,derive,publicCase as v34Public} from '../v34/design.js';
import {random} from '../engine.js';
import {referenceEquipment,validateEquipment,clamp,physicsKey,featureVector} from '../v33/catalogue.js';
import {validateLabor} from './operations.js';
export {derive};
export const VERSION='3.5-ready';
export const SPLITS=['train','validation','test'];
export const MODES=['fixed','random','evidence-informed'];
export const WORKFORCES=['fixed','adaptive-common','contract-flex'];
// All distributions are engineering uncertainty priors, NOT fitted field distributions.
// Fixed reference is an intentional control; the other arms randomize the characteristics.
export function makeCase(opts){
 const c=v34Case(opts),rng=random(derive(opts.seed,'v35-labor',opts.split,opts.index)),p=c.profile;
 c.version=VERSION;
 p.workingCapital=p.workingCapital??p.warehouses.flatMap(w=>w.products).reduce((s,x)=>s+x.cost*x.target,0)*1.5;
 p.laborPolicy=validateLabor({...p,laborPolicy:{
  shiftMinutes:480,minStaff:1,contractMinutes:Math.round(120+840*rng()),overtimeMinutes:120,
  pickMinutesPerUnit:.35+1.15*rng(),pickSetupMinutes:.5+1.5*rng(),
  targetUtilization:.7+.2*rng(),hireHours:40+80*rng(),releaseHours:20+80*rng(),
  contractMultiplier:1.25+.75*rng(),overtimeMultiplier:1.5,erpConstrainedFraction:rng()}});
 // Coverage anchors explicitly test capacity-constrained picking, not only tiny idle warehouses.
 // Demand is unchanged between equipment arms; stock and ERP inputs remain paired.
 if(c.stratum==='coverage-anchor'&&c.band===4){
  p.laborPolicy.pickMinutesPerUnit=1.2;p.laborPolicy.contractMinutes=960;p.laborPolicy.erpConstrainedFraction=.8;
  for(const w of p.warehouses)w.staff=Math.max(1,Math.floor(w.staff*.75));
 }
 // Joint uncertainty in recurrent costs, degradation and sensor constraints remains labeled.
 // Avoid using nominal manufacturer reads/s as unique process throughput.
 return c;
}
export function publicCase(c){
 const f=v34Public(c);f.company.laborPolicy={...c.profile.laborPolicy};
 for(let i=0;i<f.warehouses.length;i++)for(let j=0;j<f.warehouses[i].products.length;j++){
  const p=c.profile.warehouses[i].products[j];f.warehouses[i].products[j].weeklyDemandProfile=p.weekly??null;
 }
 return f;
}
export function assertDisjoint(cases){
 const firms=new Map(),equipment=new Map(),markets=new Set();
 for(const c of cases){
  if(markets.has(c.marketId))throw Error('Duplicate market');markets.add(c.marketId);
  if(firms.has(c.companyId)&&firms.get(c.companyId)!==c.split)throw Error('Firm leakage');firms.set(c.companyId,c.split);
  for(const e of c.catalogue){if(c.mode==='fixed'&&!e.id.startsWith('installed-'))continue;
   const k=physicsKey(e);if(equipment.has(k)&&equipment.get(k)!==c.split)throw Error('Equipment leakage');equipment.set(k,c.split);}
 }
 return {firms:firms.size,markets:markets.size,distinctVariableEquipment:equipment.size};
}

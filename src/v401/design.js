// Controlled ablation arms; all numeric additions are explicit uncertainty assumptions, not quotations.
import {makeCase as oldCase,derive} from '../v35/design.js';
import {random} from '../engine.js';
import {validateEquipment,clamp} from '../v33/catalogue.js';
export const ARMS={T0:{},T1:{manualCost:true},T2:{readModel:true},T3:{materials:true},T4:{labor:true},T5:{manualCost:true,readModel:true,materials:true,labor:true,lifecycle:true},T6:{manualCost:true,readModel:true,materials:true,labor:true,lifecycle:true,lowCost:true}};
export const MATERIALS={
 Retail:[.12,.12,.25], 'E-commerce':[.12,.10,.25], Farmacia:[.08,.35,.25], Manufactura:[.55,.12,.35],
 Alimentos:[.10,.60,.35], Repuestos:[.65,.08,.35], Mayorista:[.20,.25,.35], Hospital:[.35,.25,.35], 'Construcción':[.55,.10,.30], Logística:[.23,.22,.35]
};
export function makeBase(index,seed=401026,mode='random'){return oldCase({seed,split:'train',index,mode});}
export function configure(base,arm){
 if(!Object.hasOwn(ARMS,arm))throw Error('Unknown correction arm');
 const flags=ARMS[arm],c=structuredClone(base),p=c.profile;
 // Use independent deterministic draws, same parameters for all arms sharing a correction.
 const rng=random(derive(base.seed,'401-material',base.index));
 const material=MATERIALS[p.sector]??[.25,.25,.35];
 if(flags.materials)for(const w of p.warehouses)for(const x of w.products){
  const t=random(derive(base.seed,'401-material-sku',base.index,x.skuIndex));
  const roll=t(),metal=roll<material[0],liquid=!metal&&roll<material[0]+material[1];
  x.metalFraction=metal?.3+.65*t():.02+.13*t();
  x.liquidFraction=liquid?.3+.65*t():.01+.10*t();
  x.occlusion=clamp(material[2]*(.4+1.2*t()),0,1);
 }
 if(flags.manualCost)c.catalogue=c.catalogue.map(e=>{
  if(e.family!=='manual')return e;
  const q=random(derive(base.seed,'401-manual',base.index,e.id));
  // Some sites have all tools already; some need a counting kit and workflow setup.
  const existing=e.id.startsWith('installed-'),ready=existing||q()<.25;
  const price=ready?0:30+470*q(),integration=ready?0:20+180*q();
  return validateEquipment({...e,price,integration,annualMaintenance:10+70*q(),annualLicense:20+100*q(),
   scanPrice:.0005+.0035*q(),tagPrice:0,lifeYears:Math.min(e.lifeYears,3+Math.round(7*q())),trainingFee:20+100*q(),removalCost:0,salvageFraction:0});
 });
 if(flags.lifecycle)c.catalogue=c.catalogue.map(e=>{
  if(e.family==='manual'||e.id.startsWith('installed-'))return e;
  // Per-read consumables are not recurring tag costs or software fees. Zero is a valid quote.
  // Bracket uncertainty instead of perpetuating an unexplained universal fee per read.
  return validateEquipment({...e,scanPrice:e.scanPrice*(flags.lowCost?.1:.5)});
 });
 if(flags.labor){
  // Keep demand, stock and geometry unchanged. Sample low, medium and high utilization.
  const u=[.55,.78,.95][base.index%3],lp=p.laborPolicy;
  for(const w of p.warehouses){
   const demand=w.products.reduce((s,x)=>s+x.demand,0);
   const tasks=w.products.reduce((s,x)=>s+Math.min(1,x.demand),0);
   w.staff=Math.max(lp.minStaff,Math.ceil((demand*lp.pickMinutesPerUnit+tasks*lp.pickSetupMinutes)/(lp.shiftMinutes*u)));
  }
 }
 // Same event streams across arms. Supplier tag adoption is a distinct, explicitly optimistic sensitivity.
 if(flags.lowCost){
  for(const w of p.warehouses)for(const x of w.products){x.supplierTags['rfid|unit']=.9;x.supplierTags['rfid|case']=.9;}
 }
 c.correction={arm,flags,materialModel:flags.materials?'sector-mixture-prior':'legacy',laborTarget:flags.labor?[.55,.78,.95][base.index%3]:null};
 return c;
}

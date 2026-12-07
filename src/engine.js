import {eligible,mixWithinBudget,makeCatalogue} from "./catalog.js";

export function hashInt(input){let h=2166136261>>>0;for(let i=0;i<String(input).length;i++){h^=String(input).charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
export function random(seed){let a=(seed>>>0);return function(){a+=0x6D2B79F5;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296;};}
function gaussian(r){return Math.sqrt(-2*Math.log(Math.max(1e-9,r())))*Math.cos(2*Math.PI*r());}
export function generateCompanies(count=1000,seed=2026){
  const r=random(seed);const types=["Retail","E-commerce","Farmacia","Manufactura","Alimentos","Repuestos","Mayorista","Hospital","Construcción","Logística"];const companies=[];
  for(let i=0;i<count;i++){
    const sizeRoll=r();const scale=sizeRoll<0.53?"Pequeña":sizeRoll<0.86?"Mediana":"Grande";
    const skuCount=scale==="Pequeña"?30+Math.floor(r()*171):scale==="Mediana"?220+Math.floor(r()*781):1050+Math.floor(r()*3951);
    const sector=types[Math.floor(r()*types.length)];
    const errorRate=0.003+r()*0.045;
    const budgetBase=scale==="Pequeña"?4500:scale==="Mediana"?28000:110000;
    const volume=scale==="Pequeña"?0.85:scale==="Mediana"?2.4:5.8;
    companies.push({id:"EV-"+String(i+1).padStart(4,"0"),index:i+1,
      name:"Empresa virtual "+String(i+1).padStart(4,"0"),sector,scale,skuCount,
      budget:Math.round(budgetBase*(0.45+r()*1.8)),
      demandIndex:+(volume*(0.6+r()*1.1)).toFixed(3),
      volatility:+(0.12+r()*0.7).toFixed(3),
      errorRate:+errorRate.toFixed(4),
      shrinkRate:+(0.0003+r()*0.0042).toFixed(5),
      leadTimeDays:1+Math.floor(r()*8),
      laborCost:+(6+r()*23).toFixed(2),
      valueIndex:+(0.4+r()*2.4).toFixed(3),
      source:"synthetic",split:i%10<6?"train":i%10<8?"validation":"test",
      archetype:"type-"+sector.toLowerCase()+"-"+scale.toLowerCase()});
  }
  return companies;
}
export function previewProduct(company,i,seed=0){
  const r=random(hashInt(company.id+"-"+i+"-"+seed));
  const bulk=company.sector==="Alimentos"&&r()<0.28 || company.sector==="Construcción"&&r()<0.2;
  const price=+(4+Math.pow(r(),2)*(bulk?120:420)*company.valueIndex).toFixed(2);
  const base=+(0.25+Math.pow(r(),2)*8*company.demandIndex).toFixed(2);
  const stock=Math.round(Math.max(2,base*(12+r()*14)));
  return {id:"SKU-"+String(i+1).padStart(5,"0"),bulk,price,cost:price*(0.42+r()*0.28),
    demand:base,stock,record:stock+(r()<0.24?Math.round(gaussian(r)*Math.max(1,stock*0.04)):0),
    reorder:Math.max(2,Math.round(base*(company.leadTimeDays+4))),
    target:Math.round(base*(company.leadTimeDays+18))+3,
    caseQty:bulk?1:12,onOrder:0,pipeline:[]};
}
export function safe(x,lo,hi){return Math.min(hi,Math.max(lo,Number.isFinite(x)?x:lo));}
function poisson(r,mean){
 if(mean<=0)return 0;
 if(mean<22){let p=1,k=0,L=Math.exp(-mean);do{k++;p*=r();}while(p>L&&k<200);return k-1;}
 return Math.max(0,Math.round(mean+gaussian(r)*Math.sqrt(mean)));
}
const round2=x=>Math.round(x*100)/100;
export function simulate(options={}){
 const company=options.company||generateCompanies(1)[0];
 const days=Math.max(1,Math.floor(options.days||120));
 const skuLimit=Math.max(1,Math.min(2000,Math.floor(options.skuLimit||64)));
 const skuCount=Math.min(company.skuCount,skuLimit);
 const seed=(options.seed??42)>>>0;
 // Stress controls are dimensionless multipliers; these are experimental assumptions, not field estimates.
 const scenario=options.scenario||{};
 const clip=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
 const errorMult=Math.max(0,scenario.errorMultiplier??1);
 const shrinkMult=Math.max(0,scenario.shrinkMultiplier??1);
 const laborMult=Math.max(0,scenario.laborMultiplier??1);
 const monitoringCostMult=Math.max(0,scenario.monitoringCostMultiplier??1);
 const shortageMult=Math.max(0,scenario.shortageMultiplier??1);
 const latencyExtra=Math.max(0,Math.round(scenario.latencyExtraDays??0));
 const accuracyMult=clip(scenario.accuracyMultiplier??1,0,2);
 const coverageMult=clip(scenario.coverageMultiplier??1,0,1);
 const auditMinutesMult=Math.max(0.1,scenario.auditMinutesMultiplier??1);
 // Independent event streams give matched demand shocks across competing policies.
 const mr=random(hashInt(company.id+"-"+seed+"-observations"));
 const catalogue=options.catalogue||makeCatalogue();
 const ids=options.technologyIds||[];
 const technologies=options.budgetConstrained===false?ids.map(id=>catalogue.find(x=>x.id===id)).filter(Boolean):mixWithinBudget(ids,catalogue,company,options.budget??company.budget,days);
 const products=Array.from({length:skuCount},(_,i)=>({...previewProduct(company,i),lastAppliedObservation:-1}));
 const streams=Array.from({length:skuCount},(_,i)=>Object.fromEntries(
   ["demand","receipts","error","shrink","returns","lead"].map(kind=>[kind,random(hashInt(company.id+"|"+seed+"|"+i+"|"+kind))])));
 // Coverage is structural: inaccessible locations stay inaccessible until hardware changes.
 const coverageMasks=new Map(technologies.map(t=>[t.id,products.map((s,i)=>
   eligible(t,s)&&random(hashInt(company.id+"|"+seed+"|"+t.id+"|coverage|"+i))()<t.coverage*coverageMult)]));
 const cost={procurement:0,goodsSold:0,holding:0,shortage:0,monitoring:0,correction:0,shrink:0};
 // Separate base scanning effort and reconciliation effort. A handheld device is not free labor.
 const auditMinutes={manual:8,cycle:5,barcode:3,rfid_hand:2.5,qr_mobile:3,
   drone_cam:1.5,drone_rfid:1.5,lidar:2,scale_pallet:2};
 const visitSetupMinutes={manual:45,cycle:25,barcode:15,rfid_hand:20,qr_mobile:20,
   drone_cam:90,drone_rfid:90,lidar:55,scale_pallet:20};
 const manualStaff=company.scale==="Grande"?4:company.scale==="Mediana"?2:1;
 const wage=company.laborCost*laborMult*monitoringCostMult;
 const events=[];const history=[];const pending=[];
 const metrics={unitsDemanded:0,unitsSold:0,unitsLost:0,observations:0,successfulReadings:0,exactCountReadings:0,
   appliedCorrections:0,staleCorrectionsDiscarded:0,potentialChecks:0,iriAbs:0,iriBias:0,stockoutSkuDays:0,coveredUnique:0};
 let revenue=0,quantityPurchased=0,unitsReturned=0;
 const uniqueCovered=new Set();const snapshotEvery=Math.max(1,Math.ceil(days/100));
 // Capex is amortized to the experiment horizon, representing an annualized operational charge.
 for(const t of technologies){
   cost.monitoring+=((t.capex/365)*days+t.dailyCost*days+t.tagCost*skuCount)*monitoringCostMult;
 }
 for(let day=0;day<days;day++){
   // Corrections are staged; at arrival apply measurement residual rather than stale absolute level.
   for(let j=pending.length-1;j>=0;j--){
     const p=pending[j];if(p.due>day)continue;
     const product=products[p.i];if(product){
       // Do not allow a late, older observation to reverse a newer correction.
       cost.correction+=p.fee;
       if(p.observedAt<product.lastAppliedObservation){metrics.staleCorrectionsDiscarded++;pending.splice(j,1);continue;}
       const old=product.record;product.record=Math.max(0,Math.round(product.record+p.delta));
       product.lastAppliedObservation=p.observedAt;
       if(old!==product.record)metrics.appliedCorrections++;
     }pending.splice(j,1);
   }
   let dayTrue=0,dayRecorded=0,dayDemand=0,daySold=0,dayGap=0,dayIri=0;
   let manualMinutesLeft=manualStaff*480*Math.max(0,scenario.inspectionCapacityMultiplier??1);
   const weekday=day%7;const season=1+0.12*Math.sin(2*Math.PI*day/30);
   for(let i=0;i<products.length;i++){
     const s=products[i],rr=streams[i];
     const prevention=technologies.reduce((sum,t)=>sum+(coverageMasks.get(t.id)?.[i]?(t.prevention||0):0),0);
     const effectiveErrorRate=clip(company.errorRate*errorMult*(1-Math.min(0.9,prevention)));
     for(let k=s.pipeline.length-1;k>=0;k--)if(s.pipeline[k].due<=day){
       const q=s.pipeline[k].qty;s.stock+=q;s.onOrder-=q;
       // Receipt transactions can also be miscoded.
       const miss=rr.receipts()<effectiveErrorRate*0.7;
       s.record+=miss?Math.round(q*(0.7+rr.receipts()*0.25)):q;
       s.pipeline.splice(k,1);
     }
     let mean=s.demand*season*(weekday>=5?1.1:1)*(1+gaussian(rr.demand)*company.volatility*0.25);
     const demand=poisson(rr.demand,Math.max(0,mean));
     const sold=Math.min(s.stock,demand),missing=demand-sold;
     s.stock-=sold;
     if(rr.error()<effectiveErrorRate){s.record-=Math.round(sold*(rr.error()<0.75?0.0:1.7));}
     else s.record-=sold;
     // Physical shrinkage is not simultaneously recorded in ERP.
     if(s.stock>0&&rr.shrink()<clip(company.shrinkRate*shrinkMult)){const loss=Math.min(s.stock,1+Math.floor(rr.shrink()*3));s.stock-=loss;metrics.unitsLost+=loss;cost.shrink+=loss*s.cost;}
     if(rr.returns()<0.012&&s.stock>0){const returned=1;s.stock+=returned;unitsReturned+=returned;if(rr.returns()>effectiveErrorRate)s.record+=returned;}
     s.record=Math.max(0,s.record);
     const proj=s.record+s.onOrder;
     if(proj<=s.reorder){
       const qty=Math.max(0,Math.round(s.target-proj));
       if(qty){s.pipeline.push({qty,due:day+company.leadTimeDays+Math.floor(rr.lead()*3)+1});s.onOrder+=qty;quantityPurchased+=qty;cost.procurement+=qty*s.cost;}
     }
     metrics.unitsDemanded+=demand;metrics.unitsSold+=sold;revenue+=sold*s.price;
     cost.goodsSold+=sold*s.cost;
     cost.shortage+=missing*(0.12*s.price+1.4)*shortageMult;
     cost.holding+=s.stock*s.cost*0.00038;
     if(missing>0)metrics.stockoutSkuDays++;
     dayTrue+=s.stock;dayDemand+=demand;daySold+=sold;dayGap+=missing;
   }
   // Each observation samples available SKUs; the agent never sees 'stock' here.
   for(const t of technologies){
     if(t.id==="none"||t.family==="control")continue;
     const interval=Math.max(1,Math.round(t.frequencyDays*Math.max(.1,scenario.frequencyMultiplier??1)));
     if(day%interval!==0)continue;
     const minutesPerScan=(auditMinutes[t.id]??0)*auditMinutesMult;
     const isManual=minutesPerScan>0;
     const setupMinutes=(visitSetupMinutes[t.id]??0)*auditMinutesMult;
     if(isManual && manualMinutesLeft<setupMinutes+minutesPerScan)continue;
     let visits=0;
     for(let i=0;i<products.length;i++){
       const s=products[i];
       // Mobile cycle-count audits rotate through SKU cohorts; stationary sensors keep fixed blind spots.
       const coverageStep=Math.max(0,Math.floor(skuCount*t.coverage));
       const auditRound=Math.floor(day/interval);
       const rotatingAudit=t.family==="audit"&&t.coverage<1;
       const auditIndex=((i-auditRound*coverageStep)%skuCount+skuCount)%skuCount;
       const visible=rotatingAudit?(auditIndex<coverageStep&&eligible(t,s)):coverageMasks.get(t.id)?.[i];
       if(!visible)continue;
       if(isManual){
         if(manualMinutesLeft<minutesPerScan+(!visits?setupMinutes:0))break;
         manualMinutesLeft-=minutesPerScan+(!visits?setupMinutes:0);
         cost.monitoring+=wage*(minutesPerScan+(!visits?setupMinutes:0))/60;
       }
       visits++;
       metrics.observations++;metrics.potentialChecks++;
       uniqueCovered.add(i);
       cost.monitoring+=t.scanCost*monitoringCostMult;
       const readOk=mr()<clip(t.accuracy*accuracyMult);
       if(readOk)metrics.successfulReadings++;
       const grain=t.granularity==="pallet"?96:t.granularity==="case"?12:1;
       let observation=s.stock;
       if(!readOk)observation+=Math.round(gaussian(mr)*Math.max(2,s.stock*0.16));
       if(grain>1){
         // A pallet/case reader does not know how many loose pieces remain in a pack.
         // Preserve the ERP's unresolved partial-pack remainder instead of rounding stock to zero.
         observation=Math.floor(observation/grain)*grain+(s.record%grain);
       }
       observation=Math.max(0,observation);
       if(observation===s.stock)metrics.exactCountReadings++;
       if(t.correction==="none")continue;
       const delay=Math.max(0,Math.round(t.latencyDays))+latencyExtra+(t.correction==="drone"?1:0);
       // Delta based on the record at sample time preserves known later transactions.
       const delta=observation-s.record;
       const fee=t.correction==="manual"?wage*(3*auditMinutesMult/60):
         t.correction==="drone"?wage*(2*auditMinutesMult/60)+0.08:0.012*monitoringCostMult;
       if(delay===0){
         const before=s.record;s.record=Math.max(0,Math.round(s.record+delta));
         s.lastAppliedObservation=day;
         if(s.record!==before)metrics.appliedCorrections++;
         cost.correction+=fee;
       }else pending.push({i,due:day+delay,delta,fee,observedAt:day});
     }
   }
   // Evaluate IRI AFTER immediate corrections, at the close of the simulated day.
   dayRecorded=0;dayIri=0;
   for(const s of products){
     dayRecorded+=s.record;
     const difference=s.record-s.stock;
     dayIri+=Math.abs(difference);
     metrics.iriBias+=difference;
   }
   metrics.iriAbs+=dayIri;
   if(day%snapshotEvery===0||day===days-1){
     history.push({day:day+1,physical:dayTrue,recorded:dayRecorded,iri:dayIri,demand:dayDemand,sold:daySold,unmet:dayGap});
   }
   if(options.eventLog&&day%(Math.max(1,Math.floor(days/24)))===0){
     events.push({day:day+1,type:"OPERACIÓN",description:"Demanda "+dayDemand+" · ventas "+daySold+" · faltantes "+dayGap+" · IRI "+dayIri});
   }
 }
 metrics.coveredUnique=uniqueCovered.size;
 // Purchases are working-capital cash outflows, not a second expense in addition to COGS.
 const totalCost=cost.goodsSold+cost.holding+cost.shortage+cost.monitoring+cost.correction+cost.shrink;
 const profit=revenue-totalCost;
 const cashFlow=revenue-(cost.procurement+cost.holding+cost.shortage+cost.monitoring+cost.correction+cost.shrink);
 const trueLast=products.reduce((x,s)=>x+s.stock,0);
 const recordedLast=products.reduce((x,s)=>x+s.record,0);
 const n=days*skuCount;
 return {companyId:company.id,companyName:company.name,days,skuCount,seed,
   technologyIds:technologies.map(t=>t.id),budget:options.budget??company.budget,
   revenue:round2(revenue),profit:round2(profit),cashFlow:round2(cashFlow),cost:Object.fromEntries(Object.entries(cost).map(([k,v])=>[k,round2(v)])),
   totalCost:round2(totalCost),serviceLevel:metrics.unitsDemanded?metrics.unitsSold/metrics.unitsDemanded:1,
   iriMAE:metrics.iriAbs/n,iriBias:metrics.iriBias/n,absoluteDiscrepancy:Math.abs(trueLast-recordedLast),
   physicalEnd:trueLast,recordedEnd:recordedLast,endingInventoryValue:round2(products.reduce((v,s)=>v+s.stock*s.cost,0)),coveredFraction:uniqueCovered.size/skuCount,
   detectionAccuracy:metrics.observations?metrics.successfulReadings/metrics.observations:null,
   countAccuracy:metrics.observations?metrics.exactCountReadings/metrics.observations:null,
   metrics:{...metrics,quantityPurchased,unitsReturned},history,events,
   observedProducts:options.includeProducts?products.map(s=>({sku:s.id,physical:s.stock,recorded:s.record,price:s.price,bulk:s.bulk})):undefined,
   scenario:scenario.id||"baseline",
   disclosure:"Synthetic operational data; audit labor minutes, sensor performance, error rates and cost scenarios are unvalidated experimental assumptions."};
}
export function baselineComparison(company,catalogue,options={}){
 const config={company,catalogue,days:options.days||120,skuLimit:options.skuLimit||40,seed:options.seed??2026,budget:options.budget??company.budget};
 const strategies=[["sin_monitoreo",[]],["conteo_manual",["manual"]],["conteo_ciclico",["cycle"]],["rfid_portatil",["rfid_hand"]],["camara_fija",["cam_fixed"]],["hibrido",["cycle","rfid_hand"]]];
 return strategies.map(([id,technologyIds])=>({id,...simulate({...config,technologyIds})}));
}

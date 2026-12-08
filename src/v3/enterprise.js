// Stateful three-warehouse, partially observed inventory experiment. All money USD assumptions.
import {hashInt,random,previewProduct} from '../engine.js';
import {makeCatalogue,eligible} from '../catalog.js';
const sum=a=>a.reduce((x,y)=>x+y,0), clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), avg=a=>a.length?sum(a)/a.length:0;
const draw=(seed,...key)=>random(hashInt([seed,...key].join('|')))();
const techs=makeCatalogue().filter(t=>t.id!=='none');
export const CATALOGUE=techs;
const MANUAL={manual:8,cycle:5,barcode:3,rfid_hand:2.5,qr_mobile:3,drone_cam:1.5,drone_rfid:1.5,lidar:2,scale_pallet:2};
const DAYS_YEAR=365;
export function makeProfile(company,{sku=24,calibration=null}={}){
 const n=Math.max(1,Math.min(company.skuCount||sku,sku)),warehouses=[];
 const bank=calibration?.profiles||[];
 for(let w=0;w<3;w++){
  const r=random(hashInt(company.id+'|warehouse|'+w)), products=[];const override=company.warehouseOverrides?.[w]||{};
  for(let i=0;i<n;i++){
   const p=previewProduct(company,i), k=bank.length?bank[hashInt(company.id+'|'+w+'|'+i)%bank.length]:null;
   const demand=Math.max(.1,p.demand*(.35+r()*.8)*(override.demandMultiplier??1)*(k?clamp(k.mean/Math.max(.1,calibration.mean),.25,4):1));
   const stock=Math.max(2,Math.ceil(demand*(12+r()*10)));
   products.push({id:p.id,zone:i%6,bulk:p.bulk,price:p.price,cost:p.cost,demand,stock,record:stock,pack:p.caseQty,
    volume:.5+r()*1.5,group:i%4,weekly:k?.weekly||null,cv:k?clamp(k.cv,.1,3):company.volatility,
    reorder:Math.ceil(demand*((override.leadTimeDays??company.leadTimeDays)+4)),target:Math.ceil(demand*((override.leadTimeDays??company.leadTimeDays)+16)),ordered:0,lastCorrection:-1,correctionTotal:0,failedPicks:0});
  }
  const initialVolume=sum(products.map(p=>p.stock*p.volume));const capacity=override.capacity??Math.max(initialVolume,sum(products.map(p=>p.target*p.volume))*1.6);
  if(capacity<initialVolume)throw Error('Initial stock exceeds capacity at warehouse '+(w+1));
  warehouses.push({id:w,products,staff:override.staff??(company.scale==='Grande'?4:company.scale==='Mediana'?2:1),
   errorRate:override.errorRate??company.errorRate*(.65+r()*.7),shrinkRate:override.shrinkRate??company.shrinkRate*(.7+r()*.6),
   capacity, zones:6,
   suppliers:[{lead:override.leadTimeDays??company.leadTimeDays,reliability:.94,price:1},{lead:(override.leadTimeDays??company.leadTimeDays)+3,reliability:.98,price:.97}],
   customerMix:[.7,.3],devices:[],counts:[],auditCursor:0,knownError:0,knownSamples:0,last:{sales:0,service:1,profit:0,audits:0,discrepancy:0},minutes:0});
 }
 return {...company,warehouses,calibrationSource:bank.length?calibration.source:'synthetic',skuPerWarehouse:n};
}
const zeroLedger=()=>({revenue:0,cogs:0,holding:0,shortage:0,monitoring:0,correction:0,transition:0,loss:0,transfer:0,procurement:0,salvage:0,observedHolding:0,returns:0,potentialRevenue:0,exceptionCost:0});
const add=(a,b)=>{for(const k of Object.keys(a))a[k]+=b[k]||0;};
const econ=l=>l.revenue-l.cogs-l.holding-l.shortage-l.monitoring-l.correction-l.transition-l.loss-l.transfer-l.exceptionCost+l.salvage;
const observedEcon=l=>l.revenue-l.cogs-l.observedHolding-l.shortage-l.monitoring-l.correction-l.transition-l.transfer-l.exceptionCost+l.salvage;
const capital=t=>t.capex;
const deviceCost=(t,kind,sku)=>kind==='trial'?Math.max(50,t.capex*.04)+t.tagCost*sku:Math.max(100,t.capex)+t.tagCost*sku;
export const ACTIONS=['keep','remove','frequency_up','frequency_down',...techs.flatMap(t=>['trial:'+t.id,'install:'+t.id])];
function devicePublic(d){return {id:d.id,kind:d.kind,activeFrom:d.activeFrom,expires:d.expires,interval:d.interval,age:d.age,paid:d.paid,failures:d.failures};}
export class Enterprise {
 constructor(profile,{seed=2026,days=1825,decisionDays=30,scenario={},catalogue=techs}={}){
  this.profile=structuredClone(profile);this.catalogue=catalogue;this.seed=seed;this.days=days;this.decisionDays=decisionDays;
  this.scenario=scenario;this.coverageCache=new Map();this.day=0;this.w=this.profile.warehouses;this.transit=[];this.pending=[];
  this.investmentBudget=Math.max(0,this.profile.budget);this.cash=this.investmentBudget+Math.max(0,this.profile.workingCapital??sum(this.w.flatMap(w=>w.products.map(p=>p.cost*p.target)))*1.5);this.initialCash=this.cash;this.ledger=zeroLedger();this.period=zeroLedger();
  this.byWarehouse=this.w.map(zeroLedger);this.periodBy=this.w.map(zeroLedger);this.periodOps=this.w.map(()=>({demand:0,sold:0,audits:0}));this.history=[];this.actions=[];this.units={initial:sum(this.w.flatMap(w=>w.products.map(p=>p.stock))),inbound:0,sold:0,returned:0,loss:0};
  this.metrics={demand:0,sold:0,iri:0,skuDays:0,audits:0,transfers:0,stockoutDays:0,exceptionCounts:0,damaged:0,theft:0,misplaced:0,merma:0,scanErrors:0,transactionErrors:0,returns:0,rejected:0};
  this.discounted=0;this.decisionStart=0;
 }
 logCost(w,k,v){this.ledger[k]+=v;this.period[k]+=v;this.byWarehouse[w][k]+=v;this.periodBy[w][k]+=v;}
 getTech(id){return this.catalogue.find(t=>t.id===id);}
 expire(w){w.devices=w.devices.filter(a=>a.expires>this.day&&a.age<1095);}
 available(wi){
  const w=this.w[wi];this.expire(w);const out=['keep']; if(w.devices.length){out.push('remove');if(w.devices.some(d=>d.interval>1))out.push('frequency_up');if(w.devices.some(d=>d.interval<90))out.push('frequency_down');}
  for(const t of this.catalogue){const existing=w.devices.find(d=>d.id===t.id);
   if(this.days-this.day>2&&!existing&&w.devices.length<2&&this.investmentBudget>=deviceCost(t,'trial',w.products.length)*(this.scenario.monitoringCostMultiplier??1)&&this.cash>=deviceCost(t,'trial',w.products.length)*(this.scenario.monitoringCostMultiplier??1))out.push('trial:'+t.id);
   if(this.days-this.day>Math.max(1,Math.ceil(t.capex/5000))&&(!existing||existing.kind==='trial')&&(existing||w.devices.length<2)&&this.investmentBudget>=deviceCost(t,'install',w.products.length)*(this.scenario.monitoringCostMultiplier??1)&&this.cash>=deviceCost(t,'install',w.products.length)*(this.scenario.monitoringCostMultiplier??1))out.push('install:'+t.id);
  }
  return out;
 }
 observe(wi){
  const w=this.w[wi];this.expire(w);return {day:this.day,horizon:this.days,warehouse:wi,scale:this.profile.scale,sector:this.profile.sector,
   skuCount:w.products.length,staff:w.staff,capacity:w.capacity,recordedUnits:sum(w.products.map(p=>p.record)),
   recordedValue:sum(w.products.map(p=>p.record*p.cost)),demandEstimate:sum(w.products.map(p=>p.demand)),meanPrice:avg(w.products.map(p=>p.price)),potentialDailyRevenue:sum(w.products.map(p=>p.demand*p.price)),laborCost:this.profile.laborCost,
   budget:this.investmentBudget,cash:this.cash,initialBudget:this.profile.budget,devices:w.devices.map(devicePublic),
   auditedError:w.knownSamples?w.knownError/w.knownSamples:null,auditSamples:w.knownSamples,auditTotal:w.knownError,service:w.last.service,
   lastProfit:w.last.profit,lastSales:w.last.sales,lastAudits:w.last.audits,lastPeriodDays:w.last.periodDays||0,actions:this.available(wi)};
 }
 act(wi,action){
  const w=this.w[wi];if(!this.available(wi).includes(action)){this.metrics.rejected++;action='keep';}
  const [kind,id]=action.split(':');let amount=0;
  if(kind==='remove'){const d=w.devices.shift();const t=this.getTech(d.id);if(d.kind==='install'){amount=-Math.max(0,Math.min(d.paid,t.capex*(this.scenario.monitoringCostMultiplier??1))*.3*(1-d.age/1095));this.cash-=amount;this.investmentBudget-=amount;this.logCost(wi,'salvage',-amount);} }
  if(kind==='frequency_up'||kind==='frequency_down')for(const d of w.devices)d.interval=clamp(Math.round(d.interval*(kind==='frequency_up'?.5:2)),1,90);
  if(kind==='trial'||kind==='install'){
   const t=this.getTech(id);amount=deviceCost(t,kind,w.products.length)*(this.scenario.monitoringCostMultiplier??1);this.cash-=amount;this.investmentBudget-=amount;this.logCost(wi,'transition',amount);
   w.devices=w.devices.filter(d=>d.id!==id);
   w.devices.push({id,kind,paid:amount,activeFrom:this.day+(kind==='trial'?2:Math.max(1,Math.ceil(t.capex/5000))),expires:kind==='trial'?this.day+this.decisionDays:Infinity,interval:t.frequencyDays,age:0,failures:0});
  }
  this.actions.push({day:this.day,warehouse:wi,action,investment:amount,devices:w.devices.map(d=>d.id)});
  return action;
 }
 shock(w,i,k){return draw(this.seed,this.profile.id,this.day,w,i,k);}
 used(w){return sum(w.products.map(p=>p.stock*p.volume));}
 receive(){
  const keep=[];
  for(const e of this.transit){
   if(e.due>this.day){keep.push(e);continue;}
   const w=this.w[e.to],p=w.products[e.i];
   const q=Math.min(e.q,Math.max(0,Math.floor((w.capacity-this.used(w))/p.volume)));
   if(q<e.q){keep.push({...e,q:e.q-q,due:this.day+1});}
   if(q===0)continue;
   p.stock+=q;p.ordered=Math.max(0,p.ordered-q);
   const bad=this.shock(e.to,e.i,'receipt-'+e.from)<w.errorRate*(this.scenario.errorMultiplier??1);
   p.record+=bad?Math.round(q*.75):q;if(bad)this.metrics.transactionErrors++;
   if(e.from<0)this.units.inbound+=q;
  }
  this.transit=keep;
  this.pending=this.pending.filter(c=>{
   if(c.due>this.day)return true;
   const p=this.w[c.w].products[c.i];
   if(p.lastCorrection<c.observed){this.correct(p,c.delta-(p.correctionTotal-c.correctionAtObservation),c.observed);this.logCost(c.w,'correction',c.cost);}
   return false;
  });
 }
 correct(p,delta,observed){const before=p.record;p.record=Math.max(0,p.record+delta);p.correctionTotal+=p.record-before;p.lastCorrection=Math.max(p.lastCorrection,observed);}
 covered(w,t){const key=w.id+'|'+t.id;if(this.coverageCache.has(key))return this.coverageCache.get(key);const c=clamp(t.coverage*(this.scenario.coverageMultiplier??1),0,1),zones=[...new Set(w.products.map(p=>p.zone))].sort((a,b)=>draw(this.seed,this.profile.id,w.id,a,t.id,'coverage')-draw(this.seed,this.profile.id,w.id,b,t.id,'coverage'));const out=new Set(zones.slice(0,Math.round(zones.length*c)));this.coverageCache.set(key,out);return out;}
 step(){
  if(this.day>=this.days)return;
  const d=this.day,m=this.metrics,s=this.scenario,prior={...this.ledger};
  // Devices expire automatically; trials are never free permanent equipment.
  for(const w of this.w){w.devices=w.devices.filter(a=>a.expires>d&&a.age<1095);w.minutes=w.staff*480;w.today={demand:0,sold:0,audits:0};}
  this.receive();
  const common=draw(this.seed,this.profile.id,d,'market');
  const promo=draw(this.seed,this.profile.id,d,'promo')<.12?1.5:1;
  for(const w of this.w){
   for(const [i,p] of w.products.entries()){
    const u=this.shock(w.id,i,'demand'), group=draw(this.seed,this.profile.id,d,'group',p.group);
    const seasonal=p.weekly?.[d%7]??(1+.15*Math.sin(2*Math.PI*d/365)+(d%7>=5?.13:0));
    const demand=Math.max(0,Math.round(p.demand*seasonal*promo*(.5+common)*(.7+.6*group)*(1+(u-.5)*Math.min(2,p.cv))));
    const sold=Math.min(p.stock,demand),missing=demand-sold;
    this.logCost(w.id,'potentialRevenue',demand*p.price);
    const expectedPick=Math.min(demand,p.record);
    p.stock-=sold;this.units.sold+=sold;m.sold+=sold;m.demand+=demand;w.today.sold+=sold;w.today.demand+=demand;this.periodOps[w.id].sold+=sold;this.periodOps[w.id].demand+=demand;
    if(missing)m.stockoutDays++;
    this.logCost(w.id,'revenue',sold*p.price);this.logCost(w.id,'cogs',sold*p.cost);this.logCost(w.id,'shortage',missing*(.12*p.price+1.4)*(this.shock(w.id,i,'customerClass')<w.customerMix[0]?1:1.6)*(s.shortageMultiplier??1));
    const prevention=w.devices.filter(a=>a.activeFrom<=d).reduce((z,a)=>{const t=this.getTech(a.id);return z+(t?.prevention&&eligible(t,p)&&this.covered(w,t).has(p.zone)?t.prevention:0);},0);
    const er=clamp(w.errorRate*(s.errorMultiplier??1)*(1-Math.min(.9,prevention)),0,1);
    if(this.shock(w.id,i,'transaction')<er){p.record-=Math.round(sold*(this.shock(w.id,i,'errorSign')<.7?0:1.5));m.transactionErrors++;}else p.record-=sold;
    // Different causes have independent draws; hidden discrepancies never enter agent observations directly.
    for(const [cause,weight] of [['theft',.25],['damaged',.25],['merma',.35],['misplaced',.15]]){
     if(p.stock>0&&this.shock(w.id,i,cause)<w.shrinkRate*weight*(s.shrinkMultiplier??1)){
      const q=Math.min(p.stock,1+Math.floor(this.shock(w.id,i,cause+'qty')*2));
      p.stock-=q;m[cause]+=q;this.units.loss+=q;this.logCost(w.id,'loss',q*p.cost);
     }
    }
    // Returns are limited to actual sales, returned goods are credited to the customer.
    if(sold&&this.shock(w.id,i,'return')<.018&&this.used(w)+p.volume<=w.capacity){p.stock++;this.units.returned++;m.returns++;
     this.logCost(w.id,'revenue',-p.price);this.logCost(w.id,'cogs',-p.cost);if(this.shock(w.id,i,'returnScan')>=er)p.record++;}
    p.record=Math.max(0,p.record);
    // All policies include ordinary exception investigation, not free perfect knowledge.
    // A physically failed pick is observable; two failed pick-days trigger a paid manual count.
    if(expectedPick>sold&&p.record>0)p.failedPicks++;else p.failedPicks=0;
    if(p.failedPicks>=2&&w.minutes>=12){
      w.minutes-=12;const wage=this.profile.laborCost*(s.laborMultiplier??1);this.logCost(w.id,'exceptionCost',wage*.2);
      const measured=this.shock(w.id,i,'exceptionCount')<.99?p.stock:Math.max(0,p.stock+1);
      const delta=measured-p.record;this.correct(p,delta,d);p.failedPicks=0;m.exceptionCounts++;
      w.knownError+=Math.abs(delta);
      w.knownSamples++;w.today.audits++;this.periodOps[w.id].audits++;m.audits++;
    }
   }
  }
  // Transfers are initiated from ERP balances; shortages in physical stock limit actual dispatch.
  if(d%7===0)for(const w of this.w)for(const [i,p] of w.products.entries()){
   if(p.record+p.ordered>=p.reorder)continue;
   const donor=this.w.filter(z=>z.id!==w.id).find(z=>z.products[i].record>z.products[i].target);
   if(!donor)continue;
   const q=Math.min(donor.products[i].stock,Math.max(0,donor.products[i].record-donor.products[i].target),Math.max(0,p.target-p.record-p.ordered));
   if(!q)continue;donor.products[i].stock-=q;donor.products[i].record=Math.max(0,donor.products[i].record-q);
   p.ordered+=q;this.transit.push({from:donor.id,to:w.id,i,q,due:d+2});m.transfers+=q;this.logCost(w.id,'transfer',q*.35);
  }
  for(const w of this.w)for(const [i,p] of w.products.entries()){
   if(p.record+p.ordered>p.reorder)continue;
   const supplier=w.suppliers[this.shock(w.id,i,'supplier')<.7?0:1];
   const q=Math.max(0,p.target-p.record-p.ordered);
   if(!q)continue;const cost=q*p.cost;
   // Cash from the prior day can finance replenishment; no borrowing assumed.
   if(cost>this.cash)continue;this.cash-=cost;this.logCost(w.id,'procurement',cost);p.ordered+=q;
   const delay=this.shock(w.id,i,'supplierDelay')<supplier.reliability?0:3;
   this.transit.push({from:-1,to:w.id,i,q,due:d+Math.max(1,supplier.lead)+delay});
  }
  // Audits compete for staff time. Coverage multiplier applies to rotating AND fixed devices.
  for(const w of this.w)for(const a of w.devices){
   const t=this.getTech(a.id);if(!t||a.activeFrom>d)continue;a.age++;
   const wage=this.profile.laborCost*(s.laborMultiplier??1),cm=s.monitoringCostMultiplier??1;
   const maintenance=t.capex*.035/DAYS_YEAR;
   this.logCost(w.id,'monitoring',(t.dailyCost+maintenance+(a.kind==='trial'?t.capex*.001:0))*cm);
   if(this.shock(w.id,0,'failure:'+a.id)<.006){a.failures++;continue;}
   if((d-a.activeFrom)%Math.max(1,a.interval)!==0)continue;
   const c=clamp(t.coverage*(s.coverageMultiplier??1),0,1);
   const rotating=t.family==='audit',coveredCount=Math.floor(w.products.length*c),offset=(w.auditCursor++*Math.max(1,coveredCount))%w.products.length;
   // Fixed coverage uses a ranked zone mask (nested subsets), never a new random draw per day.
   const coveredZones=rotating?null:this.covered(w,t);
   const minutes=MANUAL[t.id]||0;let setup=minutes?20:0;
   for(let j=0;j<w.products.length;j++){
    const i=rotating?(j+offset)%w.products.length:j,p=w.products[i];
    if(!eligible(t,p))continue;
    if(rotating?j>=coveredCount:!coveredZones.has(p.zone))continue;
    if(minutes+setup>w.minutes)break;
    w.minutes-=minutes+setup;this.logCost(w.id,'monitoring',(wage*(minutes+setup)/60+t.scanCost)*cm);setup=0;
    const ok=this.shock(w.id,i,'scan:'+t.id)<clamp(t.accuracy*(s.accuracyMultiplier??1),0,1);
    let measured=ok?p.stock:Math.max(0,p.stock+Math.round((this.shock(w.id,i,'scanNoise:'+t.id)-.5)*Math.max(4,p.stock*.4)));
    if(!ok)m.scanErrors++;
    const grain=t.granularity==='pallet'?96:t.granularity==='case'?12:1;
    if(grain>1)measured=Math.floor(measured/grain)*grain+(p.record%grain);
    const delta=measured-p.record;
    w.knownError+=Math.abs(delta);w.knownSamples++;w.today.audits++;this.periodOps[w.id].audits++;m.audits++;
    if(t.correction==='none')continue;
    if(t.correction==='manual'&&w.minutes<3)continue;
    if(t.correction==='manual')w.minutes-=3;
    const fee=(t.correction==='manual'?wage*.05:t.correction==='drone'?wage*.034+.08:.012)*cm;
    const lag=Math.max(0,Math.round(t.latencyDays+(s.latencyExtraDays??0)));
    if(lag===0){this.correct(p,delta,d);this.logCost(w.id,'correction',fee);}
    else this.pending.push({w:w.id,i,delta,observed:d,due:d+lag,cost:fee,correctionAtObservation:p.correctionTotal});
   }
  }
  for(const w of this.w)for(const p of w.products){
   m.iri+=Math.abs(p.record-p.stock);m.skuDays++;
   this.logCost(w.id,'holding',p.stock*p.cost*.00038);
   this.logCost(w.id,'observedHolding',p.record*p.cost*.00038);
  }
  this.cash+=this.ledger.revenue-prior.revenue-['monitoring','correction','transfer','holding','shortage','exceptionCost'].reduce((z,k)=>z+this.ledger[k]-prior[k],0);
  this.day++;
 }
 advance(){
  const start=this.day;
  while(this.day<Math.min(this.days,start+this.decisionDays))this.step();
  // Cash includes collections and actual purchase disbursements; hidden losses are not double charged.
  // Cash is settled daily; technology capital is deducted when the action is executed.
  const gains=this.periodBy.map(observedEcon);
  for(const w of this.w){
   const l=this.periodBy[w.id];w.last={sales:l.revenue,service:this.periodOps[w.id].demand?this.periodOps[w.id].sold/this.periodOps[w.id].demand:1,profit:gains[w.id],audits:this.periodOps[w.id].audits,discrepancy:w.knownSamples?w.knownError/w.knownSamples:0,periodDays:this.day-start};
  }
  const score=econ(this.period);this.discounted+=score/Math.pow(1.08,start/365);
  this.history.push({day:this.day,profit:score,cumulative:econ(this.ledger),cash:this.cash,budget:this.investmentBudget,iri:this.metrics.iri/Math.max(1,this.metrics.skuDays),technologies:this.w.map(w=>w.devices.map(d=>d.id)),observations:this.w.map(w=>({...w.last}))});
  this.period=zeroLedger();this.periodBy=this.w.map(zeroLedger);this.periodOps=this.w.map(()=>({demand:0,sold:0,audits:0}));return gains;
 }
 result(){
  const physical=sum(this.w.flatMap(w=>w.products.map(p=>p.stock))),inTransit=sum(this.transit.filter(e=>e.from>=0).map(e=>e.q));
  const conservation=this.units.initial+this.units.inbound+this.units.returned-this.units.sold-this.units.loss-physical-inTransit;
  const expectedCash=this.initialCash+this.ledger.revenue+this.ledger.salvage-['procurement','monitoring','correction','transfer','holding','shortage','exceptionCost','transition'].reduce((z,k)=>z+this.ledger[k],0);
  return {profit:econ(this.ledger),npv:this.discounted,cashResidual:this.cash-expectedCash,potentialRevenue:this.ledger.potentialRevenue,iri:this.metrics.iri/Math.max(1,this.metrics.skuDays),service:this.metrics.demand?this.metrics.sold/this.metrics.demand:1,
   cash:this.cash,budget:this.investmentBudget,ledger:this.ledger,metrics:this.metrics,conservation,actions:this.actions,history:this.history,
   warehouseSummary:this.w.map(w=>({id:w.id,profit:econ(this.byWarehouse[w.id]),devices:w.devices.map(devicePublic),recorded:sum(w.products.map(p=>p.record)),physical:sum(w.products.map(p=>p.stock)),capacity:w.capacity,occupied:this.used(w)})),
   provenance:this.profile.calibrationSource,skuPerWarehouse:this.profile.skuPerWarehouse};
 }
}
export function runEpisode(profile,policy,options={}){
 const env=new Enterprise(profile,options);policy.begin?.();
 while(env.day<env.days){
  const chosen=[];
  for(let i=0;i<3;i++){const w=(Math.floor(env.day/env.decisionDays)+i)%3;const before=env.observe(w),action=env.act(w,policy.choose(before));chosen[w]={before,action};}
  const gains=env.advance();
  for(let w=0;w<3;w++)policy.learn?.(chosen[w].before,chosen[w].action,gains[w],env.observe(w),env.day===env.days);
 }
 return env.result();
}

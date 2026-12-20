// V3.3 parametric simulator: inventory flow from V3.2; independent strategy and equipment.
import {hashInt,random} from '../engine.js';
import {referenceEquipment,physicsKey,clamp} from '../v33/catalogue.js';
import {validatePlan} from '../v33/profile.js';
import {passage} from '../v33/physics.js';
import {initializeAssets,applyPlan,renew,terminalValue} from '../v35/transition.js';
import {active,tagReceipt,passageEffect,misplacementMultiplier,prepareDay,count,adjustStaff,validateLabor,sampleAudit529} from './operations.js';
import {exceptionMinutes} from './read-model.js';
const sum=a=>a.reduce((x,y)=>x+y,0),avg=a=>a.length?sum(a)/a.length:0;
const draw=(seed,...key)=>random(hashInt([seed,...key].join('|')))();
const kc=new Map();function code(k){if(!kc.has(k))kc.set(k,hashInt(k));return kc.get(k);}
function mix(x){x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);return ((x^(x>>>16))>>>0)/4294967296;}
const zeroLedger=()=>({revenue:0,cogs:0,holding:0,shortage:0,monitoring:0,correction:0,transition:0,loss:0,transfer:0,procurement:0,salvage:0,observedHolding:0,returns:0,potentialRevenue:0,exceptionCost:0,payroll:0,overtimeCost:0,externalCost:0,hrCost:0,trainingCost:0});
const add=(a,b)=>{for(const k of Object.keys(a))a[k]+=b[k]||0;};
const econ=l=>l.revenue-l.cogs-l.holding-l.shortage-l.monitoring-l.correction-l.transition-l.loss-l.transfer-l.exceptionCost-l.payroll-l.overtimeCost-l.externalCost-l.hrCost-l.trainingCost+l.salvage;
const observedEcon=l=>l.revenue-l.cogs-l.observedHolding-l.shortage-l.monitoring-l.correction-l.transition-l.transfer-l.exceptionCost-l.payroll-l.overtimeCost-l.externalCost-l.hrCost-l.trainingCost+l.salvage;
function devicePublic(d){return {id:d.id,strategy:d.strategy,activeFrom:d.activeFrom,age:d.age,paid:d.paid,failures:d.failures};}
export class Enterprise {
 constructor(profile,{seed=2026,days=3650,decisionDays=30,scenario={},catalogue=referenceEquipment(),plan,workforce='fixed',extendedHorizon=false}={}){
  if(!Number.isInteger(days)||days<1||days>(extendedHorizon?7300:3650)||!Number.isInteger(decisionDays)||decisionDays<1||!['fixed','flexible','adaptive-common','contract-flex'].includes(workforce))throw Error('Invalid episode controls');this.profile=structuredClone(profile);this.profile.laborPolicy=validateLabor(this.profile);this.catalogue=catalogue.map(e=>({...e}));this.equipment=new Map(this.catalogue.map(e=>[e.id,e]));this.physicalKeys=new Map(this.catalogue.map(e=>[e.id,physicsKey(e)]));this.plan=validatePlan(this.profile,this.catalogue,plan);this.workforce=workforce;this.seed=seed;this.days=days;this.decisionDays=decisionDays;
  this.scenario=scenario;this.coverageCache=new Map();this.day=0;this.w=this.profile.warehouses;for(const w of this.w)w.shiftMinutes=this.profile.laborPolicy.shiftMinutes;this.transit=[];this.pending=[];
  this.investmentBudget=Math.max(0,this.profile.budget);this.cash=this.investmentBudget+Math.max(0,this.profile.workingCapital??sum(this.w.flatMap(w=>w.products.map(p=>p.cost*p.target)))*1.5);this.initialCash=this.cash;this.ledger=zeroLedger();this.period=zeroLedger();
  this.byWarehouse=this.w.map(zeroLedger);this.periodBy=this.w.map(zeroLedger);this.periodOps=this.w.map(()=>({demand:0,sold:0,audits:0}));this.history=[];this.actions=[];this.units={initial:sum(this.w.flatMap(w=>w.products.map(p=>p.stock))),inbound:0,sold:0,returned:0,loss:0};
  this.metrics={demand:0,sold:0,iri:0,skuDays:0,audits:0,transfers:0,stockoutDays:0,exceptionCounts:0,damaged:0,theft:0,misplaced:0,merma:0,scanErrors:0,transactionErrors:0,returns:0,rejected:0};
  this.discounted=0;this.decisionStart=0;this.shockBase=hashInt(seed+'|'+profile.id);
  this.annual=[];this.lastYearLedger=zeroLedger();this.yearNpv=0;this.cashFlowNpv=0;this.yearCashNpv=0;
  Object.assign(this.metrics,{pickMinutes:0,auditMinutes:0,exceptionMinutes:0,overtimeMinutes:0,externalMinutes:0,unservedLabor:0,hires:0,releases:0,trainingMinutes:0,tagMinutes:0,verificationMinutes:0,correctionMinutes:0,readMinutes:0,deviceElapsedMinutes:0,skippedAudits:0,tagUnits:0,tagCost:0,passageReads:0,paidIdleMinutes:0,regularCapacityMinutes:0,erpBlockedDemand:0,targetedChecks:0,fullRecounts:0,rfidSessions:0,rfidPasses:0,rfidExtraMinutes:0,deferredDiscrepancies:0,correctedAudits:0});if(scenario.readPolicy?.verification529||scenario.readPolicy?.verification530)Object.assign(this.metrics,{validationRepeats:0,validationMinutes:0,unverifiedPosts:0,inaccuratePosts:0,postAbsoluteError:0,worsenedPosts:0});if(scenario.sampleAuditRate!==undefined){if(!Number.isFinite(scenario.sampleAuditRate)||scenario.sampleAuditRate<0||scenario.sampleAuditRate>1)throw Error('Invalid sample audit rate');Object.assign(this.metrics,{sampleScheduled:0,sampleCompleted:0,sampleSkipped:0,sampleMinutes:0});}if(scenario.sampleAuditInterval!==undefined&&(!Number.isInteger(scenario.sampleAuditInterval)||scenario.sampleAuditInterval<1||scenario.sampleAuditInterval>365))throw Error('Invalid sample audit interval');if(scenario.readPolicy?.verification530)this.metrics.sampleReplacedReads=0;if(scenario.qualityAudit530)Object.assign(this.metrics,{iriValue:0,stockUnitDays:0,stockValueDays:0,exactSkuDays:0,phantomUnits:0,hiddenUnits:0,falseEmptyDays:0,phantomPositiveDays:0});this.lastYearMetrics={...this.metrics};initializeAssets(this);for(let i=0;i<this.w.length;i++)applyPlan(this,i,this.plan[i]);
 }
 logCost(w,k,v){this.ledger[k]+=v;this.period[k]+=v;this.byWarehouse[w][k]+=v;this.periodBy[w][k]+=v;}
 getTech(id){return this.equipment.get(id);}
 observe(wi){
  const w=this.w[wi];return {day:this.day,warehouse:wi,sector:this.profile.sector,scale:this.profile.scale,region:this.profile.region,skuCount:w.products.length,staff:w.staff,budget:this.investmentBudget,cash:this.cash,devices:w.devices.map(devicePublic),wage:this.profile.laborCost,auditedError:w.knownSamples?w.knownError/w.knownSamples:null,service:w.last.service,recordedUnits:sum(w.products.map(p=>p.record)),lastProfit:w.last.profit};
 }
 shock(w,i,k){return mix(this.shockBase^Math.imul(this.day+1,0x9e3779b1)^Math.imul(w+1,0x85ebca6b)^Math.imul(i+1,0xc2b2ae35)^code(k));}
 used(w){return w.usedVolume;}
 consume(w,minutes,purpose){
  if(minutes<0||minutes>w.minutes+1e-8)return false;
  const regular=Math.min(w.regular,minutes);w.regular-=regular;let rem=minutes-regular;
  const ot=Math.min(w.ot,rem);w.ot-=ot;rem-=ot;w.ext-=rem;w.minutes-=minutes;
  const wage=this.profile.laborCost*(this.scenario.laborMultiplier??1);
  this.logCost(w.id,'overtimeCost',ot*wage*this.profile.laborPolicy.overtimeMultiplier/60);this.logCost(w.id,'externalCost',rem*wage*this.profile.laborPolicy.contractMultiplier/60);
  this.metrics.overtimeMinutes+=ot;this.metrics.externalMinutes+=rem;this.metrics[purpose+'Minutes']+=minutes;
  this.periodOps[w.id][purpose+'Minutes']=(this.periodOps[w.id][purpose+'Minutes']||0)+minutes;return true;
 }
 receive(){
  const keep=[];
  for(const e of this.transit){
   if(e.due>this.day){keep.push(e);continue;}
   const w=this.w[e.to],p=w.products[e.i];
   const q=Math.min(e.q,Math.max(0,Math.floor((w.capacity-this.used(w))/p.volume)));
   if(q<e.q){keep.push({...e,q:e.q-q,due:this.day+1});}
   if(q===0)continue;
   const oldStock=p.stock;tagReceipt(this,w,p,q,oldStock,e.tags||{});p.stock+=q;w.usedVolume+=q*p.volume;p.ordered=Math.max(0,p.ordered-q);
   const bad=this.shock(e.to,e.i,'receipt-'+e.from)<w.errorRate*(this.scenario.errorMultiplier??1)*(1-passageEffect(this,w,p,q));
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
 step(){
  if(this.day>=this.days)return;
  const d=this.day,m=this.metrics,s=this.scenario;for(const w of this.w)renew(this,w);const prior={...this.ledger},priorCash=this.cash;
  // Devices expire automatically; trials are never free permanent equipment.
  for(const w of this.w)prepareDay(this,w);
  this.receive();
  const common=draw(this.seed,this.profile.id,d,'market');
  const promo=draw(this.seed,this.profile.id,d,'promo')<.12?1.5:1;
  for(const w of this.w){
   for(let j=0;j<w.products.length;j++){
    const i=(j+d)%w.products.length,p=w.products[i];const u=this.shock(w.id,i,'demand'), group=draw(this.seed,this.profile.id,d,'group',p.group);
    const seasonal=p.weekly?.[d%7]??(1+.15*Math.sin(2*Math.PI*d/365)+(d%7>=5?.13:0));
    const demand=Math.max(0,Math.round(p.demand*seasonal*promo*(.5+common)*(.7+.6*group)*(1+(u-.5)*Math.min(2,p.cv))));
    const lp=this.profile.laborPolicy,minutesPerUnit=lp.pickMinutesPerUnit/(1+.12*w.trainingLevel),pickCapacity=Math.max(0,w.minutes-Math.min(w.regular,w.plannedAuditReserve??0));
    const feasible=Math.min(demand,Math.floor(Math.max(0,pickCapacity-lp.pickSetupMinutes)/minutesPerUnit));
    const accessible=Math.min(feasible,Math.max(0,p.record)+Math.floor(Math.max(0,feasible-p.record)*(1-lp.erpConstrainedFraction)));const sold=Math.min(p.stock,accessible),missing=demand-sold; m.erpBlockedDemand+=Math.max(0,Math.min(p.stock,feasible)-sold);
    if(feasible>0)this.consume(w,lp.pickSetupMinutes+feasible*minutesPerUnit,'pick');
    this.metrics.unservedLabor+=demand-feasible;this.periodOps[w.id].laborUnserved=(this.periodOps[w.id].laborUnserved||0)+demand-feasible;
    this.logCost(w.id,'potentialRevenue',demand*p.price);
    const expectedPick=Math.min(feasible,p.record);
    p.stock-=sold;w.usedVolume-=sold*p.volume;this.units.sold+=sold;m.sold+=sold;m.demand+=demand;w.today.sold+=sold;w.today.demand+=demand;this.periodOps[w.id].sold+=sold;this.periodOps[w.id].demand+=demand;
    if(missing)m.stockoutDays++;
    this.logCost(w.id,'revenue',sold*p.price);this.logCost(w.id,'cogs',sold*p.cost);this.logCost(w.id,'shortage',missing*(this.profile.shortageRate*p.price+1.4)*(this.shock(w.id,i,'customerClass')<w.customerMix[0]?1:1.6)*(s.shortageMultiplier??1));
    const prevention=passageEffect(this,w,p,sold);
    const er=clamp(w.errorRate*(s.errorMultiplier??1)*(1-Math.min(.9,prevention))/(1+.15*w.trainingLevel),0,1);
    if(this.shock(w.id,i,'transaction')<er){p.record-=Math.round(sold*(this.shock(w.id,i,'errorSign')<.7?0:1.5));m.transactionErrors++;}else p.record-=sold;
    // Different causes have independent draws; hidden discrepancies never enter agent observations directly.
    for(const [cause,weight] of [['theft',.25],['damaged',.25],['merma',.35],['misplaced',.15]]){
     const mitigation=cause==='misplaced'?misplacementMultiplier(this,w,p):1;if(p.stock>0&&this.shock(w.id,i,cause)<w.shrinkRate*weight*(s.shrinkMultiplier??1)*mitigation){
      const q=Math.min(p.stock,1+Math.floor(this.shock(w.id,i,cause+'qty')*2));
      p.stock-=q;w.usedVolume-=q*p.volume;m[cause]+=q;this.units.loss+=q;this.logCost(w.id,'loss',q*p.cost);
     }
    }
    // Returns are limited to actual sales, returned goods are credited to the customer.
    if(sold&&this.shock(w.id,i,'return')<.018&&this.used(w)+p.volume<=w.capacity){p.stock++;w.usedVolume+=p.volume;this.units.returned++;m.returns++;
     this.logCost(w.id,'revenue',-p.price);this.logCost(w.id,'cogs',-p.cost);if(this.shock(w.id,i,'returnScan')>=er*(s.lifecycle?1-passageEffect(this,w,p,1):1))p.record++;}
    p.record=Math.max(0,p.record);
    // All policies include ordinary exception investigation, not free perfect knowledge.
    // A physically failed pick is observable; two failed pick-days trigger a paid manual count.
    if(expectedPick>sold&&p.record>0)p.failedPicks++;else p.failedPicks=0;
    const exceptionWork=s.lifecycle?exceptionMinutes(p):12;
    if(p.failedPicks>=2&&w.minutes>=exceptionWork){
      this.consume(w,exceptionWork,'exception');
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
   const donor=this.w.find(z=>z.id!==w.id&&z.skuLookup[p.skuIndex]!==undefined&&z.products[z.skuLookup[p.skuIndex]].record>z.products[z.skuLookup[p.skuIndex]].target);
   if(!donor)continue;
   const dp=donor.products[donor.skuLookup[p.skuIndex]];const q=Math.min(dp.stock,Math.max(0,dp.record-dp.target),Math.max(0,p.target-p.record-p.ordered));
   if(!q)continue;dp.stock-=q;donor.usedVolume-=q*dp.volume;
   const transferError=s.lifecycle&&this.shock(donor.id,dp.skuIndex,'transfer-out')<donor.errorRate*(1-passageEffect(this,donor,dp,q));
   dp.record=Math.max(0,dp.record-(transferError?Math.round(q*.75):q));if(transferError)m.transactionErrors++;
   p.ordered+=q;this.transit.push({from:donor.id,to:w.id,i,q,due:d+2,tags:{...dp.tags}});m.transfers+=q;this.logCost(w.id,'transfer',q*.35);
  }
  for(const w of this.w)for(const [i,p] of w.products.entries()){
   if(p.record+p.ordered>p.reorder)continue;
   const supplier=w.suppliers[this.shock(w.id,i,'supplier')<.7?0:1];
   const q=Math.max(0,p.target-p.record-p.ordered);
   if(!q)continue;const cost=q*p.cost;
   // Cash from the prior day can finance replenishment; no borrowing assumed.
   if(cost>this.cash)continue;this.cash-=cost;this.logCost(w.id,'procurement',cost);p.ordered+=q;
   const delay=this.shock(w.id,i,'supplierDelay')<supplier.reliability?0:3;
   this.transit.push({from:-1,to:w.id,i,q,due:d+Math.max(1,supplier.lead)+delay,tags:{...p.supplierTags}});
  }
  // Strategy selects workload; equipment provides task physics.
   if(s.sampleAuditRate&&s.readPolicy?.verification530)for(const w of this.w)sampleAudit529(this,w);
   for(const w of this.w)for(const a of active(this,w))count(this,w,a);
   if(s.sampleAuditRate&&!s.readPolicy?.verification530)for(const w of this.w)sampleAudit529(this,w);
   for(const w of this.w)for(const p of w.products){
   const error=p.record-p.stock;m.iri+=Math.abs(error);m.skuDays++;
   // Evaluator-only diagnostics; never supplied to the online reconciliation rule.
   if(s.qualityAudit530){m.iriValue+=Math.abs(error)*p.cost;m.stockUnitDays+=p.stock;m.stockValueDays+=p.stock*p.cost;m.exactSkuDays+=+(error===0);m.phantomUnits+=Math.max(0,error);m.hiddenUnits+=Math.max(0,-error);m.falseEmptyDays+=+(p.record===0&&p.stock>0);m.phantomPositiveDays+=+(p.stock===0&&p.record>0);}
   this.logCost(w.id,'holding',p.stock*p.cost*this.profile.holdingRateDaily);
   this.logCost(w.id,'observedHolding',p.record*p.cost*this.profile.holdingRateDaily);
  }
  for(const w of this.w){m.paidIdleMinutes+=w.regular;m.regularCapacityMinutes+=w.staff*this.profile.laborPolicy.shiftMinutes;}
  this.cash+=this.ledger.revenue-prior.revenue-['monitoring','correction','transfer','holding','shortage','exceptionCost','payroll','overtimeCost','externalCost'].reduce((z,k)=>z+this.ledger[k]-prior[k],0);
  this.day++;
  const factor=Math.pow(1+this.profile.discountRate,d/365),dailyNpv=(econ(this.ledger)-econ(prior))/factor;this.yearNpv+=dailyNpv;this.discounted+=dailyNpv;const cf=(this.cash-priorCash)/factor;this.cashFlowNpv+=cf;this.yearCashNpv+=cf;
  if(this.day%365===0||this.day===this.days){
   const ledger=Object.fromEntries(Object.keys(this.ledger).map(k=>[k,this.ledger[k]-this.lastYearLedger[k]]));
   const metrics=Object.fromEntries(Object.keys(this.metrics).map(k=>[k,this.metrics[k]-(this.lastYearMetrics[k]||0)]));
   const from=this.annual.length*365,actions=this.actions.filter(a=>a.day>=from&&a.day<this.day&&(a.action!=='keep'||a.decision));
   this.annual.push({year:this.annual.length+1,fromDay:from,toDay:this.day,profit:econ(ledger),npv:this.yearNpv,cashFlowNpv:this.yearCashNpv,cash:this.cash,budget:this.investmentBudget,ledger,metrics,iri:metrics.iri/Math.max(1,metrics.skuDays),service:metrics.sold/Math.max(1,metrics.demand),actions,warehouses:this.w.map(w=>({id:w.id,sku:w.products.length,staff:w.staff,trainingLevel:w.trainingLevel,overtime:w.overtime,external:w.external,devices:w.devices.map(devicePublic),stock:sum(w.products.map(p=>p.stock)),record:sum(w.products.map(p=>p.record))}))});
   this.lastYearLedger={...this.ledger};this.lastYearMetrics={...this.metrics};this.yearNpv=0;this.yearCashNpv=0;
   if(this.day<this.days&&this.profile.renewableBudget){const add=Math.max(0,Math.min(econ(ledger)*.1,this.cash-this.investmentBudget));this.investmentBudget+=add;this.annual.at(-1).budgetRenewal=add;}
  }
 }
 advance(until=this.days){
  if(!Number.isInteger(until)||until<=this.day||until>this.days)throw Error('Invalid advance boundary');
  const start=this.day;
  for(const w of this.w)adjustStaff(this,w);
  while(this.day<Math.min(until,this.days,start+this.decisionDays))this.step();
  // Cash includes collections and actual purchase disbursements; hidden losses are not double charged.
  // Cash is settled daily; technology capital is deducted when the action is executed.
  const gains=this.periodBy.map(observedEcon);
  for(const w of this.w){
   const l=this.periodBy[w.id],ops=this.periodOps[w.id];w.last={labor:l.payroll+l.overtimeCost+l.externalCost+l.hrCost+l.trainingCost,monitoring:l.monitoring+l.correction,auditMinutes:ops.auditMinutes||0,pickMinutes:ops.pickMinutes||0,exceptionMinutes:ops.exceptionMinutes||0,trainingMinutes:ops.trainingMinutes||0,laborUnserved:ops.laborUnserved||0,demand:ops.demand,sales:l.revenue,service:this.periodOps[w.id].demand?this.periodOps[w.id].sold/this.periodOps[w.id].demand:1,profit:gains[w.id],audits:this.periodOps[w.id].audits,discrepancy:w.knownSamples?w.knownError/w.knownSamples:0,periodDays:this.day-start};
  }
  const score=econ(this.period);// Discounted score accumulated daily.
  this.history.push({day:this.day,profit:score,cumulative:econ(this.ledger),cash:this.cash,budget:this.investmentBudget,iri:this.metrics.iri/Math.max(1,this.metrics.skuDays),technologies:this.w.map(w=>w.devices.map(d=>d.id)),observations:this.w.map(w=>({...w.last}))});
  this.period=zeroLedger();this.periodBy=this.w.map(zeroLedger);this.periodOps=this.w.map(()=>({demand:0,sold:0,audits:0}));return gains;
 }
 result(){
  const physical=sum(this.w.flatMap(w=>w.products.map(p=>p.stock))),inTransit=sum(this.transit.filter(e=>e.from>=0).map(e=>e.q));
  const conservation=this.units.initial+this.units.inbound+this.units.returned-this.units.sold-this.units.loss-physical-inTransit;
  const expectedCash=this.initialCash+this.ledger.revenue+this.ledger.salvage-['procurement','monitoring','correction','transfer','holding','shortage','exceptionCost','transition','payroll','overtimeCost','externalCost','hrCost','trainingCost'].reduce((z,k)=>z+this.ledger[k],0);
  const terminal=terminalValue(this);return {profit:econ(this.ledger),npv:this.discounted,cashFlowNpv:this.cashFlowNpv,terminal,decisionNpv:this.cashFlowNpv+terminal.total/Math.pow(1+this.profile.discountRate,this.days/365),cashResidual:this.cash-expectedCash,potentialRevenue:this.ledger.potentialRevenue,iri:this.metrics.iri/Math.max(1,this.metrics.skuDays),service:this.metrics.demand?this.metrics.sold/this.metrics.demand:1,
   cash:this.cash,budget:this.investmentBudget,ledger:this.ledger,metrics:this.metrics,conservation,actions:this.actions,history:this.history,
   warehouseSummary:this.w.map(w=>({id:w.id,profit:econ(this.byWarehouse[w.id]),devices:w.devices.map(devicePublic),recorded:sum(w.products.map(p=>p.record)),physical:sum(w.products.map(p=>p.stock)),capacity:w.capacity,occupied:this.used(w)})),
   annual:this.annual,provenance:this.profile.calibrationSource,skuPerWarehouse:this.profile.skuPerWarehouse,skuDistinct:this.profile.skuDistinct};
 }
}
export function runEpisode(profile,plan,options={}){
 const env=new Enterprise(profile,{...options,plan});
 while(env.day<env.days)env.advance();
 const result=env.result();
 const near=(a,b)=>Math.abs(a-b)<=Math.max(.001,Math.abs(b)*1e-9);
 if(result.conservation!==0||Math.abs(result.cashResidual)>Math.max(.001,Math.abs(result.cash)*1e-9)||!near(result.annual.reduce((s,y)=>s+y.npv,0),result.npv)||!near(result.annual.reduce((s,y)=>s+y.cashFlowNpv,0),result.cashFlowNpv)||!near(result.annual.reduce((s,y)=>s+y.profit,0),result.profit)||!Number.isFinite(result.decisionNpv))throw Error('V4.0.2 reconciliation failed: '+JSON.stringify({company:profile.id,conservation:result.conservation,cashResidual:result.cashResidual,npv:result.npv}));
 return result;
}

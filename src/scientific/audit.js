// Independent analytical/accounting checks of the frozen V4.0.2 simulator.
import {runEpisode} from '../v402/enterprise.js';
import {makeCase} from '../v43/design.js';
import {keepPlan} from '../v33/experiment.js';
import {referenceEquipment,strategy} from '../v33/catalogue.js';
const sum=xs=>xs.reduce((a,b)=>a+b,0);
export function near(a,b,label,tol=1e-7){
 if(!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a-b)>Math.max(tol,Math.abs(b)*1e-9))throw Error(label+': '+a+' != '+b);
}
export function cashRoundoffTolerance(r,profile,days){
 // Bound floating-point accumulation relative to gross monetary flows and operation count.
 // Retain the old absolute floor; never waive stock conservation or independent cash identity.
 const gross=Math.abs(profile.budget)+Math.abs(profile.workingCapital)+sum(Object.values(r.ledger).map(Math.abs));
 const n=Math.max(1,days*profile.warehouses.reduce((s,w)=>s+w.products.length,0));
 return Math.max(.001,8*Number.EPSILON*Math.max(1,gross)*Math.sqrt(n),Math.abs(r.cash)*1e-9);
}
export function auditEpisode(r,profile,days){
 const l=r.ledger,m=r.metrics;
 const expenses=['cogs','holding','shortage','monitoring','correction','transition','loss','transfer','exceptionCost','payroll','overtimeCost','externalCost','hrCost','trainingCost'];
 const profit=l.revenue+l.salvage-sum(expenses.map(k=>l[k]));
 const cashExpense=['procurement','monitoring','correction','transfer','holding','shortage','exceptionCost','transition','payroll','overtimeCost','externalCost','hrCost','trainingCost'];
 near(r.profit,profit,'profit identity',.001);
 near(r.cash,profile.budget+profile.workingCapital+l.revenue+l.salvage-sum(cashExpense.map(k=>l[k])),'cash identity',.001);
 near(r.terminal.total,r.terminal.inventory+r.terminal.transit+r.terminal.assets,'terminal sum',.001);
 near(r.decisionNpv,r.cashFlowNpv+r.terminal.total/(1+profile.discountRate)**(days/365),'decision objective',.001);
 near(r.conservation,0,'conservation');near(r.cashResidual,0,'cash residual',cashRoundoffTolerance(r,profile,days));
 near(r.iri,m.iri/Math.max(1,m.skuDays),'IRI');near(r.service,m.demand?m.sold/m.demand:1,'service');
 if(m.sold>m.demand||r.service<0||r.service>1)throw Error('Invalid service');
 let prior=0;for(const y of r.annual){near(y.fromDay,prior,'annual continuity');if(y.toDay<=prior)throw Error('Nonpositive period');prior=y.toDay;}
 near(prior,days,'annual horizon');
 for(const k of Object.keys(l))near(sum(r.annual.map(y=>y.ledger[k])),l[k],'annual ledger '+k,.001);
 for(const w of r.warehouseSummary)if(w.occupied<-.001||w.occupied>w.capacity+.001||w.physical<0||w.recorded<0)throw Error('Warehouse physical constraint');
 return {passed:true,profit,cash:r.cash,decisionNpv:r.decisionNpv,service:r.service,iri:r.iri};
}
export function deterministicCase({stock=10}={}){
 const c=makeCase({seed:55026,split:'train',index:0,mode:'fixed'}),p=c.profile;
 p.budget=100000;p.workingCapital=50000;p.laborCost=4;p.discountRate=.10;p.holdingRateDaily=.001;p.renewableBudget=false;
 // Freeze all exogenous inventory changes. One nonzero SKU per warehouse, no orders or audits.
 for(const w of p.warehouses){
   w.staff=2;w.shrinkRate=0;w.errorRate=0;w.installed=[];w.devices=[];w.trainingLevel=0;
   for(const [i,s] of w.products.entries()){
     s.stock=i===0?stock:0;s.record=s.stock;s.cost=3;s.demand=0;s.target=0;s.reorder=0;s.ordered=0;s.tags={};s.supplierTags={};
   }
   w.usedVolume=sum(w.products.map(s=>s.stock*s.volume));w.capacity=Math.max(w.capacity,w.usedVolume+1);
 }
 return c;
}
export function analyticalOracle({days=3,install=false,stock=10}={}){
 const c=deterministicCase({stock}),p=c.profile,plan=keepPlan(p);
 let capital=0,asset=0;
 if(install){
   const equipment={...referenceEquipment().find(e=>e.id==='manual'),id:'scientific-manual',price:100,integration:20,trainingFee:10,trainingHoursPerWorker:0,annualMaintenance:0,annualLicense:0,scanPrice:0,tagPrice:0,installDays:0,removalCost:0,salvageFraction:.2,lifeYears:30};
   c.catalogue.push(equipment);plan[0]=[{equipmentId:equipment.id,strategy:strategy('none')}];
   capital=130;asset=20*(1-days/(30*365));
 }
 const dailyPayroll=sum(p.warehouses.map(w=>w.staff))*p.laborPolicy.shiftMinutes/60*p.laborCost;
 const inventory=stock*3*p.warehouses.length,dailyHolding=inventory*p.holdingRateDaily;
 const pv=-capital-sum(Array.from({length:days},(_,d)=>(dailyPayroll+dailyHolding)/(1+p.discountRate)**(d/365)));
 const r=runEpisode(p,plan,{days,seed:55026,catalogue:c.catalogue,workforce:'fixed',scenario:{...c.correction.flags}});
 auditEpisode(r,p,days);
 near(r.ledger.payroll,dailyPayroll*days,'analytical payroll');
 near(r.ledger.holding,dailyHolding*days,'analytical holding');
 near(r.ledger.transition,install?120:0,'analytical acquisition');
 near(r.ledger.trainingCost,install?10:0,'analytical tuition');
 near(r.ledger.procurement,0,'zero procurement');near(r.ledger.revenue,0,'zero revenue');
 near(r.cashFlowNpv,pv,'analytical cash-flow NPV');
 near(r.terminal.inventory,inventory,'analytical inventory');
 near(r.terminal.assets,asset,'analytical residual asset');
 near(r.decisionNpv,pv+(inventory+asset)/(1+p.discountRate)**(days/365),'analytical decision NPV');
 return {days,install,stock,expected:{dailyPayroll,dailyHolding,capital,inventory,asset,cashFlowNpv:pv},observed:{cashFlowNpv:r.cashFlowNpv,terminal:r.terminal,decisionNpv:r.decisionNpv},passed:true};
}

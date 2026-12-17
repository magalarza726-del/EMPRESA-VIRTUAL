// V5.15: experimental full-reference portfolio and controlled network topology.
import {makeCase,derive} from '../v43/design.js';
import {candidatePlans,planFeatures} from '../v403/plans.js';
import {publicCase} from '../v403/design.js';
import {referenceEquipment,availableEquipment} from '../v33/catalogue.js';
import {compatible} from '../v33/physics.js';
import {evaluate,ARMS,SCENARIOS} from './robust.js';
import {near} from './audit.js';
export const DEV_SEED=515026,FINAL_SEED=54026;
export const SHOCKS=SCENARIOS.filter(s=>['reference','demand_up','demand_down','joint'].includes(s.name));
export const REFS=referenceEquipment().map(e=>e.id);
const sum=a=>a.reduce((s,x)=>s+x,0);
export function portfolio(c,workforce){
 const all=candidatePlans(c,{profile:'compact',pairMode:'selected',maxPairs:8,strategyMode:'audit'});
 const chosen=new Map(),add=p=>{if(p)chosen.set(p.id,p);};
 add(all.find(p=>p.kind==='keep'));
 for(const ref of REFS){
  add(all.find(p=>p.kind==='single'&&p.readPolicy==='R2'&&p.scope==='single'&&p.references.includes(ref)));
 }
 add(all.find(p=>p.kind==='single'&&p.readPolicy==='R4'&&p.references.includes('rfid_hand')));
 add(all.find(p=>p.kind==='pair'&&p.readPolicy==='R2'&&p.references.includes('rfid_hand')&&p.references.includes('drone_rfid')));
 const plans=[...chosen.values()];
 const market=availableEquipment(c.catalogue,c.profile.region);
 const audit=REFS.map(ref=>{
  const offers=market.filter(e=>e.referenceId===ref&&!e.id.endsWith('-fleet2'));
  const physical=offers.some(e=>c.profile.warehouses.some(w=>w.products.some(p=>compatible(e,p,w))));
  const candidates=plans.filter(p=>p.kind!=='keep'&&p.references?.includes(ref)).map(p=>p.id);
  return {ref,available:offers.length>0,compatible:physical,candidates};
 });
 const request=days=>({version:'4.0.3',features:{...publicCase(c),decisionContext:{days,workforce}},candidates:plans.map(p=>({candidate:p.id,kind:p.kind,labels:p.labels,references:p.references??[],readPolicy:p.readPolicy,plan:p.plan,features:planFeatures(p,c.catalogue)})),excluded:[]});
 return {c,plans,workforce,request,audit};
}
export function caseDesign(split,index,seed=DEV_SEED){
 if(!['train','validation','test'].includes(split)||!Number.isInteger(index)||index<0||![DEV_SEED,FINAL_SEED].includes(seed)||seed===FINAL_SEED&&split!=='test')throw Error('Invalid cohort');
 const c=makeCase({seed,split,index,mode:['fixed','random','evidence-informed'][Math.floor(index/3)%3]});
 return portfolio(c,ARMS[index%3]);
}
export function caseReport(d,{days=3650,repeats=4,scenarios=SHOCKS,mode='dataset'}={}){
 const c=d.c;
 return {version:'5.15',mode,seed:c.seed,split:c.split,index:c.index,company:c.companyId,market:c.mode,region:c.profile.region,sku:c.profile.skuDistinct,band:c.band,state:c.state,stratum:c.stratum,workforce:d.workforce,days,repeats,industrialCalibration:false,commit:process.env.GITHUB_SHA??null,request:d.request(days),technologyAudit:d.audit,scenarios:scenarios.map(s=>evaluate(d,s,{days,repeats,seedRoot:c.seed}))};
}
const totals=p=>({units:sum(p.warehouses.flatMap(w=>w.products.map(x=>x.stock))),record:sum(p.warehouses.flatMap(w=>w.products.map(x=>x.record))),stockValue:sum(p.warehouses.flatMap(w=>w.products.map(x=>x.stock*x.cost))),demand:sum(p.warehouses.flatMap(w=>w.products.map(x=>x.demand))),sales:sum(p.warehouses.flatMap(w=>w.products.map(x=>x.demand*x.price))),volume:sum(p.warehouses.flatMap(w=>w.products.map(x=>x.stock*x.volume)))});
// Topology experiment: pool original SKU entries, assign whole SKU to a site.
// No stock, recorded units, demand, value or volume added by increasing site count.
// Cost/price for a SKU must agree; geometry and lead time use a common template.
// Greenfield only. Staff floor of 1/site may increase payroll, explicitly reported.
export function repartition(original,n,{extended=false}={}){
 if(!(extended?Number.isInteger(n)&&n>=1&&n<=20:[1,2,3,5,10].includes(n)))throw Error('Unsupported topology');
 const c=structuredClone(original),p=c.profile,base=structuredClone(p.warehouses[0]),group=new Map();
 const originalTotals=totals(p),staff=sum(p.warehouses.map(w=>w.staff)),capacity=sum(p.warehouses.map(w=>w.capacity));
 const workforce=Math.max(staff,n);
 for(const w of p.warehouses)for(const x of w.products){
  const a=group.get(x.skuIndex)??[];a.push(x);group.set(x.skuIndex,a);
 }
 const pooled=[...group.entries()].sort((a,b)=>a[0]-b[0]).map(([id,xs])=>{
  const a=structuredClone(xs[0]),stock=sum(xs.map(x=>x.stock)),demand=sum(xs.map(x=>x.demand));
  for(const x of xs){near(x.cost,a.cost,'same SKU cost');near(x.price,a.price,'same SKU price');}
  a.stock=stock;a.record=sum(xs.map(x=>x.record));a.demand=demand;a.volume=stock?sum(xs.map(x=>x.stock*x.volume))/stock:a.volume;
  a.target=sum(xs.map(x=>x.target));a.reorder=sum(xs.map(x=>x.reorder));a.ordered=0;
  for(const key of ['tags','supplierTags']){
   const ks=new Set(xs.flatMap(x=>Object.keys(x[key]??{})));
   a[key]=Object.fromEntries([...ks].map(k=>[k,stock?sum(xs.map(x=>x.stock*(x[key]?.[k]??0)))/stock:0]));
  }
  a.heightM=Math.min(a.heightM,base.rackHeightM);a.zone=id%6;return a;
 });
 if(pooled.length<n)throw Error('Not enough distinct SKU');
 const bins=Array.from({length:n},()=>[]);
 // Greedy balance by demand workload, deterministic tie breaker.
 for(const x of pooled.sort((a,b)=>b.demand-a.demand||a.skuIndex-b.skuIndex)){
  const i=bins.map((b,i)=>({i,load:sum(b.map(x=>x.demand))})).sort((a,b)=>a.load-b.load||a.i-b.i)[0].i;
  bins[i].push(x);
 }
 if(bins.some(b=>!b.length))throw Error('Empty site');
 const spare=Math.max(0,capacity-originalTotals.volume);
 p.warehouses=bins.map((products,i)=>{
  const w=structuredClone(base);w.id=i;w.products=products;w.skuLookup=Object.fromEntries(products.map((x,j)=>[x.skuIndex,j]));w.usedVolume=sum(products.map(x=>x.stock*x.volume));
  w.capacity=w.usedVolume+spare/n;w.staff=Math.floor(workforce/n)+(i<workforce%n?1:0);w.installed=[];w.devices=[];w.counts=[];w.trainingRemaining=0;return w;
 });
 p.skuDistinct=pooled.length;p.skuPerWarehouse=Math.max(...bins.map(b=>b.length));c.state='greenfield';
 c.catalogue=c.catalogue.filter(e=>!e.id.startsWith('installed-'));
 const after=totals(p);for(const k of Object.keys(originalTotals))near(after[k],originalTotals[k],'topology '+k,.001);
 return {c,controls:{originalTotals,after,staffBefore:staff,staffAfter:workforce,capacityBefore:capacity,capacityAfter:sum(p.warehouses.map(w=>w.capacity)),scope:'greenfield pooled-SKU repartition; common site geometry; no repeated SKU between sites, site floor may increase staffing'}};
}
export function domain(index,{pilot=false}={}){
 const source=makeCase({seed:DEV_SEED,split:'validation',index,mode:'fixed'}),cells=[];
 for(const n of pilot?[1,3]:[1,2,3,5,10]){
  const {c,controls}=repartition(source,n),d=portfolio(c,'fixed');
  // Fixed reference arm: retain a common, explicit three-technology subset for CPU bounds.
  const selected=d.plans.filter(p=>p.kind==='keep'||p.readPolicy==='R2'&&p.references?.length===1&&['manual','barcode','rfid_hand','drone_rfid'].includes(p.references[0]));
  d.plans=selected;
  for(const years of pilot?[1]:[1,3,5,10]){
   const days=pilot?7:365*years,r=evaluate(d,SCENARIOS[0],{days,repeats:pilot?1:4,seedRoot:DEV_SEED});
   const ranking=selected.map(p=>{
    const rows=r.rows.filter(x=>x.candidate===p.id),ok=rows.every(x=>x.feasible);
    return {candidate:p.id,labels:p.labels,refs:p.references??[],feasible:ok,delta:ok?sum(rows.map(x=>x.delta))/rows.length:0,serviceDelta:ok?sum(rows.map(x=>x.serviceDelta))/rows.length:0};
   });
   cells.push({warehouses:n,years,days,controls,ranking,best:ranking.filter(x=>x.feasible).sort((a,b)=>b.delta-a.delta||a.candidate.localeCompare(b.candidate))[0],rows:r.rows});
  }
 }
 return {version:'5.15',mode:'domain',seed:DEV_SEED,index,company:source.companyId,pilot,cells,industrialCalibration:false,commit:process.env.GITHUB_SHA??null};
}

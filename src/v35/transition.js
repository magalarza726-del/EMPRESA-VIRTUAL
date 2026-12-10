import {tagKind,availableEquipment} from '../v33/catalogue.js';
import {compatible,unitsPerRead} from '../v33/physics.js';
const sum=a=>a.reduce((x,y)=>x+y,0);
export function deviceState(e,s,age=0,activeFrom=0){return {id:e.id,kind:'install',strategy:{...s},interval:s.interval,age,activeFrom,expires:Infinity,paid:e.price,failures:0};}
export function tagRequirements(w,deployments,catalogue){
 const requirements=new Map();
 for(const d of deployments){const e=catalogue.get(d.equipmentId??d.id),k=tagKind(e);if(!k)continue;
  // Share labels only if technology and tagging granularity match.
  if(!requirements.has(k)||e.tagPrice<requirements.get(k).tagPrice)requirements.set(k,e);
 }
 return requirements;
}
export function quoteTransition(w,desired,catalogue,{day=0,forceRenew=[]}={}){
 const wanted=new Map(desired.map(d=>[d.equipmentId,d]));
 const existing=new Map(w.devices.map(d=>[d.id,d])),remove=w.devices.filter(d=>!wanted.has(d.id)||forceRenew.includes(d.id));
 const install=desired.filter(d=>!existing.has(d.equipmentId)||forceRenew.includes(d.equipmentId));
 const tags=tagRequirements(w,desired,catalogue),tagLines=[];
 for(const [kind,e] of tags)for(const [i,p] of w.products.entries()){
  if(!compatible(e,p,w))continue;
  const count=Math.ceil(p.stock/unitsPerRead(e,p)*(1-(p.tags[kind]??0)));
  if(count>0)tagLines.push({kind,index:i,count,cost:count*e.tagPrice,minutes:count*e.tagSeconds/60});
 }
 const hardware=sum(install.map(d=>{const e=catalogue.get(d.equipmentId);return e.price+e.integration;}));
 const tuition=sum(install.map(d=>catalogue.get(d.equipmentId).trainingFee));
 const hours=sum(install.map(d=>catalogue.get(d.equipmentId).trainingHoursPerWorker*w.staff));
 const removal=sum(remove.map(d=>catalogue.get(d.id).removalCost));
 const salvage=sum(remove.map(d=>{const e=catalogue.get(d.id);return e.price*e.salvageFraction*Math.max(0,1-d.age/(e.lifeYears*365));}));
 const tagCost=sum(tagLines.map(x=>x.cost)),tagMinutes=sum(tagLines.map(x=>x.minutes));
 const downtime=install.length?Math.ceil(Math.max(...install.map(d=>catalogue.get(d.equipmentId).installDays),(hours*60+tagMinutes)/((w.shiftMinutes??480)*w.staff))):0;
 return {day,install,remove,hardware,tuition,hours,removal,salvage,tagCost,tagMinutes,tagLines,downtime,net:hardware+tuition+removal+tagCost-salvage};
}
export function initializeAssets(env){
 for(const w of env.w)for(const a of w.installed){
  const e=env.equipment.get(a.equipmentId);if(!e)throw Error('Installed equipment not in catalogue '+a.equipmentId);
  if(a.ageDays>=e.lifeYears*365)throw Error('Installed equipment at end of life: '+e.id);
  w.devices.push(deviceState(e,a.strategy,a.ageDays,0));
 }
}
export function applyPlan(env,wi,desired,{forceRenew=[],strict=true}={}){
 const w=env.w[wi],q=quoteTransition(w,desired,env.equipment,{day:env.day,forceRenew});
 if(q.net>env.cash+1e-8||q.net>env.investmentBudget+1e-8){
  if(strict)throw Error('Infeasible transition warehouse '+wi+': '+q.net);
  env.actions.push({day:env.day,warehouse:wi,action:'renewal_rejected',reason:'cash_or_budget',investment:0,devices:w.devices.map(d=>d.id)});return false;
 }
 const newIds=new Set(q.install.map(x=>x.equipmentId)),removeIds=new Set(q.remove.map(x=>x.id));
 const gross=q.hardware+q.removal+q.tagCost;
 env.logCost(wi,'transition',gross);env.logCost(wi,'trainingCost',q.tuition);env.logCost(wi,'salvage',q.salvage);
 env.cash-=q.net;env.investmentBudget=Math.max(0,env.investmentBudget-q.net);
 const pv=-q.net/Math.pow(1+env.profile.discountRate,env.day/365);
 env.discounted+=pv;env.yearNpv+=pv;env.cashFlowNpv+=pv;env.yearCashNpv+=pv;
 w.trainingRemaining+=q.hours*60+q.tagMinutes;
 for(const t of q.tagLines){w.products[t.index].tags[t.kind]=1;env.metrics.tagUnits+=t.count;env.metrics.tagCost+=t.cost;}
 w.devices=w.devices.filter(d=>!removeIds.has(d.id));
 for(const d of desired){const old=w.devices.find(a=>a.id===d.equipmentId);
  if(old){if(old.strategy.id!==d.strategy.id||old.strategy.interval!==d.strategy.interval||old.strategy.fraction!==d.strategy.fraction){old.strategy={...d.strategy};old.interval=d.strategy.interval;}}
  else if(newIds.has(d.equipmentId))w.devices.push(deviceState(env.equipment.get(d.equipmentId),d.strategy,0,env.day+q.downtime));
 }
 if(q.install.length||q.remove.length||q.tagLines.length)env.actions.push({day:env.day,warehouse:wi,action:'transition',investment:gross,hrCost:q.tuition,quote:{...q,tagLines:undefined},devices:w.devices.map(d=>d.id)});
 return true;
}
export function renew(env,w){
 const expired=w.devices.filter(d=>d.age>=env.equipment.get(d.id).lifeYears*365);
 if(!expired.length)return;
 const available=availableEquipment([...env.equipment.values()],env.profile.region),used=new Set(w.devices.filter(d=>!expired.includes(d)).map(d=>d.id)),desired=w.devices.filter(d=>!expired.includes(d)).map(d=>({equipmentId:d.id,strategy:d.strategy}));
 for(const d of expired){
  const old=env.equipment.get(d.id);
  // Retain the incumbent's physical family/platform/grain; use the cheapest actually available compatible offer.
  const options=available.filter(e=>!used.has(e.id)&&e.family===old.family&&e.platform===old.platform&&e.granularity===old.granularity&&w.products.some(p=>compatible(e,p,w))).sort((a,b)=>(a.price+a.integration)-(b.price+b.integration)||a.id.localeCompare(b.id));
  const next=options.find(e=>e.id===d.id)??options[0];
  if(next){used.add(next.id);desired.push({equipmentId:next.id,strategy:d.strategy});}
 }
 const ok=applyPlan(env,w.id,desired,{forceRenew:expired.map(d=>d.id),strict:false});
 if(!ok)w.devices=w.devices.filter(d=>!expired.includes(d));
}
export function terminalValue(env){
 // Value recoverable at the horizon, not the original sunk purchase price.
 const inventory=sum(env.w.flatMap(w=>w.products.map(p=>p.stock*p.cost)));
 const transit=sum(env.transit.map(e=>e.q*env.w[e.to].products[e.i].cost));
 const assets=sum(env.w.flatMap(w=>w.devices.map(d=>{const e=env.equipment.get(d.id);return Math.max(0,e.price*e.salvageFraction*(1-d.age/(e.lifeYears*365))-e.removalCost);})));
 return {inventory,transit,assets,total:inventory+transit+assets};
}

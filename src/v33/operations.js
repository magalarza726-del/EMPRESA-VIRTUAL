import {clamp,tagKind,isFixed,physicsKey} from './catalogue.js';
import {compatible,task,measurement,correctionEffort,selectedProducts,eventEffect,locationEffect,passage,unitsPerRead} from './physics.js';
import {tagRequirements,renew} from './transition.js';
export function active(env,w){return w.devices.filter(d=>d.activeFrom<=env.day&&d.workingToday!==false);}
export function covered(env,w,t,p){
 if(!isFixed(t))return env.shock(w.id,p.skuIndex,'mobileCoverage:'+t.family+'|'+t.platform)<clamp(t.coverage*(env.scenario.coverageMultiplier??1),0,1);
 const key=w.id+'|'+env.physicalKeys.get(t.id);
 if(!env.coverageCache.has(key)){const zones=[...new Set(w.products.map(p=>p.zone))].sort((a,b)=>env.shock(w.id,a,'zone:'+t.family+'|'+t.platform)-env.shock(w.id,b,'zone:'+t.family+'|'+t.platform));env.coverageCache.set(key,new Set(zones.slice(0,Math.round(zones.length*clamp(t.coverage*(env.scenario.coverageMultiplier??1),0,1)))));}
 return env.coverageCache.get(key).has(p.zone);
}
export function tagReceipt(env,w,p,q,oldStock,incoming){
 const required=tagRequirements(w,w.devices,env.equipment);
 for(const k of new Set([...Object.keys(p.tags),...Object.keys(incoming),...required.keys()])){
  const e=required.get(k),incomingFraction=clamp(incoming[k]??0,0,1),priorFraction=p.tags[k]??0;
  if(e&&compatible(e,p,w)){const n=Math.ceil(q/unitsPerRead(e,{...p,stock:q})*(1-incomingFraction));
   env.logCost(w.id,'monitoring',n*e.tagPrice);env.metrics.tagUnits+=n;env.metrics.tagCost+=n*e.tagPrice;w.trainingRemaining+=n*e.tagSeconds/60;
   p.tags[k]=(oldStock*priorFraction+q)/Math.max(1,oldStock+q);
  }else p.tags[k]=(oldStock*priorFraction+q*incomingFraction)/Math.max(1,oldStock+q);
 }
}
export function passageEffect(env,w,p,units){
 if(!units)return 0;let remaining=1;
 for(const d of active(env,w)){const t=env.getTech(d.id);if(!passage(t)||!covered(env,w,t,p)||!compatible(t,p,w))continue;
  const n=Math.ceil(units/unitsPerRead(t,p));env.metrics.passageReads+=n;env.logCost(w.id,'monitoring',n*t.scanPrice*(env.scenario.monitoringCostMultiplier??1));
  remaining*=1-eventEffect(t,p,w)*(tagKind(t)?p.tags[tagKind(t)]??0:1);
 }return 1-remaining;
}
export function misplacementMultiplier(env,w,p){return active(env,w).reduce((v,a)=>v*(1-(covered(env,w,env.getTech(a.id),p)?locationEffect(env.getTech(a.id),p,w)*(p.tags[tagKind(env.getTech(a.id))]??0):0)),1);}
export function prepareDay(env,w){
 const d=env.day,s=env.scenario;
 if(env.workforce==='flexible'){w.overtime=(w.last.laborUnserved||0)>0?120:0;w.external=0;}
 w.regular=w.staff*480;w.ot=w.overtime*w.staff;w.ext=w.external;w.minutes=w.regular+w.ot+w.ext;
 env.logCost(w.id,'payroll',w.staff*8*env.profile.laborCost*(s.laborMultiplier??1));w.today={demand:0,sold:0,audits:0};
 const train=Math.min(w.trainingRemaining,w.regular);if(train){env.consume(w,train,'training');w.trainingRemaining-=train;}
 for(const a of w.devices){const t=env.getTech(a.id);if(a.activeFrom>d){a.workingToday=false;continue;}a.age++;
  a.workingToday=env.shock(w.id,0,'availability:'+t.family+'|'+t.platform)<t.availability;
  if(!a.workingToday)a.failures++;env.logCost(w.id,'monitoring',(t.annualMaintenance+t.annualLicense)/365*(s.monitoringCostMultiplier??1));
 }
}
export function count(env,w,a){
 const t=env.getTech(a.id),d=env.day,s=env.scenario,m=env.metrics;if(passage(t)||['ble','uwb'].includes(t.family)||a.activeFrom>d||a.workingToday===false)return;
 let first=true,elapsed=0;
 for(const {p,i} of selectedProducts(w,a.strategy,d,a)){
  if(!compatible(t,p,w)||!covered(env,w,t,p)){m.skippedAudits++;continue;}
  const time=task(t,p,w,{training:w.trainingLevel,first}),limit=isFixed(t)?1440:Math.max(0,480+w.overtime);
  if(time.operatorMinutes>w.minutes+1e-8||elapsed+time.elapsedMinutes>limit){m.skippedAudits++;continue;}
  if(!env.consume(w,time.operatorMinutes,'audit'))continue;
  elapsed+=time.elapsedMinutes;first=false;m.readMinutes+=time.operatorMinutes;m.deviceElapsedMinutes+=time.elapsedMinutes;
  env.logCost(w.id,'monitoring',t.scanPrice*time.reads*(s.monitoringCostMultiplier??1));
  const r=k=>env.shock(w.id,i,'measure:'+t.family+'|'+t.platform+'|'+k),observed=measurement(t,p,w,r,s.accuracyMultiplier??1);
  if(observed.measured===null){m.skippedAudits++;continue;}
  const effort=correctionEffort(t,p,observed);m.audits++;w.today.audits++;env.periodOps[w.id].audits++;
  w.knownError+=Math.abs(observed.measured-p.record);w.knownSamples++;p.lastAudit=d;
  if(observed.measured===p.record)continue;
  let measured=observed.measured;
  if(effort.verification>0){
   if(!env.consume(w,effort.verification,'audit')){m.skippedAudits++;continue;}
   m.verificationMinutes+=effort.verification;measured=r('verify')<.995?p.stock:Math.max(0,p.stock+1);
  }
  if(measured===p.record)continue;
  if(!env.consume(w,effort.correction,'audit')){m.skippedAudits++;continue;}
  m.correctionMinutes+=effort.correction;const delta=measured-p.record,lag=Math.max(0,Math.ceil(t.latencyDays+(s.latencyExtraDays??0)));
  if(lag===0)env.correct(p,delta,d);else env.pending.push({w:w.id,i,delta,observed:d,due:d+lag,cost:0,correctionAtObservation:p.correctionTotal});
 }
}

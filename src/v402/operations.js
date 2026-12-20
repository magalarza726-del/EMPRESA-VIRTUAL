import {staffingYear,canRecruit,recordStaffChange} from './staffing.js';
import {clamp,tagKind,isTag,isFixed,physicsKey} from '../v33/catalogue.js';
import {compatible,selectedProducts,eventEffect,locationEffect,passage,unitsPerRead} from '../v33/physics.js';
import {tagRequirements,renew} from '../v35/transition.js';
import {task,extraTask,beginScan,nextScan,observation,shouldRepeat,initialObservation,verification,observableRead,reconciliationDecision,physicalVerificationMinutes} from './read-model.js';
import {decideVerification,visibleQuality} from './verification529.js';
import {reconcile530} from './verification530.js';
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
  if(e&&compatible(e,p,w)){const packages=env.scenario.lifecycle?Math.ceil(q/unitsPerRead(e,{...p,stock:q})):q/unitsPerRead(e,{...p,stock:q});
   const expected=packages*(1-incomingFraction);
   let n=Math.ceil(expected),complete=1;
   if(env.scenario.lifecycle){
    // Stochastic rounding preserves expected missing labels instead of always rounding up.
    const missing=Math.floor(expected)+(env.shock(w.id,p.skuIndex,'missing-label:'+k)<expected%1?1:0);
    const minutes=e.tagSeconds/60;
    n=Math.min(missing,minutes>0?Math.floor(w.minutes/minutes):missing);
    if(n>0&&minutes>0&&!env.consume(w,n*minutes,'training'))throw Error('Tag labor unavailable');
    env.metrics.tagMinutes+=n*minutes;
    complete=packages>0?1-(missing-n)/packages:1;
   }else w.trainingRemaining+=n*e.tagSeconds/60;
   env.logCost(w.id,'monitoring',n*e.tagPrice);env.metrics.tagUnits+=n;env.metrics.tagCost+=n*e.tagPrice;
   p.tags[k]=(oldStock*priorFraction+q*complete)/Math.max(1,oldStock+q);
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
 const lp=env.profile.laborPolicy;
 if(['flexible','adaptive-common'].includes(env.workforce)){w.overtime=(w.last.laborUnserved||0)>0?lp.overtimeMinutes:0;w.external=0;}
 if(env.workforce==='contract-flex'){w.overtime=0;w.external=lp.contractMinutes;}
 w.regular=w.staff*lp.shiftMinutes;w.ot=w.overtime*w.staff;w.ext=w.external;w.minutes=w.regular+w.ot+w.ext;
 env.logCost(w.id,'payroll',w.staff*lp.shiftMinutes/60*env.profile.laborCost*(s.laborMultiplier??1));w.today={demand:0,sold:0,audits:0};
 const train=Math.min(w.trainingRemaining,w.regular);if(train){env.consume(w,train,'training');w.trainingRemaining-=train;}
 for(const a of w.devices){const t=env.getTech(a.id);if(a.activeFrom>d){a.workingToday=false;continue;}a.age++;
  a.workingToday=env.shock(w.id,0,'availability:'+t.family+'|'+t.platform)<t.availability;
  if(!a.workingToday)a.failures++;env.logCost(w.id,'monitoring',(t.annualMaintenance+t.annualLicense)/365*(s.monitoringCostMultiplier??1));
 }
 // Allocate only estimated scheduled audit work. Use recorded inventory, not hidden true stock.
 let estimated=0;
 for(const a of active(env,w)){const t=env.getTech(a.id);if(passage(t)||['ble','uwb'].includes(t.family))continue;
  let first=true;for(const {p} of selectedProducts(w,a.strategy,d,a)){if(!compatible(t,p,w)||!covered(env,w,t,p))continue;
   const tsk=task(t,{...p,stock:p.record},w,{training:w.trainingLevel,first,policy:s.readPolicy??{}});first=false;
   const discrepancy=Math.min(.1,w.knownSamples?w.knownError/w.knownSamples/Math.max(1,p.record):.01);
   const vp=s.readPolicy?.verification529;
   estimated+=tsk.operatorMinutes+(vp==='P0'?0:vp==='P1'?discrepancy*tsk.operatorMinutes:discrepancy*p.record*t.verifySeconds/60);
  }
 }
 // New policy prioritizes scheduled random sample within the existing paid reserve.
 if(s.readPolicy?.verification530&&s.sampleAuditRate&&d%(s.sampleAuditInterval??30)===(s.sampleAuditInterval??30)-1){
  for(const [i,p] of w.products.entries())if(env.shock(w.id,i,'sample529-selection')<s.sampleAuditRate)estimated+=physicalVerificationMinutes(p.record)+2;
 }
 w.plannedAuditReserve=Math.min(w.regular,w.staff*lp.shiftMinutes*w.reserve,estimated);
}
export function count(env,w,a){
 const t=env.getTech(a.id),d=env.day,s=env.scenario,m=env.metrics;if(passage(t)||['ble','uwb'].includes(t.family)||a.activeFrom>d||a.workingToday===false)return;
 let first=true,elapsed=0;
 for(const {p,i} of selectedProducts(w,a.strategy,d,a)){
  if(!compatible(t,p,w)||!covered(env,w,t,p)){m.skippedAudits++;continue;}
  if(s.readPolicy?.verification530&&p.sampled530Day===d){m.sampleReplacedReads++;continue;}
  const time=task(t,p,w,{training:w.trainingLevel,first,policy:s.readPolicy??{}}),limit=isFixed(t)?1440:Math.max(0,env.profile.laborPolicy.shiftMinutes+w.overtime+ (env.workforce==='contract-flex'?env.profile.laborPolicy.contractMinutes:0));
  if(time.operatorMinutes>w.minutes+1e-8||elapsed+time.elapsedMinutes>limit*(t.fleetSize??1)){m.skippedAudits++;continue;}
  if(!env.consume(w,time.operatorMinutes,'audit'))continue;
  elapsed+=time.elapsedMinutes;first=false;m.readMinutes+=time.operatorMinutes;m.deviceElapsedMinutes+=time.elapsedMinutes;
  env.logCost(w.id,'monitoring',t.scanPrice*time.reads*(s.monitoringCostMultiplier??1));
  const r=k=>env.shock(w.id,i,'measure:'+t.family+'|'+t.platform+'|'+k),policy=s.readPolicy??{};
  let observed;
  if(policy.adaptive&&t.family==='rfid'){
   const scan=beginScan(t,p,w,r,s.accuracyMultiplier??1,policy);
   observed=observation(scan);m.rfidSessions++;m.rfidPasses++;
   while(shouldRepeat(policy.observableReconciliation?observableRead(observed,t,p,w,s.rfidTagEstimate??.9):observed,t,p.record,policy)){
    const extra=extraTask(t,p,w,{training:w.trainingLevel,policy});
    if(extra.operatorMinutes>w.minutes+1e-8||elapsed+extra.elapsedMinutes>limit*(t.fleetSize??1))break;
    if(!env.consume(w,extra.operatorMinutes,'audit'))break;
    elapsed+=extra.elapsedMinutes;m.readMinutes+=extra.operatorMinutes;m.deviceElapsedMinutes+=extra.elapsedMinutes;
    m.rfidExtraMinutes+=extra.operatorMinutes;m.rfidPasses++;
    env.logCost(w.id,'monitoring',t.scanPrice*extra.reads*(s.monitoringCostMultiplier??1));
    nextScan(scan,r);observed=observation(scan);
   }
  }else{
   observed=initialObservation(t,p,w,r,s.accuracyMultiplier??1,policy);
   if(t.family==='rfid'){m.rfidSessions++;m.rfidPasses+=observed.passes??1;}
  }
  if(observed.measured===null){m.skippedAudits++;continue;}
  if(policy.verification529||policy.verification530){
   const modern=policy.verification530,id=policy.verification529??'Q530',first=observed.measured,grain=t.granularity==='unit'?1:2;
   let second=null;
   if(first!==p.record&&id!=='P0'){
    // Reacquire a complete separate observation; no summing duplicate tag hits.
    // Same static occlusion, geometry and tag availability persist across sweeps.
    const repeat=task(t,p,w,{training:w.trainingLevel,first:false,policy});
    if(repeat.operatorMinutes<=w.minutes+1e-8&&elapsed+repeat.elapsedMinutes<=limit*(t.fleetSize??1)&&env.consume(w,repeat.operatorMinutes,'audit')){
     elapsed+=repeat.elapsedMinutes;m.readMinutes+=repeat.operatorMinutes;m.deviceElapsedMinutes+=repeat.elapsedMinutes;
     m.validationRepeats++;m.validationMinutes+=repeat.operatorMinutes;
     if(t.family==='rfid'){m.rfidPasses++;m.rfidExtraMinutes+=repeat.operatorMinutes;}
     env.logCost(w.id,'monitoring',t.scanPrice*repeat.reads*(s.monitoringCostMultiplier??1));
     second=initialObservation(t,p,w,k=>r('validation:'+k),s.accuracyMultiplier??1,policy).measured;
    }
   }
   const visible={record:p.record,cost:p.cost,grain,quality:visibleQuality(t,p,w),first,second,prior:p.readDeferrals??0};
   const previous=modern&&p.reconciliation530?.device===a.id?p.reconciliation530:null;
   const resolution=modern?reconcile530({...visible,kind:observed.kind,falsePositiveRate:t.falsePositiveRate,tagged:isTag(t),day:d,correctionTotal:p.correctionTotal??0,history:previous}):{decision:decideVerification({...visible,id}),target:first};
   const decision=resolution.decision;
   let measured=modern?(resolution.target??first):first;
   m.audits++;w.today.audits++;env.periodOps[w.id].audits++;
   w.knownError+=Math.abs(first-p.record);w.knownSamples++;p.lastAudit=d;
   if(decision==='defer'){
    if(modern&&resolution.evidence)p.reconciliation530={...resolution.evidence,device:a.id};
    p.readDeferrals=(p.readDeferrals??0)+1;m.deferredDiscrepancies++;continue;
   }
   if(decision==='verify'){
    const minutes=physicalVerificationMinutes(p.stock);
    if(!env.consume(w,minutes,'audit')){p.readDeferrals=(p.readDeferrals??0)+1;m.skippedAudits++;continue;}
    m.verificationMinutes+=minutes;m.fullRecounts++;
    measured=r('verify')<.995?p.stock:Math.max(0,p.stock+1);
   }
   if(measured===p.record){p.readDeferrals=0;if(modern)p.reconciliation530=null;continue;}
   if(!env.consume(w,t.correctionMinutes,'audit')){m.skippedAudits++;continue;}
   p.readDeferrals=0;if(modern)p.reconciliation530=null;m.correctionMinutes+=t.correctionMinutes;
   if(decision==='post'){
    // Hidden stock is used solely for evaluation, AFTER the observable decision.
    m.unverifiedPosts++;m.inaccuratePosts+=+(measured!==p.stock);
    m.postAbsoluteError+=Math.abs(measured-p.stock);
    m.worsenedPosts+=+(Math.abs(measured-p.stock)>Math.abs(p.record-p.stock));
   }
   const delta=measured-p.record,lag=Math.max(0,Math.ceil(t.latencyDays+(s.latencyExtraDays??0)));
   if(lag===0){env.correct(p,delta,d);m.correctedAudits++;}else env.pending.push({w:w.id,i,delta,observed:d,due:d+lag,cost:0,correctionAtObservation:p.correctionTotal});
   continue;
  }
  if(policy.observableReconciliation&&t.family==='rfid'){
   const visible=observableRead(observed,t,p,w,s.rfidTagEstimate??.9),decision=reconciliationDecision(visible,t,p.record,p.readDeferrals??0);
   if(decision==='defer'){p.readDeferrals=(p.readDeferrals??0)+1;m.deferredDiscrepancies++;continue;}
   if(decision==='unavailable'){m.skippedAudits++;continue;}
   let measured=visible.measured;
   if(decision==='verify'){
    const minutes=physicalVerificationMinutes(p.stock);
    if(!env.consume(w,minutes,'audit')){m.skippedAudits++;continue;}
    m.verificationMinutes+=minutes;m.fullRecounts++;
    // Only a paid physical recount can authorize a nonzero correction.
    measured=r('verify')<.995?p.stock:Math.max(0,p.stock+1);
   }
   p.readDeferrals=0;m.audits++;w.today.audits++;env.periodOps[w.id].audits++;
   w.knownError+=Math.abs(measured-p.record);w.knownSamples++;p.lastAudit=d;
   if(measured===p.record)continue;
   if(!env.consume(w,t.correctionMinutes,'audit')){m.skippedAudits++;continue;}
   m.correctionMinutes+=t.correctionMinutes;
   const delta=measured-p.record,lag=Math.max(0,Math.ceil(t.latencyDays+(s.latencyExtraDays??0)));
   if(lag===0){env.correct(p,delta,d);m.correctedAudits++;}else env.pending.push({w:w.id,i,delta,observed:d,due:d+lag,cost:0,correctionAtObservation:p.correctionTotal});
   continue;
  }
  const effort=verification(t,p,observed,policy);m.audits++;w.today.audits++;env.periodOps[w.id].audits++;
  w.knownError+=Math.abs(observed.measured-p.record);w.knownSamples++;p.lastAudit=d;
  if(observed.measured===p.record)continue;
  if(effort.defer){p.readDeferrals=(p.readDeferrals??0)+1;m.deferredDiscrepancies++;continue;}
  let measured=observed.measured;
  if(effort.verification>0){
   if(!env.consume(w,effort.verification,'audit')){m.skippedAudits++;continue;}
   m.verificationMinutes+=effort.verification;
   if(effort.targeted){m.targetedChecks++;}else{m.fullRecounts++;p.readDeferrals=0;measured=r('verify')<.995?p.stock:Math.max(0,p.stock+1);}
  }
  if(measured===p.record)continue;
  if(!env.consume(w,effort.correction,'audit')){m.skippedAudits++;continue;}
  m.correctionMinutes+=effort.correction;const delta=measured-p.record,lag=Math.max(0,Math.ceil(t.latencyDays+(s.latencyExtraDays??0)));
  if(lag===0){env.correct(p,delta,d);m.correctedAudits++;}else env.pending.push({w:w.id,i,delta,observed:d,due:d+lag,cost:0,correctionAtObservation:p.correctionTotal});
 }
}

export function adjustStaff(env,w){
 // A common, predeclared management policy; no technology ID or future observations.
 const hiring=staffingYear(env);
 if(env.workforce!=='adaptive-common'||env.day===0||!w.last.periodDays)return;
 const lp=env.profile.laborPolicy;
 const l=w.last,period=l.periodDays,target=lp.targetUtilization;
 const workload=(l.pickMinutes||0)+(l.auditMinutes||0)+(l.exceptionMinutes||0)+(l.trainingMinutes||0)+(l.laborUnserved||0)*lp.pickMinutesPerUnit/(1+.12*w.trainingLevel);
 const required=Math.max(lp.minStaff,Math.min(1000,Math.ceil(workload/(period*lp.shiftMinutes*target))));
 const change=required>w.staff?1:required<w.staff&&workload<period*lp.shiftMinutes*(w.staff-1)*target?-1:0;
 if(!change)return;
 const wage=env.profile.laborCost*(env.scenario.laborMultiplier??1),cost=wage*(change>0?lp.hireHours:lp.releaseHours);
 if(cost>env.cash)return;
 if(change>0&&!canRecruit(hiring))return;
 w.staff+=change;recordStaffChange(hiring,change);env.cash-=cost;env.logCost(w.id,'hrCost',cost);
 if(change>0){env.metrics.hires++;w.trainingRemaining+=lp.shiftMinutes;}else env.metrics.releases++;
 const pv=cost/Math.pow(1+env.profile.discountRate,env.day/365);
 env.discounted-=pv;env.yearNpv-=pv;env.cashFlowNpv-=pv;env.yearCashNpv-=pv;
 env.actions.push({day:env.day,warehouse:w.id,action:change>0?'hire_common':'release_common',investment:0,hrCost:cost,staff:w.staff,devices:w.devices.map(d=>d.id)});
}

export function validateLabor(profile){
 const p={shiftMinutes:480,minStaff:1,contractMinutes:480,overtimeMinutes:120,pickMinutesPerUnit:.55,pickSetupMinutes:1,targetUtilization:.8,hireHours:80,releaseHours:40,contractMultiplier:1.8,overtimeMultiplier:1.5,erpConstrainedFraction:0,...profile.laborPolicy};
 const range={shiftMinutes:[60,1440],minStaff:[1,1000],contractMinutes:[0,14400],overtimeMinutes:[0,480],pickMinutesPerUnit:[.01,120],pickSetupMinutes:[0,60],targetUtilization:[.1,1],hireHours:[0,1000],releaseHours:[0,1000],contractMultiplier:[1,5],overtimeMultiplier:[1,5],erpConstrainedFraction:[0,1]};
 for(const [k,[lo,hi]] of Object.entries(range))if(typeof p[k]!=='number'||!Number.isFinite(p[k])||p[k]<lo||p[k]>hi)throw Error('Invalid labor parameter '+k);
 if(!Number.isInteger(p.minStaff)||profile.warehouses.some(w=>w.staff<p.minStaff))throw Error('Invalid minimum staffing');
 return p;
}

// Optional independent monthly audit sample, not conditional on technology discrepancy.
export function sampleAudit529(env,w){
 const rate=env.scenario.sampleAuditRate??0;
 const interval=env.scenario.sampleAuditInterval??30;
 if(!rate||env.day%interval!==interval-1)return;
 if(!Number.isFinite(rate)||rate<0||rate>1)throw Error('Invalid sample audit rate');
 const m=env.metrics;
 for(const [i,p] of w.products.entries()){
  if(env.shock(w.id,i,'sample529-selection')>=rate)continue;
  m.sampleScheduled++;
  const minutes=physicalVerificationMinutes(p.stock);
  // Fixed two minutes for ledger adjustment, same engineering assumption for all hardware.
  if(w.minutes<minutes+2||!env.consume(w,minutes,'audit')){m.sampleSkipped++;continue;}
  m.sampleCompleted++;m.sampleMinutes+=minutes;m.verificationMinutes+=minutes;m.fullRecounts++;
  if(env.scenario.readPolicy?.verification530){p.sampled530Day=env.day;p.reconciliation530=null;}
  const observed=env.shock(w.id,i,'sample529-measurement')<.995?p.stock:Math.max(0,p.stock+1);
  m.audits++;w.today.audits++;env.periodOps[w.id].audits++;w.knownSamples++;w.knownError+=Math.abs(observed-p.record);p.lastAudit=env.day;p.readDeferrals=0;
  if(observed===p.record){env.correct(p,0,env.day);continue;}
  if(!env.consume(w,2,'audit'))throw Error('Sample correction capacity invariant');
  m.correctionMinutes+=2;env.correct(p,observed-p.record,env.day);m.correctedAudits++;
 }
}

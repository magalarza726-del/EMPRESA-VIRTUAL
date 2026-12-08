// Business decision layer: bounded rationality, not a language model or clairvoyant planner.
import {random} from '../engine.js';
import {createPolicy as old, METHODS as OLD} from '../v3/agents.js';
import {CATALOGUE} from './enterprise.js';
export const PERSONAS={
 conservative:{risk:1.4,liquidity:.30,explore:.025,operational:.8,horizon:2,trialLimit:5},
 innovator:{risk:.25,liquidity:.10,explore:.15,operational:1,horizon:5,trialLimit:18},
 financial:{risk:.8,liquidity:.20,explore:.06,operational:.7,horizon:5,trialLimit:10},
 operational:{risk:.5,liquidity:.15,explore:.07,operational:1.7,horizon:3,trialLimit:12},
 adaptive:{risk:.65,liquidity:.15,explore:.10,operational:1,horizon:4,trialLimit:16},
 experimental:{risk:.45,liquidity:.12,explore:.18,operational:1.1,horizon:4,trialLimit:23}};
export const METHODS=[...OLD,...Object.keys(PERSONAS).map(p=>'business_'+p),'business_adaptive_hronly','business_adaptive_cycle'];
export const TECH_METHODS=CATALOGUE.map(t=>'tech_'+t.id);
export const VERSION='3.2-business';
export const BACKENDS=['contextual','qlearning','bayes','bandit'];
const tech=new Map(CATALOGUE.map(t=>[t.id,t])),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const manual={manual:8,cycle:5,barcode:3,rfid_hand:2.5,qr_mobile:3,drone_cam:1.5,drone_rfid:1.5,lidar:2,scale_pallet:2};
const key=o=>[o.scale,o.skuCount<35?'few':o.skuCount<120?'mid':'many',o.wage<12?'low':o.wage<22?'mid':'high',o.service<.9?'poor':'ok'].join('|');
const empty=()=>({n:0,m:0,q:0,s:0});
function update(row,reward,backend,future=0,discount=0){row.n++;const d=reward-row.m;row.m+=d/row.n;row.s+=d*(reward-row.m);if(backend==='qlearning')row.q+=(.18/Math.sqrt(row.n))*(reward+discount*future-row.q);else row.q=row.m;}
function techStats(t,o){const visits=365/Math.max(1,t.frequencyDays),hits=o.skuCount*t.coverage*visits*(o.compatible?.[t.id]??1);
 return {minutes:hits*(manual[t.id]??.12)+visits*(manual[t.id]?20:3),opex:365*t.dailyCost+t.capex*.035+hits*t.scanCost,
 efficiency:(o.compatible?.[t.id]??1)*t.coverage*t.accuracy*Math.min(1,7/t.frequencyDays)/(1+t.latencyDays)*(t.correction==='none'?.3:1)};}
function activeStats(o){return o.devices.reduce((a,d)=>{const t=tech.get(d.id);if(!t)return a;const x=techStats({...t,frequencyDays:d.interval},o);return {minutes:a.minutes+x.minutes,opex:a.opex+x.opex,efficiency:Math.max(a.efficiency,x.efficiency)};},{minutes:0,opex:0,efficiency:0});}
export function createPolicy(method,{model={},seed=2026,training=false,adapt=true}={}){
 if(method.startsWith('combo_')){const ids=method.slice(6).split('+');if(ids.length!==2||new Set(ids).size!==2||ids.some(id=>!tech.has(id)))throw Error('Invalid combination');return {choose:o=>ids.map(id=>'install:'+id).find(action=>o.actions.includes(action))||'keep'};}
 if(method.startsWith('tech_')){const id=method.slice(5);return {choose:o=>!o.devices.length&&o.actions.includes('install:'+id)?'install:'+id:'keep'};}
 if(!method.startsWith('business_')){const p=old(method,{model,seed,training,adapt});return {...p,choose:o=>p.choose({...o,actions:o.actions.filter(a=>!['hire','release','train_staff','overtime_on','overtime_off','outsource_on','outsource_off','reserve_up','reserve_down'].includes(a))})};}
 const control=method==='business_adaptive_hronly'?'hronly':method==='business_adaptive_cycle'?'cycle':null;const name=control?'adaptive':method.slice(9),basePersona=PERSONAS[name],persona=basePersona?{...basePersona,explore:clamp(basePersona.explore*(model.explorationMultiplier??1),0,.5),trialLimit:model.trialLimit??basePersona.trialLimit}:null;if(!persona)throw Error('Unknown persona '+name);
 const rng=random(seed),global=model.table||{},local={},memory={},backend=model.backend||'contextual';if(!BACKENDS.includes(backend))throw Error('Unknown learning backend');
 const state=w=>memory[w]||(memory[w]={trials:new Set(),evidence:{},lastTrial:-1e9,lastChange:-1e9,regrets:0,successes:0});
 function plan(o,a,m){
  const [kind,id]=a.split(':'),t=tech.get(id),base=activeStats(o),remaining=Math.min(persona.horizon,(o.horizon-o.day)/365),wage=o.wage??o.laborCost;
  const rev=Math.max(1,o.potentialDailyRevenue*365),staff=o.staff||1,period=Math.max(1,o.lastPeriodDays||30);
  const lost=clamp(1-o.service,0,.7),unserved=(o.lastLaborUnserved||0)/Math.max(1,o.lastDemand||1);
  const err=o.auditedError??1.5,opportunity=rev*(lost*.26+Math.min(.10,err/150)),staffCost=staff*8*365*wage;
  const utilization=((o.lastAuditMinutes||0)+(o.lastPickMinutes||0))/(period*480*staff);
  let upfront=0,annual=0,uncertainty=0,reason='Mantener el plan';
  if(t){const x=techStats(t,o),trial=kind==='trial';upfront=(trial?Math.max(50,t.capex*.04):Math.max(100,t.capex))+t.tagCost*o.skuCount;
   const improvement=Math.max(0,x.efficiency-base.efficiency*.65),released=Math.max(0,base.minutes-x.minutes);
   annual=opportunity*improvement*persona.operational+released/60*wage*clamp(utilization-.35,0,.65)-x.opex-Math.max(0,x.minutes-base.minutes)/60*wage*clamp(utilization-.6,0,.6);
   uncertainty=Math.abs(annual)*.55+upfront*.12;
   if(trial){annual*=.20;uncertainty*=.6;reason='Probar '+t.name+' y medir servicio, tiempo y costo';}
   else reason='Evaluar costo de ciclo de vida y servicio de '+t.name;
  }else if(a==='hire'){upfront=wage*80;annual=rev*unserved*.32-wage*8*365;uncertainty=rev*unserved*.10;reason='Contratar por demanda no atendida';}
  else if(a==='release'){upfront=wage*40;annual=wage*8*365-rev*Math.max(0,utilization-(staff-1)/staff)*.3;uncertainty=staffCost*.10;reason='Reducir nómina si existe capacidad sobrante';}
  else if(a==='train_staff'){upfront=wage*24*staff;annual=opportunity*.12+staffCost*.035;uncertainty=annual*.5;reason='Capacitar para reducir errores y tiempo';}
  else if(a==='overtime_on'||a==='outsource_on'){annual=rev*unserved*.26-wage*(a==='overtime_on'?1.5:1.8)*365*(a==='overtime_on'?2*staff:4)*.35;uncertainty=Math.abs(annual)*.35;reason='Autorizar capacidad laboral flexible';}
  else if(a==='overtime_off'||a==='outsource_off'){annual=Math.max(0,(o.lastLabor||0)/period*365-staffCost)*.5-rev*unserved*.3;uncertainty=Math.abs(annual)*.25;reason='Retirar capacidad flexible innecesaria';}
  else if(a==='reserve_up'||a==='reserve_down'){annual=a==='reserve_up'?opportunity*.08-rev*unserved*.15:rev*unserved*.15-opportunity*.08;uncertainty=Math.abs(annual)*.4;reason='Redistribuir tiempo entre inspección y despacho';}
  else if(a==='remove'){annual=base.opex+base.minutes/60*wage*clamp(utilization-.5,0,.5)-opportunity*base.efficiency;uncertainty=Math.abs(annual)*.45;reason='Retirar equipo de bajo desempeño';}
  else if(a.startsWith('frequency_')){annual=a==='frequency_up'?opportunity*.05-base.opex*.15:base.opex*.15-opportunity*.05;uncertainty=Math.abs(annual)*.5;reason='Ajustar frecuencia al riesgo de inventario';}
  const annuity=(1-Math.pow(1.08,-remaining))/.08,forecast=annual*annuity-upfront;
  const g=global[key(o)]?.[a],l=local[key(o)]?.[a],gn=Math.min(30,g?.n||0),ln=Math.min(12,l?.n||0)*2;
  let estimate=((g?.m||0)*gn+(l?.m||0)*ln)/Math.max(1,gn+ln);
  if(backend==='qlearning')estimate=.4*estimate+.6*((g?.q||0)*gn+(l?.q||0)*ln)/Math.max(1,gn+ln);
  if(backend==='bayes')estimate*= (gn+ln)/(gn+ln+6);
  if(backend==='bandit')estimate+=.006*Math.sqrt(Math.log(2+Object.keys(global[key(o)]||{}).length)/(1+gn+ln));
  const learned=estimate*rev*remaining*.25;
  const risk=persona.risk*(name==='adaptive'?clamp(1+m.regrets*.05-m.successes*.03,.5,1.8):1);
  let score=forecast-risk*uncertainty*annuity+learned-(upfront>Math.max(0,o.cash*(1-persona.liquidity))?upfront*3:0);
  if(a==='keep')score=0;
  if(kind==='install'&&m.evidence[id])score+=clamp(m.evidence[id].reward,-.2,.2)*rev*remaining*.5;
  if(kind==='trial'&&!m.evidence[id])score+=rev*.0008*persona.explore*(1+Math.sqrt(1/(1+gn+ln)));
  return {action:a,score,upfront,forecast,low:forecast-uncertainty*annuity,high:forecast+uncertainty*annuity,reason};
 }
 function choose(o){
  const m=state(o.warehouse);if(!control&&o.day===0&&o.actions.includes('install:cycle')&&rng()<(model.startingCycleProbability??0))return {action:'install:cycle',persona:name,backend,reason:'Prior inicial de conteo cíclico configurado para sensibilidad',forecast:0};if(control==='cycle'&&!o.devices.length&&o.actions.includes('install:cycle'))return {action:'install:cycle',persona:name,reason:'Control: conteo cíclico fijo, gestión laboral adaptativa',forecast:0};const eligible=o.actions.filter(a=>{const [kind,id]=a.split(':');if(control&&(['trial','install','remove','frequency_up','frequency_down'].includes(kind)))return false;
   if(kind==='trial')return o.horizon-o.day>=90&&o.day-m.lastTrial>=60&&m.trials.size<persona.trialLimit&&!m.trials.has(id);
   if(kind==='install'&&tech.get(id)?.capex>1500)return m.evidence[id]?.reward>0||['innovator','financial','adaptive'].includes(name);
   if(['hire','release','train_staff','remove','frequency_up','frequency_down','reserve_up','reserve_down'].includes(a))return o.day-m.lastChange>=60;
   return true;});
  const ranked=eligible.map(a=>plan(o,a,m)).sort((a,b)=>b.score-a.score);
  let selected=ranked[0]||plan(o,'keep',m),experimental=false;
  if((training||adapt)&&rng()<persona.explore*(training?1:.5)){const choices=ranked.filter(a=>a.action.startsWith('trial:')&&a.upfront<=o.cash*(1-persona.liquidity));if(choices.length){selected=choices[Math.floor(rng()*Math.min(choices.length,8))];experimental=true;}}
  return {action:selected.action,persona:name,backend,reason:selected.reason,diagnosis:{service:o.service,auditedError:o.auditedError,laborUnserved:o.lastLaborUnserved,staff:o.staff,cash:o.cash,budget:o.budget},forecast:selected.forecast,range:[selected.low,selected.high],experimental,alternatives:ranked.slice(0,3).map(x=>({action:x.action,score:x.score,forecast:x.forecast}))};
 }
 function learn(before,a,reward,after){
  if(!training&&!adapt)return;
  const m=state(before.warehouse),period=Math.max(1,after.day-before.day),rev=Math.max(1,before.potentialDailyRevenue*period);
  const prior=before.lastPeriodDays?before.lastProfit/Math.max(1,before.potentialDailyRevenue*before.lastPeriodDays):reward/rev;
  const improvement=clamp(reward/rev-prior,-1,1),k=key(before);
  for(const table of training?[local,global]:[local]){const row=table[k]||(table[k]={}),next=table[key(after)]||{},future=Math.max(0,...after.actions.map(x=>next[x]?.q||0));update(row[a]||(row[a]=empty()),improvement,backend,future,Math.pow(1.08,-period/365));}
  const [kind,id]=a.split(':');if(kind==='trial'){m.trials.add(id);m.lastTrial=before.day;m.evidence[id]={reward:improvement,service:after.service-before.service,day:before.day};}
  if(a!=='keep'){m.lastChange=before.day;if(improvement<0)m.regrets++;else m.successes++;}
 }
 return {choose,learn,begin(){for(const x of [local,memory])for(const k of Object.keys(x))delete x[k];},exportModel(){return {method,version:VERSION,backend,explorationMultiplier:model.explorationMultiplier??1,startingCycleProbability:model.startingCycleProbability??0,trialLimit:model.trialLimit??null,table:global,weights:model.weights||[1,1,1,1]};}};
}
export function combineModels(models,method){
 const table={},weights=[0,0,0,0],backend=models[0]?.backend||'contextual';if(models.some(m=>(m.backend||'contextual')!==backend))throw Error('Mixed learning backends');for(const model of models){for(let i=0;i<4;i++)weights[i]+=(model.weights?.[i]??1)/models.length;
  for(const [k,row] of Object.entries(model.table||{}))for(const [a,x] of Object.entries(row)){const dst=(table[k]||={}),y=(dst[a]||=empty()),n=y.n+x.n;if(!n)continue;const d=x.m-y.m;y.s+=x.s+d*d*y.n*x.n/n;y.m=(y.m*y.n+x.m*x.n)/n;y.q=(y.q*y.n+x.q*x.n)/n;y.n=n;}
 }return {method,version:VERSION,backend,table,weights};
}

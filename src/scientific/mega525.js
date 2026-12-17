// MEGA 1000: immutable common-cohort portfolio. No future stock/outcome in generation.
import {makeCase,derive} from '../v43/design.js';
import {random} from '../engine.js';
import {referenceEquipment,availableEquipment,featureVector,isFixed} from '../v33/catalogue.js';
import {deployment} from '../v33/profile.js';
import {keepPlan} from '../v33/experiment.js';
import {compatible,passage} from '../v33/physics.js';
import {publicCase} from '../v403/design.js';
import {networkCase,runSchedule,trials,metrics,request} from './temporal.js';
import {SCENARIOS,ARMS} from './robust.js';
export const COUNTS={train:600,validation:200,test:200},ROOTS=[525026,525126,525226,525326,525426],PILOT_ROOTS=[526026,526126,526226,526326,526426],BUDGETS=[2,4,8,16,32],LIMIT=32;
export const SC=SCENARIOS.filter(s=>['reference','demand_up','joint'].includes(s.name));
const sum=a=>a.reduce((s,x)=>s+x,0);
const assert=(x,m)=>{if(!x)throw Error(m);};
export function design(split,index,calibration){
 assert(Object.hasOwn(COUNTS,split)&&Number.isInteger(index)&&index>=0&&index<COUNTS[split],'Invalid MEGA cohort');
 assert(calibration?.sha256==='f368e66ed1dbecb48b2cc8fc589bf68b3deddbbb36bf5c88b4d6d0a09b9b6724'&&calibration?.source==='m5'&&calibration.splits?.[split]?.profiles?.length,'Missing verified M5 profile bank');
 const pilot=process.env.MEGA525_PILOT==='1',seed=(pilot?PILOT_ROOTS:ROOTS)[index%ROOTS.length],r=random(derive(seed,'mega525-design',split,index)),pick=a=>a[Math.floor(r()*a.length)];
 const useM5=index%4===0,cal=useM5?calibration:null,market=pick(['fixed','random','evidence-informed']);
 const legacy=Math.floor(index/5)%5===0;
 const raw=makeCase({seed,split,index,mode:market,calibration:cal});
 // Deliberate historical-domain stratum, retaining original brownfield installations.
 const requestedSites=legacy?3:pick([1,2,3,5,10,20]),sites=Math.min(requestedSites,raw.profile.skuDistinct),years=legacy?10:pick([1,3,5,10,15,20]);
 const business=legacy?'legacy':pick(['retail','ecommerce','wholesale']),workforce=pick(ARMS);
 const {c,controls}=legacy?{c:raw,controls:{scope:'original three-site topology, incumbent retained'}}:networkCase({seed,split,index,sites,business,market,calibration:cal});
 const library=portfolio(c);
 return {c,library,seed,split,index,years,sites,requestedSites,business,workforce,market,legacy,useM5,controls,pilot,salesProfileSHA256:useM5?calibration.sha256:null};
}
export function portfolio(c){
 const p=c.profile,market=availableEquipment(c.catalogue,p.region),out=[{id:'keep',ref:'keep',changes:[]}],seen=new Set();
 function add(id,ref,changes){
  if(!changes.length||out.length>=LIMIT)return;
  const key=JSON.stringify(changes);if(seen.has(key))return;seen.add(key);out.push({id,ref,changes});
 }
 const siteRank=e=>p.warehouses.filter(w=>w.products.some(x=>compatible(e,x,w))).sort((a,b)=>sum(b.products.map(x=>x.record*x.cost))-sum(a.products.map(x=>x.record*x.cost))||a.id-b.id);
 const offer=new Map(),sites=new Map(),st=e=>passage(e)||isFixed(e)?'continuous':'cycle';
 // First pass guarantees one offered compatible candidate per reference before variations.
 for(const ref of referenceEquipment().map(e=>e.id)){
  const e=market.filter(e=>e.referenceId===ref).sort((a,b)=>a.price+a.integration-b.price-b.integration||a.id.localeCompare(b.id)).find(e=>siteRank(e).length);
  if(!e)continue;const ws=siteRank(e);offer.set(ref,e);sites.set(ref,ws);
  add(ref,ref,[{site:ws[0].id,...deployment(e.id,st(e))}]);
 }
 // Strategy variants, multisite and second-site contrasts; fixed order, no outcome selection.
 for(const ref of ['manual','barcode','rfid_hand','drone_rfid','robot_rfid']){
  const e=offer.get(ref),ws=sites.get(ref);if(!e||st(e)!=='cycle')continue;
  add(ref+'-frequent',ref,[{site:ws[0].id,...deployment(e.id,'cycle',{interval:3,fraction:.28})}]);
 }
 for(const ref of ['rfid_hand','barcode','manual','drone_rfid']){
  const e=offer.get(ref),ws=sites.get(ref);if(!e||ws.length<2)continue;
  add(ref+'-all',ref,ws.map(w=>({site:w.id,...deployment(e.id,st(e))})));
 }
 for(const ref of ['rfid_hand','barcode','manual','drone_rfid','robot_rfid']){
  const e=offer.get(ref),ws=sites.get(ref);if(!e||ws.length<2)continue;
  add(ref+'-site2',ref,[{site:ws[1].id,...deployment(e.id,st(e))}]);
 }
 assert(out.length>=2&&out.length<=LIMIT&&new Set(out.map(a=>a.id)).size===out.length,'Invalid portfolio');
 return out;
}
function thin(rows){return rows.map(({base,annual,planned,...x})=>x);}
function trialOpts(d,phase){return {years:d.years,workforce:d.workforce,root:d.seed+(phase==='forecast'?3000:4000),repeats:phase==='forecast'?2:4,scenarios:SC,forecast:phase==='forecast'};}
function baseline(d,opts){return trials(d.c,d.library,Array(d.years).fill('keep'),opts);}
function staticSchedule(d,a){return [a,...Array(d.years-1).fill('keep')];}
function readRows(d,opts,base){
 return d.library.map(a=>{
  const t=performance.now(),rs=a.id==='keep'?base:trials(d.c,d.library,staticSchedule(d,a.id),{...opts,baseline:base});
  return {candidate:a.id,metrics:metrics(rs,Math.min(3,d.years)),rows:thin(rs),seconds:(performance.now()-t)/1000};
 });
}
function historicalRequest(d,req){
 if(!d.legacy)return null;
 const c=d.c,cat=new Map(c.catalogue.map(e=>[e.id,e]));
 const cs=d.library.map(a=>{
  const plan=keepPlan(c.profile);for(const x of a.changes)plan[x.site]=[{equipmentId:x.equipmentId,strategy:x.strategy}];
  return {candidate:a.id,kind:a.id==='keep'?'keep':'single',labels:[a.id],references:[a.ref],readPolicy:'R2',plan,features:plan.map(w=>w.map(x=>({strategy:x.strategy,equipment:{...featureVector(cat.get(x.equipmentId)),fleetSize:cat.get(x.equipmentId).fleetSize??1}})))};
 });
 return {version:'4.0.3',features:req.features,candidates:cs,excluded:[]};
}
function meta(d){return {version:'5.25',kind:'mega',pilot:d.pilot,seed:d.seed,split:d.split,index:d.index,company:d.c.companyId,sites:d.sites,requestedSites:d.requestedSites,years:d.years,business:d.business,workforce:d.workforce,market:d.market,legacy:d.legacy,useM5:d.useM5,salesProfileSHA256:d.salesProfileSHA256,state:d.c.state,band:d.c.band,sku:d.c.profile.skuDistinct,controls:d.controls,commit:process.env.GITHUB_SHA??null,industrialCalibration:false};}
function temporalSearch(d,opts,base,staticRows){
 const limit=Math.min(3,d.years),cache=new Map(),trace=[];
 for(const r of staticRows){const s=staticSchedule(d,r.candidate);cache.set(s.join('|'),{schedule:s,...r.metrics});}
 const initial=[...cache.values()];
 const best=(a,pb=false)=>[...a].filter(x=>pb?x.eligiblePayback:x.eligible).sort((a,b)=>b.utility-a.utility||a.schedule.join('|').localeCompare(b.schedule.join('|')))[0];
 const order=[...staticRows].sort((a,b)=>b.metrics.utility-a.metrics.utility||a.candidate.localeCompare(b.candidate)).slice(0,5).map(x=>x.candidate);
 if(!order.includes('keep'))order.push('keep');
 // 24 ADDITIONAL paths beyond at most 32 initial alternatives, all forecast-only.
 // Prioritize spread across years; no claim of exhaustive search or equal work vs static.
 const extraLimit=24;
 const positions=Array.from({length:d.years},(_,i)=>i).sort((a,b)=>Math.min(a,d.years-1-a)-Math.min(b,d.years-1-b)||a-b);
 for(let pass=0;pass<2&&trace.length<extraLimit;pass++)for(const y of positions){
  for(const pb of [false,true])for(const a of order){
   if(trace.length>=extraLimit)break;
   const s=[...best(cache.values(),pb).schedule];s[y]=a;const k=s.join('|');if(cache.has(k))continue;
   const t=performance.now(),rs=trials(d.c,d.library,s,{...opts,baseline:base}),v={schedule:s,...metrics(rs,limit),seconds:(performance.now()-t)/1000};
   trace.push(v);cache.set(k,v);
  }
  if(trace.length>=extraLimit)break;
 }
 const picks={static:best(initial).schedule,staticPayback:best(initial,true).schedule,temporal:best(cache.values()).schedule,temporalPayback:best(cache.values(),true).schedule};
 return {picks,trace,limit,additionalPaths:trace.length,additionalEpisodes:trace.length*opts.repeats*SC.length};
}
export function forecast(d){
 const opts=trialOpts(d,'forecast'),t=performance.now(),base=baseline(d,opts),baseSeconds=(performance.now()-t)/1000,rows=readRows(d,opts,base);rows[0].seconds=baseSeconds;
 const req=request(d.c,d.library,d.years,d.workforce,d.business);
 const temporal=d.split==='test'?temporalSearch(d,opts,base,rows):null;
 return {...meta(d),phase:'forecast',root:opts.root,repeats:opts.repeats,scenarios:SC.map(s=>s.name),request:req,historicalRequest:historicalRequest(d,req),library:d.library,rows,temporal,forecastEpisodes:rows.length*opts.repeats*SC.length+(temporal?.additionalEpisodes??0)};
}
export function evaluation(d,locked){
 assert(d.split==='test'&&locked.company===d.c.companyId&&locked.sourceCommit===process.env.GITHUB_SHA,'Wrong decision lock');
 const opts=trialOpts(d,'evaluation'),base=baseline(d,opts),rows=readRows(d,opts,base),paths=new Map(),temporal={};
 for(const [name,s] of Object.entries(locked.temporal)){
  const k=s.join('|');if(!paths.has(k))paths.set(k,trials(d.c,d.library,s,{...opts,baseline:base}));
  const rs=paths.get(k);temporal[name]={schedule:s,metrics:metrics(rs,locked.paybackLimit),rows:rs.map(({base,...r})=>r)};
 }
 return {...meta(d),phase:'evaluation',root:opts.root,repeats:opts.repeats,scenarios:SC.map(s=>s.name),rows,temporal,evaluationEpisodes:(rows.length+[...paths.keys()].filter(k=>k.split('|').some(a=>a!=='keep')).length)*opts.repeats*SC.length,lockDigest:locked.lockDigest};
}

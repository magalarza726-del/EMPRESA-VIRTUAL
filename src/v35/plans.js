import {availableEquipment,featureVector,REFERENCES,isLocation} from '../v33/catalogue.js';
import {deployment} from '../v33/profile.js';
import {compatible,passage} from '../v33/physics.js';
import {keepPlan} from '../v33/experiment.js';
const clone=x=>structuredClone(x);
const value=w=>w.products.reduce((s,p)=>s+p.record*p.cost,0);
const event=e=>passage(e)||isLocation(e);
const defaultStrategy=e=>event(e)||['fixed','portal','shelf'].includes(e.platform)?'continuous':'cycle';
const suitable=(w,e)=>w.products.some(p=>compatible(e,p,w));
const byPriority=(a,b)=>value(b)-value(a)||a.id-b.id;
export function candidatePlans(c,{pairMode='selected',strategyMode='audit',maxPairs=12}={}){
 if(!['none','selected','all'].includes(pairMode)||!['audit','expanded'].includes(strategyMode)||!Number.isInteger(maxPairs)||maxPairs<0)throw Error('Invalid candidate options');
 const p=c.profile,base=keepPlan(p),market=availableEquipment(c.catalogue,p.region),seen=new Map();
 const add=(plan,label,metadata={})=>{
  // Order is significant for shared audit capacity. Deduplicate exact plans only.
  const key=JSON.stringify(plan);
  if(seen.has(key)){seen.get(key).labels.push(label);return;}
  seen.set(key,{id:'P'+String(seen.size).padStart(4,'0'),labels:[label],plan,kind:metadata.kind??'other',...metadata});
 };
 const empty=()=>p.warehouses.map(()=>[]);
 add(clone(base),'keep',{kind:'keep'});
 add(empty(),'remove-all',{kind:'remove'});
 const byRef=new Map();
 for(const e of market){const list=byRef.get(e.referenceId)??[];list.push(e);byRef.set(e.referenceId,list);}
 const best=(e)=>p.warehouses.filter(w=>suitable(w,e)).sort(byPriority);
 const install=(e,rows,st,overrides={},retain=false)=>{
  const plan=clone(base);
  for(const w of rows){const d=deployment(e.id,st,overrides);if(retain&&plan[w.id].length<3&&!plan[w.id].some(x=>x.equipmentId===e.id))plan[w.id].push(d);else if(!retain)plan[w.id]=[d];}
  return plan;
 };
 // Each compatible offered model gets a single-site plan; first variant also gets full deployment.
 for(const [ref,items] of byRef){
  for(const [i,e] of items.entries()){
   const ws=best(e),st=defaultStrategy(e);if(!ws.length)continue;
   add(install(e,ws.slice(0,1),st),ref+':'+i+':single',{kind:'single',references:[ref],scope:'single',strategy:st});
   if(i===0){
    // A replacement at one site must not unintentionally retire assets elsewhere.
    for(const w of ws.slice(1))add(install(e,[w],st),ref+':site:'+w.id,{kind:'single',references:[ref],scope:'site',strategy:st});
    add(install(e,ws,st),ref+':all',{kind:'single',references:[ref],scope:'all',strategy:st});
    if(c.state==='brownfield')add(install(e,ws.slice(0,1),st,{},true),ref+':complement',{kind:'complement',references:[ref],scope:'single',strategy:st});
   }
   if(!event(e)&&i===0){
    // Same requested frequency and fraction across all direct counting devices.
    add(install(e,ws.slice(0,1),'cycle',{interval:7,fraction:.28}),ref+':equal-work',{kind:'equal-work',references:[ref],scope:'single',strategy:'cycle'});
    if(strategyMode==='expanded'||['manual','barcode','rfid_hand','drone_rfid','robot_vision'].includes(ref)){
     for(const [s,interval,fraction] of [['abc',7,.28],['periodic',30,1],['cycle',3,.28],['cycle',14,.28],['adaptive',7,.28]])
      add(install(e,ws.slice(0,1),s,{interval,fraction}),ref+':'+s+':'+interval,{kind:'strategy',references:[ref],scope:'single',strategy:s});
    }
   }
  }
 }
 // Pair candidates are screened for complementary roles, or exhaustively enumerated by option.
 const heads=[...byRef.values()].map(x=>x[0]),pairs=[];
 for(let i=0;i<heads.length;i++)for(let j=i+1;j<heads.length;j++){
  const a=heads[i],b=heads[j],ws=p.warehouses.filter(w=>suitable(w,a)&&suitable(w,b)).sort(byPriority);
  if(!ws.length)continue;
  const complement=event(a)!==event(b)||(!event(a)&&!event(b)&&a.family!==b.family&&a.platform!==b.platform);
  if(pairMode==='none'||pairMode==='selected'&&!complement)continue;
  const rank=(a.referenceId==='drone_rfid'||b.referenceId==='drone_rfid'?3:0)+(a.referenceId==='rfid_hand'||b.referenceId==='rfid_hand'?2:0)+(event(a)!==event(b)?1:0);
  pairs.push({a,b,w:ws[0],rank});
 }
 pairs.sort((x,y)=>y.rank-x.rank||x.a.referenceId.localeCompare(y.a.referenceId)||x.b.referenceId.localeCompare(y.b.referenceId));
 // Rotate selection across firms, but always retain the first drone/handheld combination if present.
 const n=pairMode==='all'?pairs.length:Math.min(maxPairs,pairs.length);
 const offset=pairs.length?(c.index*17)%pairs.length:0,selected=pairMode==='all'?pairs:Array.from({length:n},(_,i)=>pairs[(i+offset)%pairs.length]);
 for(const {a,b,w} of selected){
  const plan=clone(base);plan[w.id]=[deployment(a.id,defaultStrategy(a)),deployment(b.id,defaultStrategy(b))];
  add(plan,'pair:'+a.referenceId+'+'+b.referenceId,{kind:'pair',references:[a.referenceId,b.referenceId],scope:'single'});
 }
 // Distinct sensors per warehouse, one technology per site; test heterogeneous deployment.
 if(p.warehouses.length>1&&heads.length>1){
  const plan=clone(base),used=new Set();
  for(const w of p.warehouses){const e=heads.find(e=>!used.has(e.referenceId)&&suitable(w,e)&&!event(e));if(e){used.add(e.referenceId);plan[w.id]=[deployment(e.id,defaultStrategy(e))];}}
  if(used.size>1)add(plan,'mixed-warehouses',{kind:'mixed',references:[...used],scope:'mixed'});
 }
 return [...seen.values()];
}
export function planFeatures(candidate,catalogue){
 const byId=new Map(catalogue.map(e=>[e.id,e]));
 return candidate.plan.map(row=>row.map(d=>({strategy:{...d.strategy},equipment:featureVector(byId.get(d.equipmentId))})));
}
export function missingReferences(c){
 const refs=new Set(availableEquipment(c.catalogue,c.profile.region).map(e=>e.referenceId));
 return REFERENCES.filter(r=>!refs.has(r.equipmentId)).map(r=>r.id);
}

export function compactPlans(plans,index){
 const chosen=new Map(),add=p=>chosen.set(p.id,p);
 for(const p of plans)if(['keep','remove','pair','mixed'].includes(p.kind))add(p);
 const groups=new Map();
 for(const p of plans)if(p.references?.length===1){
  const k=p.references[0],list=groups.get(k)??[];list.push(p);groups.set(k,list);
 }
 for(const [ref,list] of groups){
  // Preserve the first offer and alternate commercial model when available.
  const single=list.filter(p=>p.kind==='single'&&p.scope==='single');
  single.forEach(add);
  const all=list.find(p=>p.scope==='all');if(all)add(all);
  const site=list.filter(p=>p.scope==='site');if(site.length)add(site[index%site.length]);
  const variants=list.filter(p=>['strategy','equal-work'].includes(p.kind));if(variants.length)add(variants[index%variants.length]);
  const complement=list.find(p=>p.kind==='complement');if(complement)add(complement);
  if(![...chosen.values()].some(p=>p.references?.includes(ref)&&p.references.length===1))add(list[0]);
 }
 return plans.filter(p=>chosen.has(p.id));
}

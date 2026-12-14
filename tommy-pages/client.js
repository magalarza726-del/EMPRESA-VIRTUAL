// All company records remain inside the browser. Only public assets are fetched.
let catalog=null,worker=null,seq=0;const waiting=new Map();
async function read(url){const r=await fetch(new URL(url,import.meta.url),{cache:"no-cache"});if(!r.ok)throw Error("No se pudo cargar "+url+" ("+r.status+")");return r.json()}
async function models(){catalog=await read("./models/catalog.json");return catalog}
function choose(profile){return catalog.models.filter(m=>m.installed&&m.profiles?.[profile]?.passed).at(-1)?.generation??null}
function invoke(payload){if(!worker){worker=new Worker(new URL("./worker.js",import.meta.url));worker.onmessage=e=>{const p=waiting.get(e.data.id);if(!p)return;waiting.delete(e.data.id);e.data.error?p.reject(Error(e.data.error)):p.resolve(e.data.result)};worker.onerror=e=>{for(const p of waiting.values())p.reject(Error(e.message||"Error del motor web"));waiting.clear();worker.terminate();worker=null}}
return new Promise((resolve,reject)=>{const id=++seq;waiting.set(id,{resolve,reject});worker.postMessage({id,...payload})})}
export async function request(url,options){
 if(url==="/api/models")return models();
 if(url==="/api/example")return read("./example.json");
 if(!catalog)await models();
 const {companyInput,generation="auto",riskProfile="balanced"}=JSON.parse(options.body);
 if(!["conservative","balanced","growth"].includes(riskProfile))throw Error("Perfil desconocido");
 if(!companyInput||typeof companyInput!=="object"||!Array.isArray(companyInput.catalogue)||companyInput.catalogue.length<1||companyInput.catalogue.length>200||companyInput.company?.warehouses?.length!==3||companyInput.company.warehouses.some(w=>!Array.isArray(w.products)||w.products.length<1||w.products.length>500)||(companyInput.plans&&(!Array.isArray(companyInput.plans)||companyInput.plans.length>300)))throw Error("Datos empresariales fuera de los límites admitidos.");
 const compare=url==="/api/compare";
 const selected=compare?catalog.models.filter(m=>m.installed):catalog.models.filter(m=>m.installed&&m.generation===(generation==="auto"?choose(riskProfile):generation));
 if(!selected.length&&!compare)throw Error("Todavía no hay un modelo publicado para este perfil. Consulta el estado de las generaciones.");
 if(!selected.length)return {results:[],unavailable:catalog.models,default:choose(riskProfile)};
 const {prepare}=await import("./runtime/scripts/prepare.mjs");const prepared=prepare(companyInput);
 if(url==="/api/explain"){
   const e=await invoke({model:selected[0],prepared,profile:riskProfile,mode:"explain"});
   e.modelIdentity.portableSHA256=selected[0].sha256;return e;
 }
 if(url==="/api/stress"){
   const scenarios={reference:{},wage_low:{laborCost:.75},wage_high:{laborCost:1.5},budget_low:{budget:.5},budget_high:{budget:1.5},demand_low:{demand:.7},demand_high:{demand:1.3},error_high:{errorRate:1.5},combined:{laborCost:1.5,budget:.7,demand:.7,errorRate:1.5}};
   const out=[];
   for(const [scenario,multipliers] of Object.entries(scenarios)){
     const raw=structuredClone(companyInput),c=raw.company;
     for(const [k,m] of Object.entries(multipliers)){
       if(k==="laborCost"||k==="budget"){if(Number.isFinite(c[k]))c[k]*=m}
       else for(const w of c.warehouses){if(k==="errorRate"&&Number.isFinite(w[k]))w[k]=Math.min(1,w[k]*m);if(k==="demand")for(const p of w.products)if(Number.isFinite(p.demand))p.demand*=m}
     }
     try{const q=await invoke({model:selected[0],prepared:prepare(raw),profile:riskProfile});const p=q.rankedAlternatives[0];out.push({scenario,multipliers,status:q.status,candidate:p.candidate,labels:p.labels,predictedDelta:p.predictedDelta,service:p.predictedServiceDelta,score:p.probabilityFeasible,warnings:q.warnings})}catch(e){if(scenario==="reference")throw e;out.push({scenario,multipliers,status:"invalid_scenario",error:e.message})}
   }
   return {version:"5.2-experimental-web",generation:selected[0].generation,portableSHA256:selected[0].sha256,profile:riskProfile,scenarios:out,caveat:"Sensibilidad de predicciones, no resultados de simulación bajo estrés ni validación industrial."};
 }
 const results=[],unavailable=compare?catalog.models.filter(m=>!m.installed):[];
 for(const model of selected){try{results.push(await invoke({model,prepared,profile:riskProfile}))}catch(e){if(!compare)throw e;unavailable.push({...model,error:e.message})}}
 return compare?{results,unavailable,default:choose(riskProfile),applicationVersion:"5.0",riskProfile,caveat:"Comparación de estimaciones, no de resultados observados."}:results[0];
}

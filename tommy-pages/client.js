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
 const results=[],unavailable=compare?catalog.models.filter(m=>!m.installed):[];
 for(const model of selected){try{results.push(await invoke({model,prepared,profile:riskProfile}))}catch(e){if(!compare)throw e;unavailable.push({...model,error:e.message})}}
 return compare?{results,unavailable,default:choose(riskProfile),applicationVersion:"5.0",riskProfile,caveat:"Comparación de estimaciones, no de resultados observados."}:results[0];
}

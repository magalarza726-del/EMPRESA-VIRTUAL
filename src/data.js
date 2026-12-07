// Local-first data handling: uploads stay on the user's device.
const STORE_KEY="irl-v1.0-project";
export function safeStorage(){
 try{return JSON.parse(localStorage.getItem(STORE_KEY)||"{}");}catch{return {};}
}
export function persistProject(project){
 try{localStorage.setItem(STORE_KEY,JSON.stringify(project));return true;}catch{return false;}
}
export function downloadFile(filename,content,mime="application/json"){
 const blob=new Blob([content],{type:mime});
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),500);
}
export function flattenCSV(rows){
 if(!rows.length)return "";
 const cols=Array.from(new Set(rows.flatMap(x=>Object.keys(x))));
 const quote=x=>'"'+String(x??"").replaceAll('"','""')+'"';
 return [cols.join(","),...rows.map(row=>cols.map(k=>quote(row[k])).join(","))].join("\n");
}
export function parseCSV(text){
 const rows=[],line=[];let current="",quoted=false;
 for(let i=0;i<text.length;i++){
   const c=text[i];
   if(c==='"'){if(quoted&&text[i+1]==='"'){current+='"';i++;}else quoted=!quoted;}
   else if(c===","&&!quoted){line.push(current);current="";}
   else if((c==="\n"||c==="\r")&&!quoted){if(c==="\r"&&text[i+1]==="\n")i++;line.push(current);
     if(line.some(x=>x.trim()))rows.push(line.slice());line.length=0;current="";}
   else current+=c;
 }
 line.push(current);if(line.some(x=>x.trim()))rows.push(line);
 const header=(rows.shift()||[]).map(x=>x.trim());
 if(header.length<2)return [];
 return rows.map(cells=>Object.fromEntries(header.map((k,j)=>[k,cells[j]||""])));
}
export function inferDemandCSV(rows,config={}){
 if(!rows.length)throw Error("El archivo está vacío.");
 const names=Object.keys(rows[0]);
 const choose=(x,fallback)=>names.find(k=>k.toLowerCase()===String(x||"").toLowerCase())||names.find(k=>fallback.some(word=>k.toLowerCase().includes(word)));
 const salesKey=choose(config.salesKey,["sales","quantity","units","ventas","demanda"]);
 const storeKey=choose(config.storeKey,["store","shop","tienda","location"]);
 const skuKey=choose(config.skuKey,["item","sku","product","family","familia"]);
 const dateKey=choose(config.dateKey,["date","fecha","day"]);
 if(!salesKey)throw Error("No se encontró una columna de ventas/cantidad. Usa sales, quantity o ventas.");
 const grouped=new Map();
 for(const row of rows){
   const sales=Number(String(row[salesKey]).replace(",","."));
   if(!Number.isFinite(sales)||sales<0)continue;
   const firm=storeKey?String(row[storeKey]):"Imported store";
   const sku=skuKey?String(row[skuKey]):"General";
   const key=firm+"::"+sku;
   if(!grouped.has(key))grouped.set(key,{store:firm,sku,units:0,observations:0,dates:new Set()});
   const g=grouped.get(key);g.units+=sales;g.observations++;if(dateKey)g.dates.add(row[dateKey]);
 }
 const series=Array.from(grouped.values()).map(x=>({store:x.store,sku:x.sku,
   meanDemand:x.units/Math.max(1,x.observations),observations:x.observations,
   distinctDates:x.dates.size})).sort((a,b)=>b.observations-a.observations);
 return {rowsRead:rows.length,series:series.slice(0,3000),storeCount:new Set(series.map(x=>x.store)).size,
   disclaimer:"Datos de ventas importados localmente; no implican que se conocen pérdidas, IRI o tecnologías instaladas."};
}
export function modelReportMarkdown(project){
 const v=project.validation,model=project.model;
 return "# Inventory Research Lab — Reporte de experimento\n\n"+
 "Fecha: "+new Date().toISOString()+"\n\n"+
 "Motor: IRL v1.0 · Datos operativos: sintéticos · Semillas reproducibles.\n\n"+
 "## Modelo\n\n"+JSON.stringify(model||{},null,2)+"\n\n"+
 "## Validación\n\n"+JSON.stringify(v?.summary||{},null,2)+"\n\n"+
 "## Advertencias\n\nLos perfiles de empresas y los parámetros de sensores no son observaciones de campo. "+
 "La partición de prueba debe utilizarse una vez tras congelar la selección del modelo. "+
 "Los indicadores financieros simulados no son predicciones de rentabilidad real.\n";
}


// Large research batches are stored in IndexedDB instead of the tiny localStorage quota.
// Available only in supported browsers; users can always export JSON/CSV/PDF.
function dbOpen(){
 return new Promise((resolve,reject)=>{
  if(typeof indexedDB==="undefined")return reject(Error("IndexedDB not available"));
  const request=indexedDB.open("irl-large-results",1);
  request.onupgradeneeded=()=>request.result.createObjectStore("batches");
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error||Error("DB open error"));
 });
}
export async function storeLargeBatch(batch){
 const db=await dbOpen();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction("batches","readwrite");
  tx.objectStore("batches").put(batch,"latest");
  tx.oncomplete=()=>{db.close();resolve(true);};
  tx.onerror=()=>{db.close();reject(tx.error||Error("DB write error"));};
 });
}
export async function loadLargeBatch(){
 const db=await dbOpen();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction("batches","readonly");
  const req=tx.objectStore("batches").get("latest");
  req.onsuccess=()=>{db.close();resolve(req.result||null);};
  req.onerror=()=>{db.close();reject(req.error);};
 });
}
export async function clearLargeBatch(){
 const db=await dbOpen();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction("batches","readwrite");
  tx.objectStore("batches").delete("latest");
  tx.oncomplete=()=>{db.close();resolve(true);};
  tx.onerror=()=>{db.close();reject(tx.error);};
 });
}

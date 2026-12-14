/* Pinned scientific browser runtime; no company data is sent to a server. */
let runtime;const downloaded=new Map();
const root=new URL("./",self.location.href);
async function bytes(url){const r=await fetch(new URL(url,root));if(!r.ok)throw Error("No se pudo cargar "+url);return new Uint8Array(await r.arrayBuffer())}
async function init(){
 importScripts("https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js");
 const py=await loadPyodide({indexURL:"https://cdn.jsdelivr.net/pyodide/v0.27.7/full/"});
 await py.loadPackage("numpy");
 py.FS.mkdirTree("/tommy");
 for(const name of ["features.py","projection.py","portable.py"])py.FS.writeFile("/tommy/"+name,await bytes("runtime/python/"+name));
 await py.runPythonAsync("import sys\nsys.path.insert(0, '/tommy')\nfrom portable import run_file");
 return py;
}
self.onmessage=async e=>{
 const {id,model,prepared,profile,mode='recommend'}=e.data;
 try{
   if(!runtime)runtime=init().catch(e=>{runtime=null;throw e});
   const py=await runtime;
   if(!["base","1k","3k","10k"].includes(model.generation)||model.file!==model.generation+".json.gz")throw Error("Modelo no válido");
   const name="/tommy/"+model.file;
   if(downloaded.get(model.generation)!==model.sha256){
     const data=await bytes("models/"+model.file);
     const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",data))].map(x=>x.toString(16).padStart(2,"0")).join("");
     if(digest!==model.sha256)throw Error("Integridad de modelo incorrecta; actualiza la página.");
     py.FS.writeFile(name,data);
     py.globals.set("clear_gen",model.generation);py.runPython("from portable import BUNDLES\nBUNDLES.pop(clear_gen, None)");py.globals.delete("clear_gen");
     downloaded.set(model.generation,digest);
   }
   py.globals.set("request_path",name);py.globals.set("generation_id",model.generation);py.globals.set("request_json",JSON.stringify(prepared));py.globals.set("request_profile",profile);py.globals.set("request_mode",mode);
   const result=await py.runPythonAsync("run_file(request_path,generation_id,request_json,request_profile,request_mode)");
   self.postMessage({id,result:JSON.parse(result)});
 }catch(err){self.postMessage({id,error:String(err.message||err).slice(0,1500)})}
};

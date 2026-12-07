import {generateCompanies} from "./engine.js";
import {makeCatalogue} from "./catalog.js";
import {trainEvolution,trainBayes,trainBandit,validateModel} from "./trainer.js";
import {runAutoBatch} from "./batch.js";
import {generateCalibratedCompanies} from "./calibration.js";
const WORKER_VERSION="2.0.0";
let runId=0,active=true,paused=false;
const wait=()=>new Promise(r=>setTimeout(r,40));
self.onmessage=async function(event){
 const msg=event.data||{};
 if(msg.type==="stop"){active=false;runId++;self.postMessage({type:"stopped"});return;}
 if(msg.type==="pause"){paused=true;self.postMessage({type:"paused"});return;}
 if(msg.type==="resume"){paused=false;self.postMessage({type:"resumed"});return;}
 if(msg.type!=="start"&&msg.type!=="validate"&&msg.type!=="auto")return;
 const thisRun=++runId;active=true;paused=false;
 self.postMessage({type:"accepted",job:msg.type,version:WORKER_VERSION});
 const allowed=()=>active&&thisRun===runId;
 const gate=async()=>{while(paused&&allowed())await wait();return allowed();};
 const progress=async p=>{
  while(paused&&allowed())await wait();
  if(allowed())self.postMessage(p);
 };
 // Real pauses take effect between generations; no GUI thread blocking.
 try{
  const opts=msg.options||{};
  const companies=opts.companies||generateCompanies(opts.companyCount||1000,opts.seed||2026);
  const catalogue=opts.catalogue||makeCatalogue();
  const callback=p=>{if(allowed())self.postMessage(p);};
  let result;
  if(msg.type==="auto")result=await runAutoBatch({...opts,companies:generateCalibratedCompanies(opts.companyCount||10000,opts.seed??2026),catalogue},callback,gate);
  else if(msg.type==="validate")result=await validateModel({...opts,companies,catalogue},callback,gate);
  else{
    const args={...opts,companies,catalogue};
    if(opts.mode==="bayes")result=await trainBayes(args,callback,gate);
    else if(opts.mode==="bandit")result=await trainBandit(args,callback,gate);
    else result=await trainEvolution(args,callback,gate);
  }
  if(allowed())self.postMessage({type:msg.type==="validate"?"validated":msg.type==="auto"?"auto-complete":"complete",result});
 }catch(error){self.postMessage({type:"error",message:String(error?.stack||error)});}
};

// Startup handshake makes legacy cached workers detectable.
self.postMessage({type:"ready",version:WORKER_VERSION,capabilities:["start","validate","auto"]});

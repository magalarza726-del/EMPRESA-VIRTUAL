import {cohort,trainAcross,recommend,recommendBest,evaluate,summarize,MODEL_VERSION} from './experiment.js';
self.onmessage=async e=>{try{const x=e.data;if(x.type==='train'){
 const firms=cohort(100,x.seed,'train'),v=cohort(100,x.seed,'validation');
 const options={days:x.days??1825,sku:6,seed:x.seed,calibration:x.calibration};
 const fit=await trainAcross(firms,x.method,options,p=>self.postMessage({type:'progress',p}));
 const rows=v.map(c=>evaluate(c,x.method,fit.model,{...options,split:'validation'}));
 self.postMessage({type:'trained',model:{method:x.method,model:fit.model,validation:summarize(rows,{bootstrap:100}),config:{version:MODEL_VERSION,source:x.calibration?.source||'synthetic',n:100,days:options.days,sku:6}}});
 }else self.postMessage({type:'result',data:x.method==='auto'?recommendBest(x.company,x.bundle,x.options):recommend(x.company,x.method,x.model,x.options)});}catch(error){self.postMessage({type:'error',message:String(error.stack||error)});}};
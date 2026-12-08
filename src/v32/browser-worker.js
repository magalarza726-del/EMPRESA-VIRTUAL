import {cohort,runFirm,evaluate,METHODS,VERSION} from './experiment.js';
self.onmessage=({data:d})=>{try{
 const opts={days:d.days,seed:d.seed,calibration:d.calibration||null,split:'test'};
 if(d.type==='train'){
  let model={method:d.method,table:{},weights:[1,1,1,1]};const firms=cohort(10,d.seed,'train');
  for(let i=0;i<firms.length;i++){model=runFirm(firms[i],d.method,model,{...opts,split:'train',training:true}).model;postMessage({type:'progress',message:'Entrenando '+(i+1)+'/'+firms.length});}
  postMessage({type:'model',model:{method:d.method,model,config:{version:VERSION,days:d.days,source:d.calibration?.source||'synthetic'}}});return;
 }
 const c=d.company,models=d.models||{},candidate=d.method==='auto'?[...new Set(['none','conventional',...METHODS.filter(x=>models[x])])]:[d.method];
 const results=[];
 for(const m of candidate){const model=models[m]?.model||{};if(models[m]?.config?.version!==undefined&&models[m].config.version!==VERSION)throw Error('Modelo incompatible: '+m);
 if(models[m]?.config?.days&&models[m].config.days!==d.days)throw Error('Horizonte de modelo incompatible: '+m);
 const scores=[];for(const add of (candidate.length>1?[121,733,1967]:[121])){const v=runFirm(c,m,model,{...opts,seed:d.seed+add}).v;scores.push(v.npv);}
 const mean=scores.reduce((a,b)=>a+b,0)/scores.length,sd=Math.sqrt(scores.reduce((a,b)=>a+(b-mean)**2,0)/scores.length);results.push({method:m,mean,sd,score:mean-.25*sd});postMessage({type:'progress',message:'Planificación '+results.length+'/'+candidate.length});}
 results.sort((a,b)=>b.score-a.score);const winner=results[0].method;
 const z=evaluate(c,winner,models[winner]?.model||{},{...opts,seed:d.seed+9973});
 postMessage({type:'result',data:{...z,ranking:results,method:winner,confirmationSeed:d.seed+9973,source:opts.calibration?.source||'synthetic'}});
 }catch(e){postMessage({type:'error',message:String(e.stack||e)});}};

import {buildProfile} from './src/v33/profile.js';
import {pairedEvaluation} from './src/v33/experiment.js';
import {runEpisode} from './src/v33/enterprise.js';
import {keepPlan} from './src/v33/experiment.js';
self.onmessage=({data})=>{try{
 const {company,synthetic=true,catalogue,plans,days,seed,workforce='fixed'}=data;
 const p=buildProfile(company,{synthetic,seed}),opts={catalogue,days,seed,workforce};
 const baseline=runEpisode(p,keepPlan(p),opts),results=[];
 for(const item of plans){results.push({name:item.name,...pairedEvaluation(p,catalogue,item.plan,{...opts,baseline})});self.postMessage({type:'progress',completed:results.length,total:plans.length});}
 self.postMessage({type:'result',results,baseline:{decisionNpv:baseline.decisionNpv,iri:baseline.iri,service:baseline.service,annual:baseline.annual}});
}catch(e){self.postMessage({type:'error',message:String(e)});}};

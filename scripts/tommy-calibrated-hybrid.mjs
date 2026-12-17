// Independent forecast / outcome simulation, same finite candidate portfolio.
import fs from 'node:fs';
import {makeCase} from '../src/v43/design.js';
import {portfolio} from '../src/scientific/reviewer.js';
import {evaluate,ARMS,SCENARIOS} from '../src/scientific/robust.js';
const [phase,ix,out,lockPath,calPath]=process.argv.slice(2),index=Number(ix);
if(!['forecast','evaluate','pilot'].includes(phase)||!Number.isInteger(index)||index<0||!out)throw Error('Bad controls');
const calibration=calPath?JSON.parse(fs.readFileSync(calPath,'utf8')):null;
if(calibration&&(!calibration.splits?.test?.profiles?.length||calibration.source!=='m5'))throw Error('Invalid M5 profiles');
const seed=calibration?518126:518026,c=makeCase({seed,split:'test',index,calibration,mode:['fixed','random','evidence-informed'][Math.floor(index/3)%3]});
const d=portfolio(c,ARMS[index%3]),days=phase==='pilot'?7:3650,request=d.request(days);
const ids=d.plans.map(p=>p.id);
const scenarios=SCENARIOS.filter(s=>['reference','demand_up','joint'].includes(s.name));
const forecast=phase!=='evaluate',seedRoot=seed+(forecast?1:2),repeats=phase==='pilot'?1:forecast?2:4;
if(!forecast){
 const lock=JSON.parse(fs.readFileSync(lockPath,'utf8'));
 if(lock.index!==index||lock.company!==c.companyId||JSON.stringify(lock.ids)!==JSON.stringify(ids)||lock.forecastSeedRoot!==seed+1)throw Error('Invalid locked decision');
}
let observedAdjustment=0;
if(forecast){
 // Reconstruct starting physical quantities from observable ERP records only.
 // If reported volume exceeds capacity, proportionally reduce the estimated true stock.
 // Keep original ERP records so forecast does not silently rewrite the observed state.
 for(const w of c.profile.warehouses){
  const rv=w.products.reduce((a,p)=>a+p.record*p.volume,0),ratio=rv>w.capacity?w.capacity/rv:1;
  for(const p of w.products){p.stock=Math.floor(p.record*ratio);observedAdjustment+=p.record-p.stock;}
  w.usedVolume=w.products.reduce((a,p)=>a+p.stock*p.volume,0);
 }
}
const times=Object.fromEntries(ids.map(id=>[id,0]));
const t=performance.now();
const results=scenarios.map(s=>evaluate(d,s,{days,repeats,seedRoot,onEpisode:(id,seconds)=>{times[id]+=seconds;}}));
const report={version:'hybrid-3',phase,company:c.companyId,index,seed,seedRoot,days,repeats,sku:c.profile.skuDistinct,workforce:d.workforce,market:c.mode,commit:process.env.GITHUB_SHA??null,request,scenarios:results,episodeSeconds:times,totalSeconds:(performance.now()-t)/1000,observedAdjustment:forecast?observedAdjustment:null,calibrationSource:c.profile.calibrationSource,calibrationSHA256:calibration?.sha256??null};
fs.writeFileSync(out,JSON.stringify(report),{flag:'wx'});console.log('TOMMY_CALIBRATED_HYBRID_SIM_OK',phase,index,ids.length,report.totalSeconds);

import fs from 'node:fs';
import {ROOTS,staticReport,networkCase} from '../src/scientific/temporal.js';
const [split,arg,out]=process.argv.slice(2),i=Number(arg),pilot=process.env.V524_PILOT==='1';
const counts={train:24,validation:12,test:18};
if(!counts[split]||!Number.isInteger(i)||i<0||i>=counts[split]||!out)throw Error('Invalid cohort');
const seed=ROOTS[i%3],block=Math.floor(i/3),sites0=[1,2,3,5,10,20][block%6],years=pilot?1:[1,3,5,10,15,20][(block+i%3)%6],business=['retail','ecommerce','wholesale'][(block+i%3)%3],workforce=['fixed','adaptive-common','contract-flex'][(block+2*(i%3))%3],market=['fixed','random','evidence-informed'][block%3];
// Choose a valid topology; the precise fallback is recorded, not silently discarded.
import {makeCase} from '../src/v43/design.js';
const raw=makeCase({seed,split,index:i,mode:market}),sites=Math.min(sites0,raw.profile.skuDistinct);
const spec={seed,split,index:i,sites,business,years,workforce,market};
const r=staticReport({...spec,root:seed+3000,repeats:pilot?1:2,forecast:true});
r.requestedSites=sites0;r.pilot=pilot;
if(split==='test'){
 const v=staticReport({...spec,root:seed+4000,repeats:pilot?1:4,forecast:false});
 if(JSON.stringify(r.request)!==JSON.stringify(v.request))throw Error('Different observable request');
 const a=new Set(r.rows.flatMap(x=>x.rows.map(y=>y.seed)));
 if(v.rows.some(x=>x.rows.some(y=>a.has(y.seed))))throw Error('Event seed overlap');
 r.evaluation={root:v.root,repeats:v.repeats,rows:v.rows};
}
fs.writeFileSync(out,JSON.stringify(r),{flag:'wx'});console.log('V524_NETWORK_OK',split,i,sites,years,r.rows.length);

import fs from 'node:fs';
import {caseDesign,caseReport,domain,DEV_SEED,FINAL_SEED} from '../src/scientific/reviewer.js';
const [mode,split,ix,out]=process.argv.slice(2),index=Number(ix);
if(!Number.isInteger(index)||index<0||!out||!['dataset','pilot','domain','domain-pilot','confirm'].includes(mode))throw Error('Invalid controls');
const r=mode.startsWith('domain')?domain(index,{pilot:mode==='domain-pilot'}):caseReport(caseDesign(split,index,mode==='confirm'?FINAL_SEED:DEV_SEED),{mode,days:mode==='pilot'?7:3650,repeats:mode==='pilot'?1:4});
fs.writeFileSync(out,JSON.stringify(r),{flag:'wx'});
console.log('TOMMY_REVIEWER_SHARD_OK',mode,split,index,r.request?.candidates.length??r.cells.length);

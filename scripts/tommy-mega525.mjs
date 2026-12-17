import fs from 'node:fs';
import {design,forecast,evaluation} from '../src/scientific/mega525.js';
import {createHash} from 'node:crypto';
const [phase,split,arg,profilePath,out,lockPath]=process.argv.slice(2),index=Number(arg);
if(!['forecast','evaluation'].includes(phase)||!out)throw Error('Invalid controls');
const profiles=JSON.parse(fs.readFileSync(profilePath,'utf8')),d=design(split,index,profiles);
let report;
if(phase==='forecast')report=forecast(d);
else {
 const raw=fs.readFileSync(lockPath),hash=createHash('sha256').update(raw).digest('hex');
 if(hash!==fs.readFileSync(lockPath+'.sha256','utf8').trim())throw Error('Decision lock file digest mismatch');
 const lock=JSON.parse(raw);report=evaluation(d,lock);
}
fs.writeFileSync(out,JSON.stringify(report),{flag:'wx'});console.log('MEGA525_CASE_OK',phase,split,index,d.library.length,d.years,d.sites);

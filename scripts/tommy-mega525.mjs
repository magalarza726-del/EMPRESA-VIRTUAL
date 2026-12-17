import fs from 'node:fs';
import {design,forecast,evaluation} from '../src/scientific/mega525.js';
import {createHash} from 'node:crypto';
const [phase,split,arg,profilePath,out,lockPath]=process.argv.slice(2),index=Number(arg);
if(!['forecast','evaluation'].includes(phase)||!out)throw Error('Invalid controls');
const profiles=JSON.parse(fs.readFileSync(profilePath,'utf8')),d=design(split,index,profiles);
let report;
if(phase==='forecast')report=forecast(d);
else {
 const lock=JSON.parse(fs.readFileSync(lockPath,'utf8')),digest=lock.lockDigest;
 delete lock.lockDigest;
 // Python writes a separate canonical hash of the complete lock; verify byte hash
 // of forecast file in Python before the evaluation call and retain lock hash.
 lock.lockDigest=digest;report=evaluation(d,lock);
}
fs.writeFileSync(out,JSON.stringify(report),{flag:'wx'});console.log('MEGA525_CASE_OK',phase,split,index,d.library.length,d.years,d.sites);

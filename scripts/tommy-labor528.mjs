import fs from 'node:fs';
import path from 'node:path';
import {experiment,COUNT} from '../src/scientific/labor528.js';
const [startRaw,countRaw,out]=process.argv.slice(2),start=Number(startRaw),count=Number(countRaw),pilot=process.env.LABOR528_PILOT==='1';
if(!Number.isInteger(start)||!Number.isInteger(count)||count<1||start<0||start+count>COUNT||!out)throw Error('Usage: start count output-dir');
fs.mkdirSync(out,{recursive:true});
for(let i=start;i<start+count;i++){
 const before=performance.now(),r=experiment(i,{pilot});
 const file=path.join(out,'firm-'+i+'.json');
 fs.writeFileSync(file+'.tmp',JSON.stringify(r),{flag:'wx'});fs.renameSync(file+'.tmp',file);
 console.log('V528_FIRM_OK',i,r.company,r.initialStaff,r.library.length,r.results.map(x=>x.arm+':'+x.selected.id).join(' '),Math.round((performance.now()-before)/1000)+'s');
}

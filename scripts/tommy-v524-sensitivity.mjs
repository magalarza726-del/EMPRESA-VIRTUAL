import fs from 'node:fs';
import {sensitivity} from '../src/scientific/sensitivity524.js';
const [method,arg,out]=process.argv.slice(2),i=Number(arg);
if(!['morris','sobol'].includes(method)||!Number.isInteger(i)||i<0||i>3||!out)throw Error('Bad controls');
const r=sensitivity(i,{method,pilot:process.env.V524_PILOT==='1'});
fs.writeFileSync(out,JSON.stringify(r),{flag:'wx'});console.log('V524_SENSITIVITY_OK',method,i,r.uniquePoints);

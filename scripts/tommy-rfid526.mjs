import fs from 'node:fs';
import {experiment} from '../src/scientific/rfid526.js';
const [idx,v,out]=process.argv.slice(2),pilot=process.env.V526_PILOT==='1';
const r=experiment(Number(idx),Number(v),{pilot,years:pilot?1:3});
fs.writeFileSync(out,JSON.stringify(r),{flag:'wx'});console.log('V526_OK',r.index,r.volume,r.results.map(x=>[x.arm,x.selected.id]));

import fs from 'node:fs';
import {design,report,SCENARIOS} from '../src/scientific/robust.js';
const [split,ix,arm,mode,out]=process.argv.slice(2),index=Number(ix);
if(!['dataset','workforce','convergence','pilot'].includes(mode)||!out)throw Error('Invalid mode');
const d=design(split,index,arm==='auto'?undefined:arm);
const options=mode==='pilot'?{days:7,repeats:2}:mode==='convergence'?{days:3650,repeats:32,scenarios:[SCENARIOS[0]]}:mode==='workforce'?{days:3650,repeats:4,scenarios:[SCENARIOS[0],SCENARIOS[1],SCENARIOS[6]]}:{days:3650,repeats:4};
const r={...report(d,options),mode};
fs.writeFileSync(out,JSON.stringify(r),{flag:'wx'});
console.log('TOMMY_ROBUST_SHARD_OK',JSON.stringify({split,index,workforce:r.workforce,sku:r.sku,mode,scenarios:r.scenarios.length,plans:r.request.candidates.length}));

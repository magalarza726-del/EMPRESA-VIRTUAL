import fs from 'node:fs';
import {analyticalOracle} from '../src/scientific/audit.js';
import {design,stress,LAB_SEED} from '../src/scientific/outcomes.js';
import {simulationSensitivity} from '../src/scientific/sensitivity.js';
const args=Object.fromEntries(process.argv.slice(2).map(x=>{const i=x.indexOf('=');if(i<1)throw Error('Use key=value');return [x.slice(0,i),x.slice(i+1)];}));
const allowed=new Set(['out','mode','days','repeats','index','trajectories','n','candidate']);
if(Object.keys(args).some(k=>!allowed.has(k)))throw Error('Unknown option');
const mode=args.mode??'audit',days=Number(args.days??30),repeats=Number(args.repeats??2),index=Number(args.index??0);
if(!['audit','stress','morris','sobol'].includes(mode)||!Number.isInteger(index)||index<0)throw Error('Invalid scope');
const options={days,repeats},out=args.out??'scientific-lab.json';
let data;
if(mode==='audit')data=[analyticalOracle(),analyticalOracle({install:true}),analyticalOracle({stock:0})];
else{
 const d=design({index});
 if(mode==='stress')data=stress(d,options);
 else data=simulationSensitivity(d,options,{method:mode,candidate:args.candidate,trajectories:Number(args.trajectories??12),n:Number(args.n??256)});
}
const report={version:'5.6-development',mode,seed:LAB_SEED,index,industrialCalibration:false,confirmatory:false,data};
fs.writeFileSync(out,JSON.stringify(report,null,2),{flag:'wx'});
console.log('TOMMY_SIMULATOR_LAB_OK',mode,out);

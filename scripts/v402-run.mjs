import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createGzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {runCase} from '../src/v402/experiment.js';
import {POLICIES} from '../src/v402/read-model.js';
const slot=Number(process.argv[2]??0),out=process.argv[3]??'v402-data',days=Number(process.argv[4]??3650),repeats=Number(process.argv[5]??2);
if(!Number.isInteger(slot)||slot<0||slot>=21||!Number.isInteger(days)||days<1||days>3650||!Number.isInteger(repeats)||repeats<1||repeats>4)throw Error('Invalid controls');
const cohort=slot<14?'replay':'fresh',start=(slot<14?slot:slot-14)*2;
fs.mkdirSync(out,{recursive:true});const file=path.join(out,'rows.jsonl'),fd=fs.openSync(file,'wx'),companies=[],totals={attempted:0,ok:0,infeasible:0};
try{for(let i=start;i<start+2;i++){const s=runCase(i,{cohort,days,repeats,write:r=>fs.writeSync(fd,JSON.stringify(r)+'\n')});for(const k of Object.keys(totals))totals[k]+=s[k];companies.push({index:i,...s});console.log('V402_COMPANY',cohort,i,JSON.stringify(s));}}finally{fs.closeSync(fd);}
const dst=file+'.gz';await pipeline(fs.createReadStream(file),createGzip({level:6}),fs.createWriteStream(dst,{flags:'wx'}));fs.unlinkSync(file);
const hash=createHash('sha256');for await(const x of fs.createReadStream(dst))hash.update(x);
const report={version:'4.0.2',slot,cohort,seed:cohort==='replay'?401026:402026,days,repeats,arms:Object.keys(POLICIES),companies,totals,sha256:hash.digest('hex'),bytes:fs.statSync(dst).size};
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(report,null,2)+'\n');console.log('V402_PARTITION_OK',JSON.stringify(report));

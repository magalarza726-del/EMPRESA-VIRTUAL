import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createGzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {makeBase,ARMS} from '../src/v401/design.js';
import {runCase} from '../src/v401/experiment.js';
const slot=Number(process.argv[2]??0),out=process.argv[3]??'v401-partition',n=Number(process.argv[4]??2),days=Number(process.argv[5]??3650),repeats=Number(process.argv[6]??2);
if(!Number.isInteger(slot)||slot<0||!Number.isInteger(n)||n<1||n>4||!Number.isInteger(days)||days<1||days>3650||!Number.isInteger(repeats)||repeats<1||repeats>4)throw Error('Invalid controls');
fs.mkdirSync(out,{recursive:true});
const file=path.join(out,'rows.jsonl'),fd=fs.openSync(file,'wx'),companies=[],totals={attempted:0,ok:0,infeasible:0};
try{
 for(let i=slot*n;i<(slot+1)*n;i++){
  const c=makeBase(i,401026,i%2===0?'fixed':'random');
  const s=runCase(c,{days,repeats,write:r=>fs.writeSync(fd,JSON.stringify(r)+'\n')});
  for(const k of Object.keys(totals))totals[k]+=s[k];companies.push({id:c.companyId,index:i,...s});console.log('V401_COMPANY',JSON.stringify(companies.at(-1)));
 }
}finally{fs.closeSync(fd);}
const dst=file+'.gz';await pipeline(fs.createReadStream(file),createGzip({level:6}),fs.createWriteStream(dst,{flags:'wx'}));fs.unlinkSync(file);
const h=createHash('sha256');for await(const x of fs.createReadStream(dst))h.update(x);
const report={version:'4.0.1',seed:401026,slot,n,days,repeats,arms:Object.keys(ARMS),companies,totals,sha256:h.digest('hex'),bytes:fs.statSync(dst).size};
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(report,null,2)+'\n');
console.log('V401_PARTITION_OK',JSON.stringify(report));

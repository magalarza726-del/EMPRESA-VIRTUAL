// End-to-end short-horizon integration test, not scientific evidence.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {METHODS,TECH_METHODS,SCENARIOS} from '../src/v32/experiment.js';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'irl-v32-smoke-'));
const run=(mode,args=[])=>execFileSync(process.execPath,['scripts/v32-tournament.mjs','--mode',mode,'--companies','10','--days','30','--shards','1','--repeats','1','--seed','91',...(args.includes('--out')?[]:['--out',dir]),...args],{stdio:'inherit',timeout:180000});
try{
 for(const method of METHODS){
  run('train',['--method',method]);
  run('combine',['--method',method,'--input',dir]);
  run('validate',['--method',method,'--model',path.join(dir,'model-'+method+'.json')]);
 }
 run('freeze',['--input',dir]);
 const selection=JSON.parse(fs.readFileSync(path.join(dir,'selection.json')));
 for(const method of [...METHODS,...TECH_METHODS])run('test',['--method',method,...(METHODS.includes(method)?['--model',path.join(dir,'model-'+method+'.json')]:[])]);
 for(const scenario of SCENARIOS.filter(s=>s.id!=='reference'))run('test',['--method',selection.champion,'--model',path.join(dir,'model-'+selection.champion+'.json'),'--scenario',scenario.id]);
 const report=path.join(dir,'report');run('report',['--input',dir,'--full-input',dir,'--selection',path.join(dir,'selection.json'),'--out',report]);
 const summary=JSON.parse(fs.readFileSync(path.join(report,'summary.json')));
 const expected=METHODS.length*8+(METHODS.length+TECH_METHODS.length+SCENARIOS.length-1)*2;
 if(summary.coverage.records!==expected||summary.coverage.years!==expected||!fs.statSync(path.join(report,'full-annual.csv')).size||!fs.statSync(path.join(report,'full-annual.jsonl')).size)throw Error('End-to-end coverage mismatch');
 console.log('V32_INTEGRATION_OK '+JSON.stringify(summary.coverage));
}finally{fs.rmSync(dir,{recursive:true,force:true});}

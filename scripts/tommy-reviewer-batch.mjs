// Resumable local/runner batches; never use final seed for training.
import fs from 'node:fs';
import path from 'node:path';
import {caseDesign,caseReport,DEV_SEED,FINAL_SEED} from '../src/scientific/reviewer.js';
const [mode,split,start,count,root]=process.argv.slice(2),lo=Number(start),n=Number(count);
if(!['dataset','confirm'].includes(mode)||!Number.isInteger(lo)||lo<0||!Number.isInteger(n)||n<1||n>10000||!root)throw Error('Invalid batch');
if(mode==='confirm'&&split!=='test')throw Error('Final cohort is test only');
for(let i=lo;i<lo+n;i++){
 const dir=path.join(root,String(i)),f=path.join(dir,'report.json');
 fs.mkdirSync(dir,{recursive:true});
 if(fs.existsSync(f)){
  const r=JSON.parse(fs.readFileSync(f,'utf8'));
  if(r.index!==i||r.split!==split||r.mode!==mode||r.seed!==(mode==='confirm'?FINAL_SEED:DEV_SEED)||r.commit!==(process.env.GITHUB_SHA??null)||r.days!==3650||r.repeats!==4)throw Error('Mismatched existing shard '+f);
  continue;
 }
 const r=caseReport(caseDesign(split,i,mode==='confirm'?FINAL_SEED:DEV_SEED),{mode,days:3650,repeats:4});
 fs.writeFileSync(f+'.tmp',JSON.stringify(r),{flag:'wx'});fs.renameSync(f+'.tmp',f);
 console.log('TOMMY_REVIEWER_BATCH_OK',split,i);
}

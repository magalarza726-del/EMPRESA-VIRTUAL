import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
const root=new URL('../historial/datos/',import.meta.url);
const file=x=>new URL(x,root), read=x=>JSON.parse(readFileSync(file(x)));
test('historial: catálogo, referencias y evidencias exactas',()=>{
 const runs=read('ejecuciones.json'), stats=read('auditoria.json'), synthesis=read('sintesis.json');
 assert.equal(new Set(runs.map(r=>r.id)).size,runs.length);
 assert.equal(runs.length,stats.runs);
 assert.equal(synthesis.checklist.length,7);
 assert.equal(read('commits.json').length,stats.commits);
 assert.equal(read('branches.json').length,stats.branches);
 const chunks=new Map();let reports=0,artifacts=0,configs=0,missing=0;
 for(const r of runs){
  if(!chunks.has(r.detail))chunks.set(r.detail,read(r.detail));
  const d=chunks.get(r.detail)[r.id];assert.ok(d,'run '+r.id);
  assert.equal(d.artifacts.length,r.artifactCount);artifacts+=d.artifacts.length;
  assert.equal(d.reports.length,r.reportCount);reports+=d.reports.length;
  if(r.config){assert.ok(existsSync(file(r.config)));configs++}
  if(r.category==='Lote CI finalizado'&&!r.reportCount)missing++;
  for(const p of d.reports){
   assert.ok(existsSync(file(p.preview)));
   const raw=gunzipSync(Buffer.concat(p.exactParts.map(part=>readFileSync(file(part)))));
   assert.equal(raw.length,p.bytes);
   assert.equal(createHash('sha256').update(raw).digest('hex'),p.sha256);
  }
 }
 assert.equal(reports,stats.reportFiles);assert.equal(artifacts,stats.indexedArtifacts);
 assert.equal(configs,stats.runsWithConfig);assert.equal(missing,stats.ciMissing);
 for(const stage of synthesis.stages)for(const id of stage.runs)assert.ok(runs.some(r=>r.id===id),'run de hito '+id);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {analyticalOracle} from '../src/scientific/audit.js';
import {design,evaluate,stress} from '../src/scientific/outcomes.js';
import {morris,sobol,simulationSensitivity} from '../src/scientific/sensitivity.js';
test('independent analytical cash, payroll, carrying cost and terminal value',()=>{
 for(const opts of [{},{install:true},{stock:0}])assert.ok(analyticalOracle(opts).passed);
});
test('Morris recovers linear coefficients',()=>{
 const r=morris(x=>2*x[0]-3*x[1],2,{trajectories:8});
 assert.ok(Math.abs(r.effects[0].mu-2)<1e-10);assert.ok(Math.abs(r.effects[1].mu+3)<1e-10);
 assert.ok(r.effects.every(x=>x.sigma<1e-10));
});
test('Sobol identifies one active variable and constant response',()=>{
 const r=sobol(x=>x[0],2,{n:2048});
 assert.ok(Math.abs(r.indices[0].total-1)<.12);assert.equal(r.indices[1].total,0);
 assert.ok(Math.abs(r.indices[0].first-1)<1e-10);assert.ok(Math.abs(r.indices[1].first)<.12);
 assert.equal(sobol(()=>2,2,{n:8}).indices[0].total,null);
});
test('paired stress outcomes are deterministic, audited and keep is available',()=>{
 const d=design({index:0}),opts={days:3,repeats:2};
 const a=evaluate(d,{},opts),b=evaluate(d,{},opts);assert.deepEqual(a,b);
 assert.ok(a.ranking.some(p=>p.labels.includes('keep')&&p.delta===0));
 const s=stress(d,opts);assert.equal(s.scenarios.length,9);assert.ok(s.scenarios.every(x=>x.regretWithinFixedPortfolio>=-1e-8));
});
test('small actual sensitivity pilot is finite and has auditable outcomes',()=>{
 const s=simulationSensitivity(design(),{days:3,repeats:1},{method:'morris',trajectories:2});
 assert.equal(s.result.evaluations,18);assert.ok(s.ledger.every(x=>Number.isFinite(x.delta)));assert.equal(s.factors.length,8);
});

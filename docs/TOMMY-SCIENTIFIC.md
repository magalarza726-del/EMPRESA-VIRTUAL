# Tommy V5.1–V5.5 scientific development

Status: experimental implementation, not a new trained release. Original 1K/3K/10K MEGA paused by request; do not launch it automatically. Preserve runs 48849037256 and 49354880418 and all original artifacts. Base is frozen V4.2. No industrial calibration claim.

## Implemented modules
- V5.1 /api/explain: actual frozen model predictions, ranking replay, every candidate's explicit exclusion filters, input and model-config digests, grouped permutation Shapley estimates relative to keep features; not TreeSHAP, not causal, not a realistic intervention. Keep is forced by decision rule, its raw counterfactual prediction need not be zero. Export JSON locally. No company input is uploaded.
- V5.2 /api/stress: nine actual prepared-input scenarios, fixed generation/profile, same prediction engine, invalid scenarios and warnings reported. These are changes in predicted decisions, NOT observed performance under stress.
- V5.3 glass.py: three depth-4 trees, fit train, select risk policy only on validation, freeze, verify provenance and hashes before confirm on test; rules in signed-log units; normalized targets and calibration diagnostics. Manual/keep comparators. Supports 1K and 3K initially; no model published or trained by default. --omit accepts feature groups for planned ablations; predeclare them.
- V5.4 evidence.py: generated dictionary of fields and compact projection, unverified values explicitly null. Parameter-by-parameter empirical source audit remains open.
- V5.5 technical CI: old and new unit tests, bounded pilot and documentation. A successful CI is software verification, not empirical validation.

## Commands
From checkout, python -m pip install -r v4/requirements.txt
python tommy/server.py --models-root models
python tommy/evidence.py --out evidence.json
python tommy/glass.py fit --root DATASET --generation 1k --out glass-frozen
python tommy/glass.py confirm --root DATASET --frozen glass-frozen --out glass-test

## Preregister before resuming
1. Freeze simulator source, source catalog, seeds, scenarios, labels, loss definitions, confidence intervals and primary normalized regret. Explicitly label all simulation assumptions.
2. Validate physical/cash invariants against hand-computed small deterministic cases. Audit common random numbers and no hidden-state inputs.
3. Compare Base, HGB, Extra Trees, committee, Glass, manual and keep on identical fresh firms, not previous test reused for tuning. Use cluster bootstrap by firm, report worst groups, tails, feasibility score calibration, service, runtime and bytes. Reserve final holdout not used for model redesign.
4. Stress outcomes, not just predictions: independent simulator variants, out-of-region and out-of-sector holdouts, correlated parameter shifts, stock/demand shocks, missing/noisy observations, sensitivity to seed count and horizons; run once protocol is frozen. Global Morris/Sobol require explicit distributions and dependence assumptions; do not run on unvalidated arbitrary bounds as industrial evidence.
5. Parameter evidence: manufacturer nominal throughput is not inventory accuracy. Collect LATAM quotes, measured time, paired ERP/physical counts, errors and operational cost, uncertainty and provenance. Historical V2 PDF p1 vs p2 metrics require source reconciliation; do not assume weighting explains difference.
6. Perform external validation of mechanisms with independent industrial data and prospective pilots. Separate claims about simulation prediction and actual causal effectiveness. Sequential optimal replacement remains outside current selector.
7. Publish model cards, hashes, reproducible environment and precise simulator equations. Do not claim novel method without literature comparison.

## Limits
No real firm outcomes, no calibrated probability guarantee, no universal optimal technology. Grouped attributions use hybrid feature states and may be correlated; use stress inputs to examine feasible interventions. No graphical tree viewer, global sensitivity execution, industrial field study, or Pages promotion yet. Do not reuse test results to select future methods.

## Actual tree paths and common independent benchmark
The economic tree trace reconstructs actual fitted predictions and checks numerical parity. For HGB it includes initial value and every tree leaf contribution; for forests the average. Values and thresholds use transformed model units. The JSON report provides the full route, not a simplified causal explanation.
Reserve seed 54026 for the independent common holdout, never use it to tune. Use scripts/v43-generate.mjs with --splits test --seed 54026 --days 3650 --repeats 2 (and explicit preregistered counts, modes, workforce). Audit each raw shard. No such simulation is started by this branch.
python tommy/benchmark.py --root FRESH_RAW --models models --glass glass-frozen --out common-test
Reports paired bootstrap intervals by company, tail regret, subgroups, calibration, baselines, model/decision identities. Glass ablations are separate frozen models. A minimum of 20 firms is only exploratory; target at least 200 and preregister sample size.

## V5.6 simulator verification and sensitivity
The new src/scientific modules do not alter the historical engine or frozen labels. Independent deterministic oracles calculate payroll, stock carrying cost, acquisition/training cash flow, discount and terminal asset/inventory value by hand-equivalent formulas; additional invariants verify accounting, continuity and physical bounds. The historical zero-demand convention is inconsistent (episode service=1; annual service=0); it is documented, not silently changed in the historical engine. Report such periods separately before future retraining.

The lab evaluates nine stress scenarios over a fixed subset of actual plans (keep, manual, barcode, RFID handheld, drone RFID when present), using common event seeds and the original engine. Stress reports compare the reference-best plan with the best of that fixed portfolio under each scenario; not the global optimum or Tommy's own predictive performance. An infeasible plan falls back to keep with zero incremental benefit, a modeling assumption. Monitoring multiplier applies to monitoring terms where the engine implements it; not necessarily all lifecycle cost. Morris and Jansen Sobol use eight independent uniform exploratory controls (including accuracy, latency and an unanticipated permanent demand shift). The response is the locked plan's incremental decision NPV. If keep wins, response is constant and Sobol indices are undefined; choose another candidate explicitly for diagnostic sensitivity. Negative/out-of-range finite Sobol estimates are not clipped. CI runs only tiny pilots; not reliable sensitivity estimates, not the MEGA.

Commands:
    node scripts/tommy-scientific-lab.mjs mode=audit out=audit.json
    node scripts/tommy-scientific-lab.mjs mode=stress days=30 repeats=2 out=stress.json
    node scripts/tommy-scientific-lab.mjs mode=morris days=30 repeats=2 trajectories=12 out=morris.json
    node scripts/tommy-scientific-lab.mjs mode=sobol days=30 repeats=2 n=256 out=sobol.json
    node scripts/tommy-evidence-inventory.mjs parameter-inventory.json

Use candidate=<candidate ID from stress report> to lock a plan; longer horizon and more repetitions are explicit user-run experiments. No 1K/3K/10K workflow auto-starts. Numerical reference defaults are listed by equipment with provenance; historical source anchors retained separately, not conflated with calibrated priors. Collect independent LATAM measurements before assigning field-validation grades.

To evaluate Tommy itself under actual outcomes, produce a stress report with days=3650, then:
    python tommy/model_stress.py --report stress.json --models models --generation base --out model-stress.json
The frozen selector receives the reference observable case and a fixed candidate portfolio. The locked recommendation is evaluated under all shocks; abstention uses keep and is reported separately from the ungated first candidate. The command rejects short-horizon pilots. Demand perturbation changes actual demand from day 0 without recomputing ERP replenishment thresholds. No test cohort is used for this development lab.

## V5.7 field evidence ingestion
The audit accepts real measurement sessions after a declared protocol. Use data/tommy-field-measurement-template.json as the schema example (synthetic demo only). Each row is one independent audit session with truth and observed quantities, covered locations, elapsed and operator time, optional registration latency and matched unique-ID confusion counts. Record the equipment model, granularity, region, condition stratum, source reference and pseudonymous firm/site IDs. Calibration and external validation must be disjoint by firm. Report equal-firm estimates with firm-cluster bootstrap intervals when at least five firms contribute (still exploratory for small samples). Do not treat these estimates as calibrated probabilities or causal effects.

    python tommy/calibration.py --input measurements.json --out measurement-audit.json

Use data/tommy-cost-quote-template.json for collecting actual LATAM hardware/integration/training/maintenance/tag quotes. It is a collection template only, not an imported calibration dataset. No automatic update of simulator priors. A researcher must map each measurement to the corresponding physics parameter and approve its scope, distribution and uncertainty, then freeze those values before an independent validation. Never mark synthetic demo rows as measured data.

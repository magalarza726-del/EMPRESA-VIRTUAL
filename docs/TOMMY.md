# Tommy V5.0 — EMPRESA-VIRTUAL
Local research application, not a validated industrial or financial decision service.

## Four independent model releases
- Tommy Base: V4.2, run 48804555555, artifact v5-final-integration.
- Tommy 1K: 1,000 companies (600/200/200 train/validation/test).
- Tommy 3K: 3,000 cumulative companies (1,800/600/600).
- Tommy 10K: 10,000 cumulative companies (6,000/2,000/2,000).
Three simulation streams start together after preflight: waves 00–04, 05–14, and 15–49; 200 companies per wave, 100 two-firm shards. The streams ADD 1,000, 2,000 and 7,000 firms respectively. The 3K and 10K training/confirmation steps wait for earlier waves; no 14,000-company duplication. Max parallelism is 8, 8 and 12 per stream; actual shared account capacity may be lower. Each shard retains all feasible and infeasible attempts, annual histories and original audit manifests; all 3 market modes, 2 paired event seeds, 3 warehouses, 10–500 SKU and 10-year horizon. Raw and packed artifacts have 90-day requested retention, subject to repository policy. Standard GitHub-hosted runners on this public repo are intended; actual quotas, storage and throughput remain uncertain. Re-run failed jobs in the same run when possible. Workflow max duration 35 days; if interrupted after partial completion, an explicit recovery run is required. Do not discard raw artifacts before archiving.

## Scientific design
Seed 43026, split-specific seeds and deterministic firm identity; 60/20/20 within every wave. No company or variable equipment may cross splits. Fixed reference catalogue intentionally shared. The correction to incumbent age avoids saturation at high indices. Original simulator preserved otherwise. Two fixed learner families (histogram gradient boosting and Extra Trees) and equal-weight committee, not the identical 16-model architecture of Base. Compact projection of observable features; 16 plans per training market at most (keep, best feasible, stratified feasible/infeasible random sample with inverse-inclusion weights, equal company weighting); every training company participates. Full unsampled candidate sets for validation and test. All raw simulated plans retained. This bounded training approximation is not equivalent to training on all plan rows. All three milestone generations use the same architecture and projection. Compare frozen default policies across 1K/3K/10K on identical new test firms: 200, 400 and 1,400 newly reserved firms; cumulative test reports 200/600/2,000. No test-based retuning. Base is comparable in the UI, but not yet benchmarked on the compact new cohorts because it uses the older feature encoder; raw records permit a later comparison. Development feasibility rate <=1%, service violation budgets 0/5/10%; retain V4.2 confirmation gates. Risk budgets are cohort-level observed rates, not per-company calibrated probabilities. Gate failure is review_required, not a recommendation. No claims about population technology shares or real-world validation.

## Run locally (Windows/Linux/macOS)
Install Node 22 and Python 3.11, unzip the tommy-v5-app artifact or clone the development/tommy-v5 branch.
```
python -m pip install -r v4/requirements.txt
python tommy/server.py --models-root models
```
Open http://127.0.0.1:8765. Load a synthetic example or an actual company JSON matching the existing V4.2 schema. Select a generation and risk profile, or compare all installed generations. Results can be exported to JSON. Missing generations remain unavailable, no placeholder predictions. Automatic mode uses the latest installed model with passing confirmation for the chosen profile. The app is local only and stores no user company data server-side beyond request processing. It is not yet a polished guided input form or production web deployment.

## Update models without reinstalling
Download and extract the trusted GitHub Actions artifact as it becomes available. For Base use the extracted V4.2 package:
```
python tommy/install_model.py --generation base --source /path/to/v5-final-integration --models-root models
python tommy/install_model.py --generation 1k --source /path/to/tommy-model-1k --models-root models
```
Use 3k or 10k for later milestones. Or authenticate GitHub CLI and invoke:
```
python tommy/sync_models.py --run-id MEGA_RUN_ID --models-root models
```
Refresh the model list in the browser. Never import arbitrary joblib files; checksums establish integrity, not origin/authenticity. Review-required profiles can be compared for research but recommended remains null. No future episodes are simulated when recommending.

# EMPRESA-VIRTUAL V3.2: laboratorio empresarial de diez años

- [Historial científico V1.0–V5.30 (GitHub Pages)](https://magalarza726-del.github.io/EMPRESA-VIRTUAL/historial/)
- [Cierre científico y conclusiones](docs/CIERRE-CIENTIFICO.md)

- [Nuevo laboratorio V3.2](https://magalarza726-del.github.io/EMPRESA-VIRTUAL/v32.html)
- [Metodología, hipótesis y reportes](docs/V32.md)
- [V3.1 conservada](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/tree/archive/v3.1-audit)
- [GitHub Actions](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions)

La V3.2 es experimental: 10–500 SKU, tres almacenes, 3.650 días, gestión laboral, 16 políticas y 23 referencias tecnológicas. Las ejecuciones automáticas son pilotos; el torneo completo es manual y está condicionado a validación. Los resultados no son predicciones industriales.

---

# EMPRESA-VIRTUAL v3.0 — Inventory Research Lab

**Dynamic inventory technology optimization (experimental, default horizon: 1,825 days / five years):** three stateful warehouses, technology trials and installation/removal, information-limited policies, paired financial/IRI evaluation and calibration adapters. Start at https://magalarza726-del.github.io/EMPRESA-VIRTUAL/ . See [v3 methodology](docs/V3.md). The previous v2.1 is preserved at [legacy.html](legacy.html) and branch archive/v2.1.

The current research is a computational prototype, not a field-validated industrial product. Historical sales are proxies and empirical calibration is explicitly recorded by the workflow; simulated IRI/costs are not real observations.

---

## Preserved v2.1 documentation

# Inventory Research Lab — EMPRESA-VIRTUAL v2.1.0

Research lab for choosing inventory monitoring technologies under inventory record inaccuracy (IRI).

**Web (once GitHub Pages deployment is active):** https://magalarza726-del.github.io/EMPRESA-VIRTUAL/

## Included
- Responsive Spanish dashboard with eight workspaces
- 1000 reproducible synthetic company profiles (600 train, 200 validation, 200 test)
- Local CSV sales history imports and editable catalogue of 24 technology configurations
- Seven technology dimensions: frequency, accuracy, latency, coverage, granularity, correction, cost
- Physical vs recorded inventory, stockouts, demand, receipts, transaction mistakes, shrinkage, delayed correction and cost accounting
- Comparisons: no monitoring, manual, cycle counts, RFID, fixed cameras, hybrid
- Explainable evolutionary learning, Beta-binomial Bayesian technology calibration and contextual bandit learning
- Live formulas, coefficients, ranking, holdout testing, CSV/JSON/Markdown exports
- Browser Web Worker training; Node batch training; automated tests; GitHub Pages workflow

## Autonomous search across 1000 companies

Click **Investigación IA → Lote automático (1000 empresas)**. The four agents autonomously search individual and hybrid technologies, taking budget into account. Training uses 600 profiles, whole-cohort validation uses 200, and exactly 200 held-out test companies are evaluated only after the best model is selected. An auditable export includes **1000 per-company rows**. The interface shows progress and a validation ranking and allows downloading the full dataset. The default is a bounded number of SKU per company for affordable computation.

To run independently of the browser:

    npm run batch:auto

Or change the horizon/size:

    npm run batch -- --mode auto --generations 5 --scenarios 10 --days 90 --sku 64 --companies 1000 --output auto-1000.json

A batch with fewer than 1000 companies is intentionally rejected in scientific full-cohort mode. The optimization phase can use subsets of training profiles for efficient exploration, but final validation covers all 200 and final champion evaluation covers all 1000. This does NOT mean all products in very large companies are simulated unless the SKU cap is increased accordingly.

## Version 2.0: 10,000 synthetic companies and scientific PDF
- **10,000 simulated profiles** (6,000 training, 2,000 validation, 2,000 test); do not treat them as 10,000 observed companies.
- **Empirical calibration limited to enterprise-size distribution** from official U.S. Census SUSB 2022 aggregate firm counts. Medium and large classes are deliberately oversampled for subgroup testing; `populationWeight` adjusts headline means. SKU, demand, IRI, wages, costs, and lead time remain synthetic.
- **Paired profit and IRI outcomes** compared against no extra monitoring, bootstrap confidence intervals across firm-size strata, win/loss rates, and summaries by company size and sector.
- **Multi-page PDF report** generated in browser or Node from actual experiment outputs; CSV and JSON remain available.
- **Technology provenance audit** for all seven factors on 24 configurations. Read-throughput and capability documented by vendors do **not** imply universally valid physical-count accuracy. All numeric costs, latency and coverage values are unvalidated until field measurements are imported.
- **Audit trial import** estimates site-specific sensor accuracy, coverage, latency and intervals from field observations. Does not silently overwrite simulation parameters.
- **Large runs use IndexedDB**, not browser localStorage. GitHub Pages remains static and does not run training after the tab closes.
- **Run independently with Node:** `npm run batch:auto`, or customize with `npm run batch -- --mode auto --generations 5 --days 90 --sku 64 --companies 10000 --output research.json`.

### Evidence and calibration
The [U.S. Census SUSB 2022](https://www.census.gov/programs-surveys/susb/data/tables.html) publishes employer-firm size statistics. Rossmann, Walmart M5, Corporacion Favorita and UCI Online Retail II publish sales data for a small number of retailers/chains; they are **available for local import, not bundled or fitted** to these 10k company profiles. Site-level technology specs require physical audit data for a numerical validation. See [research methodology](docs/METHODOLOGY.md) and [GS1 guidance](https://support.gs1.org/support/solutions/articles/43000734154-does-rfid-work-around-metal-and-water-) for details.

## Start locally

Requires Node 20+ for tests and batch mode. Web app itself has no build dependencies.

    npm run serve
    npm run check
    npm test

Open http://localhost:8080

For long batch experiments:

    npm run batch -- --mode evolution --generations 30 --scenarios 10 --days 90 --sku 24 --output training.json

Or choose --mode bayes / --mode bandit. Use --test for final test evaluation once the model is frozen.

## GitHub Pages

The CI workflow tests and publishes the static site on main. If the initial deploy requires manual configuration, set Settings > Pages > Build and deployment > GitHub Actions and rerun the workflow. Pages cannot execute persistent Python processes; in-browser training ends when the page closes.

## Scientific caveats

**The 1000 profiles are synthetic, not 1000 actual company records.** Technology prices, sensor accuracy and IRI error rates are explicit scenario assumptions. Imported historical sales do not determine hidden inventory losses or actual technology capabilities. The browser and Node trainers share exactly the same simulation engine. This v1.2.0 is a functional research prototype, not a field-validated industrial decision product.

The contextual bandit is light RL; it is not full deep RL. The Bayesian selector uses audited synthetic calibration samples and is not a POMDP. All results require external validation before application to real businesses.

See docs/METHODOLOGY.md.

## Structure

- src/engine.js — synthetic profiles and operational state transitions
- src/catalog.js — editable technologies and constraints
- src/selection.js — explainable technology selection
- src/trainer.js — learning methods and holdout evaluation
- src/batch.js — four-agent tournament and 1000-company complete batch sweep
- src/worker.js — browser worker training
- src/app.js and index.html — interface and charts
- src/data.js — imports and exports
- scripts/train.mjs — Node batch runner
- tests/core.test.mjs — reproducibility tests
- docs/METHODOLOGY.md — scientific definitions and limits

MIT license. December 2026.

## Large distributed scientific stress experiment — v2.1

A separate GitHub workflow .github/workflows/mega-stress.yml first selects a champion using 10,000 synthetic firms (6,000 training, 2,000 validation, 2,000 untouched test). It then freezes the selected model, and eight GitHub Actions jobs test the same held-out 2,000 firms across **12 stress scenarios × 2 independent simulation seeds × 365 days × up to 96 SKU per firm**. Each evaluation matches a no-monitoring baseline using the same scenario and random-seed schedule. This tests the frozen policy's robustness, not additional model training.

Scenarios: reference; 20% and 5% error rates; 5× and 12× labor; 70% reading accuracy; 50% coverage; 5-day reconciliation lag; 20% shortage penalty; 6× monitoring cost; combined adverse; double error.

**Scale**: up to 48,000 paired enterprise × scenario × seed evaluations on the untouched test set, with two operational policies per evaluation. At 365 days and up to 96 SKU each, the theoretical workload reaches ~3.36 billion simulated SKU-day policy updates. Actual counts depend on completion.

**GitHub limits are time-based**: hosted jobs have a 6-hour maximum. The mega workflow budgets 315 minutes for computation and reserves time for artifact upload per 345-minute job; shards write checkpoints, report actual rows and mark incompleteness explicitly. Eight shards (max four concurrent) are a practical high-load study, not an absolute GitHub platform maximum.

**Realistic audit-cost stress test**: hands-on counting consumes minutes per SKU, setup time per visit, wages and finite shared daily staff capacity. Error rates, shrinkage, labor, monitoring equipment cost, reading accuracy, coverage, delay and stockout penalties can be stressed separately. All are scenario assumptions, not field-derived numeric sensor benchmarks.

The automated report artifacts are mega-resumen.csv, mega-resumen.json and mega-resumen.md, with coverage and paired financial/IRI statistics for each stress scenario. The initial frozen model and baseline tournament PDF/CSV are downloadable separately.

**Caveat**: all companies and IRI/cost inputs remain synthetic except the public aggregate enterprise-size proportions described earlier. Do not use the held-out test results to re-tune model weights without reserving a new test set.

### v3.1 audit
New five-year protocol: stable exposure-normalized economic score, paid exception counts, cash reconciliation, bounded trials, fresh synthetic cohort (2031). See docs/V3.md. Previous five-year tournament preserved on archive/v3.0-five-year. Old models incompatible with new policy.

# Inventory Research Lab — EMPRESA-VIRTUAL v1.0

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

**The 1000 profiles are synthetic, not 1000 actual company records.** Technology prices, sensor accuracy and IRI error rates are explicit scenario assumptions. Imported historical sales do not determine hidden inventory losses or actual technology capabilities. The browser and Node trainers share exactly the same simulation engine. This v1.0 is a functional research prototype, not a field-validated industrial decision product.

The contextual bandit is light RL; it is not full deep RL. The Bayesian selector uses audited synthetic calibration samples and is not a POMDP. All results require external validation before application to real businesses.

See docs/METHODOLOGY.md.

## Structure

- src/engine.js — synthetic profiles and operational state transitions
- src/catalog.js — editable technologies and constraints
- src/selection.js — explainable technology selection
- src/trainer.js — learning methods and holdout evaluation
- src/worker.js — browser worker training
- src/app.js and index.html — interface and charts
- src/data.js — imports and exports
- scripts/train.mjs — Node batch runner
- tests/core.test.mjs — reproducibility tests
- docs/METHODOLOGY.md — scientific definitions and limits

MIT license. December 2026.

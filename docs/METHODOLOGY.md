# Research methodology — Inventory Research Lab 1.0

## Scope
Compare monitoring technologies under inventory record inaccuracy while replenishment continues to use the **recorded stock**, not a Bayesian-optimal hidden-state controller.

## Observable and hidden state
For each simulated product i at time t, actual stock I(i,t) is hidden from the decision agent; recorded stock R(i,t) is known. Orders, sales and warehouse events can modify both. Shrinkage and transaction errors may modify only one. The simulator knows true stock for evaluation and controlled correction observations.

The error measure is IRI-MAE = mean across SKU and time of absolute value |R-I|. End-of-horizon net error is tracked separately because positive and negative errors can cancel.

## Observation model
Each technology specifies frequencyDays, accuracy probability, latencyDays, coverage probability, granularity, correction mechanism and cost dimensions. Case and pallet observations quantize physical units; reading a pallet does not imply knowing the individual contents. Scheduled correction applies the observed discrepancy relative to the record at measurement time after its simulated delay, not a stale absolute snapshot.

## Operational model
Products have stochastic nonnegative demand, seasonality, supplier lead-time, receipt errors, stockouts, returns, losses, and a record-driven order-up-to policy. Revenue minus procurement, holding, shortage, monitoring, correction, and shrinkage costs is the synthetic economic result. Investment is charged over the evaluation horizon as capex*days/365, while budget feasibility uses full capex and fees.

## Learning methods
- Evolution: interpretable linear utility on 12 normalized features, with crossover/mutation, selection by training score and model retention by validation score.
- Bayes: Beta-Binomial calibration of technology reading accuracy using synthetic audited samples; approximate economic technology scoring. No perfect hidden inventory access during deployment.
- Bandit: contextual action-value updates among fixed monitoring alternatives. This is a contextual bandit, **not** a full RL/POMDP inventory controller.

## Training, validation, test
Synthetic profiles generated from the same seeded generator are deterministically divided 60/20/20 using modulo-10 profile index. Model training uses train, selection uses validation, and test is reserved for after model freeze. This split does not establish cross-company external validity; separate empirical source groups and out-of-domain tests are needed for publication.

Simulation comparisons use common seeds. Reported 95% normal approximation intervals across profiles are not real-world confidence guarantees.

## What is missing from empirical calibration
No packaged vendor quotations, sensor benchmarks, or 1000 authentic company histories. All technology parameters are **illustrative**, not measured. CSV sales histories may be locally imported, but IRI, shrinkage, lead times and budgets remain simulated unless measured separately.

## Limits
- Simplified one-location state per SKU rather than spatial multi-echelon logistics.
- Incomplete physical compatibility; no RF ray tracing, detailed computer vision or robot path planning.
- SKU simulation limit explicitly caps computational work; outcomes refer only to simulated SKU sample.
- No external server or persistent training when browser is closed.
- Bayesian expected-value method is approximate, not a rigorous solved POMDP.
- Technology-learning policies may overfit the simulator; results cannot be asserted as validated managerial recommendations.

## Steps toward publishable evidence
1. Acquire anonymized ERP transaction, receipt and audited count data.
2. Estimate shrinkage and transaction error processes by product, store and time.
3. Measure technology read accuracy, correction performance, latency and effective coverage in controlled field trials.
4. Calibrate simulation parameters on training businesses only.
5. Test generalization by sector, scale and time, using unseen companies.
6. Report equal-budget baselines, multiple seeds, sensitivity, confidence intervals and methodological limits.

## Academic context
DeHoratius, Mersereau & Schrage (2008), Retail Inventory Management When Records Are Inaccurate.
Kök & Shang (2007), Inspection and Replenishment Policies for Systems with Inventory Record Inaccuracy.
Salehi Shahrabi (2023), A quantitative analysis of inaccuracy inventory reducing in multi-period mode: Comparison between RFID and inventory counting.

These academic sources motivate research questions. They are NOT the source of our illustrative parameters.

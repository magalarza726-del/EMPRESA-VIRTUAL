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


## Model corrections — v1.1 (December 2026)

- Economic profit deducts cost of goods sold (COGS), not every procurement outflow. Purchases remain a separately reported cash-flow item; this avoids treating unsold purchases as consumed expenses or initial stock as free sales. The end-of-period inventory is reported as an asset, not extra profit.
- Stochastic demand, receipt registration, returns, shrinkage, and lead-time random draws have independent deterministic streams per SKU, reducing artificial differences between policy simulations.
- Monitoring coverage is now **persistent per technology and SKU** to represent structural blind spots, not an independent new random chance every day. This avoids unrealistically reaching 100% of the warehouse with limited-coverage sensors.
- Zero-day latency applies at the end of the same simulated day. Later observations supersede older pending corrections, with stale corrections discarded.
- Case and pallet observations preserve unknown partial-pack quantities from the record rather than converting all quantities to a multiple of pack size. This remains a simplification and can preserve residual IRI.
- Specified technologies can reduce transaction errors through an illustrative preventive efficiency (currently pick-to-light, equipped forklift, and barcode gate). These assumptions are editable in code and are **not empirically calibrated**. Location-only systems without prevention or reconciliation are still a tracking reference, not equivalent to a physical count.

- Stationary sensors retain structural blind spots; rotating cycle-count audits move their observed cohort each session. As configured, repeated auditing can cover the entire catalogue over time without implying full coverage at each visit.
- Two different accuracy indicators are reported: `detectionAccuracy` (nominal classification/read success) and `countAccuracy` (fraction of observations exactly equal to physical quantity after granularity). They are not interchangeable.
- Non-corrective technologies with explicit prevention of transaction errors are now eligible for technology selection; they are not credited with correcting previously accumulated IRI.


## Autonomous 1000-company batch tournament (v1.2)

The full-cohort mode **does not** simply sample eight companies and claim 1000 were evaluated. It generates 1000 synthetic profiles, holds out 200 test profiles, and uses 600/200/200 disjoint cohorts. Four independent agents search autonomously for monitoring policies: evolutionary interpretable scoring, approximate Bayesian scoring, a contextual bandit, and an additional budget-constrained hybrid-portfolio search. The portfolio explorer tries single technologies and selected pairs and learns distinct combinations for company contexts. Its search uses only training companies; it does not see validation or test labels while fitting.

Exploration may sample the 600 training profiles within individual generations to keep optimization practical on one computer. **Then every finalist is scored on all 200 validation companies**. Only the validation winner (including the zero-monitoring strategy) is evaluated on **all 600 training, all 200 validation and all 200 test companies**, producing one auditable row per company. The 200-company test cohort is read only after the winning model is frozen. This separation prevents the test from influencing model selection. The run reports the actual number of companies and the cap on simulated SKU per company, so **1000 companies does not mean every SKU in each company is individually simulated**.

A trial on test data is a one-time out-of-sample estimate; it should not be used to retune weights. The batch provides a comparative result under the chosen synthetic simulation assumptions, **not** a validated global optimum, a full POMDP, or empirical evidence from real firms. An expensive physical simulator is deliberately not included in browser training.

The web performs this job in a Web Worker while the tab remains open; the Node CLI runs the same algorithm without a browser. Use `npm run batch:auto` or `npm run batch -- --mode auto --generations 5 --days 60 --sku 24 --companies 1000 --output auto-1000.json`. Reports include per-company policy selection, cost/performance statistics and full 1000-record split membership.


## Version 2.0 — empirical calibration boundaries and stronger validation

- **Population**: 10,000 synthetic operational enterprise profiles. An actual data anchor is the U.S. Census Bureau 2022 SUSB aggregated size distribution, *not* IRI observations. Sample 45% small / 35% mid / 20% large to ensure enough firms for subgroups and use poststratification weights to compare to the public employment-size aggregates. No employee-count, SKU, wage, real sales history, actual IRI or installed tech prices are gathered from individual firms.
- **Experiment**: 6,000 train / 2,000 validation / 2,000 test. Four AI strategies search on training subsets; whole validation cohort ranks models with size weights. The final model is frozen before 2,000 test profiles are evaluated, and paired baseline comparisons are recorded for every enterprise. Initial experiments simulate up to a user-specified SKU cap per firm; never interpret as full inventory modeling without raising that cap.
- **Metric improvements**: profit delta, baseline MAE IRI, treatment IRI, IRI delta, service-level change, dollar cost and percent profit gain with size-weighted and unweighted results. Firm-stratified bootstrap confidence intervals use 240 resamples; Wilson confidence interval covers the proportion of simulated firms with positive gains. These do *not* quantify model specification error or extrapolation to real companies.
- **Technologies**: 24 configurations x seven fields, each with evidence status and citations. Read performance and identification features from GS1/Impinj/Zebra do not imply a universal physical inventory count accuracy. Values remain scenario assumptions until the user imports independent blind physical counts, eligible SKU coverage, observation and ERP timestamps, correction audit and quotes. Site-trial estimates are explicitly not automatically propagated to hypothetical other facilities.
- **External sales sources**: Rossmann, M5 Walmart, Favorita and UCI Online Retail II are candidate datasets for future data-demand fitting, not 10,000 real company records and not incorporated into current synthetic demand generation.
- **PDF report**: genuine multi-page PDF generated client-side or Node from full result set, contains validation methodology, paired baseline metrics, uncertainty, subgroup breakdown, chosen portfolios and data provenance. Node CLI also writes CSV and JSON.
- **Open research validity**: the numerical experiment is an internal simulated validation, not field/industry validation. Need independent ERP-count audit samples, multiple seeds, external source groups, treatment of packaging and warehouse geometry and device-specific trials before publishing recommendations.

## v2.1 sensitivity protocol: bounded audit labor and robust policy selection

To correct strong optimism in the original 365-day/50-SKU synthetic experiment, human monitoring observations now charge per-item counting time, visit setup, wages and finite daily team-hour capacity shared by manual techniques. Devices that automate inventory acquisition incur distinct setup/cost assumptions. These are hypothesis parameters and cannot be labeled empirical calibration.

Stress factors include transaction error, shrinkage, labor cost, monitoring cost, measurement accuracy, physical accessibility, observation-to-ERP latency, and stockout penalties. Across every company/scenario/seed, the AI-selected policy is compared with a zero-monitoring policy with matching stochastic random streams.

A single winner is selected on 6,000 training and 2,000 validation company profiles, and then frozen. All eight stress shards partition the 2,000 synthetic held-out companies and examine 12 scenarios and two independent seeds. Maximum nominal workload is 48,000 paired comparisons and 365 × 96 SKU-days per simulated policy, subject to five-hour-fifteen-minute time budgeting.

All shard coverage, sample sizes, non-completed work and confidence intervals are reportable. There are no empirically validated universal sensor accuracy, count coverage, latency or cost parameters; a 10,000-firm experiment does not create 10,000 real firm histories.

Residual structural weaknesses still include ERP truncation at zero, incomplete facility geometry, independent SKU modeling and chosen shortage penalties. Even a huge Monte Carlo sample cannot remove model bias.

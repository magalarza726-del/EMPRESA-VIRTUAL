# Tommy Scientific V5.15 — cumulative reviewer protocol

## Scope and preservation
This branch accumulates V5.1–V5.9, then implements V5.10–V5.15. Frozen Base, V5.8 results and the separate V5.9 workflow are unchanged. No automatic deployment to Pages or restart of MEGA 1K/3K/10K. All new experiments are synthetic. No empirical industrial validation is claimed.

## V5.10 common competitor benchmark
One restricted but broad portfolio per company: keep, one R2 single-site plan per available/compatible reference, handheld R4 and handheld+drone pair if available. Identical candidate and outcome groups for keep, manual-cycle, ROI, TCO, fixed multicriteria, exact finite surrogate NPV optimization, frozen Base balanced, Ridge, depth-4 Glass, Random Forest, Histogram Gradient Boosting and ExtraTrees Robust. ROI/TCO/NPV are transparent engineering surrogates (observed quantities, approximate recurring/renewal costs and assumed discrepancy benefit). Exact enumeration optimizes the finite surrogate under estimated initial budget; not an unconstrained warehouse scheduling MILP. The simulated oracle is a restricted-portfolio hindsight comparator, not a deployable decision maker. All predictors use the same observable compact projection; frozen Base is a historical comparator rather than retrained under identical data. Fitting is confined to train, risk thresholds and primary choice to validation. Test is untouched until freeze. No automated production promotion.
Primary objective: mean scenario normalized NPV minus 0.5 times average of two worst scenario losses, in thousandths of estimated sales. Equal stress weights are not calibrated probabilities. Infeasible across any scenario falls back to keep for the entire candidate, and attempted infeasibility counted separately. Report normalized and monetary results, service, IRI, loss and regret; paired firm bootstrap and SKU/market/workforce strata.

## V5.11 domain experiment
Seven development firms, recomposed greenfield SKU pools, 1/2/3/5/10 sites × 1/3/5/10 years, four seeds, keep plus selected manual/barcode/handheld RFID/drone RFID. Initial true and recorded units, stock value, demand, sales estimate and occupied volume reconciled. Common site geometry; SKU allocated to a single site; original overlap not retained. Minimum one employee per site can increase payroll, explicitly reported. Different site assignments change random event mapping, so pairing is within each cell, not exact cross-topology shock pairing. This is a controlled simulator sensitivity analysis, not evidence that Base can infer outside three sites.

## V5.12 technology funnel
For 22 references record offered/available, physical compatibility, generated candidates, all-scenario feasible, positive mean simulated value, oracle winner, actual choices per method, Base prediction error on reference scenario and missed value. Mixed plans count for each constituent; categories are not mutually exclusive. Only selected portfolio, not every possible strategy or unrestricted technology sequence.

## V5.13 evidence
data/v515-evidence-register.json adds source-checked manufacturer and field-study anchors without automatically changing priors. Existing 770 numerical reference values remain engineering priors until approved empirical mapping. Use calibration.py for independent field sessions and quote_audit.py for USD commercial quotes, preserving unknowns and scope. Actual local quotes, observed operating costs, measurements and approved distributions remain required. No industrial validation gate passed by synthetic demo.

## V5.14 curves
Nested randomized training prefixes, three model seeds; same validation cohort; train sizes 8/16/28/50/100/500/1000/3000/5000/10000 where actually available. Missing sizes explicitly listed. Initial 28/14/14 development dataset, not a 10K run or evidence for plateau. To extend, use the same immutable commit and export GITHUB_SHA to that verified SHA for all batches:
    node scripts/tommy-reviewer-batch.mjs dataset train 0 100 data/train
    node scripts/tommy-reviewer-batch.mjs dataset validation 0 20 data/validation
    python tommy/reviewer.py fit --train data/train --validation data/validation --train-count 100 --val-count 20 --out frozen
Batches can be split by start/count and resumed; no 10K auto-launch. Large datasets may require streamed or incremental model training; current fitting is in-memory and must be resource-tested before 10K. The curve is validation-based and not an unbiased test estimate.

## V5.15 final confirmation
Development seed 515026, 28 train, 14 validation, 14 development test, four scenarios (reference/up/down/joint), four seeds, 3650 days. Final seed 54026 remains reserved. Confirmatory CLI refuses pilot, mismatched commit/checksum, overlapping firms or fewer than 100 training/20 validation/200 final firms. Freeze and preregister final primary comparator/thresholds before final generation; do not tune from final results. Run at same immutable commit:
    node scripts/tommy-reviewer-batch.mjs confirm test 0 200 data/final
    python tommy/reviewer.py confirm --test data/final --models models --frozen frozen --count 200 --final --out final-report.json
The final research gate checks positive mean monetary value, infeasibility ≤2%, service violation ≤10%, keep <95%, and paired normalized regret CI favoring selected model vs frozen Base and conventional NPV. Synthetic confirmation is not field validation. Secondary comparisons exploratory, not multiplicity-adjusted. Additional power analysis and external field validation required.
Reproduction: source archive, immutable commit, dependency versions, raw cohort reports, frozen models/manifest, test report and domain/evidence report, SHA256 manifest. GitHub artifact retention is finite; archive permanently in an approved repository before publication. No claiming all requirements satisfied if gates fail.

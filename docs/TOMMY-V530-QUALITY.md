# Tommy V5.30 — quality-constrained verification and sample frequency

## Question
Can observable, bounded reconciliation and independent paid random audits make
technology adoption economically attractive while maintaining strict-control
inventory quality under limited hiring? This is an ex-post synthetic mechanism
experiment, not a trained recommender or industrial calibration.

## Paired design
Same 1,000 V5.28/V5.29 firms, candidate library, three warehouses, three-year
horizon, common event seeds and two scenarios (reference and demand +30%).
Five annual gross hiring limits: unrestricted, 20%, 10%, 5%, and zero, applied
to start-of-year staffing with a company-wide integer quota. 35 cells per firm:

| Protocol | Reconciliation | Independent sample |
|---|---|---|
| P4 | V5.29 strict control, identical to R2 | none |
| P3S | V5.29 risk-based verification | 5% each 30 days, legacy scheduling |
| Q0 | new bounded reconciliation | none |
| Q15 | new bounded reconciliation | 2.5% each 15 days |
| Q30 | new bounded reconciliation | 5% each 30 days |
| Q60 | new bounded reconciliation | 10% each 60 days |
| QHIGH | new bounded reconciliation | 10% each 30 days |

Q15/Q30/Q60 have the same expected attempts over 60 days; unpaid work cannot
be completed automatically. QHIGH tests increased intensity. Q sampling
prioritizes sampled physical counts within existing paid audit capacity, and
replaces compatible routine reads on the same SKU/day if scheduled. P3S is
kept as a baseline, not rewritten. P0/P1/P2/P3-only results remain in V5.29.
The sample is independent of discrepancies but not of the ability to finish
work; completion rates are reported. Physical count has modeled 99.5% chance
of exact measurement and consumes labor. No free extra labor or free reads.

## Reconciliation
Use ERP record, observed readings, declared read quality, nominal tag coverage,
unit cost and earlier unresolved visible evidence. Near-agreement of two paid
reads can support an estimate corrected for nominal detection and false hits
(count sensors only); unit-granularity, bounded value and discrepancy, quality,
and prior evidence govern automatic posting. No automatic zero posting from
missing reads. High risk or repeated unresolved discrepancies trigger paid
physical verification. Prior evidence is compared after projecting recorded
movements net of recorded balance corrections. No true inventory or realized
sensor probability is supplied to the reconciliation decision. All thresholds,
noise screening and tag adjustment are engineering priors, not empirical
confidence intervals. Full physical recounts and actual online sensor
measurements still involve underlying simulated stock as their physical input.

## Selection and audit
The common economic benchmark is the strict P4 keep strategy per labor arm
and scenario. Select candidates by existing risk-adjusted NPV utility and
service floor (no more than 0.5 percentage points below that benchmark).
For each firm/arm choose the best eligible strict P4 candidate, then require
both mean absolute discrepancy in units per SKU-day and monetary absolute
discrepancy per SKU-day to be no worse than that strict winner, independently
in both scenarios. Primary ratio 1; sensitivities 1.10, 1.25, 1.50, 2 and
unrestricted. Zero baseline error means zero allowed error. Strict winner
remains available. This is a relative error ceiling, not an absolute
industry-wide accuracy target. Dollar discrepancy is not actual financial
loss. Report exact SKU-day fraction, relative errors normalized by physical
stock exposure, phantom and hidden units, and false empty/phantom positive
SKU-days in addition to economic, service, hiring and audit metrics. Hidden
stock is used by the evaluator, not the online policy. The quality guard
uses realized simulation outcomes (oracle), so predictive generalization
remains a later experiment.

## Reproducibility
Run all 250 four-company packs after tests and two one-year pilot firms.
Each artifact includes every candidate-scenario outcome, feasibility,
staffing and indicators; the reducer rejects missing/duplicate firms or cells,
inconsistent commit/cohort, quota violations, incorrect baselines and
quality-guard choices. It outputs per-policy and per-ratio firm CSVs and
paired summary JSON. Exploratory bootstrap intervals resample firms.
Fixed-candidate Q30 contrasts use P3S, others P4. Keep previous workflows,
data and publications unchanged.

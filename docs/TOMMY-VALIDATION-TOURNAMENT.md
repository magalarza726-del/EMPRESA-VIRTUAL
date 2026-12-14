# V5.8 development validation protocol

No training, no resumption of MEGA. Seed 55026 (development), distinct from training and reserved final seed 54026. Cohorts selected deliberately, not representative of industry.

- Stress: 28 firms (indices 0–27), 9 scenarios, 3650 days, 2 paired seeds, at most 5 plans (keep and available manual/barcode/handheld RFID/drone RFID). Compare frozen Base balanced raw top and gated recommendation to the best feasible plan in the same portfolio. Abstention and infeasible implementation fall back to keep. Primary metric normalized regret, paired firm-level bootstrap, service, IRI, economic benefit and infeasibility.
- Sensitivity: four small firms (0,5,7,12), lock plan in priority RFID, barcode, manual, drone before results, compare to keep. Morris 12 trajectories, eight factors, 3650 days, 2 seeds. Jansen Sobol N=64/128, 365 days, 2 seeds. Bounds are synthetic independent uniform scenarios, not calibrated distributions. No clipping indices.
- Convergence: eight firms (0–7), horizons 365/1825/3650 days, nested 2/4/8 seeds, compare to finite 8-seed reference.
- 44 matrix jobs + preflight and aggregate. Exact paginated artifact download, 90-day retention. Fail-fast false. No automatic repeated launches on unrelated commits. These overlapping subsets are not additional independent firms. Final confirmatory benchmark remains reserved. No industrial validation or test-set tuning.

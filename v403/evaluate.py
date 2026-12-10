"""Independent evaluation of frozen models. No fit or selection on test."""
import argparse, hashlib, json
from collections import Counter
from pathlib import Path
from collections import defaultdict
import joblib
import numpy as np
from data import read_split,disjoint,require
from train import predict,metrics,summarize,require_coverage

def bootstrap(details,seed=40027):
    by=defaultdict(list)
    for r in details:by[r["firm"]].append(r)
    a=np.array([[np.mean([r[k] for r in rs]) for k in ("realizedDelta","regret","normalizedDelta","normalizedRegret")] for rs in by.values()])
    if len(a)<2:return None
    rng=np.random.default_rng(seed); samples=a[rng.integers(0,len(a),size=(2000,len(a)))].mean(axis=1)
    return {k:[float(v) for v in np.quantile(samples[:,i],[.025,.975])] for i,k in enumerate(("realizedDelta","regret","normalizedDelta","normalizedRegret"))}
def subsets(rows):
    return {key:{str(v):summarize([r for r in rows if r[key]==v]) for v in sorted(set(r[key] for r in rows))} for key in ("mode","state","stratum","workforce")}
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--root",required=True);ap.add_argument("--models",required=True);ap.add_argument("--out",required=True);ap.add_argument("--test-shards",type=int,default=14);a=ap.parse_args()
    m=Path(a.models);out=Path(a.out);out.mkdir(parents=True,exist_ok=False);freeze=json.loads((m/"freeze.json").read_text())
    require(freeze["version"]=="4.0.3" and freeze["status"]=="frozen before test","Unfrozen selection")
    te,meta=read_split(a.root,"test",a.test_shards,freeze["seed"]);disjoint(meta,freeze["train"]);disjoint(meta,freeze["validation"]);require_coverage(meta)
    records=[]; details={}
    for method in ("keep","manual"):
        stats,ds=metrics(te,None,baseline=method); details[method]=ds
        records.append({"key":method,"test":stats,"ci95CompanyBootstrap":bootstrap(ds),"subgroups":subsets(ds)})
    for entry in freeze["models"]:
        key=entry["key"];p=m/(key+".joblib");require(hashlib.sha256(p.read_bytes()).hexdigest()==entry["sha256"],"Model changed after freeze")
        model=joblib.load(p);pred,seconds=predict(model,te)
        stats,ds=metrics(te,pred,entry["threshold"],False,entry["margin"])
        details[key]=ds
        records.append({"key":key,"test":stats,"ci95CompanyBootstrap":bootstrap(ds),"subgroups":subsets(ds),"fitSeconds":entry["fitSeconds"],"predictSeconds":seconds,"bytes":entry["bytes"],"frozenWinner":key==freeze["winner"]})
    for record in records:
        ds=details[record["key"]]
        record["selectedReadPolicies"]=dict(Counter(x["selectedPolicy"] for x in ds))
        record["oracleReadPolicies"]=dict(Counter(x["oraclePolicy"] for x in ds))
        record["selectedRFIDPlans"]=sum(any("rfid" in k or k=="forklift" for k in x["selectedRefs"]) for x in ds)
    report={"version":"4.0.3","winnerFrozenOnValidation":freeze["winner"],"testCompanies":len(meta["firms"]),"testGroups":meta["groups"],"testCandidates":len(te),"trainCompanies":len(freeze["train"]["firms"]),"validationCompanies":len(freeze["validation"]["firms"]),"results":records,"caveat":"Synthetic ten-year counterfactuals; finite candidate oracle; small independent cohort; bootstrap descriptive; no industrial validation. Infeasible selections explicitly counted, with zero incremental benefit as hypothetical keep fallback. Test comparisons do not change frozen winner."}
    (out/"summary.json").write_text(json.dumps(report,indent=2));(out/"decisions.json").write_text(json.dumps(details))
    import csv
    with (out/"leaderboard.csv").open("w",newline="") as f:
        w=csv.writer(f);w.writerow(["method","frozen_winner","firms","mean_delta_usd","mean_regret_usd","normalized_regret","top1","top3","infeasible_rate","service_violation_rate","prediction_seconds"])
        for r in records:
            t=r["test"];w.writerow([r["key"],r.get("frozenWinner",False),t["firms"],t["realizedDelta"],t["regret"],t["normalizedRegret"],t["top1"],t["top3"],t["infeasible"],t["serviceViolation"],r.get("predictSeconds","")])
    print("V403_TEST_OK",json.dumps({"winner":freeze["winner"],"testCompanies":report["testCompanies"],"testGroups":report["testGroups"],"winnerMetrics":next(r["test"] for r in records if r["key"]==freeze["winner"])}),flush=True)
if __name__=="__main__":main()

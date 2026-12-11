"""Independent comparison and non-adaptive release gates on fresh 56 companies."""
import argparse,json,hashlib,csv,time
from pathlib import Path
from collections import Counter
from policy import *
from data import read_split,disjoint
from train import require_coverage,metrics
from evaluate import bootstrap,subsets
from test_eval import paired
def main():
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--base",required=True);p.add_argument("--frozen",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    root=Path(a.base);f,models=load_base(root);path=Path(a.frozen);s=json.loads(path.read_text())
    require(s["version"]=="4.2" and s["status"]=="frozen before test" and s["baseFreezeSha256"]==hashlib.sha256((root/"freeze.json").read_bytes()).hexdigest(),"Wrong frozen bundle")
    te,meta=read_split(a.root,"test",28,42026);require_coverage(meta)
    for old in [f["train"],f["validation"],s["priorMetaFit"],*s["development"]]:disjoint(meta,old)
    keys=[x["key"] for x in f["models"]];ix={k:i for i,k in enumerate(keys)}
    x,seconds=tensor(models,te,keys)
    records=[];details={}
    for baseline in ("keep","manual"):
        st,ds=metrics(te,None,baseline=baseline);details[baseline]=ds
        st["normalizedOracle"]=st["normalizedDelta"]+st["normalizedRegret"]
        st["normalizedCapture"]=st["normalizedDelta"]/st["normalizedOracle"] if st["normalizedOracle"]>0 else None
        st["monetaryCapture"]=st["realizedDelta"]/st["oracleDelta"] if st["oracleDelta"]>0 else None
        records.append({"key":baseline,"type":"baseline","profile":"baseline","test":st,"ci95CompanyBootstrap":bootstrap(ds)})
    for spec in s["models"]:
        pred=predictions(blend(x[[ix[k] for k in spec["members"]]],spec["rule"]),te)
        st,ds=score(te,pred,spec);details[spec["key"]]=ds
        records.append({"key":spec["key"],"type":spec["type"],"profile":spec["profile"],"members":spec["members"],"test":st,"ci95CompanyBootstrap":bootstrap(ds),"subgroups":subsets(ds),"selectedReadPolicies":dict(Counter(z["selectedPolicy"] for z in ds)),"oracleReadPolicies":dict(Counter(z["oraclePolicy"] for z in ds)),"selectedRFIDPlans":sum(any("rfid" in k for k in z["selectedRefs"]) for z in ds),"defaultWinner":spec["key"]==s["winner"]})
    by={r["key"]:r for r in records};comparisons={};timings={};gates={}
    for profile,w in s["profileWinners"].items():
        comparisons[profile]={"ensembleVsIndividual":paired(details[w["ensemble"]],details[w["individual"]]),"winnerVsV403":paired(details[w["winner"]],details["v403_original_champion"]),"winnerVsV41":paired(details[w["winner"]],details["v41_original_champion"])}
        gates[profile]=release_gates(by[w["winner"]]["test"])
    for key in sorted({k for w in s["profileWinners"].values() for k in w.values()}|{"v403_original_champion"}):
        spec=next(z for z in s["models"] if z["key"]==key);_,elapsed=apply_rule(models,te,spec)
        timings[key]={"seconds":elapsed,"plans":len(te),"members":len(spec["members"]),"bytes":sum(z["bytes"] for z in f["models"] if z["key"] in spec["members"])}
    result={"version":"4.2","winnerFrozenOnDevelopment":s["winner"],"defaultProfile":s["defaultProfile"],"profileWinners":s["profileWinners"],"testCompanies":len(meta["firms"]),"testGroups":meta["groups"],"testCandidates":len(te),"developmentCompanies":sum(len(z["firms"]) for z in s["development"]),"results":records,"pairedComparisons":comparisons,"releaseGates":gates,"batchPredictionTimings":timings,"allMemberSharedBatchSeconds":seconds,"caveat":"Synthetic independent test; finite feasible oracle; no test-based reselection. Release gates technical research only. Risk budgets are observed cohort rates, not probability guarantees; feasibility fallback counted separately."}
    out=Path(a.out);out.mkdir(parents=True,exist_ok=False)
    release={"version":"4.2","frozenSha256":hashlib.sha256(path.read_bytes()).hexdigest(),"defaultProfile":s["defaultProfile"],"winner":s["winner"],"profiles":gates,"status":"research_ready" if gates[DEFAULT]["passed"] else "review_required","industrialCalibration":False}
    for name,v in (("summary",result),("decisions",details),("release",release)):
        (out/(name+".json")).write_text(json.dumps(v,indent=2,allow_nan=False))
    with (out/"leaderboard.csv").open("w",newline="") as fp:
        w=csv.writer(fp);w.writerow(["model","type","profile","value","regret","normalized_regret","normalized_capture","top1","top3","infeasible","service_violation","keep"])
        for r in records:
            t=r["test"];w.writerow([r["key"],r["type"],r["profile"],t["realizedDelta"],t["regret"],t["normalizedRegret"],t["normalizedCapture"],t["top1"],t["top3"],t["infeasible"],t["serviceViolation"],t["keep"]])
    print("V42_TEST_OK",json.dumps({"winner":s["winner"],"testCompanies":result["testCompanies"],"testGroups":result["testGroups"],"winners":s["profileWinners"],"defaultMetrics":by[s["winner"]]["test"],"release":release,"pairedDefault":comparisons[DEFAULT]}),flush=True)
if __name__=="__main__":main()

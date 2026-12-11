"""Evaluate frozen V4.1 selectors once, on the reserved new test cohort."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"v403"))
import argparse,json,hashlib,csv,time
from collections import Counter,defaultdict
import numpy as np
from data import read_split,disjoint,require
from train import require_coverage,metrics,summarize
from evaluate import bootstrap,subsets
from runtime import load_base,tensor,blend,predictions,score

def paired(a,b):
    aa={x["group"]:x for x in a};bb={x["group"]:x for x in b}
    require(aa.keys()==bb.keys(),"Unpaired decisions")
    by=defaultdict(list)
    for g,x in aa.items():
        y=bb[g];require(x["firm"]==y["firm"],"Firm mismatch")
        by[x["firm"]].append([x["realizedDelta"]-y["realizedDelta"],y["normalizedRegret"]-x["normalizedRegret"],x["top1"]-y["top1"],y["infeasible"]-x["infeasible"],y["serviceViolation"]-x["serviceViolation"]])
    a=np.array([np.mean(v,axis=0) for v in by.values()])
    rng=np.random.default_rng(41027);sim=a[rng.integers(0,len(a),size=(4000,len(a)))].mean(axis=1)
    labels=("incrementalValueAdvantage","normalizedRegretReduction","top1Advantage","infeasibilityReduction","serviceViolationReduction")
    return {"companies":len(a),"mean":dict(zip(labels,map(float,a.mean(axis=0)))),"ci95CompanyBootstrap":{k:[float(t) for t in np.quantile(sim[:,i],[.025,.975])] for i,k in enumerate(labels)},"companyWinRate":float(np.mean(a[:,0]>0)),"companyTieRate":float(np.mean(a[:,0]==0))}
def main():
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--base",required=True);p.add_argument("--ensemble",required=True);p.add_argument("--out",required=True);p.add_argument("--test-shards",type=int,default=21);a=p.parse_args()
    freeze,models=load_base(a.base);f=json.loads(Path(a.ensemble).read_text())
    require(f["version"]=="4.1" and f["status"]=="frozen before test","Unfrozen committee")
    require(hashlib.sha256((Path(a.base)/"freeze.json").read_bytes()).hexdigest()==f["baseFreezeSha256"],"Wrong base freeze")
    te,meta=read_split(a.root,"test",a.test_shards,f["seed"]);require_coverage(meta)
    for old in (freeze["train"],freeze["validation"],f["fit"],f["tune"]):disjoint(meta,old)
    keys=[x["key"] for x in freeze["models"]];ix={k:i for i,k in enumerate(keys)}
    # Prediction arrays shared for evaluation efficiency; per-selector independent time measured separately below.
    x,seconds=tensor(models,te,keys)
    details={};records=[]
    for baseline in ("keep","manual"):
        st,ds=metrics(te,None,baseline=baseline);details[baseline]=ds
        records.append({"key":baseline,"type":"baseline","test":st,"ci95CompanyBootstrap":bootstrap(ds)})
    for s in f["models"]:
        pred=predictions(blend(x[[ix[k] for k in s["members"]]],s["rule"]),te)
        st,ds=score(te,pred,s);details[s["key"]]=ds
        records.append({"key":s["key"],"type":s["type"],"members":s["members"],"test":st,"ci95CompanyBootstrap":bootstrap(ds),"subgroups":subsets(ds),"selectedReadPolicies":dict(Counter(z["selectedPolicy"] for z in ds)),"oracleReadPolicies":dict(Counter(z["oraclePolicy"] for z in ds)),"selectedRFIDPlans":sum(any("rfid" in k for k in z["selectedRefs"]) for z in ds),"frozenWinner":s["key"]==f["winner"]})
    comparisons={"bestEnsembleVsBestIndividual":paired(details[f["bestEnsemble"]],details[f["bestIndividual"]]),"frozenWinnerVsV403Original":paired(details[f["winner"]],details["v403_original_champion"])}
    timings={}
    from runtime import apply_rule
    for k in set([f["winner"],f["bestEnsemble"],f["bestIndividual"],"v403_original_champion"]):
        s=next(z for z in f["models"] if z["key"]==k);_,elapsed=apply_rule(models,te,s);timings[k]={"seconds":elapsed,"plans":len(te),"memberCount":len(s["members"]),"modelBytes":sum(z["bytes"] for z in freeze["models"] if z["key"] in s["members"])}
    result={"version":"4.1","winnerFrozenOnValidation":f["winner"],"bestIndividual":f["bestIndividual"],"bestEnsemble":f["bestEnsemble"],"testCompanies":len(meta["firms"]),"testGroups":meta["groups"],"testCandidates":len(te),"metaFitCompanies":len(f["fit"]["firms"]),"tuneCompanies":len(f["tune"]["firms"]),"baseTrainCompanies":len(freeze["train"]["firms"]),"results":records,"pairedComparisons":comparisons,"batchPredictionTimings":timings,"allMemberSharedBatchSeconds":seconds,"caveat":"Synthetic finite-plan oracle. Cluster bootstrap descriptive; not industrial calibration. No test-based reselection. Timings exclude input preparation and model loading. Infeasible decisions use hypothetical keep fallback."}
    out=Path(a.out);out.mkdir(parents=True,exist_ok=False)
    (out/"summary.json").write_text(json.dumps(result,indent=2));(out/"decisions.json").write_text(json.dumps(details))
    with (out/"leaderboard.csv").open("w",newline="") as fp:
        w=csv.writer(fp);w.writerow(["model","type","members","frozen_winner","value","regret","normalized_regret","top1","top3","infeasible","service_violation"])
        for r in records:
            t=r["test"];w.writerow([r["key"],r["type"],len(r.get("members",[])),r.get("frozenWinner",False),t["realizedDelta"],t["regret"],t["normalizedRegret"],t["top1"],t["top3"],t["infeasible"],t["serviceViolation"]])
    print("V41_TEST_OK",json.dumps({k:result[k] for k in ("winnerFrozenOnValidation","bestIndividual","bestEnsemble","testCompanies","testGroups","pairedComparisons","batchPredictionTimings")}),flush=True)
if __name__=="__main__":main()

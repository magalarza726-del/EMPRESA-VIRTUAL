"""V5.16: compare frozen Robust vs Base, formula and random rankings at equal search budgets.
No new training; input-only ranking; decisions locked before evaluation seeds.
"""
import argparse,json,time,hashlib
from pathlib import Path
import numpy as np
import joblib
from registry import Registry,validate_prepared
from projection import project,KEYS
from robust import predict,choose as robust_choose
from hybrid import lock as base_lock,choose,score,evaluate,aggregate,write,require
from scientific import digest
from reviewer import sha
ROBUST_SOURCE="5a4297d9f1aa032fbf371d706d56210ded47302a"
OLD_SOURCE="52dd0d75af83e5d12443c0251b11d8e6c88fd616"
BUDGETS=(2,4,8)
PRIMARY=("robust8","heuristic8")
def load_robust(root):
    p=Path(root);f=json.loads((p/"freeze.json").read_text())
    require(f["version"]=="5.9" and f["seed"]==59026 and f["commit"]==ROBUST_SOURCE and not f["pilot"] and f["status"]=="frozen before test","Wrong Robust release")
    require(set(f["train"])=={f"V34-59026-train-{i}" for i in range(42)} and set(f["validation"])=={f"V34-59026-validation-{i}" for i in range(14)},"Invalid frozen cohort")
    for n,h in f["files"].items():require(sha(p/n)==h,"Robust checksum mismatch")
    m=joblib.load(p/"robust.joblib")
    require(list(m["featureKeys"])==list(KEYS),"Feature schema mismatch")
    return m,f,sha(p/"freeze.json")
def ranking(req,bundle,policy):
    f,cs=validate_prepared(req)
    g=[{"candidate":c["candidate"],"kind":c["kind"],"x":project(f,c["features"],c["readPolicy"])} for c in cs]
    p=predict(bundle,g)
    require(p.shape==(len(g),4) and np.isfinite(p).all(),"Invalid prediction")
    # Same risk coefficient as the simulated utility, fixed before outcomes.
    u=p[:,0]-.5*p[:,1]
    order=sorted((i for i,q in enumerate(g) if q["kind"]!="keep"),key=lambda i:(-u[i],g[i]["candidate"]))
    # No hard prediction filter: simulations adjudicate feasibility and service.
    return [g[i]["candidate"] for i in order],g[robust_choose(g,p,policy)]["candidate"],{q["candidate"]:{"normalizedMeanPerThousand":float(p[i,0]),"downsidePerThousand":float(p[i,1]),"minServiceDeltaPP":float(p[i,2]),"feasibilityScore":float(p[i,3]),"utilityPerThousand":float(u[i])} for i,q in enumerate(g)}
def validate_report(r,phase,archived):
    seed=516026 if archived else 517026
    require(r["version"]==("hybrid-1" if archived else "hybrid-2") and r["phase"]==phase and r["seed"]==seed,"Wrong report")
    require(r["company"]==f"V34-{seed}-test-{r['index']}" and r["days"]==3650,"Wrong company/horizon")
    root=seed+1 if phase=="forecast" else seed+2
    require(r["seedRoot"]==root and r["repeats"]==(2 if phase=="forecast" else 4),"Wrong seed protocol")
    require([s["name"] for s in r["scenarios"]]==["reference","demand_up","joint"],"Wrong scenarios")
    require(not archived or r["commit"]==OLD_SOURCE,"Wrong archived commit")
    ids={c["candidate"] for c in r["request"]["candidates"]}
    for s in r["scenarios"]:
        require({(q["candidate"],q["rep"]) for q in s["rows"]}=={(cid,i) for cid in ids for i in range(r["repeats"])} and len(s["rows"])==len(ids)*r["repeats"],"Incomplete simulation")
        for i in range(r["repeats"]):require(len({q["seed"] for q in s["rows"] if q["rep"]==i})==1,"Unpaired simulation")
def lock(forecast,reg,rob,archived=False):
    validate_report(forecast,"forecast",archived)
    req=forecast["request"];m,f,h=rob
    require(forecast["company"] not in set(f["train"]+f["validation"]),"Training leakage")
    t=time.perf_counter();order,pure,pred=ranking(req,m,f["policies"]["robust"]);elapsed=time.perf_counter()-t
    # All Robust shortlist orders are fixed from observable features before outcome scoring.
    l=base_lock(req,forecast,reg)
    sc=l["forecastScores"];keep=l["keep"];times=forecast["episodeSeconds"]
    for k in BUDGETS:
        n=f"robust{k}";subset=[keep]+order[:k]
        require(len(subset)==len(l["subsets"][f"heuristic{k}"])==len(l["subsets"][f"hybrid{k}"]),"Unequal budget")
        l["subsets"][n]=subset;l["choices"][n]=choose(sc,subset,keep)
        l["costs"][n]={"candidateCount":len(subset),"episodes":len(subset)*forecast["repeats"]*len(forecast["scenarios"]),"attributedSeconds":sum(times[x] for x in subset)+elapsed}
    l["choices"]["robust_pure"]=pure
    l["costs"]["robust_pure"]={"candidateCount":0,"episodes":0,"attributedSeconds":elapsed}
    l.update(version="hybrid-2",archived=archived,robustFreezeSHA256=h,robustRanking=order,robustPredictions=pred,robustRankingSeconds=elapsed,forecastCommit=forecast["commit"],forecastSHA256=digest(forecast),sourceSeed=forecast["seed"])
    return l
def assess(l,r):
    validate_report(r,"evaluate",l["archived"])
    require(l["version"]=="hybrid-2" and l["forecastCommit"]==r["commit"] and l["company"]==r["company"] and l["index"]==r["index"],"Lock mismatch")
    return evaluate(l,r)
def pair(rs,a,b,key):
    x=np.array([r["result"][a][key]-r["result"][b][key] for r in rs])
    rng=np.random.default_rng(517030)
    ci=np.quantile(x[rng.integers(len(x),size=(10000,len(x)))].mean(axis=1),[.025,.975]).tolist()
    return {"meanDifference":float(x.mean()),"ci95":ci,"wins":int((x>0).sum()),"ties":int((x==0).sum()),"losses":int((x<0).sum())}
def summarize(rs,archived):
    expected=12 if archived else 18
    require(sorted(r["index"] for r in rs)==list(range(expected)) and len({r["lock"]["robustFreezeSHA256"] for r in rs})==1 and all(r["lock"]["archived"]==archived for r in rs),"Incomplete cohort / mixed release")
    result=aggregate(rs,archived)
    matched={}
    for k in BUDGETS:
        a=f"robust{k}"
        for b in [f"heuristic{k}",f"hybrid{k}",f"random{k}"]:
            require(all(r["result"][a]["episodes"]==r["result"][b]["episodes"] for r in rs),"Unequal search cost")
            matched[f"{a}_minus_{b}"]={key:pair(rs,a,b,key) for key in ("utilityNormalized","meanDelta","utility","regretNormalized","attributedSeconds")}
    result.update(version="hybrid-2",sourceSeed=516026 if archived else 517026,archived=archived,primaryComparison="robust8_minus_heuristic8",matchedBudgetComparisons=matched,robustFreezeSHA256=rs[0]["lock"]["robustFreezeSHA256"],
       scope="Archived replay reuses prior Hybrid forecasts and evaluation outcomes; no retuning or resimulation. Fresh cohort: 18 distinct synthetic firms, ERP-based forecast, 2 independent forecast and 4 evaluation seeds, 3 equal-weight stress scenarios, 10 years. All rankings input-only; identical finite portfolio and simulation budgets for matched methods. Bootstrap paired by company, exploratory not multiplicity adjusted. Timings attributed from common episode runs plus ranking overhead, not measured independent deployment latency. No final confirmatory holdout or industrial calibration.")
    return result
def main():
    p=argparse.ArgumentParser();s=p.add_subparsers(dest="cmd",required=True)
    a=s.add_parser("lock");a.add_argument("--forecast",required=True);a.add_argument("--models",required=True);a.add_argument("--robust",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("evaluate");a.add_argument("--lock",required=True);a.add_argument("--actual",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("replay");a.add_argument("--root",required=True);a.add_argument("--models",required=True);a.add_argument("--robust",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("aggregate");a.add_argument("--root",required=True);a.add_argument("--out",required=True)
    a=p.parse_args()
    if a.cmd=="lock":
        r=json.loads(Path(a.forecast).read_text());write(a.out,lock(r,Registry(a.models),load_robust(a.robust)))
    elif a.cmd=="evaluate":
        write(a.out,assess(json.loads(Path(a.lock).read_text()),json.loads(Path(a.actual).read_text())))
    elif a.cmd=="replay":
        reg=Registry(a.models);rob=load_robust(a.robust);out=[]
        for i in range(12):
            p=Path(a.root)/str(i);forecast=json.loads((p/"forecast.json").read_text());original=json.loads((p/"lock.json").read_text())
            l=lock(forecast,reg,rob,True)
            require(l["forecastSeeds"]==original["forecastSeeds"] and l["requestDigest"]==original["requestDigest"] and all(l["choices"][n]==c for n,c in original["choices"].items()),"Original decisions not reproduced")
            out.append(assess(l,json.loads((p/"actual.json").read_text())))
        write(a.out,summarize(out,True));print("TOMMY_ROBUST_HYBRID_REPLAY_OK",len(out))
    else:
        rs=[json.loads(x.read_text()) for x in Path(a.root).glob("**/result.json")]
        write(a.out,summarize(sorted(rs,key=lambda r:r["index"]),False));print("TOMMY_ROBUST_HYBRID_FRESH_OK",len(rs))
if __name__=="__main__":main()

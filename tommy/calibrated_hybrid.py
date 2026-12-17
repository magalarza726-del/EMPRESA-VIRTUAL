"""Matched simulation-budget comparisons; fresh and retrospective reports separate."""
import argparse,json,time
from pathlib import Path
import numpy as np
from calibrated import ranks,FEATURES
from robust_hybrid import load_robust,ranking,pair
from hybrid import lock as base_lock,choose,score,evaluate,aggregate,write,require
from registry import Registry
from scientific import digest
from reviewer import sha
BUDGETS=(2,4,8)
def load_cal(path):
    p=Path(path);f=json.loads(p.read_text())
    require(f["version"]=="5.17" and f["status"]=="frozen before new evaluation" and tuple(f["features"])==FEATURES,"Invalid calibrated release")
    require(set(f["train"])=={f"V34-59026-train-{i}" for i in range(42)} and set(f["validation"])=={f"V34-59026-validation-{i}" for i in range(14)},"Wrong calibrated cohort")
    return f,sha(p)
def validate(r,phase):
    seed=r["seed"];require(seed in (517026,518026,518126) and r["phase"]==phase and r["days"]==3650 and r["company"]==f"V34-{seed}-test-{r['index']}","Bad report")
    require(r["version"]==("hybrid-2" if seed==517026 else "hybrid-3"),"Wrong protocol")
    require(r["seedRoot"]==seed+(1 if phase=="forecast" else 2) and r["repeats"]==(2 if phase=="forecast" else 4),"Wrong seeds")
    require([s["name"] for s in r["scenarios"]]==["reference","demand_up","joint"],"Wrong scenarios")
    ids={c["candidate"] for c in r["request"]["candidates"]}
    for s in r["scenarios"]:
        require({(q["candidate"],q["rep"]) for q in s["rows"]}=={(cid,i) for cid in ids for i in range(r["repeats"])} and len(s["rows"])==len(ids)*r["repeats"],"Incomplete forecast/test")
        for i in range(r["repeats"]):require(len({q["seed"] for q in s["rows"] if q["rep"]==i})==1,"Unpaired events")
def race(forecast,order,keep,k):
    # Fixed-budget two-stage racing: sample first replicate of a wider set,
    # retain top contenders using only first-round outcomes, then evaluate
    # second replicate on finalists. Common keep evaluated both rounds.
    n=min(k,len(order));m=min(len(order),max(n,2*n-1));survive=2*n-m
    first=order[:m]
    s1=score(forecast["scenarios"],[keep]+first,range(1))
    top=sorted(first,key=lambda c:(not(s1[c]["feasible"] and s1[c]["minServiceDelta"]>=-.005),-s1[c]["utility"],c))[:survive]
    s2=score(forecast["scenarios"],[keep]+top)
    choice=choose(s2,[keep]+top,keep)
    count=(2+m+len(top))*len(forecast["scenarios"])
    require(count==2*(n+1)*len(forecast["scenarios"]),"Race budget mismatch")
    # Individual seed timings unavailable in old archive. Do not invent latency.
    return choice,{"candidateCount":1+m,"episodes":count,"attributedSeconds":None},{"first":first,"finalists":top,"firstScores":s1,"finalScores":s2}
def lock(r,reg,rob,cal):
    validate(r,"forecast");req=r["request"];cfg,ch=cal;m,f,rh=rob
    require(r["company"] not in set(cfg["train"]+cfg["validation"]+f["train"]+f["validation"]),"Leakage")
    t=time.perf_counter();orders,pure,diag=ranks(req,cfg["config"]);ct=time.perf_counter()-t
    t=time.perf_counter();ro,rp,rd=ranking(req,m,f["policies"]["robust"]);rt=time.perf_counter()-t
    l=base_lock(req,r,reg);keep=l["keep"];ids=l["ids"];sc=l["forecastScores"];times=r["episodeSeconds"]
    baseorder=sorted([x for x in ids if x!=keep],key=lambda x:(-next(p["predictedDelta"] for p in reg.recommend(req,"base","balanced")["allPredictions"] if p["candidate"]==x),x)) if False else None
    # Borda rank fusion of calibrated financial model and frozen Robust.
    co=orders["calibrated_npv"];fused=sorted(co,key=lambda x:(co.index(x)+ro.index(x),x))
    random_order=list(np.random.default_rng(518029+r["index"]).permutation(co))
    allorders={**orders,"robust":ro,"fused":fused}
    for n,order in allorders.items():
        for k in BUDGETS:
            key=f"{n}{k}";subset=[keep]+order[:k];l["subsets"][key]=subset;l["choices"][key]=choose(sc,subset,keep)
            l["costs"][key]={"candidateCount":len(subset),"episodes":len(subset)*r["repeats"]*len(r["scenarios"]),"attributedSeconds":sum(times[x] for x in subset)+(rt if n=="robust" else ct+rt if n=="fused" else ct)}
            require(l["costs"][key]["episodes"]==l["costs"][f"heuristic{k}"]["episodes"],"Unequal budget")
    for n,order in {"race_random":random_order,"race_calibrated":co,"race_robust":ro,"race_fused":fused}.items():
        for k in BUDGETS:
            key=f"{n}{k}";c,cost,trace=race(r,order,keep,k);l["choices"][key]=c;l["costs"][key]=cost;l.setdefault("raceTrace",{})[key]=trace
    for n,c in {**pure,"robust_pure":rp}.items():
        l["choices"][n]=c;l["costs"][n]={"candidateCount":0,"episodes":0,"attributedSeconds":rt if n=="robust_pure" else ct}
    l.update(version="hybrid-3",sourceSeed=r["seed"],forecastCommit=r["commit"],forecastSHA256=digest(r),calibratedSHA256=ch,robustSHA256=rh,calibrationSource=r.get("calibrationSource"),salesProfileSHA256=r.get("calibrationSHA256"),structural=diag,robustPredictions=rd)
    return l
def assess(l,r):
    validate(r,"evaluate")
    require(l["sourceSeed"]==r["seed"] and l["company"]==r["company"] and l["forecastCommit"]==r["commit"] and l["salesProfileSHA256"]==r.get("calibrationSHA256"),"Wrong evaluation")
    return evaluate(l,r)
def summarize(rs,seed):
    expected=18 if seed==517026 else 12
    require(sorted(r["index"] for r in rs)==list(range(expected)) and all(r["lock"]["sourceSeed"]==seed for r in rs) and len({r["lock"]["calibratedSHA256"] for r in rs})==1 and len({r["lock"]["robustSHA256"] for r in rs})==1,"Incomplete cohort")
    s=aggregate(rs,seed==517026);matches={}
    for k in BUDGETS:
        a=f"robust{k}"
        for n in ("calibrated_npv","calibrated_roi","lcc_tco","topsis","weighted_calibrated","race_random","race_calibrated","race_robust","race_fused","fused","heuristic","hybrid","random"):
            b=f"{n}{k}";require(all(r["result"][a]["episodes"]==r["result"][b]["episodes"] for r in rs),"Unequal simulation budget")
            matches[f"{a}_minus_{b}"]={key:pair(rs,a,b,key) for key in ("utilityNormalized","meanDelta","utility","regretNormalized")}
    s.update(version="5.17",seed=seed,matchedBudget=matches,primary="robust8_minus_calibrated_npv8",industrialCalibration=False,calibratedSHA256=rs[0]["lock"]["calibratedSHA256"],salesProxySHA256=rs[0]["lock"]["salesProfileSHA256"],scope="Historical replay (517026) or fresh separate synthetic cohorts (518026 synthetic sales, 518126 M5 sales proxies). Calibrated engineering scores fit same V5.9 train/validation firms as Robust. Three scenarios, 2 forecast and 4 independent evaluation seeds. Fixed-budget two-stage racing uses only sampled first-stage outcomes; not a formal ranking-and-selection probability guarantee. No independent timings for racing. No final holdout, no external industrial calibration.")
    return s
def main():
    p=argparse.ArgumentParser();s=p.add_subparsers(dest="cmd",required=True)
    a=s.add_parser("lock");a.add_argument("--forecast",required=True);a.add_argument("--models",required=True);a.add_argument("--robust",required=True);a.add_argument("--calibrated",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("evaluate");a.add_argument("--lock",required=True);a.add_argument("--actual",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("replay");a.add_argument("--root",required=True);a.add_argument("--models",required=True);a.add_argument("--robust",required=True);a.add_argument("--calibrated",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("aggregate");a.add_argument("--root",required=True);a.add_argument("--seed",type=int,required=True);a.add_argument("--out",required=True)
    a=p.parse_args()
    if a.cmd=="lock":write(a.out,lock(json.loads(Path(a.forecast).read_text()),Registry(a.models),load_robust(a.robust),load_cal(a.calibrated)))
    elif a.cmd=="evaluate":write(a.out,assess(json.loads(Path(a.lock).read_text()),json.loads(Path(a.actual).read_text())))
    elif a.cmd=="replay":
        reg=Registry(a.models);rob=load_robust(a.robust);cal=load_cal(a.calibrated);rs=[]
        for i in range(18):
            d=Path(a.root)/str(i);f=json.loads((d/"forecast.json").read_text());l=lock(f,reg,rob,cal)
            old=json.loads((d/"lock.json").read_text());require(all(l["choices"][n]==c for n,c in old["choices"].items()),"Original decisions not reproduced")
            rs.append(assess(l,json.loads((d/"actual.json").read_text())))
        write(a.out,summarize(rs,517026));print("TOMMY_V517_REPLAY_OK",len(rs))
    else:
        rs=[json.loads(x.read_text()) for x in Path(a.root).glob("**/result.json")]
        write(a.out,summarize(sorted(rs,key=lambda r:r["index"]),a.seed));print("TOMMY_V517_NEW_OK",a.seed,len(rs))
if __name__=="__main__":main()

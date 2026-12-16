"""Knowledge-guided simulation search vs exhaustive forecast search.
Equal objective, paired forecast events, independent evaluation events.
Archived replay and new simulation are deliberately separate reports.
"""
import argparse,json,time,hashlib
from pathlib import Path
from collections import defaultdict
import numpy as np
from registry import Registry
from projection import sale_scale
from reviewer import conventional
from scientific import digest
def require(x,m):
    if not x:raise ValueError(m)
def score(scenarios,ids,rep_range=None):
    out={}
    for cid in ids:
        rs=[]
        for s in scenarios:
            rows=[r for r in s["rows"] if r["candidate"]==cid and (rep_range is None or r["rep"] in rep_range)]
            require(rows and len({r["rep"] for r in rows})==len(rows),"Missing/duplicate replicate")
            if rep_range is not None:require({r["rep"] for r in rows}==set(rep_range),"Incomplete replay")
            ok=all(r["feasible"] for r in rows)
            mean=lambda k:float(np.mean([r[k] for r in rows])) if ok else 0.
            rs.append({"name":s["name"],"feasible":ok,"delta":mean("delta"),"serviceDelta":mean("serviceDelta"),"iriDelta":mean("iriDelta")})
        feasible=all(r["feasible"] for r in rs)
        # Failed implementation is an attempted infeasibility, fallback to keep for the full decision.
        vals=np.array([r["delta"] for r in rs]) if feasible else np.zeros(len(rs))
        down=float(np.sort(np.maximum(0.,-vals))[-2:].mean())
        out[cid]={"feasible":feasible,"meanDelta":float(vals.mean()),"downside":down,"utility":float(vals.mean()-.5*down),"minServiceDelta":min(r["serviceDelta"] for r in rs) if feasible else 0.,"scenarioLossRate":float(np.mean(vals<0)),"scenarios":rs}
    return out
def choose(scores,subset,keep):
    eligible=[c for c in subset if c==keep or (scores[c]["feasible"] and scores[c]["minServiceDelta"]>=-.005)]
    return max(eligible,key=lambda c:(scores[c]["utility"],c==keep,c))
def lock(req,forecast,reg,rep_range=None,replay=False):
    ids=[c["candidate"] for c in req["candidates"]];keep=next(c["candidate"] for c in req["candidates"] if c["kind"]=="keep")
    t=time.perf_counter();base=reg.recommend(req,"base","balanced");ai_seconds=time.perf_counter()-t
    raw={p["candidate"]:p["predictedDelta"] for p in base["allPredictions"]}
    require(set(raw)==set(ids),"Predictor did not score full portfolio")
    ai_order=sorted([x for x in ids if x!=keep],key=lambda x:(-raw[x],x))
    t=time.perf_counter();con,cv=conventional({"request":req});heur_seconds=time.perf_counter()-t
    heuristic_order=sorted([x for x in ids if x!=keep],key=lambda x:(not cv[ids.index(x)]["affordable"],-cv[ids.index(x)]["npv"],x))
    random_order=list(np.random.default_rng(516029+forecast["index"]).permutation([x for x in ids if x!=keep]))
    # Generate all subset orders before reading forecast outcome scores.
    subsets={"direct":ids}
    for name,order in [("hybrid",ai_order),("heuristic",heuristic_order),("random",random_order)]:
        for k in (2,4,8):subsets[f"{name}{k}"]=[keep]+list(order[:k])
    sc=score(forecast["scenarios"],ids,rep_range)
    choices={n:choose(sc,s,keep) for n,s in subsets.items()}
    choices.update(base=base["recommended"]["candidate"] if base["recommended"] else keep,base_raw=base["rankedAlternatives"][0]["candidate"],keep=keep,roi=ids[con["roi"]],tco=ids[con["tco"]])
    times=forecast.get("episodeSeconds",{})
    repeats=len(rep_range) if rep_range is not None else forecast["repeats"]
    costs={n:{"candidateCount":len(s),"episodes":len(s)*repeats*len(forecast["scenarios"]),"attributedSeconds":sum(times[x] for x in s)+(ai_seconds if n.startswith("hybrid") else heur_seconds if n.startswith("heuristic") else 0.) if times else None} for n,s in subsets.items()}
    for n in choices:
        if n not in costs:costs[n]={"candidateCount":0,"episodes":0,"attributedSeconds":ai_seconds if n.startswith("base") else heur_seconds if n in ("roi","tco") else 0.}
    return {"version":"hybrid-1","company":forecast["company"],"index":forecast["index"],"ids":ids,"keep":keep,"forecastSeedRoot":forecast.get("seedRoot"),"forecastSeeds":sorted({r["seed"] for s in forecast["scenarios"] for r in s["rows"] if rep_range is None or r["rep"] in rep_range}),"requestDigest":digest(req),"baseConfigDigest":digest(reg.load("base").config),"choices":choices,"subsets":subsets,"costs":costs,"forecastScores":sc,"aiSeconds":ai_seconds,"heuristicSeconds":heur_seconds,"replay":replay}
def evaluate(lock,actual,rep_range=None):
    req=actual["request"];ids=lock["ids"];require(digest(req)==lock["requestDigest"],"Different request")
    seeds={r["seed"] for s in actual["scenarios"] for r in s["rows"] if rep_range is None or r["rep"] in rep_range}
    require(not seeds.intersection(lock["forecastSeeds"]),"Forecast/evaluation seed leakage")
    sc=score(actual["scenarios"],ids,rep_range);oracle=choose(sc,ids,lock["keep"]);scale=sale_scale(req["features"])
    result={}
    for n,c in lock["choices"].items():
        a=sc[c];cost=lock["costs"][n]
        result[n]={**a,"candidate":c,"keep":c==lock["keep"],"utilityNormalized":a["utility"]/scale,"deltaNormalized":a["meanDelta"]/scale,"regretUSD":sc[oracle]["utility"]-a["utility"],"regretNormalized":(sc[oracle]["utility"]-a["utility"])/scale,"serviceViolation":a["minServiceDelta"]<-.005,"sameAsDirect":c==lock["choices"]["direct"],**cost}
    return {"company":actual["company"],"index":actual["index"],"sku":actual["sku"],"scale":scale,"market":actual["market"],"workforce":actual["workforce"],"oracle":oracle,"oracleUtilityUSD":sc[oracle]["utility"],"evaluationSeeds":sorted(seeds),"result":result,"lock":lock}
def aggregate(rs,replay):
    require(len({r["company"] for r in rs})==len(rs),"Duplicate company")
    names=rs[0]["result"].keys();summary={};pairs={}
    for n in names:
        vals=[r["result"][n] for r in rs];m=lambda k:float(np.mean([v[k] for v in vals]))
        summary[n]={k:m(k) for k in ("meanDelta","downside","utility","utilityNormalized","regretUSD","regretNormalized","scenarioLossRate","candidateCount","episodes")}
        summary[n].update(keepRate=m("keep"),sameAsDirect=m("sameAsDirect"),infeasibleRate=1-m("feasible"),serviceViolationRate=m("serviceViolation"),attributedSeconds=m("attributedSeconds") if all(v["attributedSeconds"] is not None for v in vals) else None)
        diff=np.array([r["result"][n]["utilityNormalized"]-r["result"]["direct"]["utilityNormalized"] for r in rs])
        rng=np.random.default_rng(516030);ci=np.quantile(diff[rng.integers(len(diff),size=(4000,len(diff)))].mean(axis=1),[.025,.975]).tolist()
        pairs[n]={"utilityNormalizedMinusDirect":float(diff.mean()),"ci95":ci,"wins":int((diff>0).sum()),"ties":int((diff==0).sum()),"losses":int((diff<0).sum())}
    return {"version":"hybrid-1","firms":len(rs),"replay":replay,"summary":summary,"pairedVsDirect":pairs,"individual":rs,"industrialCalibration":False,"confirmatory":False,"scope":"Replay splits 4 archived seeds into 2 search/2 evaluation, true initial state supplied to archived simulator; no real new simulation in replay. Fresh tournament reconstructs search stock from ERP, separate 2/4 seeds. Equal stress scenario weights, finite portfolio, service floor -0.5pp. Attributed seconds sum measured plan episode durations plus ranking overhead, not independent end-to-end hybrid latency. No final holdout used."}
def write(path,r):
    with Path(path).open("x") as f:json.dump(r,f,indent=2,allow_nan=False)
def main():
    p=argparse.ArgumentParser();s=p.add_subparsers(dest="cmd",required=True)
    a=s.add_parser("lock");a.add_argument("--forecast",required=True);a.add_argument("--models",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("evaluate");a.add_argument("--lock",required=True);a.add_argument("--actual",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("replay");a.add_argument("--root",required=True);a.add_argument("--models",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("aggregate");a.add_argument("--root",required=True);a.add_argument("--out",required=True)
    a=p.parse_args()
    if a.cmd=="lock":
        r=json.loads(Path(a.forecast).read_text());require(r["phase"]=="forecast" and r["seedRoot"]==516027,"Wrong forecast")
        write(a.out,lock(r["request"],r,Registry(a.models)))
    elif a.cmd=="evaluate":
        r=json.loads(Path(a.actual).read_text());require(r["phase"]=="evaluate" and r["seedRoot"]==516028,"Wrong evaluation")
        write(a.out,evaluate(json.loads(Path(a.lock).read_text()),r))
    elif a.cmd=="replay":
        rs=[json.loads(x.read_text()) for x in Path(a.root).glob("**/report.json")]
        require(sorted(r["index"] for r in rs)==list(range(7)) and all(r["mode"]=="workforce" and r["workforce"]=="fixed" and r["seed"]==59026 and r["days"]==3650 and r["repeats"]==4 for r in rs),"Incomplete replay")
        reg=Registry(a.models);out=[]
        for r in sorted(rs,key=lambda r:r["index"]):
            l=lock(r["request"],r,reg,range(2),True);out.append(evaluate(l,r,range(2,4)))
        write(a.out,aggregate(out,True));print("TOMMY_HYBRID_REPLAY_OK",len(out))
    else:
        rs=[json.loads(x.read_text()) for x in Path(a.root).glob("**/result.json")]
        require(sorted(r["index"] for r in rs)==list(range(12)),"Incomplete fresh cohort")
        write(a.out,aggregate(sorted(rs,key=lambda r:r["index"]),False));print("TOMMY_HYBRID_FRESH_OK",len(rs))
if __name__=="__main__":main()

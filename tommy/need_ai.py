"""Quick retrospective comparison on the complete archived V5.8 development cohort.
No simulator rerun, training, calibration or use of future outcomes in the selectors.
The independent V5.15 tournament is a separate workflow.
"""
import argparse,copy,json,time
from pathlib import Path
from collections import defaultdict
import numpy as np
from reviewer import conventional,require,sha
from registry import Registry
from projection import sale_scale
from scientific import digest

SOURCE_COMMIT="8ab860038bd331a3721f9cb629e527486ba6ec0b"
SCENARIOS=("reference","wage","errors","shrink","monitoring","shortage","sensor","demand","joint")
# Exploratory practical-equivalence tolerance: 0.01% of estimated ten-year sales.
MARGIN=.0001
def read(root):
    reports=[]
    for p in sorted(Path(root).glob("**/report.json")):
        r=json.loads(p.read_text())
        require(r["version"]=="5.8" and r["mode"]=="stress" and r["seed"]==55026 and r["commit"]==SOURCE_COMMIT,"Wrong archive protocol")
        require(r["company"]==f"V34-55026-train-{r['index']}" and not r["confirmatory"],"Wrong firm")
        ss=r["data"]["scenarios"];require(tuple(s["name"] for s in ss)==SCENARIOS,"Wrong scenarios")
        req=r["data"]["referenceRequest"];ids={c["candidate"] for c in req["candidates"]}
        require(len(ids)==len(req["candidates"]) and sum(c["kind"]=="keep" for c in req["candidates"])==1,"Wrong portfolio")
        for s in ss:
            require(s["days"]==3650 and s["repeats"]==2 and {p["candidate"] for p in s["ranking"]}==ids and len(s["ranking"])==len(ids),"Wrong outcomes")
        reports.append(r)
    require(sorted(r["index"] for r in reports)==list(range(28)),"Complete original 28-firm cohort required")
    return sorted(reports,key=lambda r:r["index"])
def input_only(r):
    req=copy.deepcopy(r["data"]["referenceRequest"])
    # V5.8 did not export reference IDs explicitly. Recover from observable plan labels only.
    refs={"manual","barcode","rfid_hand","drone_rfid"}
    for c in req["candidates"]:
        c["references"]=sorted({l.split(":")[0] for l in c["labels"] if l.split(":")[0] in refs})
    return req
def outcomes(r,ids,chosen,scale):
    result={}
    for s in r["data"]["scenarios"]:
        by={x["candidate"]:x for x in s["ranking"]};q=by[chosen]
        best=max(by.values(),key=lambda p:p["delta"] if p["feasible"] else -float("inf"))
        delta=q["delta"] if q["feasible"] else 0.
        result[s["name"]]={"deltaUSD":delta,"deltaNormalized":delta/scale,"regretUSD":best["delta"]-delta,"regretNormalized":(best["delta"]-delta)/scale,"serviceDelta":q["serviceDelta"] if q["feasible"] else 0.,"iriDelta":q["iriDelta"] if q["feasible"] else 0.,"attemptFeasible":q["feasible"]}
    return result
def summarize(v):
    return {"mean":float(np.mean(v)),"median":float(np.median(v))}
def pair(a,b):
    v=np.array(a)-np.array(b);rng=np.random.default_rng(515036)
    ci=np.quantile(v[rng.integers(len(v),size=(10000,len(v)))].mean(axis=1),[.025,.975]).tolist()
    return {"meanDifference":float(v.mean()),"ci95":ci,"wins":int((v>0).sum()),"ties":int((v==0).sum()),"losses":int((v<0).sum())}
def run(root,models):
    rs=read(root);reg=Registry(models);detail=defaultdict(list);times=defaultdict(float)
    for r in rs:
        req=input_only(r);cs=req["candidates"];ids=[c["candidate"] for c in cs]
        scale=sale_scale(req["features"]);k=next(i for i,c in enumerate(cs) if c["kind"]=="keep")
        t=time.perf_counter();choices,scores=conventional({"request":req});times["conventional_all"]+=time.perf_counter()-t
        # Prespecified cost-benefit assumption stress, NOT fitted to archived outcomes.
        eligible=[i for i,s in enumerate(scores) if s["affordable"]]
        for mult in (.5,2.):
            choices["npv_benefit_x"+str(mult)]=max(eligible,key=lambda i:(mult*scores[i]["benefitPV"]-scores[i]["tco"],i==k,-i))
        t=time.perf_counter();d=reg.recommend(req,"base","balanced");times["base"]+=time.perf_counter()-t
        choices["base"]=ids.index(d["recommended"]["candidate"]) if d["recommended"] else k
        choices["base_raw"]=ids.index(d["rankedAlternatives"][0]["candidate"])
        for name,i in choices.items():
            vals=outcomes(r,ids,ids[i],scale);deltas=[s["deltaUSD"] for s in vals.values()]
            loss=np.sort(np.maximum(0.,-np.array(deltas)))[-2:].mean()
            detail[name].append({"company":r["company"],"index":r["index"],"sku":r["sku"],"market":r["market"],"candidate":ids[i],"labels":cs[i]["labels"],"keep":i==k,"abstained":name=="base" and d["recommended"] is None,"scenarios":vals,"stressMeanUSD":float(np.mean(deltas)),"stressMeanNormalized":float(np.mean(deltas))/scale,"stressUtilityNormalized":float(np.mean(deltas)-.5*loss)/scale,"stressTailLossUSD":float(loss),"scale":scale})
    summary={};comparisons={}
    for name,ds in detail.items():
        by={}
        for s in SCENARIOS:
            rr=[x["scenarios"][s] for x in ds]
            by[s]={k:summarize([x[k] for x in rr]) for k in ("deltaUSD","deltaNormalized","regretUSD","regretNormalized","serviceDelta","iriDelta")}
            by[s].update(lossRate=float(np.mean([x["deltaUSD"]<0 for x in rr])),infeasibleRate=float(np.mean([not x["attemptFeasible"] for x in rr])))
        summary[name]={"scenarios":by,"stressMeanUSD":summarize([x["stressMeanUSD"] for x in ds]),"stressUtilityNormalized":summarize([x["stressUtilityNormalized"] for x in ds]),"stressTailLossUSD":summarize([x["stressTailLossUSD"] for x in ds]),"keepRate":float(np.mean([x["keep"] for x in ds]))}
        if name=="base":continue
        base=detail["base"]
        normal=pair([x["scenarios"]["reference"]["deltaNormalized"] for x in base],[x["scenarios"]["reference"]["deltaNormalized"] for x in ds])
        stress=pair([x["stressUtilityNormalized"] for x in base],[x["stressUtilityNormalized"] for x in ds])
        comparisons[name]={"baseMinusMethodReferenceNormalized":normal,"baseMinusMethodStressUtility":stress,"baseMinusMethodReferenceUSD":pair([x["scenarios"]["reference"]["deltaUSD"] for x in base],[x["scenarios"]["reference"]["deltaUSD"] for x in ds]),"methodWithinPracticalMarginOfBaseExploratory":normal["ci95"][1]<=MARGIN and stress["ci95"][1]<=MARGIN}
    return {"version":"5.15-need-ai-retrospective","sourceRun":49399091624,"sourceCommit":SOURCE_COMMIT,"firms":28,"comparisons":comparisons,"summary":summary,"individual":detail,"decisionSecondsTotal":dict(times),"baseConfigSHA256":digest(reg.load("base").config),"archiveSHA256":{r["company"]:digest(r) for r in rs},"practicalMargin":MARGIN,"industrialCalibration":False,"confirmatory":False,"caveat":"Previously analyzed development cohort; fixed labor, limited portfolio, 2 seeds, 9 equal-weight scenarios (not probabilities). No fitted conventional coefficients. Paired bootstrap descriptive, not multiplicity-adjusted; practical margin is an exploratory assumption. No evidence of necessity or equivalence for real firms. V5.15 fresh comparison remains independent."}
def main():
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--models",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    r=run(a.root,a.models);out=Path(a.out);out.mkdir(parents=True,exist_ok=False)
    (out/"report.json").write_text(json.dumps(r,indent=2,allow_nan=False))
    lines=["# Is AI necessary? — retrospective development comparison","","28 previously simulated companies; not confirmatory.","","| Method | Reference mean USD | Stress mean USD | Stress utility normalized | Keep rate |","|---|---:|---:|---:|---:|"]
    for n,s in r["summary"].items():
        lines.append(f"| {n} | {s['scenarios']['reference']['deltaUSD']['mean']:.2f} | {s['stressMeanUSD']['mean']:.2f} | {s['stressUtilityNormalized']['mean']:.8f} | {s['keepRate']:.1%} |")
    lines+=["","See report.json for paired confidence intervals, individual decisions and all scenario metrics.",r["caveat"]]
    (out/"REPORT.md").write_text("\n".join(lines)+"\n")
    print("TOMMY_NEED_AI_OK",json.dumps({n:{"refUSD":s["scenarios"]["reference"]["deltaUSD"]["mean"],"stressUSD":s["stressMeanUSD"]["mean"]} for n,s in r["summary"].items()}))
if __name__=="__main__":main()

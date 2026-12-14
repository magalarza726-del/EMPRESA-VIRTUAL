"""Aggregate the complete preregistered V5.8 development tournament."""
import argparse,json
from pathlib import Path
from collections import defaultdict
import numpy as np
from registry import Registry
from model_stress import compare
from projection import sale_scale
from scientific import digest
EXPECTED={"stress":list(range(28)),"morris":[0,5,7,12],"sobol":[0,5,7,12],"convergence":list(range(8))}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def estimate(xs):
    x=np.asarray(xs,dtype=float);require(len(x)>0 and np.isfinite(x).all(),"Invalid estimate")
    rng=np.random.default_rng(58026)
    ci=np.quantile(x[rng.integers(len(x),size=(4000,len(x)))].mean(axis=1),[.025,.975]).tolist() if len(x)>=5 else None
    return {"mean":float(x.mean()),"median":float(np.median(x)),"ci95":ci,"firms":len(x),"max":float(x.max()),"min":float(x.min())}
def collect(root,commit):
    reports={m:{} for m in EXPECTED}
    for p in sorted(Path(root).glob("**/report.json")):
        r=json.loads(p.read_text());m=r["mode"];i=r["index"]
        require(m in EXPECTED and i in EXPECTED[m] and i not in reports[m],"Unexpected/duplicate report")
        require(r["version"]=="5.8" and r["seed"]==55026 and not r["confirmatory"] and not r["industrialCalibration"],"Wrong protocol")
        require(r["commit"]==commit and r["company"]=="V34-55026-train-"+str(i),"Mixed commit or wrong firm")
        reports[m][i]=r
    for m,indices in EXPECTED.items():require(set(reports[m])==set(indices),"Incomplete cohort "+m)
    return reports
def stress_report(reports,registry):
    per=[];by=defaultdict(list)
    for i,r in sorted(reports.items()):
        require(len(r["data"]["scenarios"])==9 and all(s["days"]==3650 and s["repeats"]==2 for s in r["data"]["scenarios"]),"Invalid stress protocol")
        req=r["data"]["referenceRequest"];scale=sale_scale(req["features"])
        result=compare(r,registry.recommend(req,"base","balanced"))
        result.update(index=i,company=r["company"],market=r["market"],sku=r["sku"],region=r["region"],state=r["state"],scale=scale)
        for s in result["scenarios"]:
            s["normalizedRegret"]=s["regret"]/scale;s["normalizedDelta"]=s["actualDelta"]/scale
            s["rawNormalizedRegret"]=s["rawTopRegret"]/scale
            by[s["scenario"]].append(s)
        per.append(result)
    summaries={}
    for scenario,rows in by.items():
        summaries[scenario]={k:estimate([r[k] for r in rows]) for k in ("regret","normalizedRegret","normalizedDelta","actualDelta","actualServiceDelta","actualIriDelta","rawNormalizedRegret")}
        summaries[scenario]["infeasibleRate"]=float(np.mean([not r["actualFeasible"] for r in rows]))
        summaries[scenario]["rawTopInfeasibleRate"]=float(np.mean([not r["rawTopFeasible"] for r in rows]))
        summaries[scenario]["pairedChangeInNormalizedRegret"]=estimate([next(s for s in p["scenarios"] if s["scenario"]==scenario)["normalizedRegret"]-p["scenarios"][0]["normalizedRegret"] for p in per])
    return {"firms":len(per),"abstentions":sum(p["abstained"] for p in per),"modelConfigSHA256":digest(registry.load("base").config),"summaries":summaries,"individual":per}
def sensitivity_report(reports):
    out={}
    for mode in ("morris","sobol"):
        by=defaultdict(list);per=[]
        for i,r in sorted(reports[mode].items()):
            d=r["data"] if mode=="morris" else r["data"]["high"]
            vals=d["result"]["effects"] if mode=="morris" else d["result"]["indices"]
            metric="muStar" if mode=="morris" else "total"
            require(len(vals)==8,"Wrong factor count")
            for f,v in zip(d["factors"],vals):
                if v[metric] is not None:by[f["id"]].append(v[metric])
            p={"index":i,"sku":r["sku"],"market":r["market"],"candidate":d["lockedLabels"],"options":d["options"],"result":d["result"]}
            if mode=="sobol":
                p["n64"]=r["data"]["low"]["result"]
                p["absoluteTotalIndexChanges"]=[abs(a["total"]-b["total"]) if a["total"] is not None and b["total"] is not None else None for a,b in zip(p["n64"]["indices"],p["result"]["indices"])]
            per.append(p)
        out[mode]={"individual":per,"factorDescriptives":{k:estimate(v) for k,v in by.items()},"warning":"Four selected cases; Morris USD effects not normalized; Sobol uses 365 days; undefined indices omitted, not clipped."}
    return out
def convergence_report(reports):
    per=[];by=defaultdict(list)
    for i,r in sorted(reports.items()):
        ex=r["data"]["experiments"];require([e["days"] for e in ex]==[365,1825,3650],"Wrong horizons")
        p={"index":i,"sku":r["sku"],"market":r["market"],"horizons":[]}
        for e in ex:
            a,b,c=e["results"];require([x["repeats"] for x in (a,b,c)]==[2,4,8],"Wrong repeat counts")
            def summary(x):
                matched=next(y for y in c["ranking"] if y["candidate"]==x["best"]["candidate"])
                return {"sameWinnerAs8":x["best"]["candidate"]==c["best"]["candidate"],"regretAgainst8":c["best"]["delta"]-matched["delta"],"bestDeltaDifference":x["best"]["delta"]-c["best"]["delta"]}
            row={"days":e["days"],"winner8":c["best"],"two":summary(a),"four":summary(b)}
            p["horizons"].append(row);by[e["days"]].append(row)
        per.append(p)
    return {"individual":per,"summaries":{str(k):{n:{"winnerAgreement":float(np.mean([r[n]["sameWinnerAs8"] for r in v])),"regretAgainst8":estimate([r[n]["regretAgainst8"] for r in v])} for n in ("two","four")} for k,v in by.items()},"warning":"Eight repeats is a finite reference, not ground truth."}
def main():
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--models",required=True);p.add_argument("--commit",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    r=collect(a.root,a.commit);registry=Registry(a.models)
    result={"version":"5.8","commit":a.commit,"industrialCalibration":False,"confirmatory":False,"stress":stress_report(r["stress"],registry),"sensitivity":sensitivity_report(r),"convergence":convergence_report(r["convergence"]),"caveat":"Development tournament restricted portfolio; no training, no industrial or causal claim. Descriptive cluster intervals. Final seed 54026 remains reserved."}
    out=Path(a.out);out.mkdir(parents=True,exist_ok=False);(out/"report.json").write_text(json.dumps(result,indent=2,allow_nan=False))
    lines=["# Tommy V5.8 — development validation tournament","","| Scenario | Mean normalized regret | Mean USD regret | Infeasible |","|---|---:|---:|---:|"]
    for k,v in result["stress"]["summaries"].items():lines.append(f"| {k} | {v['normalizedRegret']['mean']:.6f} | {v['regret']['mean']:.2f} | {v['infeasibleRate']:.2%} |")
    lines+=["",f"Firms: {result['stress']['firms']}; abstentions: {result['stress']['abstentions']}.","See report.json for sensitivity, convergence, paired changes, intervals and individual results."]
    (out/"REPORT.md").write_text("\n".join(lines)+"\n")
    print("TOMMY_VALIDATION_AGGREGATE_OK",result["stress"]["firms"])
if __name__=="__main__":main()

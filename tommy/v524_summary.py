"""Consolidate conditional sensitivity and annual plans without generalizing small cells."""
import argparse,json
from pathlib import Path
from collections import defaultdict
import numpy as np
from hybrid import require,write
def main(root,out):
    rs=[json.loads(p.read_text()) for p in Path(root).glob("**/report.json")]
    temporal=sorted([r for r in rs if r["mode"]=="temporal"],key=lambda r:r["index"])
    sens=[r for r in rs if r["mode"]=="sensitivity"]
    require([r["index"] for r in temporal]==list(range(6)),"Missing temporal cases")
    require({(r["method"],r["index"]) for r in sens}=={("morris",i) for i in range(4)}|{("sobol",i) for i in (0,1)} and len(sens)==6,"Missing sensitivity cases")
    require(all(r["version"]=="5.24" and not r["pilot"] for r in rs) and len({r["commit"] for r in rs})==1,"Mixed protocol")
    require(all(r["forecastRoot"]!=r["evaluationRoot"] for r in temporal),"Seed overlap")
    methods=("static","temporal","staticPayback","temporalPayback")
    summary={m:{"meanDelta":float(np.mean([r["result"][m]["meanDelta"] for r in temporal])),"meanUtility":float(np.mean([r["result"][m]["utility"] for r in temporal])),"serviceViolationRate":float(np.mean([r["result"][m]["minService"]<-.005 for r in temporal])),"paybackPassRate":float(np.mean([r["result"][m]["paybackPass"] for r in temporal])),"infeasibleRate":float(np.mean([not r["result"][m]["feasible"] for r in temporal]))} for m in methods}
    sr={}
    for method in ("morris","sobol"):
        vals=defaultdict(list)
        for r in sens:
            if r["method"]!=method:continue
            results=r["result"]["effects" if method=="morris" else "indices"]
            for f,v in zip(r["factors"],results):
                x=v["muStar" if method=="morris" else "total"]
                if x is not None:vals[f["id"]].append(x)
        sr[method]={k:{"mean":float(np.mean(v)),"firms":len(v),"min":float(np.min(v)),"max":float(np.max(v))} for k,v in vals.items()}
    write(out,{"version":"5.24","temporal":{"summary":summary,"individual":temporal},"sensitivity":{"summary":sr,"individual":sens},"scope":"Six heterogeneous temporal development cases; horizon/site/business confounded across cases. Static full finite library versus bounded coordinate annual search (different effort); paired independent evaluation of frozen schedules. Sensitivity conditional on fixed plan, small sample. No industrial validity, no final holdout."})
    print("V524_SUMMARY_OK",len(temporal),len(sens))
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--out",required=True);a=p.parse_args();main(a.root,a.out)

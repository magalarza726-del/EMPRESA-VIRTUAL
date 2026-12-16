"""Summarize topology sensitivity without pretending Base supports arbitrary sites."""
import argparse,json
from pathlib import Path
from collections import defaultdict
import numpy as np
def summarize(root,count=7):
    rs=[json.loads(p.read_text()) for p in sorted(Path(root).glob("**/report.json"))]
    if sorted(r["index"] for r in rs)!=list(range(count)):raise ValueError("Incomplete topology cohort")
    expected={(n,y) for n in (1,2,3,5,10) for y in (1,3,5,10)}
    by=defaultdict(list);individual=[]
    for r in rs:
        if r["mode"]!="domain" or r["pilot"] or {(c["warehouses"],c["years"]) for c in r["cells"]}!=expected:raise ValueError("Wrong topology protocol")
        ref=next(c for c in r["cells"] if c["warehouses"]==3 and c["years"]==10)["best"]
        for c in r["cells"]:
            b=c["best"];labels=b["refs"] or ["keep"];v={"index":r["index"],"warehouses":c["warehouses"],"years":c["years"],"best":labels,"delta":b["delta"],"serviceDelta":b["serviceDelta"],"agrees3x10":labels==(ref["refs"] or ["keep"]),"staffAdded":c["controls"]["staffAfter"]-c["controls"]["staffBefore"]}
            individual.append(v);by[(v["warehouses"],v["years"])].append(v)
    return {"firms":count,"cells":[{"warehouses":n,"years":y,"meanDelta":float(np.mean([r["delta"] for r in a])),"sameTechnologyAs3x10":float(np.mean([r["agrees3x10"] for r in a])),"meanStaffAdded":float(np.mean([r["staffAdded"] for r in a]))} for (n,y),a in sorted(by.items())],"individual":individual,"scope":"Greenfield recomposed SKU allocation, fixed total starting volume/value/demand, site staff floor and geometry assumptions. Common scenario seeds within cells; event mapping changes across topology. Not an unchanged distribution of overlapping SKU or an extension of Base inference."}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--out",required=True);p.add_argument("--count",type=int,default=7);a=p.parse_args()
    with Path(a.out).open("x") as f:json.dump(summarize(a.root,a.count),f,indent=2,allow_nan=False)

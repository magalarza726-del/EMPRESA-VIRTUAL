"""Paired workforce and repeat-convergence diagnostics, independent of model fitting."""
import argparse,json
from pathlib import Path
from collections import defaultdict
import numpy as np
from robust import require,load,rows,utility,stats,actual
def workforce(root):
    rs=load(root,"test","workforce");by=defaultdict(dict)
    for r in rs:by[r["index"]][r["workforce"]]=r
    require(set(by)==set(range(7)) and all(set(x)=={"fixed","adaptive-common","contract-flex"} for x in by.values()),"Incomplete matched workforce cohort")
    individual=[]
    for i,arms in sorted(by.items()):
        base=arms["fixed"];ids=[c["candidate"] for c in base["request"]["candidates"]]
        for arm,r in arms.items():
            require([c["candidate"] for c in r["request"]["candidates"]]==ids,"Different portfolio")
            for s in r["scenarios"]:
                bs=next(z for z in base["scenarios"] if z["name"]==s["name"])
                require(s["repeats"]==4,"Wrong repeats")
                for c in ids:
                    a=[z for z in s["rows"] if z["candidate"]==c];b=[z for z in bs["rows"] if z["candidate"]==c]
                    require([z["seed"] for z in a]==[z["seed"] for z in b],"Different event seeds")
                    if all(z["feasible"] for z in a+b):
                        avg=lambda l,k:float(np.mean([x[k] for x in l]))
                        individual.append({"index":i,"arm":arm,"scenario":s["name"],"candidate":c,"labels":next(x["labels"] for x in r["request"]["candidates"] if x["candidate"]==c),"delta":avg(a,"delta"),"pairedDeltaVsFixed":avg(a,"delta")-avg(b,"delta"),"laborIncrement":avg(a,"paidLabor")-avg(a,"baselineLabor"),"auditMinutesIncrement":avg(a,"auditMinutes")-avg(a,"baselineAuditMinutes"),"unservedLaborIncrement":avg(a,"unservedLabor")-avg(a,"baselineUnservedLabor")})
    return {"firms":7,"individual":individual,"warning":"Conditional feasible comparisons; missing comparisons explicitly counted separately.","attemptedComparisons":sum(len(r["request"]["candidates"])*len(r["scenarios"]) for r in rs),"retainedComparisons":len(individual)}
def convergence(root):
    rs=load(root,"test","convergence");require(sorted(r["index"] for r in rs)==list(range(7)),"Incomplete convergence")
    out=[]
    for r in rs:
        s=r["scenarios"][0];require(s["repeats"]==32,"Wrong repetitions")
        ids=[c["candidate"] for c in r["request"]["candidates"]];keep=next(c["candidate"] for c in r["request"]["candidates"] if c["kind"]=="keep")
        values={c:sorted([z for z in s["rows"] if z["candidate"]==c],key=lambda z:z["rep"]) for c in ids}
        require(all(len(z)==32 for z in values.values()),"Missing replicates")
        ranks={}
        for n in (4,8,16,32):
            means={c:float(np.mean([z["delta"] for z in zz[:n]])) for c,zz in values.items() if all(z["feasible"] for z in zz[:n])}
            ranks[n]=sorted(means,key=lambda c:(-means[c],c)); 
            if n==32:ref=means
        winner=ranks[32][0];decisions=[]
        for n in (4,8,16,32):
            chosen=ranks[n][0]
            # Descriptive stopping heuristic: paired gap > 2 standard errors and 0.01% of ex-ante sales.
            from projection import sale_scale
            clear=True
            for other in ranks[n][1:]:
                dif=np.array([a["delta"]-b["delta"] for a,b in zip(values[chosen][:n],values[other][:n])])
                if dif.mean()<=max(2*dif.std(ddof=1)/np.sqrt(n),.0001*sale_scale(r["request"]["features"])):clear=False
            decisions.append({"n":n,"winner":chosen,"agrees32":chosen==winner,"regret32":ref[winner]-ref.get(chosen,0),"clearHeuristic":clear})
        stop=next((x for x in decisions if x["clearHeuristic"]),decisions[-1])
        out.append({"index":r["index"],"sku":r["sku"],"winner32":winner,"decisions":decisions,"adaptiveStop":stop})
    return {"firms":7,"individual":out,"agreement":{str(n):float(np.mean([next(d["agrees32"] for d in r["decisions"] if d["n"]==n) for r in out])) for n in (4,8,16,32)},"adaptiveAverageRepeats":float(np.mean([r["adaptiveStop"]["n"] for r in out])),"warning":"32 is a finite reference. Stopping heuristic exploratory, not a confidence guarantee."}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--workforce",required=True);p.add_argument("--convergence",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    result={"workforce":workforce(a.workforce),"convergence":convergence(a.convergence),"industrialCalibration":False}
    Path(a.out).write_text(json.dumps(result,indent=2,allow_nan=False));print("TOMMY_ROBUST_DIAGNOSTICS_OK")

"""Field-measurement audit. Never automatically imports metrics as simulator priors."""
import argparse,json,math
from collections import defaultdict
from pathlib import Path
import numpy as np

REQUIRED_STR=("sessionId","firmId","siteId","equipmentReference","equipmentModel","region","conditionStratum","granularity","split","truthMethod","sourceRef")
COUNTS=("trueQty","observedQty","eligibleLocations","visitedLocations")
def require(ok,msg):
    if not ok:raise ValueError(msg)
def numeric(x,positive=False):
    return isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x) and (x>0 if positive else x>=0)
def count(x):return isinstance(x,int) and not isinstance(x,bool) and x>=0
def validate_session(r):
    for k in REQUIRED_STR:require(isinstance(r.get(k),str) and r[k].strip(),"Missing "+k)
    require(r["split"] in ("calibration","external_validation"),"Unknown split")
    require(r["granularity"] in ("unit","case","pallet","bulk"),"Unknown granularity")
    for k in COUNTS:require(count(r.get(k)),"Invalid "+k)
    require(r["eligibleLocations"]>0 and r["visitedLocations"]<=r["eligibleLocations"],"Invalid location coverage")
    require(numeric(r.get("elapsedSeconds"),True),"Invalid elapsedSeconds")
    require(numeric(r.get("operatorSeconds")),"Invalid operatorSeconds")
    if "registrationLatencySeconds" in r:require(numeric(r["registrationLatencySeconds"]),"Invalid latency")
    ids=("truePositiveIds","falsePositiveIds","falseNegativeIds")
    if any(k in r for k in ids):
        require(all(count(r.get(k)) for k in ids),"Incomplete unique-ID confusion counts")
        require(r["granularity"]!="bulk","Unique ID confusion not applicable to bulk")
        require(r["truePositiveIds"]+r["falseNegativeIds"]==r["trueQty"] and r["truePositiveIds"]+r["falsePositiveIds"]==r["observedQty"],"Confusion counts inconsistent with audited scope")
    return r

def session_metrics(r):
    t,o=r["trueQty"],r["observedQty"]
    metrics={"exactCount":float(t==o),"absoluteCountError":abs(o-t),"signedCountError":o-t,
             "relativeAbsoluteCountError":abs(o-t)/t if t else None,"locationCoverage":r["visitedLocations"]/r["eligibleLocations"],
             "reportedUnitsPerElapsedSecond":o/r["elapsedSeconds"],"operatorSeconds":r["operatorSeconds"],
             "registrationLatencySeconds":r.get("registrationLatencySeconds")}
    if "truePositiveIds" in r:
        tp,fp,fn=(r[k] for k in ("truePositiveIds","falsePositiveIds","falseNegativeIds"))
        metrics.update(idPrecision=tp/(tp+fp) if tp+fp else None,idRecall=tp/(tp+fn) if tp+fn else None,
                       trueUniqueIdsPerElapsedSecond=tp/r["elapsedSeconds"])
    return metrics

def estimate(records,bootstrap=4000,seed=56026):
    by=defaultdict(list)
    for r in records:by[r["firmId"]].append(session_metrics(r))
    keys=sorted({k for rs in by.values() for v in rs for k in v});out={}
    for key in keys:
        vals=[]
        for firm in sorted(by):
            x=[v[key] for v in by[firm] if v.get(key) is not None]
            if x:vals.append(float(np.mean(x)))
        n=len(vals)
        if not n:out[key]={"mean":None,"firms":0,"ci95":None};continue
        # Independent cluster = firm. Sessions within a firm get equal weight, then firms equally weighted.
        ci=None
        if n>=5:
            rng=np.random.default_rng(seed);v=np.asarray(vals)
            b=v[rng.integers(n,size=(bootstrap,n))].mean(axis=1);ci=np.quantile(b,[.025,.975]).tolist()
        out[key]={"mean":float(np.mean(vals)),"firms":n,"ci95":ci,"warning":"fewer than five independent firms; descriptive only" if n<5 else "cluster bootstrap; precision depends on sample size and design"}
    return out

def audit(data):
    require(isinstance(data.get("datasetId"),str) and data["datasetId"].strip(),"Dataset identifier required")
    require(isinstance(data.get("synthetic"),bool),"Declare synthetic status")
    require(isinstance(data.get("measurementProtocol"),str) and data["measurementProtocol"].strip(),"Measurement protocol required")
    sessions=data.get("sessions")
    require(isinstance(sessions,list) and sessions,"No sessions")
    ids=set();firm_splits={};site_owners={};groups=defaultdict(list)
    for row in sessions:
        r=validate_session(row)
        require(r["sessionId"] not in ids,"Duplicate session");ids.add(r["sessionId"])
        f=r["firmId"];s=r["split"];site=r["siteId"]
        require(firm_splits.setdefault(f,s)==s,"Firm leakage between calibration and external validation")
        require(site_owners.setdefault(site,f)==f,"Site identifier reused across firms")
        key=(s,r["equipmentReference"],r["equipmentModel"],r["region"],r["granularity"],r["conditionStratum"])
        groups[key].append(r)
    report=[]
    for key,rows in sorted(groups.items()):
        report.append({"split":key[0],"equipmentReference":key[1],"equipmentModel":key[2],"region":key[3],"granularity":key[4],"conditionStratum":key[5],
                       "sessions":len(rows),"firms":len({r["firmId"] for r in rows}),"sites":len({r["siteId"] for r in rows}),"estimates":estimate(rows),
                       "sourceRefs":sorted({r["sourceRef"] for r in rows})})
    return {"version":"5.7","datasetId":data["datasetId"],"synthetic":data["synthetic"],"sessions":len(sessions),"firmsBySplit":{s:sum(v==s for v in firm_splits.values()) for s in ("calibration","external_validation")},
            "groups":report,"industrialCalibration":False,"requiresIndependentReview":True,
            "caveats":["A count discrepancy, unique-ID recall, location coverage and nominal sensor read probability are distinct quantities.",
                       "False-positive ID count is not a false-positive rate without a true-negative population.",
                       "Elapsed throughput includes setup and operation as specified by the measurement protocol; do not replace nominal RF reads/s.",
                       "No automatic mapping to simulator inputs. External-validation sessions must never be used to fit or choose priors.",
                       "Record truth within the same declared scope and time window; count movements during audit must be reconciled. Zero truth has undefined relative error."]}

def main():
    p=argparse.ArgumentParser();p.add_argument("--input",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    report=audit(json.loads(Path(a.input).read_text()))
    with Path(a.out).open("x") as f:json.dump(report,f,indent=2,allow_nan=False)
    print("TOMMY_FIELD_AUDIT_OK",report["sessions"],report["firmsBySplit"])
if __name__=="__main__":main()

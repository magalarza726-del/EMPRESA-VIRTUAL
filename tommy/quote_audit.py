"""Validate commercial quote evidence without filling missing fields or changing priors."""
import argparse,json,math,datetime
from pathlib import Path
from collections import defaultdict
import numpy as np
FIELDS=("hardware","integration","installation","trainingFee","annualMaintenance","annualLicense","tagPricePerUnit","removalCost")
def require(ok,msg):
    if not ok:raise ValueError(msg)
def audit(data):
    require(isinstance(data.get("synthetic"),bool),"Declare synthetic status")
    require(isinstance(data.get("datasetId"),str) and data["datasetId"].strip(),"Dataset id required")
    quotes=data.get("quotes",[]);require(isinstance(quotes,list) and quotes,"No quotes")
    ids=set();groups=defaultdict(list);coverage={k:0 for k in FIELDS}
    for q in quotes:
        for k in ("quoteId","equipmentReference","equipmentModel","region","currency","date","sourceRef"):
            require(isinstance(q.get(k),str) and q[k].strip(),"Missing "+k)
        require(q["quoteId"] not in ids,"Duplicate quote");ids.add(q["quoteId"])
        try:datetime.date.fromisoformat(q["date"])
        except ValueError:raise ValueError("Quote date must be ISO calendar date")
        require(q["currency"]=="USD","Explicit dated conversion to USD required; never silently convert")
        require(isinstance(q.get("quantity"),int) and not isinstance(q["quantity"],bool) and q["quantity"]>0,"Invalid quantity")
        for k in ("taxIncluded","shippingIncluded"):
            require(q.get(k) is None or isinstance(q[k],bool),"Unknown inclusion must be null")
        for k in FIELDS:
            v=q.get(k)
            require(v is None or (isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) and v>=0),"Invalid "+k)
            if v is not None:coverage[k]+=1
        # Never combine quotes with differing quantity/tax/shipping scope.
        key=(q["equipmentReference"],q["equipmentModel"],q["region"],q["quantity"],q.get("taxIncluded"),q.get("shippingIncluded"))
        groups[key].append(q)
    out=[]
    for key,rs in groups.items():
        summary={}
        for k in FIELDS:
            xs=[r[k] for r in rs if r.get(k) is not None]
            summary[k]={"quotes":len(xs),"min":min(xs) if xs else None,"median":float(np.median(xs)) if xs else None,"max":max(xs) if xs else None}
        out.append({"reference":key[0],"model":key[1],"region":key[2],"quantity":key[3],"taxIncluded":key[4],"shippingIncluded":key[5],"sources":[r["sourceRef"] for r in rs],"fields":summary})
    return {"version":"5.15","datasetId":data["datasetId"],"synthetic":data["synthetic"],"quotes":len(quotes),"coverage":coverage,"groups":out,"industrialCalibration":False,"requiresIndependentReview":True,"caveat":"Amounts retain quote scope and quantity. Null is unknown. No distribution fitting, automatic prior updates, or independence claims."}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--input",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    with Path(a.out).open("x") as f:json.dump(audit(json.loads(Path(a.input).read_text())),f,indent=2,allow_nan=False)

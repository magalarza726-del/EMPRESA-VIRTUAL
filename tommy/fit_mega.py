"""Train all milestone companies and tune decisions ONLY on its validation cohort."""
import argparse,json,hashlib,time,gc
from pathlib import Path
from collections import defaultdict
import numpy as np
import joblib
from projection import SCHEMA
from pack import load_pack
from learn import train_models,predict_all,to_predictions,file_sha,METHODS
from provenance import paths,audit,disjoint,SIZES,save_provenance
from policy import PROFILES,DEFAULT,score,ordering
from pack_reader import require
# Rates are cohort-level decision tolerances. Allow at most 1% infeasibility in validation;
# larger samples make exact zero an unstable policy requirement. Confirmation cap 2% unchanged.
def grid(name):
    base={"key":name,"type":"ensemble" if name=="committee" else "individual","members":["gradient_boosting","extra_trees"] if name=="committee" else [name]}
    opts=[{**base,"threshold":t,"margin":m,"serviceFloor":floor,"keepOnly":False} for t in (.5,.75,.9,.95) for m in (0.,.00005,.0002) for floor in (None,-.001,-.005,0.)]
    return opts+[{**base,"threshold":.5,"margin":0.,"serviceFloor":None,"keepOnly":True}]
def tune(bundle,validation):
    grids={k:grid(k) for k in METHODS};sums={k:[defaultdict(float) for s in v] for k,v in grids.items()}
    residual={k:[] for k in METHODS};total=0
    for p in validation:
        X,rows,meta=load_pack(p);n=len(meta["firms"]);total+=n
        pred=predict_all(bundle,X)
        for k,a in pred.items():
            pp=to_predictions(a,rows)
            by=defaultdict(float)
            for r,v in zip(rows,pp):
                if r["feasible"]:by[r["firm"]]=max(by[r["firm"]],abs(r["delta"]-v["predictedDelta"])/r["scale"])
            residual[k].extend(by.values())
            for i,s in enumerate(grids[k]):
                st,_=score(rows,pp,s)
                for key,value in st.items():
                    if isinstance(value,(float,int)) and key not in ("firms","groups","normalizedCapture","monetaryCapture"):sums[k][i][key]+=n*value
        del X,rows,pred,pp;gc.collect()
    candidates=[];frontier=[]
    for k,opts in grids.items():
        for i,s in enumerate(opts):
            st={key:v/total for key,v in sums[k][i].items()}
            st["firms"]=total;st["groups"]=3*total
            st["normalizedCapture"]=st["normalizedDelta"]/st["normalizedOracle"] if st["normalizedOracle"]>0 else None
            st["monetaryCapture"]=st["realizedDelta"]/st["oracleDelta"] if st["oracleDelta"]>0 else None
            s.update(development=st,validationResidual=float(np.quantile(residual[k],.90)))
            frontier.append(s)
        for profile,budget in PROFILES.items():
            valid=[s for s in opts if s["development"]["infeasible"]<=.01+1e-12 and s["development"]["serviceViolation"]<=budget+1e-12]
            require(bool(valid),"No admissible policy")
            best=min(valid,key=ordering)
            candidates.append({**best,"baseKey":k,"key":profile+"__"+k,"profile":profile})
    winners={}
    for profile in PROFILES:
        ranked=sorted([s for s in candidates if s["profile"]==profile],key=ordering)
        winners[profile]={"winner":ranked[0]["key"],"individual":next(s["key"] for s in ranked if s["type"]=="individual"),"ensemble":next(s["key"] for s in ranked if s["type"]=="ensemble")}
    return candidates,winners,frontier
def main():
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--generation",choices=list(SIZES),required=True);p.add_argument("--out",required=True);a=p.parse_args()
    tr=paths(a.root,"train",a.generation);va=paths(a.root,"validation",a.generation)
    tm=audit(tr,"train");vm=audit(va,"validation");disjoint(tm,vm)
    Xs=[];rows=[]
    for path in tr:
        X,rr,_=load_pack(path);Xs.append(X);rows.extend(rr)
    X=np.concatenate(Xs);del Xs;gc.collect()
    require(len(rows)==tm["rows"] and len({r["firm"] for r in rows})==len(tm["firms"]),"Training coverage mismatch")
    bundle=train_models(X,rows);del X,rows;gc.collect()
    specs,winners,frontier=tune(bundle,va)
    out=Path(a.out);out.mkdir(parents=True,exist_ok=False)
    joblib.dump(bundle,out/"models.joblib",compress=3);save_provenance(out/"provenance.json.gz",{"train":tm,"validation":vm})
    frozen={"version":"4.3","generation":a.generation,"status":"frozen before test","schema":SCHEMA,"seed":43026,"modelSha256":file_sha(out/"models.joblib"),"provenanceSha256":file_sha(out/"provenance.json.gz"),"companies":SIZES[a.generation]*200,"trainCompanies":len(tm["firms"]),"validationCompanies":len(vm["firms"]),"trainRows":tm["rows"],"simulatedTrainCandidates":tm["sourceCandidates"],"defaultProfile":DEFAULT,"winner":winners[DEFAULT]["winner"],"profileWinners":winners,"models":specs,"fitSeconds":bundle["fitSeconds"],"industrialCalibration":False,"trainingSampleLimitPerMarket":16,"validationInfeasibilityBudget":.01}
    (out/"freeze.json").write_text(json.dumps(frozen,indent=2,allow_nan=False))
    (out/"frontier.json").write_text(json.dumps(frontier,indent=2,allow_nan=False))
    print("TOMMY_FROZEN",json.dumps({k:frozen[k] for k in ("generation","companies","trainCompanies","validationCompanies","trainRows","winner","profileWinners")}),flush=True)
if __name__=="__main__":main()

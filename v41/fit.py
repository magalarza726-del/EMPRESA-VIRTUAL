"""Fit committee weights on calibration companies, tune decisions on separate companies."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"v403"))
import argparse,json,hashlib
import numpy as np
from scipy.optimize import minimize
from collections import Counter
from data import read_split,disjoint,require
from train import require_coverage
from runtime import load_base,tensor,blend,predictions,tune,rank_key,score
SEED=41026
def fit_weights(a,rows,target,regularization=.02):
    m=a.shape[0]
    mask=np.array([target==0 or r["feasible"] for r in rows])
    if not mask.any():return [1/m]*m
    rs=[r for r,ok in zip(rows,mask) if ok]
    counts=Counter(r["firm"] for r in rs)
    w=np.array([1/counts[r["firm"]] for r in rs]);w/=w.sum()
    y=np.array([float(r["feasible"]) if target==0 else r["delta"]/r["scale"] if target==1 else r["service"] for r in rs])
    X=a[:,mask,target].T
    scale=max(float(np.sqrt(np.sum(w*y*y))),1e-5)
    X=X/scale;y=y/scale
    # Fit convex weights, no extrapolation beyond member prediction range.
    uniform=np.full(m,1/m)
    def objective(v):
        err=X@v-y
        return float(np.sum(w*err*err)+regularization*np.sum((v-uniform)**2))
    def grad(v):return 2*X.T@(w*(X@v-y))+2*regularization*(v-uniform)
    res=minimize(objective,uniform,jac=grad,bounds=[(0.,1.)]*m,constraints=[{"type":"eq","fun":lambda v:v.sum()-1,"jac":lambda v:np.ones(m)}],method="SLSQP",options={"maxiter":250,"ftol":1e-10})
    v=np.clip(res.x,0,1) if res.success and np.isfinite(res.x).all() else uniform
    v=v/v.sum() if v.sum()>0 else uniform
    return [float(x) for x in v]
def candidates(freeze,a,rows):
    keys=[x["key"] for x in freeze["models"]]
    idx={k:i for i,k in enumerate(keys)}
    def avg(name,ks):
        return {"key":name,"members":ks,"rule":{"kind":"mean","weights":[1/len(ks)]*len(ks)},"type":"ensemble"}
    specs=[avg("mean16",keys),{"key":"median16","members":keys,"rule":{"kind":"median"},"type":"ensemble"},avg("top4_previous",keys[:4]),avg("all_family_committee",[k for k in keys if k.endswith("__all")]),avg("random_family_committee",[k for k in keys if k.endswith("__random")])]
    # Convex linear stacking uses only the new calibration firms, not the tuning or test firms.
    specs.append({"key":"stack16","members":keys,"rule":{"kind":"stack","weights":[fit_weights(a,rows,j) for j in range(3)]},"type":"ensemble"})
    for k in keys:specs.append({"key":k,"members":[k],"rule":{"kind":"mean","weights":[1.]},"type":"individual"})
    return specs
def main():
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--base",required=True);p.add_argument("--out",required=True);p.add_argument("--fit-shards",type=int,default=14);p.add_argument("--tune-shards",type=int,default=14);a=p.parse_args()
    root=Path(a.base);freeze,models=load_base(root)
    # Existing 4.0.3 base training and validation companies are not reused for meta learning.
    tr,tm=read_split(a.root,"train",a.fit_shards,SEED)
    va,vm=read_split(a.root,"validation",a.tune_shards,SEED)
    for m in (tm,vm):
        require_coverage(m);disjoint(m,freeze["train"]);disjoint(m,freeze["validation"])
    disjoint(tm,vm)
    keys=[x["key"] for x in freeze["models"]];ix={k:i for i,k in enumerate(keys)}
    x,_=tensor(models,tr,keys);v,_=tensor(models,va,keys)
    specs=candidates(freeze,x,tr);del x,tr
    for s in specs:
        pp=predictions(blend(v[[ix[k] for k in s["members"]]],s["rule"]),va)
        s.update(tune(va,pp))
        print("V41_TUNE",json.dumps({"key":s["key"],"validation":s["validation"],"members":s["members"]}),flush=True)
    specs.sort(key=rank_key)
    single=next(x for x in specs if x["type"]=="individual")
    committee=next(x for x in specs if x["type"]=="ensemble")
    old=next(x for x in freeze["models"] if x["key"]==freeze["winner"])
    control={"key":"v403_original_champion","type":"historical_control","members":[old["key"]],"rule":{"kind":"mean","weights":[1.]},"threshold":old["threshold"],"margin":old["margin"],"serviceGuard":False,"validationResidual":old["validationResidual"]}
    control["validation"]=score(va,predictions(v[ix[old["key"]]],va),control)[0]
    frozen={"version":"4.1","status":"frozen before test","seed":SEED,"baseRun":48590689888,"baseArtifact":16483698320,"baseFreezeSha256":hashlib.sha256((root/"freeze.json").read_bytes()).hexdigest(),"baseChampion":freeze["winner"],"winner":specs[0]["key"],"bestIndividual":single["key"],"bestEnsemble":committee["key"],"models":specs+[control],"fit":tm,"tune":vm,"industrialCalibration":False,"selectionOrder":["infeasible","serviceViolation","normalizedRegret","negativeTop1","memberCount","key"]}
    out=Path(a.out);out.mkdir(parents=True,exist_ok=False)
    (out/"ensemble.json").write_text(json.dumps(frozen,indent=2))
    print("V41_FROZEN",json.dumps({k:frozen[k] for k in ("winner","bestIndividual","bestEnsemble","baseChampion")}),flush=True)
if __name__=="__main__":main()

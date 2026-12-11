"""V4.1 shared prediction and selection runtime. No simulation at inference."""
import hashlib,json,time
from pathlib import Path
import numpy as np
import joblib
from collections import defaultdict
from train import predict,choose,metrics,validation_margin

def require(ok,msg):
    if not ok:raise ValueError(msg)
def load_base(root,freeze=None):
    root=Path(root);freeze=freeze or json.loads((root/"freeze.json").read_text())
    require(freeze["version"]=="4.0.3" and freeze["status"]=="frozen before test","Wrong base bundle")
    models={}
    for e in freeze["models"]:
        p=root/(e["key"]+".joblib")
        require(hashlib.sha256(p.read_bytes()).hexdigest()==e["sha256"],"Base model checksum mismatch")
        models[e["key"]]=joblib.load(p)
    require(len(models)==16,"Expected 16 individual selectors")
    return freeze,models
def tensor(models,rows,keys=None):
    keys=keys or list(models);start=time.perf_counter()
    values=[]
    for key in keys:
        pred,_=predict(models[key],rows)
        values.append([[p["probabilityFeasible"],p["predictedDelta"]/r["scale"],p["predictedServiceDelta"]] for p,r in zip(pred,rows)])
    a=np.asarray(values,dtype=np.float64)
    require(np.isfinite(a).all(),"Nonfinite base prediction")
    return a,time.perf_counter()-start
def blend(a,rule):
    """Shape: members x plans x (feasibility, normalized value, service)."""
    if rule["kind"]=="median":return np.median(a,axis=0)
    if rule["kind"]=="stack":
        # Linear stacking on held-out predictions only; separate nonnegative weights per target.
        w=np.asarray(rule["weights"],dtype=float)
        require(w.shape==(3,a.shape[0]),"Invalid stacking weights")
        return np.einsum("mnc,cm->nc",a,w)
    w=np.asarray(rule["weights"],dtype=float)
    require(w.shape==(a.shape[0],) and np.all(w>=0) and abs(w.sum()-1)<1e-7,"Invalid ensemble weights")
    return np.einsum("mnc,m->nc",a,w)
def predictions(a,rows):
    require(a.shape==(len(rows),3) and np.isfinite(a).all(),"Invalid prediction shape")
    out=[]
    for r,v in zip(rows,a):
        p={"candidate":r["candidate"],"probabilityFeasible":float(np.clip(v[0],0,1)),"predictedDelta":float(v[1]*r["scale"]),"predictedServiceDelta":float(np.clip(v[2],-1,1))}
        if r["kind"]=="keep":p.update(probabilityFeasible=1.,predictedDelta=0.,predictedServiceDelta=0.)
        out.append(p)
    return out
def tune(rows,pred):
    residual=validation_margin(rows,pred);choices=[]
    for threshold in (.5,.75,.9,.95):
        for margin in (0.,residual*.25,residual):
            for guard in (False,True):
                # Always compare against the unrestricted oracle, even if guard enabled.
                # Guard filters predicted candidates, not the evaluation reference.
                p=[{**x,"probabilityFeasible":0.} if guard and x["predictedServiceDelta"]<-.001 and r["kind"]!="keep" else x for r,x in zip(rows,pred)]
                stats,_=metrics(rows,p,threshold,False,margin)
                key=(stats["infeasible"],stats["serviceViolation"],stats["normalizedRegret"],-stats["top1"],threshold,margin,guard)
                choices.append((key,{"threshold":threshold,"margin":margin,"serviceGuard":guard,"validationResidual":residual,"validation":stats}))
    return min(choices,key=lambda x:x[0])[1]
def guard_pred(rows,pred,spec):
    return [{**x,"probabilityFeasible":0.} if spec["serviceGuard"] and x["predictedServiceDelta"]<-.001 and r["kind"]!="keep" else x for r,x in zip(rows,pred)]
def score(rows,pred,spec):
    return metrics(rows,guard_pred(rows,pred,spec),spec["threshold"],False,spec["margin"])
def apply_rule(models,rows,spec):
    a,seconds=tensor(models,rows,spec["members"]);start=time.perf_counter()
    return predictions(blend(a,spec["rule"]),rows),seconds+time.perf_counter()-start
def rank_key(s):
    m=s["validation"];return (m["infeasible"],m["serviceViolation"],m["normalizedRegret"],-m["top1"],len(s["members"]),s["key"])

"""Scalable fixed model families and finite prediction contract."""
import hashlib,json,time
from pathlib import Path
from collections import Counter
import numpy as np
import joblib
from projection import KEYS,SCHEMA
from sklearn.ensemble import HistGradientBoostingClassifier,HistGradientBoostingRegressor,ExtraTreesClassifier,ExtraTreesRegressor
from sklearn.dummy import DummyClassifier
from pack_reader import require
METHODS=("gradient_boosting","extra_trees","committee")
def estimators(name):
    if name=="gradient_boosting":
        kw={"max_iter":65,"max_leaf_nodes":23,"l2_regularization":2,"early_stopping":False,"random_state":43026}
        return HistGradientBoostingClassifier(**kw),HistGradientBoostingRegressor(**kw),HistGradientBoostingRegressor(**kw)
    kw={"n_estimators":48,"max_depth":13,"min_samples_leaf":6,"max_features":.35,"n_jobs":2,"random_state":43026}
    return ExtraTreesClassifier(**kw),ExtraTreesRegressor(**kw),ExtraTreesRegressor(**kw)
def train_models(X,rows):
    start=time.perf_counter();mask=np.ptp(X,axis=0)>0
    require(mask.any(),"No variable features")
    lo=X.min(axis=0);hi=X.max(axis=0);XX=np.ascontiguousarray(X[:,mask])
    feasible=np.array([r["feasible"] for r in rows],dtype=bool)
    require(feasible.any(),"No feasible candidates")
    counts=Counter()
    for r in rows:counts[r["firm"]]+=r["samplingWeight"]
    w=np.array([r["samplingWeight"]/counts[r["firm"]] for r in rows]);w*=len(w)/w.sum()
    y=np.array([1000*r["delta"]/r["scale"] for r in rows if r["feasible"]])
    service=np.array([100*r["service"] for r in rows if r["feasible"]])
    XF=XX[feasible];wf=w[feasible];models={}
    for name in METHODS[:2]:
        t=time.perf_counter();clf,reg,svc=estimators(name)
        if len(set(feasible))<2:clf=DummyClassifier(strategy="prior")
        clf.fit(XX,feasible.astype(int),sample_weight=w);reg.fit(XF,y,sample_weight=wf);svc.fit(XF,service,sample_weight=wf)
        models[name]={"feasible":clf,"value":reg,"service":svc}
        print("TOMMY_MODEL_FIT",json.dumps({"method":name,"seconds":time.perf_counter()-t,"rows":len(rows),"firms":len(counts),"columns":int(mask.sum())}),flush=True)
    return {"schema":SCHEMA,"mask":mask,"lo":lo,"hi":hi,"models":models,"trainRows":len(rows),"trainCompanies":len(counts),"fitSeconds":time.perf_counter()-start}
def predict_all(bundle,X):
    require(bundle["schema"]==SCHEMA and X.shape[1]==len(KEYS),"Incompatible compact model")
    XX=np.ascontiguousarray(X[:,bundle["mask"]]);out={}
    for name,m in bundle["models"].items():
        clf=m["feasible"];p=clf.predict_proba(XX);pf=p[:,list(clf.classes_).index(1)] if 1 in clf.classes_ else np.zeros(len(X))
        a=np.column_stack([pf,m["value"].predict(XX)/1000,m["service"].predict(XX)/100])
        require(np.isfinite(a).all(),"Nonfinite model output");out[name]=a
    out["committee"]=(out["gradient_boosting"]+out["extra_trees"])/2
    return out
def to_predictions(a,rows):
    from runtime import predictions
    return predictions(a,rows)
def file_sha(p):
    h=hashlib.sha256()
    with Path(p).open("rb") as f:
        for block in iter(lambda:f.read(1024*1024),b""):h.update(block)
    return h.hexdigest()
def load_bundle(path,require_release=False):
    root=Path(path);f=json.loads((root/"freeze.json").read_text())
    require(f["schema"]==SCHEMA and f["status"]=="frozen before test" and f["generation"] in ("1k","3k","10k"),"Wrong model bundle")
    require(file_sha(root/"models.joblib")==f["modelSha256"],"Model checksum mismatch")
    model=joblib.load(root/"models.joblib")
    rel=json.loads((root/"release.json").read_text()) if (root/"release.json").is_file() else None
    if rel:require(rel["freezeSha256"]==file_sha(root/"freeze.json"),"Release checksum mismatch")
    if require_release:require(rel is not None,"Missing independent release result")
    return f,model,rel

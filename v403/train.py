"""Fit individual selectors; choose hyperparameters and policy on validation only."""
import argparse, json, time, hashlib, platform
from pathlib import Path
from collections import defaultdict, Counter
import numpy as np
import joblib
from sklearn.feature_extraction import DictVectorizer
from sklearn.preprocessing import MaxAbsScaler
from sklearn.linear_model import Ridge, LogisticRegression
from sklearn.ensemble import RandomForestRegressor, RandomForestClassifier, ExtraTreesRegressor, ExtraTreesClassifier, HistGradientBoostingRegressor, HistGradientBoostingClassifier
from sklearn.dummy import DummyClassifier, DummyRegressor
from data import read_split, disjoint, require

METHODS=("ridge","random_forest","extra_trees","gradient_boosting")
MODES=("all","fixed","random","evidence-informed")
REFS=("manual","barcode","barcode_gate","rfid_hand","rfid_gate","rfid_shelf","qr_mobile","cam_fixed","cam_depth","drone_cam","drone_rfid","robot_rfid","robot_vision","lidar","scale_bins","scale_pallet","ultrasonic","radar","ble","uwb","forklift","picklight","R2","R4")
def require_coverage(meta):
    required={(mode,ref) for mode in MODES[1:] for ref in REFS}
    missing=required-{tuple(x) for x in meta["coverage"]}
    require(not missing, "Missing feasible split coverage: "+str(sorted(missing)))
def estimator(method, classification=False):
    if method=="ridge":return LogisticRegression(max_iter=500,C=.1) if classification else Ridge(alpha=10)
    if method=="random_forest":return (RandomForestClassifier if classification else RandomForestRegressor)(n_estimators=64,max_depth=12,min_samples_leaf=5,n_jobs=2,random_state=403026)
    if method=="extra_trees":return (ExtraTreesClassifier if classification else ExtraTreesRegressor)(n_estimators=64,max_depth=14,min_samples_leaf=4,n_jobs=2,random_state=403026)
    if method=="gradient_boosting":return (HistGradientBoostingClassifier if classification else HistGradientBoostingRegressor)(max_iter=80,max_leaf_nodes=15,l2_regularization=3,random_state=403026,early_stopping=False)
    raise ValueError(method)
def weights(rows):
    counts=Counter(r["firm"] for r in rows)
    return np.array([len(rows)/len(counts)/counts[r["firm"]] for r in rows])
def fit_model(method,rows):
    t=time.perf_counter()
    v=DictVectorizer(sparse=False,dtype=np.float32); X=v.fit_transform([r["features"] for r in rows])
    scaler=MaxAbsScaler(); X=scaler.fit_transform(X)
    y=np.array([r["feasible"] for r in rows],dtype=int); w=weights(rows); mask=y==1
    require(mask.any(),"No feasible outcomes")
    clf=estimator(method,True) if len(set(y))>1 else DummyClassifier(strategy="prior")
    clf.fit(X,y,sample_weight=w)
    delta=estimator(method); svc=estimator(method)
    targets=np.array([1000*r["delta"]/r["scale"] for r in rows if r["feasible"]])
    services=np.array([100*r["service"] for r in rows if r["feasible"]])
    delta.fit(X[mask],targets,sample_weight=w[mask]); svc.fit(X[mask],services,sample_weight=w[mask])
    return {"vectorizer":v,"scaler":scaler,"feasible":clf,"delta":delta,"service":svc,"method":method,"fitSeconds":time.perf_counter()-t,"trainRows":len(rows),"trainFirms":len(set(r["firm"] for r in rows))}
def predict(model,rows):
    t=time.perf_counter()
    X=model["scaler"].transform(model["vectorizer"].transform([r["features"] for r in rows]))
    clf=model["feasible"]; p=clf.predict_proba(X)
    pf=p[:,list(clf.classes_).index(1)] if 1 in clf.classes_ else np.zeros(len(rows))
    yd=model["delta"].predict(X); ys=model["service"].predict(X)
    out=[]
    for r,a,b,c in zip(rows,pf,yd,ys):
        out.append({"candidate":r["candidate"],"probabilityFeasible":float(a),"predictedDelta":float(b*r["scale"]/1000),"predictedServiceDelta":float(c/100)})
    return out,time.perf_counter()-t
def choose(rows, predictions, threshold=.75, service_guard=False, margin=0.):
    keep=next(i for i,r in enumerate(rows) if r["kind"]=="keep")
    eligible=[i for i,p in enumerate(predictions) if i!=keep and p["probabilityFeasible"]>=threshold and p["predictedDelta"]>margin*rows[i]["scale"] and (not service_guard or p["predictedServiceDelta"]>=-.001)]
    eligible.sort(key=lambda i:(-predictions[i]["predictedDelta"],rows[i]["candidate"]))
    return (eligible+[keep])[:3]
def metrics(rows,preds,threshold=.75,service_guard=False,margin=0.,baseline=None):
    groups=defaultdict(list)
    for i,r in enumerate(rows): groups[r["group"]].append(i)
    details=[]
    for g,inds in groups.items():
        rr=[rows[i] for i in inds]; pp=[preds[i] for i in inds] if preds is not None else []
        keep=next(i for i,r in enumerate(rr) if r["kind"]=="keep")
        valid=[i for i,r in enumerate(rr) if r["feasible"] and (not service_guard or r["service"]>=-.001)]
        best=max(valid,key=lambda i:rr[i]["delta"])
        if baseline=="keep": chosen=[keep]
        elif baseline=="manual":
            # A predeclared conventional single-site/manual cyclic preference; no actual outcomes consulted.
            cs=[i for i,r in enumerate(rr) if r["kind"]=="single" and r.get("readPolicy","R2")=="R2" and r["refs"]==["manual"] and any(":single" in x for x in r["labels"])]
            chosen=[cs[0]] if cs else [keep]
        else: chosen=choose(rr,pp,threshold,service_guard,margin)
        first=rr[chosen[0]]
        failed=not first["feasible"]
        # Explicit conservative fallback if implementation is infeasible; count failures separately.
        realized=0. if failed else first["delta"]
        violation=bool(not failed and first["service"]<-.001)
        optimal=rr[best]["delta"]; tol=max(1.,.0001*rr[best]["scale"])
        regret=optimal-realized
        details.append({"group":g,"firm":first["firm"],"mode":first["mode"],"state":first["state"],"stratum":first["stratum"],"workforce":first["workforce"],"selected":first["candidate"],"selectedLabels":first["labels"],"selectedPolicy":first.get("readPolicy","R2"),"oraclePolicy":rr[best].get("readPolicy","R2"),"selectedRefs":first["refs"],"oracleRefs":rr[best]["refs"],"oracle":rr[best]["candidate"],"oracleDelta":optimal,"realizedDelta":realized,"regret":regret,"normalizedRegret":regret/first["scale"],"normalizedDelta":realized/first["scale"],"infeasible":failed,"serviceViolation":violation,"top1":chosen[0] in valid and abs(first["delta"]-optimal)<=tol,"top3":any(i in valid and abs(rr[i]["delta"]-optimal)<=tol for i in chosen),"keep":chosen[0]==keep})
    return summarize(details),details
def summarize(details):
    if not details:return {}
    # Equal weight per independent company (not per alternative or market).
    by=defaultdict(list)
    for r in details:by[r["firm"]].append(r)
    keys=("oracleDelta","realizedDelta","regret","normalizedRegret","normalizedDelta","infeasible","serviceViolation","top1","top3","keep")
    m={k:float(np.mean([np.mean([r[k] for r in rs]) for rs in by.values()])) for k in keys}
    m.update(firms=len(by),groups=len(details))
    return m
def validation_margin(rows,preds):
    by=defaultdict(list)
    for r,p in zip(rows,preds):
        if r["feasible"]:by[r["firm"]].append(abs(r["delta"]-p["predictedDelta"])/r["scale"])
    # Descriptive group-level residual quantile; not a calibrated guarantee.
    vals=[max(x) for x in by.values()]
    return float(np.quantile(vals,.90)) if vals else 0.
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--root",required=True);ap.add_argument("--out",required=True);ap.add_argument("--train-shards",type=int,default=42);ap.add_argument("--validation-shards",type=int,default=14);ap.add_argument("--seed",type=int,default=403026);args=ap.parse_args()
    out=Path(args.out);out.mkdir(parents=True,exist_ok=False)
    tr,tm=read_split(args.root,"train",args.train_shards,args.seed); va,vm=read_split(args.root,"validation",args.validation_shards,args.seed);disjoint(tm,vm)
    leaderboard=[]
    # Disallow missing feasible family/mode coverage across the entire development split.
    for meta in (tm,vm):
        require_coverage(meta)
    for method in METHODS:
        for mode in MODES:
            rr=[r for r in tr if mode=="all" or r["mode"]==mode]
            model=fit_model(method,rr); key=method+"__"+mode
            predictions,seconds=predict(model,va)
            margin=validation_margin(va,predictions)
            # Optimize normalized regret, tie-break infeasible recommendations and computation.
            options=[]
            for t in (.5,.75,.9):
                for m in (0.,margin):
                    stats,_=metrics(va,predictions,t,False,m)
                    options.append((stats["normalizedRegret"],stats["infeasible"],-stats["normalizedDelta"],t,m,stats))
            opt=min(options,key=lambda x:x[:5])
            model.update(threshold=opt[3],margin=opt[4],validationResidual=margin,trainingMode=mode)
            model["validationStats"]=opt[5]
            path=out/(key+".joblib"); joblib.dump(model,path,compress=3)
            digest=hashlib.sha256(path.read_bytes()).hexdigest()
            row={"key":key,"method":method,"trainingMode":mode,"threshold":opt[3],"margin":opt[4],"validationResidual":margin,"fitSeconds":model["fitSeconds"],"validationPredictSeconds":seconds,"bytes":path.stat().st_size,"sha256":digest,"validation":opt[5],"trainRows":model["trainRows"],"trainFirms":model["trainFirms"]}
            leaderboard.append(row);print("V403_FIT",json.dumps(row),flush=True)
    leaderboard.sort(key=lambda r:(r["validation"]["normalizedRegret"],r["validation"]["infeasible"],r["fitSeconds"],r["key"]))
    frozen={"version":"4.0.3","seed":args.seed,"winner":leaderboard[0]["key"],"models":leaderboard,"train":tm,"validation":vm,"status":"frozen before test","industrialCalibration":False}
    (out/"freeze.json").write_text(json.dumps(frozen,indent=2))
    print("V403_FROZEN",frozen["winner"],flush=True)
if __name__=="__main__":main()

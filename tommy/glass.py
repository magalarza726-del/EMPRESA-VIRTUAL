"""V5.3: shallow, directly interpretable three-tree baseline.
Fit and confirm are separate commands; never retune with test.
Only local trusted model bundles may be loaded. No automatic production promotion.
"""
import argparse,json,hashlib
from pathlib import Path
from collections import Counter
import numpy as np
import joblib
from sklearn.tree import DecisionTreeClassifier,DecisionTreeRegressor,export_text
from projection import KEYS,SCHEMA
from learn import file_sha,to_predictions
from pack import load_pack
from provenance import paths,audit,disjoint,save_provenance,load_provenance
from policy import PROFILES,score,ordering,release_gates
from scientific import category
from pack_reader import require
from fit_mega import grid

def fit_tree(X,rows,omit=()):
    mask=(np.ptp(X,axis=0)>0)&np.array([category(k) not in omit for k in KEYS])
    require(mask.any(),"No features after ablation")
    y=np.array([r["feasible"] for r in rows],dtype=bool);require(y.any(),"No feasible rows")
    counts=Counter()
    for r in rows:counts[r["firm"]]+=r["samplingWeight"]
    w=np.array([r["samplingWeight"]/counts[r["firm"]] for r in rows]);w*=len(w)/w.sum()
    kw={"max_depth":4,"min_samples_leaf":20,"random_state":53026}
    a=DecisionTreeClassifier(**kw).fit(X[:,mask],y.astype(int),sample_weight=w)
    b=DecisionTreeRegressor(**kw).fit(X[y][:,mask],[1000*r["delta"]/r["scale"] for r in rows if r["feasible"]],sample_weight=w[y])
    c=DecisionTreeRegressor(**kw).fit(X[y][:,mask],[100*r["service"] for r in rows if r["feasible"]],sample_weight=w[y])
    return {"schema":SCHEMA,"mask":mask,"feasible":a,"value":b,"service":c}

def predict(b,X,rows):
    require(b["schema"]==SCHEMA and X.shape[1]==len(KEYS),"Invalid schema")
    xx=X[:,b["mask"]];clf=b["feasible"];p=clf.predict_proba(xx)
    pf=p[:,list(clf.classes_).index(1)] if 1 in clf.classes_ else np.zeros(len(X))
    return to_predictions(np.column_stack([pf,b["value"].predict(xx)/1000,b["service"].predict(xx)/100]),rows)

def combine(ps):
    X=[];rows=[]
    for p in ps:
        x,r,_=load_pack(p);X.append(x);rows.extend(r)
    return np.concatenate(X),rows

def diagnostics(rows,pred):
    nonkeep=[(r,p) for r,p in zip(rows,pred) if r["kind"]!="keep"]
    require(nonkeep,"No nonkeep candidates")
    # Equal company weight; diagnostic calibration of scores, not proof of calibrated probabilities.
    counts=Counter(r["firm"] for r,p in nonkeep)
    w=np.array([1/counts[r["firm"]] for r,p in nonkeep]);w/=w.sum()
    y=np.array([r["feasible"] for r,p in nonkeep],float);q=np.array([p["probabilityFeasible"] for r,p in nonkeep])
    bins=[]
    for j in range(10):
        m=(q>=j/10)&((q<(j+1)/10) if j<9 else (q<=1))
        if m.any():bins.append({"lo":j/10,"hi":(j+1)/10,"count":int(m.sum()),"weight":float(w[m].sum()),"meanScore":float(np.average(q[m],weights=w[m])),"observed":float(np.average(y[m],weights=w[m]))})
    valid=[(r,p) for r,p in nonkeep if r["feasible"]];require(valid,"No feasible nonkeep")
    n=Counter(r["firm"] for r,p in valid);v=np.array([1/n[r["firm"]] for r,p in valid])
    return {"brier":float(np.sum(w*(q-y)**2)),"ece":sum(b["weight"]*abs(b["meanScore"]-b["observed"]) for b in bins),"reliabilityBins":bins,
            "normalizedMAE":float(np.average([abs(r["delta"]-p["predictedDelta"])/r["scale"] for r,p in valid],weights=v)),
            "serviceMAE":float(np.average([abs(r["service"]-p["predictedServiceDelta"]) for r,p in valid],weights=v))}

def fit(root,generation,out,omit):
    tr=paths(root,"train",generation);va=paths(root,"validation",generation)
    tm=audit(tr,"train");vm=audit(va,"validation");disjoint(tm,vm)
    X,rows=combine(tr);b=fit_tree(X,rows,omit);del X,rows
    X,rows=combine(va);pp=predict(b,X,rows)
    frontier=[]
    for s in grid("glass"):
        s["development"]=score(rows,pp,s)[0];frontier.append(s)
    policies={}
    for profile,budget in PROFILES.items():
        valid=[s for s in frontier if s["development"]["infeasible"]<=.01+1e-12 and s["development"]["serviceViolation"]<=budget+1e-12]
        require(valid,"No policy");policies[profile]=min(valid,key=ordering)
    out=Path(out);out.mkdir(parents=True,exist_ok=False)
    joblib.dump(b,out/"glass.joblib");save_provenance(out/"provenance.json.gz",{"train":tm,"validation":vm})
    names=np.asarray(KEYS)[b["mask"]].tolist()
    rules={k:export_text(b[k],feature_names=names,decimals=6,max_depth=5) for k in ("feasible","value","service")}
    (out/"rules.json").write_text(json.dumps({"featureTransform":"signed log1p","targets":{"value":"1000*delta/scale","service":"100*delta_service"},"trees":rules},indent=2))
    f={"version":"5.3","generation":generation,"status":"frozen before test","schema":SCHEMA,"omittedGroups":list(omit),"modelSha256":file_sha(out/"glass.joblib"),"provenanceSha256":file_sha(out/"provenance.json.gz"),"rulesSha256":file_sha(out/"rules.json"),"policies":policies,"frontier":frontier,"validationDiagnostics":diagnostics(rows,pp),"industrialCalibration":False}
    (out/"freeze.json").write_text(json.dumps(f,indent=2,allow_nan=False))

def confirm(root,frozen,out):
    p=Path(frozen);f=json.loads((p/"freeze.json").read_text())
    require(f["status"]=="frozen before test" and f["schema"]==SCHEMA,"Invalid freeze")
    for n,k in [("glass.joblib","modelSha256"),("provenance.json.gz","provenanceSha256"),("rules.json","rulesSha256")]:require(file_sha(p/n)==f[k],"Hash mismatch")
    provenance=load_provenance(p/"provenance.json.gz");ps=paths(root,"test",f["generation"]);test=audit(ps,"test")
    for m in provenance.values():disjoint(m,test)
    X,rows=combine(ps);b=joblib.load(p/"glass.joblib");pred=predict(b,X,rows)
    profiles={k:score(rows,pred,s)[0] for k,s in f["policies"].items()}
    from train import metrics
    baselines={k:metrics(rows,None,baseline=k)[0] for k in ("manual","keep")}
    report={"version":"5.3","freezeSha256":file_sha(p/"freeze.json"),"testCompanies":len(test["firms"]),"profiles":profiles,"gates":{k:release_gates(v) for k,v in profiles.items()},"baselines":baselines,"diagnostics":diagnostics(rows,pred),"industrialCalibration":False,"caveat":"Research comparator only; no automatic registry promotion."}
    out=Path(out);out.mkdir(parents=True,exist_ok=False);(out/"report.json").write_text(json.dumps(report,indent=2,allow_nan=False))
    save_provenance(out/"test-provenance.json.gz",test)

if __name__=="__main__":
    p=argparse.ArgumentParser();sub=p.add_subparsers(dest="command",required=True)
    a=sub.add_parser("fit");a.add_argument("--root",required=True);a.add_argument("--generation",choices=["1k","3k"],required=True);a.add_argument("--out",required=True);a.add_argument("--omit",action="append",default=[])
    a=sub.add_parser("confirm");a.add_argument("--root",required=True);a.add_argument("--frozen",required=True);a.add_argument("--out",required=True)
    a=p.parse_args()
    if a.command=="fit":fit(a.root,a.generation,a.out,a.omit)
    else:confirm(a.root,a.frozen,a.out)

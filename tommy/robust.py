"""V5.9 research-only robust and glass selectors. No outcome inputs at inference."""
import argparse,json,hashlib
from pathlib import Path
from collections import defaultdict
import numpy as np
import joblib
from sklearn.ensemble import ExtraTreesRegressor
from sklearn.tree import DecisionTreeRegressor,export_text
from projection import project,sale_scale,KEYS
from registry import Registry
from scientific import digest

SEED=59026
SCENARIOS=["reference","demand_up","demand_down","regime_shift","volatile","sensor","joint"]
COUNTS={"train":42,"validation":14,"test":21}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def load(root,split,mode="dataset",pilot=False):
    reports=[]
    for p in sorted(Path(root).glob("**/report.json")):
        r=json.loads(p.read_text())
        require(r["split"]==split and r["mode"]==mode and r["seed"]==SEED,"Wrong split/mode/seed")
        require(r["company"]==f"V34-{SEED}-{split}-{r['index']}","Wrong company")
        require(r["days"]==(7 if pilot else 3650),"Wrong horizon")
        reports.append(r)
    require(reports,"No reports")
    require(len({(r["index"],r["workforce"]) for r in reports})==len(reports),"Duplicate case")
    require(len({r["commit"] for r in reports})==1,"Mixed commits")
    if mode=="dataset" and not pilot:
        require(sorted(r["index"] for r in reports)==list(range(COUNTS[split])),"Incomplete split")
        require(all(r["repeats"]==4 and [s["name"] for s in r["scenarios"]]==SCENARIOS for r in reports),"Wrong protocol")
    return reports
def rows(r):
    req=r["request"];scale=sale_scale(req["features"]);cs=req["candidates"]
    require(len([c for c in cs if c["kind"]=="keep"])==1,"Missing unique keep")
    ids={c["candidate"] for c in cs}
    for s in r["scenarios"]:
        require({x["candidate"] for x in s["rows"]}==ids,"Portfolio mismatch")
        require(len(s["rows"])==len(ids)*s["repeats"],"Incomplete outcomes")
    result=[]
    for c in cs:
        x=project(req["features"],c["features"],c["readPolicy"]);sums=[]
        for s in r["scenarios"]:
            rr=[z for z in s["rows"] if z["candidate"]==c["candidate"]]
            require(sorted(z["rep"] for z in rr)==list(range(s["repeats"])),"Missing replicate")
            ok=all(z["feasible"] for z in rr)
            # Each failed scenario uses keep fallback; retain infeasibility separately.
            avg=lambda k:float(np.mean([z[k] for z in rr])) if ok else 0.
            sums.append({"name":s["name"],"feasible":ok,"delta":avg("delta"),"serviceDelta":avg("serviceDelta"),"iriDelta":avg("iriDelta")})
        ds=np.array([z["delta"]/scale*1000 for z in sums]);ss=np.array([z["serviceDelta"]*100 for z in sums])
        # Equal-weight scenario stress utility, NOT probability-calibrated CVaR95.
        downside=float(np.mean(np.sort(np.maximum(0,-ds))[-2:]))
        y=[float(ds.mean()),downside,float(ss.min()),float(all(z["feasible"] for z in sums))]
        require(np.isfinite(x).all() and np.isfinite(y).all(),"Nonfinite data")
        result.append({"candidate":c["candidate"],"labels":c["labels"],"kind":c["kind"],"x":x,"y":np.array(y),"scale":scale,"scenarios":sums})
    return result
def model_fit(groups,glass=False):
    flat=[q for g in groups for q in g];X=np.stack([q["x"] for q in flat]);Y=np.stack([q["y"] for q in flat])
    w=np.concatenate([np.full(len(g),1/len(g)) for g in groups]);mask=np.ptp(X,axis=0)>0
    require(mask.any(),"No variable features")
    # Standardize targets for joint splits, retain natural units when predicting.
    mu=Y.mean(axis=0);sd=np.maximum(Y.std(axis=0),1e-8)
    model=DecisionTreeRegressor(max_depth=4,min_samples_leaf=8,random_state=SEED) if glass else ExtraTreesRegressor(n_estimators=96,max_depth=12,min_samples_leaf=4,max_features=.45,n_jobs=2,random_state=SEED)
    model.fit(X[:,mask],(Y-mu)/sd,sample_weight=w)
    return {"model":model,"mask":mask,"mu":mu,"sd":sd,"featureKeys":KEYS}
def predict(bundle,group):
    X=np.stack([r["x"] for r in group]);p=bundle["model"].predict(X[:,bundle["mask"]])*bundle["sd"]+bundle["mu"]
    p[:,1]=np.maximum(0,p[:,1]);p[:,3]=np.clip(p[:,3],0,1)
    for i,r in enumerate(group):
        if r["kind"]=="keep":p[i]=[0,0,0,1]
    return p
def choose(g,p,spec):
    keep=next(i for i,r in enumerate(g) if r["kind"]=="keep")
    if spec.get("keepOnly"):return keep
    u=p[:,0]-spec["risk"]*p[:,1]
    eligible=[i for i in range(len(g)) if i==keep or (p[i,3]>=spec["feas"] and p[i,2]>=spec["service"] and u[i]>spec["margin"])]
    return max(eligible,key=lambda i:(u[i],i==keep,-i))
def utility(r):return float(r["y"][0]-.5*r["y"][1])
def actual(g,i):
    q=g[i];oracle=max((utility(r) for r in g if r["y"][3]==1),default=0)
    # Robust objective measured in thousandths of sales; larger is better.
    return {"candidate":q["candidate"],"labels":q["labels"],"keep":q["kind"]=="keep","feasible":bool(q["y"][3]),"utility":utility(q),"regret":oracle-utility(q),"meanDelta":float(q["y"][0]*q["scale"]/1000),"normalizedMeanDelta":float(q["y"][0]/1000),"downside":float(q["y"][1]*q["scale"]/1000),"serviceViolation":bool(q["y"][2]<-.5),"scenarioLossRate":float(np.mean([s["delta"]<0 for s in q["scenarios"]])),"scenarios":q["scenarios"],"scale":q["scale"]}
def tune(bundle,groups):
    pred=[predict(bundle,g) for g in groups];options=[]
    for risk in [0,.5,1,2]:
        for feas in [.5,.8,.95]:
            for service in [-100.,-.5]:
                for margin in [0.,.05]:
                    options.append({"risk":risk,"feas":feas,"service":service,"margin":margin})
    options.append({"keepOnly":True})
    scores=[]
    for s in options:
        ds=[actual(g,choose(g,p,s)) for g,p in zip(groups,pred)]
        # Equal weight normalized regret and size-weighted regret; fixed prior, no test tuning.
        norm=np.mean([d["regret"] for d in ds]);money=np.average([d["regret"] for d in ds],weights=[d["scale"] for d in ds])
        score=float(.5*norm+.5*money+10*np.mean([not d["feasible"] for d in ds])+2*np.mean([d["serviceViolation"] for d in ds]))
        scores.append((score,s))
    score,s=min(scores,key=lambda z:z[0]);return {**s,"validationScore":score}
def fit(train,val,out,pilot=False):
    a=load(train,"train",mode="pilot" if pilot else "dataset",pilot=pilot);b=load(val,"validation",mode="pilot" if pilot else "dataset",pilot=pilot)
    require(not ({r["company"] for r in a}&{r["company"] for r in b}),"Leakage")
    require(a[0]["commit"]==b[0]["commit"],"Mixed commits")
    ga=list(map(rows,a));gb=list(map(rows,b));p=Path(out);p.mkdir(parents=True,exist_ok=False)
    policies={}
    for name,glass in [("robust",False),("glass",True)]:
        m=model_fit(ga,glass);spec=tune(m,gb);joblib.dump(m,p/(name+".joblib"));policies[name]=spec
        if glass:
            (p/"glass-rules.txt").write_text(export_text(m["model"],feature_names=list(np.array(KEYS)[m["mask"]]),max_depth=4))
    manifest={"version":"5.9","seed":SEED,"pilot":pilot,"commit":a[0]["commit"],"train":[r["company"] for r in a],"validation":[r["company"] for r in b],"policies":policies,"files":{n:sha(p/n) for n in ("robust.joblib","glass.joblib","glass-rules.txt")},"status":"frozen before test","industrialCalibration":False,"caveat":"Stress scenario weights are experimental, not probability estimates; no production promotion."}
    (p/"freeze.json").write_text(json.dumps(manifest,indent=2,allow_nan=False))
    print("TOMMY_ROBUST_FROZEN",len(a),len(b),policies)
def stats(ds):
    keys=("utility","regret","meanDelta","normalizedMeanDelta","downside","scenarioLossRate")
    out={k:float(np.mean([d[k] for d in ds])) for k in keys}
    out.update(firms=len(ds),infeasibleRate=float(np.mean([not d["feasible"] for d in ds])),keepRate=float(np.mean([d["keep"] for d in ds])),serviceViolationRate=float(np.mean([d["serviceViolation"] for d in ds])))
    return out
def paired(a,b,key):
    x=np.array([u[key]-v[key] for u,v in zip(a,b)]);rng=np.random.default_rng(SEED)
    return {"difference":float(x.mean()),"ci95":np.quantile(x[rng.integers(len(x),size=(4000,len(x)))].mean(axis=1),[.025,.975]).tolist()}
def confirm(test,models,frozen,out):
    rs=load(test,"test");p=Path(frozen);f=json.loads((p/"freeze.json").read_text());require(not f["pilot"] and f["commit"]==rs[0]["commit"],"Wrong freeze")
    require(not set(f["train"]+f["validation"])&{r["company"] for r in rs},"Test leakage")
    for n,h in f["files"].items():require(sha(p/n)==h,"Bundle checksum mismatch")
    bundles={n:joblib.load(p/(n+".joblib")) for n in ("robust","glass")}
    reg=Registry(models);details=defaultdict(list)
    for r in rs:
        g=rows(r);req=r["request"]
        base=reg.recommend(req,"base","balanced")
        keep=next(i for i,q in enumerate(g) if q["kind"]=="keep")
        choices={"keep":keep,"base":next((i for i,q in enumerate(g) if base["recommended"] and q["candidate"]==base["recommended"]["candidate"]),keep)}
        for n,m in bundles.items():choices[n]=choose(g,predict(m,g),f["policies"][n])
        choices["oracle"]=max((i for i,q in enumerate(g) if q["y"][3]==1),key=lambda i:utility(g[i]))
        for n,i in choices.items():details[n].append({**actual(g,i),"company":r["company"],"sku":r["sku"],"band":r["band"],"workforce":r["workforce"],"market":r["market"]})
    summary={n:stats(ds) for n,ds in details.items()}
    strata={n:{key:{str(v):stats([d for d in ds if d[key]==v]) for v in sorted({d[key] for d in ds})} for key in ("band","workforce","market")} for n,ds in details.items()}
    scenarios={n:{s:{"meanDelta":float(np.mean([next(x["delta"] for x in d["scenarios"] if x["name"]==s) for d in ds])),"lossRate":float(np.mean([next(x["delta"] for x in d["scenarios"] if x["name"]==s)<0 for d in ds]))} for s in SCENARIOS} for n,ds in details.items()}
    result={"version":"5.9","freezeSHA256":sha(p/"freeze.json"),"baseConfigSHA256":digest(reg.load("base").config),"summary":summary,"strata":strata,"scenarios":scenarios,"pairedVsBase":{n:{k:paired(details[n],details["base"],k) for k in ("regret","meanDelta","downside","utility")} for n in ("robust","glass")},"individual":details,"industrialCalibration":False,"noRetuning":True,"scope":"New synthetic test firms, limited portfolios, scenario weights not probabilities; seed 54026 final holdout untouched."}
    Path(out).write_text(json.dumps(result,indent=2,allow_nan=False));print("TOMMY_ROBUST_TEST_OK",json.dumps(summary))
if __name__=="__main__":
    p=argparse.ArgumentParser();sub=p.add_subparsers(dest="cmd",required=True)
    a=sub.add_parser("fit");a.add_argument("--train",required=True);a.add_argument("--validation",required=True);a.add_argument("--out",required=True);a.add_argument("--pilot",action="store_true")
    b=sub.add_parser("confirm");b.add_argument("--test",required=True);b.add_argument("--models",required=True);b.add_argument("--frozen",required=True);b.add_argument("--out",required=True)
    a=p.parse_args()
    if a.cmd=="fit":fit(a.train,a.validation,a.out,a.pilot)
    else:confirm(a.test,a.models,a.frozen,a.out)

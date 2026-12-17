"""Variable-cardinality network features; no three-warehouse slot assumption.
All models see the same observable aggregate representation and same firms.
Train/validation/test reports share finite action library. Test forecast rows are
used only by direct/hybrid selectors, not for fitting or hyperparameter choice.
"""
import argparse,json,math,time
from pathlib import Path
from collections import defaultdict
import numpy as np
import joblib
from sklearn.ensemble import ExtraTreesRegressor,RandomForestRegressor,HistGradientBoostingRegressor
from sklearn.multioutput import MultiOutputRegressor
from sklearn.linear_model import Ridge
from sklearn.tree import DecisionTreeRegressor
from reviewer import sha
from scientific import digest
from hybrid import require,write
from scipy.optimize import lsq_linear
from calibrated import structural,ranks as calibrated_ranks,FEATURES
ROOTS=(524026,524126,524226)
COUNTS={"train":24,"validation":12,"test":18}
MODEL_SEEDS=(524031,524032,524033)
BUDGETS=(2,4,8)
# Fixed low dimensional, permutation-invariant pooling. No hidden physical stock.
COMPANY=("budget","workingCapital","wage","discountRate","holdingRateDaily","shortageRate","sku")
LABOR=("shiftMinutes","pickMinutesPerUnit","pickSetupMinutes","erpConstrainedFraction","targetUtilization","contractMultiplier","overtimeMultiplier")
SITE=("staff","capacity","rackHeightM","routeDistanceM","fixedReadDistanceM","errorRate","shrinkRate","reserve","leadTimeDays","trainingLevel")
PRODUCT=("record","demandEstimate","price","cost","cv","metalFraction","liquidFraction","occlusion","volume","pack","palletUnits")
EQUIP=("price","integration","trainingFee","annualMaintenance","annualLicense","lifeYears","readProbability","availability","coverage","effectiveReadsPerSec","latencyDays","operatorFraction","handlingSeconds","tagPrice","scanPrice","rangeM","prevention")
FAMILIES=("manual","barcode","rfid","vision","depth","lidar","weight","radar","ultrasonic","ble","uwb","confirmation")
def pool(values):
    a=np.asarray(values,float)
    return [float(a.sum()),float(a.mean()),float(a.min()),float(a.max()),float(a.std())] if len(a) else [0.]*5
def features(req,c):
    f=req["features"];co=f["company"];ctx=f["decisionContext"];ws=f["warehouses"];ps=[p for w in ws for p in w["products"]]
    ch=c["changes"];selected=[ws[d["site"]] for d in ch];es=[d["equipment"] for d in ch];p2=[p for w in selected for p in w["products"]]
    a=[float(co[k] or 0) for k in COMPANY]+[float(co["laborPolicy"].get(k,0)) for k in LABOR]+[len(ws),ctx["days"]/365,len(ch)]
    a += [float(ctx["workforce"]==k) for k in ("fixed","adaptive-common","contract-flex")]
    a += [float(ctx["business"]==k) for k in ("retail","ecommerce","wholesale","legacy")]
    for rows,keys in ((ws,SITE),(ps,PRODUCT),(selected,SITE),(p2,PRODUCT),(es,EQUIP)):
        for k in keys:a+=pool([float(x.get(k,0) or 0) for x in rows])
    a += [sum(e["family"]==k for e in es) for k in FAMILIES]
    a += pool([d["strategy"]["fraction"]/max(1,d["strategy"]["interval"]) for d in ch])
    a += [sum(p["record"]*p["cost"] for p in ps),sum(p["price"]*p["demandEstimate"] for p in ps),sum(p["record"]*p["cost"] for p in p2),sum(p["price"]*p["demandEstimate"] for p in p2)]
    x=np.asarray(a,dtype=float);require(np.isfinite(x).all(),"Nonfinite network input")
    return np.sign(x)*np.log1p(abs(x))
def scale(req):
    return max(1000.,req["features"]["decisionContext"]["days"]*sum(p["price"]*p["demandEstimate"] for w in req["features"]["warehouses"] for p in w["products"]))
def load(root,split):
    rs=[json.loads(p.read_text()) for p in Path(root).glob("**/report.json")]
    require(sorted(r["index"] for r in rs)==list(range(COUNTS[split])),"Incomplete cohort "+split)
    for r in rs:
        require(r["version"]=="5.24" and r["kind"]=="network" and r["split"]==split and r["seed"]==ROOTS[r["index"]%3] and r["company"]==f"V34-{r['seed']}-{split}-{r['index']}" and not r["pilot"],"Wrong cohort")
        require(r["root"]==r["seed"]+3000 and r["repeats"]==2 and r["forecast"],"Wrong forecast")
        if split=="test":
            require(r["evaluation"]["root"]==r["seed"]+4000 and r["evaluation"]["repeats"]==4,"Wrong evaluation")
            require(not {x["seed"] for a in r["rows"] for x in a["rows"]}&{x["seed"] for a in r["evaluation"]["rows"] for x in a["rows"]},"Seed leak")
        require(len(r["request"]["features"]["warehouses"])==r["sites"] and r["request"]["features"]["decisionContext"]["days"]==r["years"]*365,"Domain mismatch")
    require(len({r["commit"] for r in rs})==1,"Mixed commits")
    return sorted(rs,key=lambda r:r["index"])
def group(r,actual=False):
    req=r["request"];sc=scale(req);rows=r["evaluation"]["rows"] if actual else r["rows"];m={q["candidate"]:q["metrics"] for q in rows}
    ids=[c["candidate"] for c in req["candidates"]];require(len(m)==len(ids) and set(m)==set(ids) and ids.count("keep")==1,"Bad portfolio")
    return [{"id":c["candidate"],"x":features(req,c),"y":np.array([m[c["candidate"]]["utility"]/sc*1000,m[c["candidate"]]["minService"]*100,float(m[c["candidate"]]["feasible"])]),"metrics":m[c["candidate"]],"scale":sc} for c in req["candidates"]]
# Each family receives exactly six configurations; all fixed before test.
GRID={
 "ridge":[{"alpha":a} for a in (.001,.01,.1,1,10,100)],
 "glass":[{"max_depth":d,"min_samples_leaf":l} for d,l in ((2,4),(3,4),(4,4),(4,8),(6,4),(6,8))],
 "forest":[{"n_estimators":64,"max_depth":d,"min_samples_leaf":l,"max_features":m} for d,l,m in ((4,4,.5),(8,4,.5),(12,4,.5),(8,2,.5),(8,8,.5),(8,4,1.))],
 "robust":[{"n_estimators":64,"max_depth":d,"min_samples_leaf":l,"max_features":m} for d,l,m in ((4,4,.5),(8,4,.5),(12,4,.5),(8,2,.5),(8,8,.5),(8,4,1.))]
}
def fit(gs,name,params,seed):
    flat=[r for g in gs for r in g];X=np.stack([r["x"] for r in flat]);Y=np.stack([r["y"] for r in flat])
    W=np.concatenate([np.full(len(g),1/len(g)) for g in gs]);mask=np.ptp(X,axis=0)>0
    require(mask.any(),"Constant inputs")
    # Standardize based on TRAIN only, including Ridge input standardization.
    mu=np.average(X[:,mask],axis=0,weights=W);sd=np.maximum(np.sqrt(np.average((X[:,mask]-mu)**2,axis=0,weights=W)),1e-8)
    ym=np.average(Y,axis=0,weights=W);ys=np.maximum(np.sqrt(np.average((Y-ym)**2,axis=0,weights=W)),1e-8)
    cls={"ridge":Ridge,"glass":DecisionTreeRegressor,"forest":RandomForestRegressor,"robust":ExtraTreesRegressor,"gradient_boosting":HistGradientBoostingRegressor}[name]
    kw={} if name=="ridge" else {"random_state":seed}
    if name in ("forest","robust"):kw["n_jobs"]=2
    model=MultiOutputRegressor(cls(**params,**kw),n_jobs=1) if name=="gradient_boosting" else cls(**params,**kw);model.fit((X[:,mask]-mu)/sd,(Y-ym)/ys,sample_weight=W)
    return {"model":model,"mask":mask,"mu":mu,"sd":sd,"ym":ym,"ys":ys}
def predict(bundle,g):
    X=np.stack([q["x"] for q in g]);p=bundle["model"].predict((X[:,bundle["mask"]]-bundle["mu"])/bundle["sd"])*bundle["ys"]+bundle["ym"]
    p[:,2]=np.clip(p[:,2],0,1);p[next(i for i,q in enumerate(g) if q["id"]=="keep")]=[0,0,1]
    require(np.isfinite(p).all(),"Nonfinite prediction")
    return p
def ordered(g,p):return [g[i]["id"] for i in sorted((i for i,q in enumerate(g) if q["id"]!="keep"),key=lambda i:(-p[i,0],g[i]["id"]))]
def pure(g,p):
    k=next(i for i,q in enumerate(g) if q["id"]=="keep")
    ix=[i for i,q in enumerate(g) if i==k or (p[i,2]>=.5 and p[i,1]>=-.5 and p[i,0]>0)]
    return g[max(ix,key=lambda i:(p[i,0],i==k,g[i]["id"]))]["id"]
def best(g,subset):
    ix=[q for q in g if q["id"] in subset and q["metrics"]["eligible"]]
    return max(ix,key=lambda q:(q["metrics"]["utility"],q["id"]=="keep",q["id"]))["id"]
def regret(g,c):
    q=next(q for q in g if q["id"]==c);o=next(q for q in g if q["id"]==best(g,[x["id"] for x in g]))
    return (o["metrics"]["utility"]-q["metrics"]["utility"])/q["scale"]*1000+10*(not q["metrics"]["feasible"])+2*(q["metrics"]["minService"]<-.005)
def heuristic(req):
    # Untuned engineering screen for variable domain, same data; kept separate
    # from calibrated V5.17 whose ten-year structural formulation is not assumed transferable.
    f=req["features"];co=f["company"];days=f["decisionContext"]["days"];vals={}
    for c in req["candidates"]:
        value=cost=0.
        for d in c["changes"]:
            w=f["warehouses"][d["site"]];e=d["equipment"];s=d["strategy"]
            v=sum(p["record"]*p["cost"] for p in w["products"])
            q=e["readProbability"]*e["availability"]*e["coverage"]/(1+e["latencyDays"])
            value+=v*min(1,365*(w["errorRate"]+w["shrinkRate"]))*q*.1*days/365
            cost+=e["price"]+e["integration"]+e["trainingFee"]+(e["annualMaintenance"]+e["annualLicense"])*days/365
        vals[c["candidate"]]=value-cost
    return sorted((k for k in vals if k!="keep"),key=lambda k:(-vals[k],k))
def structural_request(req):
    f=req["features"];cs=[]
    fields=("family","platform","granularity","price","integration","annualMaintenance","annualLicense","tagPrice","scanPrice","lifeYears","nominalReadsPerSec","effectiveReadsPerSec","rangeM","readProbability","falsePositiveRate","availability","coverage","setupMinutes","handlingSeconds","verifySeconds","correctionMinutes","travelMps","autonomyMinutes","rechargeMinutes","operatorFraction","trainingHoursPerWorker","trainingFee","installDays","removalCost","salvageFraction","latencyDays","prevention","metalPenalty","liquidPenalty","occlusionPenalty","relativeMeasurementError","locationErrorM","tagSeconds")
    old=[[{"equipment":d["equipment"],"strategy":d["strategy"]} for d in w["installed"]] for w in f["warehouses"]]
    for c in req["candidates"]:
        plan=[list(x) for x in old]
        for d in c["changes"]:
            plan[d["site"]]=[{"equipment":{k:d["equipment"][k] for k in fields},"strategy":d["strategy"]}]
        cs.append({"candidate":c["candidate"],"kind":c["kind"],"features":plan})
    return {"features":f,"candidates":cs}
def economic_inputs(req):
    r=structural_request(req)
    return r,structural(r,extended=True)
def fit_economic(a,b,A,B):
    sa=[economic_inputs(r["request"]) for r in a];sb=[economic_inputs(r["request"]) for r in b]
    X=[];Y=[];W=[]
    for (_,st),g in zip(sa,A):
        require([q["candidate"] for q in st]==[q["id"] for q in g],"Economic candidate mismatch")
        ok=[i for i,q in enumerate(g) if q["metrics"]["feasible"]]
        for i in ok:X.append(st[i]["x"]);Y.append(g[i]["y"][0]);W.append(1/len(ok))
    X=np.asarray(X);Y=np.asarray(Y);W=np.asarray(W);sd=np.maximum(np.sqrt(np.average(X**2,axis=0,weights=W)),1e-8)
    prior=np.array([1.,.1,1.,1.,1.,0.]);trials=[]
    for alpha in (0.,.001,.01,.1,1.,10.):
        mat=np.vstack([X*np.sqrt(W[:,None]),np.sqrt(alpha)*np.diag(sd)])
        target=np.r_[Y*np.sqrt(W),np.sqrt(alpha)*sd*prior]
        sol=lsq_linear(mat,target,bounds=(0,20),tol=1e-10,max_iter=2000)
        require(sol.success and np.isfinite(sol.x).all(),"Economic calibration failure")
        cfg={"coef":sol.x.tolist(),"weights":[.25]*4}
        loss=float(np.mean([regret(g,calibrated_ranks(r,cfg,st)[1]["calibrated_npv"]) for (r,st),g in zip(sb,B)]))
        trials.append({"alpha":alpha,"config":cfg,"meanLoss":loss})
    w=min(trials,key=lambda q:(q["meanLoss"],q["alpha"]))
    return {"selected":w,"trials":trials,"fitRows":len(Y),"features":FEATURES,"scope":"Same new 24 train / 12 validation firms, six regularization trials; deterministic constrained structural regression; no field calibration"}
def freeze(train,val,out):
    a=load(train,"train");b=load(val,"validation");require(a[0]["commit"]==b[0]["commit"],"Different commits")
    require(not {r["company"] for r in a}&{r["company"] for r in b},"Leakage")
    A=list(map(group,a));B=list(map(group,b));p=Path(out);p.mkdir(parents=True,exist_ok=False)
    results={};selected={}
    for name,configs in GRID.items():
        trials=[]
        for ix,params in enumerate(configs):
            losses=[]
            for seed in MODEL_SEEDS:
                m=fit(A,name,params,seed);losses.append(float(np.mean([regret(g,pure(g,predict(m,g))) for g in B])))
            trials.append({"index":ix,"params":params,"validationLossBySeed":losses,"meanLoss":float(np.mean(losses))})
        w=min(trials,key=lambda t:(t["meanLoss"],t["index"]));selected[name]=w;results[name]=trials
        for seed in MODEL_SEEDS:joblib.dump(fit(A,name,w["params"],seed),p/f"{name}-{seed}.joblib")
    economic=fit_economic(a,b,A,B)
    manifest={"economic":economic,"version":"5.24","status":"frozen before evaluation","commit":a[0]["commit"],"train":[r["company"] for r in a],"validation":[r["company"] for r in b],"dataDigests":{r["company"]:digest(r) for r in a+b},"grid":results,"selected":selected,"primary":min(selected,key=lambda n:(selected[n]["meanLoss"],n)),"modelSeeds":MODEL_SEEDS,"files":{f.name:sha(f) for f in p.glob("*.joblib")},"industrialCalibration":False}
    write(p/"freeze.json",manifest);print("V524_NETWORK_FREEZE_OK",manifest["primary"])
def confirm(test,frozen,out):
    rs=load(test,"test");p=Path(frozen);f=json.loads((p/"freeze.json").read_text())
    require(f["status"]=="frozen before evaluation" and f["commit"]==rs[0]["commit"],"Wrong freeze")
    require(not {r["company"] for r in rs}&set(f["train"]+f["validation"]),"Test leakage")
    for n,h in f["files"].items():require(sha(p/n)==h,"Model digest mismatch")
    models={(n,s):joblib.load(p/f"{n}-{s}.joblib") for n in GRID for s in MODEL_SEEDS}
    detail=[]
    for r in rs:
        g=group(r);actual=group(r,True);ids=[q["id"] for q in g];choices={"direct":best(g,ids),"keep":"keep"}
        orders={"heuristic":heuristic(r["request"]),"random":list(np.random.default_rng(r["seed"]+r["index"]).permutation([x for x in ids if x!="keep"]))}
        er,est=economic_inputs(r["request"]);eo,ep,_=calibrated_ranks(er,f["economic"]["selected"]["config"],est)
        choices["calibrated_npv"]=ep["calibrated_npv"];orders["calibrated_npv"]=eo["calibrated_npv"]
        seed_choices={}
        for n in GRID:
            ps=[predict(models[n,s],g) for s in MODEL_SEEDS]
            seed_choices[n]=[pure(g,x) for x in ps]
            pred=np.mean(ps,axis=0);choices[n]=pure(g,pred);orders[n]=ordered(g,pred)
        for n,order in orders.items():
            for k in BUDGETS:choices[f"{n}{k}"]=best(g,["keep"]+order[:k])
        # Check event stability of full forecast ranking vs independent evaluation,
        # not a post-test recommendation. Compare disjoint halves of 4 eval seeds.
        def half(ids0):
            from hybrid import score,choose
            # Reconstruct per-scenario rows from network report.
            rows=[{**z,"candidate":q["candidate"]} for q in r["evaluation"]["rows"] for z in q["rows"]]
            ss=[{"name":n,"rows":[z for z in rows if z["scenario"]==n]} for n in ("reference","joint")]
            sc=score(ss,ids,ids0)
            return choose(sc,ids,"keep")
        h1,h2=half(range(2)),half(range(2,4))
        res={}
        for n,c in choices.items():
            q=next(q for q in actual if q["id"]==c);res[n]={**q["metrics"],"candidate":c,"utilityNormalized":q["metrics"]["utility"]/q["scale"],"regret":regret(actual,c)}
        detail.append({"company":r["company"],"seed":r["seed"],"sites":r["sites"],"years":r["years"],"business":r["business"],"choices":choices,"modelSeedChoices":seed_choices,"evaluationHalves":[h1,h2],"sameEvaluationHalfWinner":h1==h2,"result":res})
    def stat(ds):
        return {n:{"meanDelta":float(np.mean([d["result"][n]["meanDelta"] for d in ds])),"utilityNormalized":float(np.mean([d["result"][n]["utilityNormalized"] for d in ds])),"regret":float(np.mean([d["result"][n]["regret"] for d in ds])),"serviceViolationRate":float(np.mean([d["result"][n]["minService"]<-.005 for d in ds]))} for n in ds[0]["result"]}
    primary=f["primary"]+"8";diff=np.array([d["result"][primary]["utilityNormalized"]-d["result"]["calibrated_npv8"]["utilityNormalized"] for d in detail]);rng=np.random.default_rng(524035)
    report={"version":"5.24","primary":primary,"summary":stat(detail),"byGeneratorSeed":{str(s):stat([d for d in detail if d["seed"]==s]) for s in ROOTS},"eventHalfAgreement":float(np.mean([d["sameEvaluationHalfWinner"] for d in detail])),"trainingSeedUnanimity":{n:float(np.mean([len(set(d["modelSeedChoices"][n]))==1 for d in detail])) for n in GRID},"primaryMinusCalibratedNPV8":{"mean":float(diff.mean()),"ci95":np.quantile(diff[rng.integers(len(diff),size=(4000,len(diff)))].mean(axis=1),[.025,.975]).tolist()},"individual":detail,"freezeSHA256":sha(p/"freeze.json"),"scope":"Exploratory new variable-domain models trained on 24, validated on 12, tested on 18. Three training and generator seeds, two forecast and four evaluation replicates. Small cells, no causal topology comparison; no industrial calibration; fixed action portfolio, no final holdout. Legacy heuristic is untuned; calibrated NPV adapted and fitted on the same new cohort, six alpha trials. V5.17 preserved."}
    write(out,report);print("V524_NETWORK_TEST_OK",primary,report["eventHalfAgreement"])
def main():
    p=argparse.ArgumentParser();s=p.add_subparsers(dest="cmd",required=True)
    a=s.add_parser("fit");a.add_argument("--train",required=True);a.add_argument("--validation",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("confirm");a.add_argument("--test",required=True);a.add_argument("--frozen",required=True);a.add_argument("--out",required=True)
    a=p.parse_args()
    if a.cmd=="fit":freeze(a.train,a.validation,a.out)
    else:confirm(a.test,a.frozen,a.out)
if __name__=="__main__":main()

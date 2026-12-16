"""V5.15 common-cohort benchmark, finite conventional optimizers, curves and freeze.
No future outcome fields enter any candidate prediction. Synthetic scope only.
"""
import argparse,json,hashlib,time
from pathlib import Path
from collections import defaultdict
import numpy as np
import joblib
from sklearn.linear_model import Ridge
from sklearn.tree import DecisionTreeRegressor,export_text
from sklearn.ensemble import RandomForestRegressor,ExtraTreesRegressor,HistGradientBoostingRegressor
from sklearn.multioutput import MultiOutputRegressor
from projection import project,sale_scale,KEYS,SCHEMA
from features import estimate_cost
from registry import Registry
from robust import rows as robust_rows,predict,choose,tune,actual,utility,stats,paired
from scientific import digest

DEV=515026;FINAL=54026
SCENARIOS=["reference","demand_up","demand_down","joint"]
METHODS=("ridge","glass","random_forest","gradient_boosting","robust")
SIZES=(8,16,28,50,100,500,1000,3000,5000,10000)
SEEDS=(515026,515027,515028)
def require(ok,msg):
    if not ok:raise ValueError(msg)
def sha(p):
    h=hashlib.sha256()
    with Path(p).open("rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()
def read(root,split,seed=DEV,expected=None,pilot=False):
    out=[]
    for p in sorted(Path(root).glob("**/report.json")):
        r=json.loads(p.read_text())
        require(r["version"]=="5.15" and r["split"]==split and r["seed"]==seed and r["company"]==f"V34-{seed}-{split}-{r['index']}","Wrong cohort")
        require(r["mode"]==("pilot" if pilot else "confirm" if seed==FINAL else "dataset"),"Wrong experiment mode")
        require(r["days"]==(7 if pilot else 3650) and r["repeats"]==(1 if pilot else 4),"Wrong horizon/repeats")
        require([s["name"] for s in r["scenarios"]]==SCENARIOS,"Wrong scenarios")
        require(len(r["technologyAudit"])==22 and len({a["ref"] for a in r["technologyAudit"]})==22,"Incomplete technology audit")
        out.append(r)
    require(out and len({r["company"] for r in out})==len(out),"Missing or duplicate firms")
    require(len({r["commit"] for r in out})==1,"Mixed source commits")
    if expected is not None:require(sorted(r["index"] for r in out)==list(range(expected)),"Incomplete declared cohort")
    return sorted(out,key=lambda r:r["index"])
def group(r):
    g=robust_rows(r)
    for q,c in zip(g,r["request"]["candidates"]):
        q["refs"]=c["references"]
        q["attemptedScenarios"]=q["scenarios"]
        # Fixed conservative accounting: if any scenario failed, implement keep instead
        # and count attempted infeasibility. Do not credit partially infeasible plans.
        if q["y"][3]==0:
            q["scenarios"]=[{**s,"delta":0.,"serviceDelta":0.,"iriDelta":0.} for s in q["scenarios"]]
            q["y"][:3]=0.
    return g
def fit_model(groups,name,seed=DEV):
    flat=[q for g in groups for q in g]
    X=np.stack([q["x"] for q in flat]);Y=np.stack([q["y"] for q in flat])
    w=np.concatenate([np.full(len(g),1/len(g)) for g in groups])
    mask=np.ptp(X,axis=0)>0;require(mask.any(),"No varying inputs")
    mu=Y.mean(axis=0);sd=np.maximum(Y.std(axis=0),1e-8)
    if name=="ridge":model=Ridge(alpha=10)
    elif name=="glass":model=DecisionTreeRegressor(max_depth=4,min_samples_leaf=8,random_state=seed)
    elif name=="random_forest":model=RandomForestRegressor(n_estimators=64,max_depth=12,min_samples_leaf=4,max_features=.45,n_jobs=2,random_state=seed)
    elif name=="gradient_boosting":model=MultiOutputRegressor(HistGradientBoostingRegressor(max_iter=65,max_leaf_nodes=23,l2_regularization=2,early_stopping=False,random_state=seed))
    elif name=="robust":model=ExtraTreesRegressor(n_estimators=96,max_depth=12,min_samples_leaf=4,max_features=.45,n_jobs=2,random_state=seed)
    else:raise ValueError("Unknown method")
    model.fit(X[:,mask],(Y-mu)/sd,sample_weight=w)
    return {"model":model,"mask":mask,"mu":mu,"sd":sd,"featureKeys":KEYS,"method":name,"seed":seed}
def cost_benefit(f,c):
    """Transparent engineering surrogate, not calibrated. Observable inventory only."""
    plan=c["features"];company=f["company"];years=f["decisionContext"]["days"]/365
    discount=company["discountRate"];wage=company["wage"];lp=company["laborPolicy"]
    af=sum((1+discount)**(-t) for t in range(1,int(years)+1))
    quote=estimate_cost(f,plan);initial=quote["netEstimate"]
    def annual(ws,desired):
        total=0.;benefit=0.;quality=0.;labor=0.;stockvalue=0.
        for w,devices in zip(ws,desired):
            val=sum(p["record"]*p["cost"] for p in w["products"]);stockvalue+=val
            hours=0.;acc=0.;recurring=0.;renew=0.
            for d in devices:
                e=d["equipment"];s=d["strategy"];freq=s["fraction"]/max(1,s["interval"])
                count=sum(p["record"]/max(1,p["pack"] if e["granularity"]=="case" else p["palletUnits"] if e["granularity"]=="pallet" else 1) for p in w["products"])
                # Coverage/accuracy discounted by latency. No oracle physical stock.
                rel=e["readProbability"]*e["coverage"]*e["availability"]/(1+e["latencyDays"])
                event=e["platform"] in ("portal","forklift") or e["family"]=="confirmation"
                effect=rel*(e["prevention"] if event else min(1,7*freq))
                acc=1-(1-acc)*(1-effect)
                read=count*freq*365
                if event:read=sum(p["demandEstimate"] for p in w["products"])*365
                hours+=(read/max(.01,e["effectiveReadsPerSec"])+read*e["handlingSeconds"])/3600*e["operatorFraction"]
                recurring+=e["annualMaintenance"]+e["annualLicense"]+read*e["scanPrice"]
                # Annualized replacement reserve, explicit approximation.
                renew+=(e["price"]+e["integration"]+e["trainingFee"])/max(1,e["lifeYears"])
            # One annual discrepancy-exposure surrogate, not an empirical loss model.
            benefit+=val*min(1,365*(w["errorRate"]+w["shrinkRate"]))*acc*.10
            quality+=val*acc;labor+=hours
            # Only monetize workload in flexible policies; fixed payroll cancels.
            total+=recurring+renew+(hours*wage if f["decisionContext"]["workforce"]!="fixed" else 0)
        return total,benefit,quality/max(1,stockvalue),labor
    old=[w["installed"] for w in f["warehouses"]]
    nc,nb,q,nh=annual(f["warehouses"],plan);oc,ob,oq,oh=annual(f["warehouses"],old)
    tco=initial+af*(nc-oc)
    npv=af*(nb-ob)-tco
    return {"initial":initial,"tco":tco,"benefitPV":af*(nb-ob),"npv":npv,"roi":npv/max(1,abs(initial)),"quality":q-oq,"laborHoursSaved":oh-nh,"affordable":initial<=company["budget"] and initial<=company["budget"]+company["workingCapital"]}
def conventional(r):
    req=r["request"];cs=req["candidates"];f=req["features"];k=next(i for i,c in enumerate(cs) if c["kind"]=="keep")
    scores=[cost_benefit(f,c) if i!=k else {"initial":0.,"tco":0.,"benefitPV":0.,"npv":0.,"roi":0.,"quality":0.,"laborHoursSaved":0.,"affordable":True} for i,c in enumerate(cs)]
    eligible=[i for i,s in enumerate(scores) if s["affordable"]]
    best=lambda fn:max(eligible,key=lambda i:(fn(scores[i]),i==k,-i))
    manual=next((i for i in eligible if cs[i]["kind"]=="single" and cs[i]["references"]==["manual"]),k)
    # AHP-style fixed weighted score, not a data-fitted AHP comparison.
    scale=sale_scale(f)
    choices={"keep":k,"manual_cycle":manual,"roi":best(lambda s:s["roi"]),"tco":best(lambda s:-s["tco"]),
             "multicriteria":best(lambda s:.45*s["quality"]+.35*np.clip(s["npv"]/scale,-1,1)+.20*np.clip(s["laborHoursSaved"]/max(1,sum(w["staff"] for w in f["warehouses"])*2080),-1,1)),
             # Exact enumeration solves max sum(v_i*x_i) s.t. sum x=1 and affordable x_i=0.
             "finite_npv_optimizer":best(lambda s:s["npv"])}
    return choices,scores
def decisions(groups,bundle,spec):
    return [actual(g,choose(g,predict(bundle,g),spec)) for g in groups]
def curve(train,validation,seed_list=SEEDS):
    sizes=sorted(set([n for n in SIZES if n<=len(train)]+[len(train)]));result=[]
    for seed in seed_list:
        order=np.random.default_rng(seed).permutation(len(train))
        for n in sizes:
            t=time.perf_counter();m=fit_model([train[i] for i in order[:n]],"robust",seed)
            spec=tune(m,validation);a=decisions(validation,m,spec)
            result.append({"seed":seed,"firms":n,"validation":stats(a),"seconds":time.perf_counter()-t})
    return {"results":result,"unavailableSizes":[n for n in SIZES if n>len(train)],"scope":"Nested training prefixes within each seed; same validation cohort; policies tuned on validation, not independent generalization estimates. No extrapolation to missing sizes."}
def freeze(train,val,out,expected_train=None,expected_val=None,pilot=False):
    a=read(train,"train",expected=expected_train,pilot=pilot);b=read(val,"validation",expected=expected_val,pilot=pilot)
    require(a[0]["commit"]==b[0]["commit"],"Mixed commits")
    require(not set(r["company"] for r in a)&set(r["company"] for r in b),"Company leakage")
    ga=list(map(group,a));gb=list(map(group,b));p=Path(out);p.mkdir(parents=True,exist_ok=False)
    specs={};validation={}
    for name in METHODS:
        t=time.perf_counter();m=fit_model(ga,name);s=tune(m,gb);specs[name]=s
        validation[name]={**stats(decisions(gb,m,s)),"fitAndTuneSeconds":time.perf_counter()-t}
        joblib.dump(m,p/(name+".joblib"))
        if name=="glass":(p/"glass-rules.txt").write_text(export_text(m["model"],feature_names=list(np.array(KEYS)[m["mask"]]),max_depth=4))
    (p/"learning-curves.json").write_text(json.dumps(curve(ga,gb),indent=2,allow_nan=False))
    winner=min(METHODS,key=lambda n:(specs[n]["validationScore"],n))
    files={x.name:sha(x) for x in p.iterdir() if x.is_file()}
    manifest={"version":"5.15","schema":SCHEMA,"status":"frozen before test","pilot":pilot,"seed":DEV,"finalSeed":FINAL,"commit":a[0]["commit"],"train":[r["company"] for r in a],"validation":[r["company"] for r in b],"dataDigests":{r["company"]:digest(r) for r in a+b},"policies":specs,"validationMetrics":validation,"primaryModel":winner,"files":files,"industrialCalibration":False,"scenarioWeights":"equal experimental, not probabilities"}
    (p/"freeze.json").write_text(json.dumps(manifest,indent=2,allow_nan=False));print("TOMMY_REVIEWER_FROZEN",winner,len(a),len(b))
def technology_summary(rs,groups,chosen,base_predictions):
    records=defaultdict(lambda:defaultdict(float))
    for r,g,choices,bp in zip(rs,groups,chosen,base_predictions):
        oracle=choices["oracle"]
        for a in r["technologyAudit"]:
            z=records[a["ref"]];z["firms"]+=1;z["available"]+=a["available"];z["compatible"]+=a["compatible"]
            ix=[i for i,q in enumerate(g) if q["candidate"] in a["candidates"]];z["candidatePresent"]+=bool(ix);z["candidateCount"]+=len(ix)
            feasible=[i for i in ix if g[i]["y"][3]==1];z["feasibleFirm"]+=bool(feasible);z["feasibleCandidates"]+=len(feasible)
            z["profitableFirm"]+=any(g[i]["y"][0]>0 for i in feasible)
            z["oracleWinner"]+=oracle in ix
            for name,i in choices.items():
                if name=="oracle":continue
                z["selected_"+name]+=i in ix
                if oracle in ix:z["regretUSD_"+name]+=(utility(g[oracle])-utility(g[i]))*g[i]["scale"]/1000
            for i in feasible:
                pred=bp.get(g[i]["candidate"])
                ref=next(s for s in g[i]["scenarios"] if s["name"]=="reference")
                if pred is not None:
                    z["baseReferencePredictionCount"]+=1;z["baseReferenceErrorUSD"]+=pred-ref["delta"];z["baseReferenceAbsErrorUSD"]+=abs(pred-ref["delta"])
    return {k:dict(v) for k,v in records.items()}
def frozen_cohorts(f):
    """Recover the original V5.15 duplicate-key manifest without rewriting it."""
    import re
    train=f["train"];val=f["validation"];dig=f["dataDigests"]
    require(isinstance(train,list) and len(train)==len(set(train)),"Invalid training cohort")
    if isinstance(val,dict):
        # Only the exact known archived run had this schema defect.
        require(f["commit"]=="fd2eaf8b0c2c1227e38f59e7d49148f51b8d12ff" and set(val)==set(METHODS),"Unknown legacy manifest")
        val=sorted(k for k in dig if re.fullmatch(r"V34-515026-validation-\d+",k))
        require(set(train)=={f"V34-515026-train-{i}" for i in range(28)} and set(val)=={f"V34-515026-validation-{i}" for i in range(14)},"Incorrect archived cohort")
    require(isinstance(val,list) and len(val)==len(set(val)) and not set(train)&set(val),"Invalid validation cohort")
    require(set(dig)==set(train+val) and all(isinstance(h,str) and len(h)==64 for h in dig.values()),"Incomplete cohort digests")
    return train,val
def confirm(test,models,frozen,out,final=False,expected=None):
    rs=read(test,"test",FINAL if final else DEV,expected=expected)
    p=Path(frozen);f=json.loads((p/"freeze.json").read_text())
    require(f["version"]=="5.15" and f["schema"]==SCHEMA and f["status"]=="frozen before test" and not f["pilot"],"Wrong frozen release")
    require(f["commit"]==rs[0]["commit"],"Different code commit")
    train_ids,val_ids=frozen_cohorts(f)
    require(not set(train_ids+val_ids)&{r["company"] for r in rs},"Test leakage")
    if final:require(expected is not None and expected>=200 and len(train_ids)>=100 and len(val_ids)>=20,"Final gate requires 100 train, 20 validation and 200 fresh test firms")
    for n,h in f["files"].items():require(sha(p/n)==h,"Checksum mismatch")
    bundles={n:joblib.load(p/(n+".joblib")) for n in METHODS};reg=Registry(models)
    groups=list(map(group,rs));details=defaultdict(list);all_choices=[];all_base=[];times=defaultdict(float)
    for r,g in zip(rs,groups):
        t=time.perf_counter();choices,diag=conventional(r);times["conventional"]+=time.perf_counter()-t
        t=time.perf_counter();base=reg.recommend(r["request"],"base","balanced");times["base"]+=time.perf_counter()-t
        k=choices["keep"];choices["base"]=next((i for i,q in enumerate(g) if base["recommended"] and q["candidate"]==base["recommended"]["candidate"]),k)
        all_base.append({x["candidate"]:x["predictedDelta"] for x in base.get("allPredictions",[])})
        for n,m in bundles.items():
            t=time.perf_counter();choices[n]=choose(g,predict(m,g),f["policies"][n]);times[n]+=time.perf_counter()-t
        choices["oracle"]=max((i for i,q in enumerate(g) if q["y"][3]==1),key=lambda i:utility(g[i]))
        all_choices.append(choices)
        for name,i in choices.items():details[name].append({**actual(g,i),"company":r["company"],"sku":r["sku"],"band":r["band"],"workforce":r["workforce"],"market":r["market"]})
    summary={n:stats(v) for n,v in details.items()}
    strata={n:{key:{str(v):stats([d for d in ds if d[key]==v]) for v in sorted({d[key] for d in ds})} for key in ("band","workforce","market")} for n,ds in details.items()}
    primary=f["primaryModel"]
    comparisons={n:{key:paired(details[primary],ds,key) for key in ("regret","utility","meanDelta","downside")} for n,ds in details.items() if n!=primary}
    # Predeclared research gate; not proof of industrial validity or permission to publish.
    gate={"positiveMeanDelta":summary[primary]["meanDelta"]>0,"serviceViolationAtMostTenPercent":summary[primary]["serviceViolationRate"]<=.10,"infeasibilityAtMostTwoPercent":summary[primary]["infeasibleRate"]<=.02,"notDegenerate":summary[primary]["keepRate"]<.95,"betterThanBaseRegretCI":comparisons["base"]["regret"]["ci95"][1]<0,"betterThanConventionalNPVCI":comparisons["finite_npv_optimizer"]["regret"]["ci95"][1]<0}
    result={"version":"5.15","seed":FINAL if final else DEV,"confirmatorySynthetic":final,"industrialCalibration":False,"noRetuning":True,"primaryModel":primary,"freezeSHA256":sha(p/"freeze.json"),"recoveredLegacyValidationIDs":isinstance(f["validation"],dict),"trainingFirms":len(train_ids),"validationFirms":len(val_ids),"baseConfigSHA256":digest(reg.load("base").config),"summary":summary,"strata":strata,"pairedPrimaryMinusComparator":comparisons,"researchGate":gate,"passed":all(gate.values()),"technologyAudit":technology_summary(rs,groups,all_choices,all_base),"seconds":dict(times),"individual":details,"dataDigests":{r["company"]:digest(r) for r in rs},"scope":"Common finite portfolio, synthetic scenario weights; paired exploratory intervals not multiplicity-adjusted, primary preregistered comparisons Base and conventional optimizer; no production promotion."}
    with Path(out).open("x") as h:json.dump(result,h,indent=2,allow_nan=False)
    print("TOMMY_REVIEWER_TEST_OK",primary,gate)
def main():
    p=argparse.ArgumentParser();sub=p.add_subparsers(dest="cmd",required=True)
    a=sub.add_parser("fit");a.add_argument("--train",required=True);a.add_argument("--validation",required=True);a.add_argument("--out",required=True);a.add_argument("--train-count",type=int);a.add_argument("--val-count",type=int);a.add_argument("--pilot",action="store_true")
    b=sub.add_parser("confirm");b.add_argument("--test",required=True);b.add_argument("--models",required=True);b.add_argument("--frozen",required=True);b.add_argument("--out",required=True);b.add_argument("--final",action="store_true");b.add_argument("--count",type=int)
    q=p.parse_args()
    if q.cmd=="fit":freeze(q.train,q.validation,q.out,q.train_count,q.val_count,q.pilot)
    else:confirm(q.test,q.models,q.frozen,q.out,q.final,q.count)
if __name__=="__main__":main()

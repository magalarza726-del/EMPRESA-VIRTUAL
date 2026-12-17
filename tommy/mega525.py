"""MEGA V5.25 common 1000-firm experiment. Fit only train, tune only validation.
Static forecast and annual-search proposals locked before independent true-state
evaluation. Historical model comparisons are restricted to their 3x10 domain.
"""
import argparse,json,os,time,hashlib,itertools
from pathlib import Path
from collections import defaultdict
import numpy as np
import joblib
from scipy.optimize import lsq_linear
import network524 as net
from calibrated import structural,FEATURES,topsis
from reviewer import conventional,sha,METHODS
from robust_hybrid import load_robust,ranking
from registry import Registry,validate_prepared
from robust import predict as historical_predict
from projection import project
from hybrid import score,choose,require,write
from calibrated_hybrid import race
from scientific import digest
ROOTS=(525026,525126,525226,525326,525426)
PILOT_ROOTS=(526026,526126,526226,526326,526426)
COUNTS={"train":600,"validation":200,"test":200}
MODEL_SEEDS=(525031,525032,525033)
BUDGETS=(2,4,8,16,32)
SCENARIOS=("reference","demand_up","joint")
GRID={**net.GRID,"gradient_boosting":[{"max_iter":n,"max_leaf_nodes":l,"l2_regularization":a,"early_stopping":False} for n,l,a in ((60,15,1),(80,15,3),(100,15,3),(80,31,3),(80,15,.1),(80,15,10))]}
M5_SHA="f368e66ed1dbecb48b2cc8fc589bf68b3deddbbb36bf5c88b4d6d0a09b9b6724"
def check(r,split,phase,source=None,pilot=False):
    i=r["index"];seed=(PILOT_ROOTS if pilot else ROOTS)[i%5]
    require(r.get("pilot") is pilot,"Pilot/production cohort mismatch")
    require(r["version"]=="5.25" and r["kind"]=="mega" and r["phase"]==phase and r["split"]==split and 0<=i<COUNTS[split] and r["seed"]==seed and r["company"]==f"V34-{seed}-{split}-{i}","Wrong MEGA cohort")
    require(r["legacy"]==(i//5%5==0) and r["useM5"]==(i%4==0) and r["salesProfileSHA256"]==(M5_SHA if r["useM5"] else None),"Wrong design strata")
    require(r["root"]==seed+(3000 if phase=="forecast" else 4000) and r["repeats"]==(2 if phase=="forecast" else 4) and tuple(r["scenarios"])==SCENARIOS,"Wrong scenario/seed protocol")
    require(r["commit"] and (source is None or source==r["commit"]) and 1<=r["sites"]<=20 and r["years"] in (1,3,5,10,15,20),"Invalid source/domain")
    ids=[q["candidate"] for q in r["rows"]]
    require(2<=len(ids)<=32 and ids[0]=="keep" and len(ids)==len(set(ids)),"Bad candidate cap")
    if phase=="forecast":
        require([c["candidate"] for c in r["request"]["candidates"]]==ids and len(r["request"]["features"]["warehouses"])==r["sites"],"Invalid observable request")
        require((r["historicalRequest"] is not None)==r["legacy"],"Historical domain mismatch")
        if r["legacy"]:validate_prepared(r["historicalRequest"])
    n=r["repeats"];seedsets={}
    for q in r["rows"]:
        z=q["rows"];require(len(z)==3*n and {(x["scenario"],x["rep"]) for x in z}=={(s,k) for s in SCENARIOS for k in range(n)},"Incomplete simulation")
        for x in z:
            key=(x["scenario"],x["rep"]);seedsets.setdefault(key,set()).add(x["seed"])
    require(all(len(a)==1 for a in seedsets.values()),"Unpaired seed")
    sc=score(as_scenarios(r),ids)
    for q in r["rows"]:
        a=q["metrics"];b=sc[q["candidate"]]
        require(a["feasible"]==b["feasible"] and np.allclose([a["meanDelta"],a["utility"],a["minService"]],[b["meanDelta"],b["utility"],b["minServiceDelta"]],rtol=1e-10,atol=1e-6),"Outcome metric discrepancy")
        require(a["eligible"]==(a["feasible"] and a["minService"]>=-.005),"Eligibility mismatch")
    return ids
def as_scenarios(r):
    return [{"name":n,"rows":[{**x,"candidate":q["candidate"]} for q in r["rows"] for x in q["rows"] if x["scenario"]==n]} for n in SCENARIOS]
def e_inputs(req):
    rr=net.structural_request(req)
    # Keep original incumbent fleet shape exactly as the structural implementation expects.
    return structural(rr,extended=True),net.scale(req)
def erank(st,scale,config):
    X=np.array([q["x"] for q in st]);u=X@np.array(config["coef"]);tco=np.array([q["tco"] for q in st]);cap=np.array([q["capital"] for q in st])
    crit=np.column_stack([u,[q["quality"] for q in st],[q["labor"] for q in st],-tco])
    norm=np.linalg.norm(crit,axis=0);z=crit/np.where(norm>0,norm,1)
    vals={"calibrated_npv":u,"lcc_tco":-tco,"calibrated_roi":u*scale/1000/np.maximum(1,cap),"topsis":topsis(crit,config["topsisWeights"]),"weighted_calibrated":z@np.asarray(config["weightedWeights"])}
    ids=[q["candidate"] for q in st];keep=ids.index("keep");eligible=[i for i,q in enumerate(st) if q["affordable"]]
    pure={};orders={}
    for n,v in vals.items():
        pure[n]=ids[max(eligible,key=lambda i:(v[i],i==keep,ids[i]))]
        orders[n]=[ids[i] for i in sorted((i for i in range(len(ids)) if i!=keep),key=lambda i:(not st[i]["affordable"],-v[i],ids[i]))]
    return orders,pure
def compact(root,split,source,pilot=False):
    files=list(Path(root).glob("**/report.json"));expected=2 if pilot else COUNTS[split]
    require(len(files)==expected,"Missing reports "+split)
    a=[];indices=[]
    for path in files:
        r=json.loads(path.read_text());check(r,split,"forecast",source,pilot);indices.append(r["index"])
        g=net.group(r);st,s=e_inputs(r["request"]);require([q["id"] for q in g]==[q["candidate"] for q in st],"Structural alignment")
        a.append({"index":r["index"],"company":r["company"],"g":g,"st":st,"scale":s,"sha":sha(path)})
    require(sorted(indices)==list(range(expected)),"Missing/duplicate indices")
    return sorted(a,key=lambda r:r["index"])
def economic_fit(a,b):
    X=[];Y=[];W=[]
    for r in a:
        ids=[i for i,q in enumerate(r["g"]) if q["metrics"]["feasible"]]
        for i in ids:X.append(r["st"][i]["x"]);Y.append(r["g"][i]["y"][0]);W.append(1/len(ids))
    X=np.asarray(X);Y=np.asarray(Y);W=np.asarray(W)
    sd=np.maximum(np.sqrt(np.average(X**2,axis=0,weights=W)),1e-8);prior=np.array([1.,.1,1.,1.,1.,0.]);trials=[]
    def loss(cfg,name):
        return float(np.mean([net.regret(r["g"],erank(r["st"],r["scale"],cfg)[1][name]) for r in b]))
    for alpha in (0.,.001,.01,.1,1.,10.):
        M=np.vstack([X*np.sqrt(W[:,None]),np.sqrt(alpha)*np.diag(sd)]);y=np.r_[Y*np.sqrt(W),np.sqrt(alpha)*sd*prior]
        sol=lsq_linear(M,y,bounds=(0,20),tol=1e-10,max_iter=2000)
        require(sol.success and np.isfinite(sol.x).all(),"Economic fit failed")
        cfg={"coef":sol.x.tolist(),"topsisWeights":[.25]*4,"weightedWeights":[.25]*4}
        trials.append({"alpha":alpha,"config":cfg,"meanLoss":loss(cfg,"calibrated_npv")})
    selected=min(trials,key=lambda t:(t["meanLoss"],t["alpha"]))
    cfg=dict(selected["config"]);weights=[];mc={}
    for i in range(5):
        for j in range(5-i):
            for k in range(5-i-j):weights.append([i/4,j/4,k/4,(4-i-j-k)/4])
    for n,k in (("topsis","topsisWeights"),("weighted_calibrated","weightedWeights")):
        rr=[{"weights":w,"loss":loss({**cfg,k:w},n)} for w in weights]
        best=min(rr,key=lambda r:(r["loss"],r["weights"]));cfg[k]=best["weights"];mc[n]={"selected":best,"trials":rr}
    return {"config":cfg,"selectedAlpha":selected["alpha"],"trials":trials,"multicriteria":mc,"fitRows":len(Y),"features":FEATURES}
def fit(train,val,out,pilot=False):
    source=os.environ["GITHUB_SHA"];a=compact(train,"train",source,pilot);b=compact(val,"validation",source,pilot)
    require(not {r["company"] for r in a}&{r["company"] for r in b},"Company overlap")
    A=[r["g"] for r in a];B=[r["g"] for r in b];p=Path(out);p.mkdir(parents=True,exist_ok=False)
    selected={};trials={}
    for name,configs in GRID.items():
        scores=[]
        for i,params in enumerate(configs[:1] if pilot else configs):
            losses=[]
            for seed in (MODEL_SEEDS[:1] if pilot else MODEL_SEEDS):
                m=net.fit(A,name,params,seed);losses.append(float(np.mean([net.regret(g,net.pure(g,net.predict(m,g))) for g in B])))
            scores.append({"index":i,"params":params,"losses":losses,"meanLoss":float(np.mean(losses))})
        s=min(scores,key=lambda x:(x["meanLoss"],x["index"]));selected[name]=s;trials[name]=scores
        for seed in MODEL_SEEDS:joblib.dump(net.fit(A,name,s["params"],seed),p/f"{name}-{seed}.joblib",compress=3)
    econ=economic_fit(a,b);primary=min(selected,key=lambda n:(selected[n]["meanLoss"],n))
    f={"version":"5.25","pilot":pilot,"status":"frozen before test","commit":source,"train":[r["company"] for r in a],"validation":[r["company"] for r in b],"sourceSHA256":{r["company"]:r["sha"] for r in a+b},"models":selected,"grid":trials,"primary":primary,"economic":econ,"modelSeeds":MODEL_SEEDS,"files":{q.name:sha(q) for q in p.glob("*.joblib")},"industrialCalibration":False}
    write(p/"freeze.json",f);print("MEGA525_FREEZE_OK",primary,len(a),len(b))
class Tournament:
    def __init__(self,frozen,historical,pilot=False):
        p=Path(frozen);self.f=json.loads((p/"freeze.json").read_text());self.h=Path(historical)
        require(self.f["version"]=="5.25" and self.f["status"]=="frozen before test" and self.f["pilot"]==pilot and self.f["commit"]==os.environ["GITHUB_SHA"],"Wrong model freeze")
        require(len(self.f["train"])==(2 if pilot else 600) and len(self.f["validation"])==(2 if pilot else 200),"Incomplete freeze")
        require(not set(self.f["train"])&set(self.f["validation"]),"Leakage")
        for n,h in self.f["files"].items():require(sha(p/n)==h,"Model checksum mismatch")
        self.freeze_sha=sha(p/"freeze.json")
        self.models={(n,s):joblib.load(p/f"{n}-{s}.joblib") for n in GRID for s in MODEL_SEEDS}
        self.reg=Registry(self.h/"models")
        self.rob,self.rf,self.robsha=load_robust(self.h/"robust")
        self.glass=joblib.load(self.h/"robust"/"glass.joblib")
        v=self.h/"v515";self.v515=json.loads((v/"freeze.json").read_text())
        require(self.v515["commit"]=="fd2eaf8b0c2c1227e38f59e7d49148f51b8d12ff","Wrong V5.15 freeze")
        for n,h in self.v515["files"].items():require(sha(v/n)==h,"V5.15 checksum mismatch")
        self.v515models={n:joblib.load(v/(n+".joblib")) for n in METHODS}
    def historical(self,r):
        if not r["legacy"]:return {},{}
        req=r["historicalRequest"];f,cs=validate_prepared(req);ids=[q["candidate"] for q in cs]
        res=self.reg.recommend(req,"base","balanced")
        raw={q["candidate"]:q["predictedDelta"] for q in res["allPredictions"]}
        orders={"base_frozen":sorted([i for i in ids if i!="keep"],key=lambda i:(-raw[i],i))}
        pure={"base_frozen":res["recommended"]["candidate"] if res["recommended"] else "keep","base_raw":res["rankedAlternatives"][0]["candidate"]}
        for n,m,p in [("robust59_frozen",self.rob,self.rf["policies"]["robust"]),("glass59_frozen",self.glass,self.rf["policies"]["glass"])]+[(f"v515_{n}",m,self.v515["policies"][n]) for n,m in self.v515models.items()]:
            orders[n],pure[n],_=ranking(req,m,p)
        return orders,pure
    def lock(self,path,out):
        r=json.loads(Path(path).read_text());ids=check(r,"test","forecast",self.f["commit"],self.f["pilot"])
        require(r["company"] not in set(self.f["train"]+self.f["validation"]),"Test company leakage")
        req=r["request"];g=net.group(r);sc=score(as_scenarios(r),ids);keep="keep";choices={};costs={};traces={}
        orders={};pure={};times={}
        t=time.perf_counter();st,s=e_inputs(req);eo,ep=erank(st,s,self.f["economic"]["config"]);dt=time.perf_counter()-t
        orders.update(eo);pure.update(ep);times.update({n:dt for n in eo})
        # Previous engineering NPV/ROI/TCO and fixed weighted method retained.
        t=time.perf_counter();convreq=net.structural_request(req)
        for q,c in zip(convreq["candidates"],req["candidates"]):q["references"]=c["references"]
        cc,cv=conventional({"request":convreq});ids2=[q["candidate"] for q in convreq["candidates"]]
        pure.update({n:ids2[i] for n,i in cc.items()});orders["heuristic"]=sorted([i for i in ids if i!=keep],key=lambda i:(not cv[ids.index(i)]["affordable"],-cv[ids.index(i)]["npv"],i));times["heuristic"]=time.perf_counter()-t
        orders["random"]=list(np.random.default_rng(r["seed"]+r["index"]+525037).permutation([i for i in ids if i!=keep]));pure["random"]=orders["random"][0];times["random"]=0.
        seed_choices={}
        for n in GRID:
            t=time.perf_counter();pp=[net.predict(self.models[n,s],g) for s in MODEL_SEEDS];pred=np.mean(pp,axis=0)
            seed_choices[n]=[net.pure(g,x) for x in pp];pure[n]=net.pure(g,pred);orders[n]=net.ordered(g,pred);times[n]=time.perf_counter()-t
        t=time.perf_counter();ho,hp=self.historical(r);dt=time.perf_counter()-t
        orders.update(ho);pure.update(hp);times.update({n:dt for n in ho})
        co=orders["calibrated_npv"];ro=orders["robust"]
        orders["fusion"]=sorted(co,key=lambda i:(co.index(i)+ro.index(i),i));times["fusion"]=times["calibrated_npv"]+times["robust"]
        epsecs={q["candidate"]:q["seconds"] for q in r["rows"]}
        choices.update(pure);costs.update({n:{"episodes":0,"attributedSeconds":times.get(n)} for n in pure})
        choices["direct"]=choose(sc,ids,keep);costs["direct"]={"episodes":len(ids)*6,"attributedSeconds":sum(epsecs.values())}
        # Record actual budgets after clipping to available candidates. 32 includes keep.
        for n,order in orders.items():
            require(len(order)==len(ids)-1 and set(order)==set(ids)-{keep},"Incomplete order "+n)
            for k in BUDGETS:
                key=f"{n}{k}";subset=[keep]+order[:min(k,len(order))]
                choices[key]=choose(sc,subset,keep);costs[key]={"episodes":len(subset)*6,"attributedSeconds":sum(epsecs[i] for i in subset)+times.get(n,0.)}
        for n,order in {"race_random":orders["random"],"race_calibrated":co,"race_robust":ro,"race_fusion":orders["fusion"],**({"race_base_frozen":orders["base_frozen"],"race_robust59_frozen":orders["robust59_frozen"]} if r["legacy"] else {})}.items():
            for k in BUDGETS:
                key=f"{n}{k}";c,cost,trace=race({"scenarios":as_scenarios(r)},order,keep,k)
                require(cost["episodes"]==min(k+1,len(ids))*6,"Racing budget mismatch")
                choices[key]=c;costs[key]=cost;traces[key]={"first":trace["first"],"finalists":trace["finalists"]}
        require(set(choices)==set(costs) and set(choices.values())<=set(ids),"Invalid choices")
        temporal=r["temporal"];require(temporal and all(len(s)==r["years"] and set(s)<=set(ids) for s in temporal["picks"].values()),"Invalid temporal plans")
        l={"version":"5.25","pilot":self.f["pilot"],"company":r["company"],"index":r["index"],"sourceCommit":r["commit"],"forecastSHA256":sha(path),"freezeSHA256":self.freeze_sha,"choices":choices,"costs":costs,"modelSeedChoices":seed_choices,"raceTraces":traces,"temporal":temporal["picks"],"paybackLimit":temporal["limit"],"temporalAdditionalEpisodes":temporal["additionalEpisodes"],"primary":self.f["primary"]+"8"}
        l["lockDigest"]=digest(l);write(out,l);Path(str(out)+".sha256").write_text(sha(out)+"\n")
def assess(forecast,lock,evaluation,out):
    p=Path(lock);l=json.loads(p.read_text());d=l.pop("lockDigest")
    require(digest(l)==d and sha(p)==Path(str(p)+".sha256").read_text().strip(),"Decision lock checksum mismatch")
    f=json.loads(Path(forecast).read_text());r=json.loads(Path(evaluation).read_text())
    ids=check(f,"test","forecast",l["sourceCommit"],l["pilot"]);require(check(r,"test","evaluation",l["sourceCommit"],l["pilot"])==ids,"Different portfolios")
    require(l["forecastSHA256"]==sha(forecast) and r["lockDigest"]==d and f["company"]==r["company"]==l["company"],"Wrong forecast/evaluation lock")
    require(not {x["seed"] for q in f["rows"] for x in q["rows"]}&{x["seed"] for q in r["rows"] for x in q["rows"]},"Forecast/test seed overlap")
    actual={q["candidate"]:q["metrics"] for q in r["rows"]};scale=net.scale(f["request"]);oracle=max(q["utility"] for q in actual.values() if q["eligible"])
    result={}
    for n,c in l["choices"].items():
        q=actual[c];result[n]={**q,**l["costs"][n],"candidate":c,"utilityNormalized":q["utility"]/scale,"regret":(oracle-q["utility"])/scale}
    halves=[]
    for h in (range(2),range(2,4)):halves.append(choose(score(as_scenarios(r),ids,h),ids,"keep"))
    t={}
    for n,s in l["temporal"].items():
        x=r["temporal"][n];require(s==x["schedule"],"Temporal decision mismatch")
        t[n]={**x["metrics"],"schedule":s,"utilityNormalized":x["metrics"]["utility"]/scale,"annual":[{"scenario":z["scenario"],"rep":z["rep"],"feasible":z["feasible"],"payback":z["payback"],"annualDeltaCashFlow":z.get("annualDeltaCashFlow"),"annual":z.get("annual")} for z in x["rows"]]}
    report={k:f[k] for k in ("version","pilot","company","index","seed","sites","requestedSites","years","business","workforce","market","legacy","useM5","state","sku","band","commit")}
    report.update(result=result,temporal=t,primary=l["primary"],freezeSHA256=l["freezeSHA256"],candidateCount=len(ids),forecastEpisodes=f["forecastEpisodes"],evaluationEpisodes=r["evaluationEpisodes"],temporalAdditionalEpisodes=l["temporalAdditionalEpisodes"],evaluationHalves=halves,modelSeedChoices=l["modelSeedChoices"],lockDigest=d)
    write(out,report)
def summarize(root,out):
    rs=[json.loads(p.read_text()) for p in Path(root).glob("**/result.json")]
    require(all(r.get("pilot") is False for r in rs),"Pilot results cannot be consolidated")
    require(sorted(r["index"] for r in rs)==list(range(200)) and len({r["company"] for r in rs})==200,"Incomplete 200 test cases")
    require(len({r["commit"] for r in rs})==len({r["freezeSHA256"] for r in rs})==len({r["primary"] for r in rs})==1,"Mixed experiment")
    rs.sort(key=lambda r:r["index"]);primary=rs[0]["primary"]
    def stats(ds):
        names=sorted(set().union(*(r["result"].keys() for r in ds)));out={}
        for n in names:
            a=[r["result"][n] for r in ds if n in r["result"]]
            out[n]={"firms":len(a),"meanDelta":float(np.mean([x["meanDelta"] for x in a])),"utilityNormalized":float(np.mean([x["utilityNormalized"] for x in a])),"meanUtilityUSD":float(np.mean([x["utility"] for x in a])),"regret":float(np.mean([x["regret"] for x in a])),"infeasibleRate":float(np.mean([not x["feasible"] for x in a])),"serviceViolationRate":float(np.mean([x["minService"]<-.005 for x in a])),"meanEpisodes":float(np.mean([x["episodes"] for x in a]))}
        return out
    def paired(ds,a,b):
        x=np.array([r["result"][a]["utilityNormalized"]-r["result"][b]["utilityNormalized"] for r in ds if a in r["result"] and b in r["result"]])
        require(len(x)>0,"Empty pair")
        rng=np.random.default_rng(525039);ci=np.quantile(x[rng.integers(len(x),size=(4000,len(x)))].mean(axis=1),[.025,.975]).tolist()
        return {"firms":len(x),"mean":float(x.mean()),"ci95":ci,"wins":int((x>0).sum()),"ties":int((x==0).sum()),"losses":int((x<0).sum())}
    legacy=[r for r in rs if r["legacy"]];require(len(legacy)==40,"Wrong legacy stratum")
    t={}
    for n in ("static","staticPayback","temporal","temporalPayback"):
        t[n]={"meanDelta":float(np.mean([r["temporal"][n]["meanDelta"] for r in rs])),"utilityNormalized":float(np.mean([r["temporal"][n]["utilityNormalized"] for r in rs])),"paybackPassRate":float(np.mean([r["temporal"][n]["paybackPass"] for r in rs])),"serviceViolationRate":float(np.mean([r["temporal"][n]["minService"]<-.005 for r in rs]))}
    # Common-domain summary excludes legacy-only methods; separate matched stratum.
    common=[r for r in rs];allstat=stats(common)
    allstat={n:v for n,v in allstat.items() if v["firms"]==200}
    strata={}
    for k in ("seed","sites","years","business","workforce","market","useM5","state","band"):
        strata[k]={str(v):stats([r for r in rs if r[k]==v]) for v in sorted({r[k] for r in rs})}
    pairs={f"{a}{k}_minus_{b}{k}":paired(rs,f"{a}{k}",f"{b}{k}") for a,b in (("robust","calibrated_npv"),("fusion","calibrated_npv"),("race_robust","race_calibrated"),("race_fusion","race_calibrated")) for k in BUDGETS}
    outj={"version":"5.25","counts":COUNTS,"primary":primary,"primaryComparison":paired(rs,primary,"calibrated_npv8"),"commonDomain":allstat,"historicalDomain":stats(legacy),"matchedBudgetExploratory":pairs,"strata":strata,"temporal":t,"evaluationHalfAgreement":float(np.mean([r["evaluationHalves"][0]==r["evaluationHalves"][1] for r in rs])),"trainingSeedUnanimity":{n:float(np.mean([len(set(r["modelSeedChoices"][n]))==1 for r in rs])) for n in GRID},"episodes":{"forecastTest":sum(r["forecastEpisodes"] for r in rs),"evaluationTest":sum(r["evaluationEpisodes"] for r in rs),"extraTemporalForecast":sum(r["temporalAdditionalEpisodes"] for r in rs)},"scope":"Independent development test of 200 synthetic companies, 40 strict historical-domain cases. M5-derived sales profiles in 50 test cases, not industrial outcome validation. Matched candidate/episode budgets; attributed runtime not independent latency. Temporal bounded open-loop search, different compute budget. No use of reserved 54026 final seed. Secondary intervals exploratory and not multiplicity-adjusted; no equivalence assertion.","individual":[{**r,"temporal":{n:{k:v for k,v in t0.items() if k!="annual"} for n,t0 in r["temporal"].items()}} for r in rs]}
    write(out,outj);print("MEGA525_FINAL_OK",len(rs),primary)
def main():
    p=argparse.ArgumentParser();s=p.add_subparsers(dest="cmd",required=True)
    a=s.add_parser("fit");a.add_argument("--train",required=True);a.add_argument("--validation",required=True);a.add_argument("--out",required=True);a.add_argument("--pilot",action="store_true")
    a=s.add_parser("lock");a.add_argument("--forecast",required=True);a.add_argument("--frozen",required=True);a.add_argument("--historical",required=True);a.add_argument("--out",required=True);a.add_argument("--pilot",action="store_true")
    a=s.add_parser("assess");a.add_argument("--forecast",required=True);a.add_argument("--lock",required=True);a.add_argument("--evaluation",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("summarize");a.add_argument("--root",required=True);a.add_argument("--out",required=True)
    a=s.add_parser("check");a.add_argument("--file",required=True);a.add_argument("--split",required=True);a.add_argument("--index",type=int,required=True)
    a=p.parse_args()
    if a.cmd=="fit":fit(a.train,a.validation,a.out,a.pilot)
    elif a.cmd=="lock":Tournament(a.frozen,a.historical,a.pilot).lock(a.forecast,a.out)
    elif a.cmd=="assess":assess(a.forecast,a.lock,a.evaluation,a.out)
    elif a.cmd=="summarize":summarize(a.root,a.out)
    else:
        r=json.loads(Path(a.file).read_text());check(r,a.split,"forecast",os.environ["GITHUB_SHA"]);require(r["index"]==a.index,"Wrong index")
if __name__=="__main__":main()

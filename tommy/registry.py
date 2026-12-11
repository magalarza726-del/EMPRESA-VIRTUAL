"""Tommy V5 local registry: model releases are interchangeable and never train on a request."""
import json,time
from pathlib import Path
import numpy as np
from projection import ROOT,project,sale_scale,KEYS
from learn import load_bundle,predict_all,to_predictions,file_sha
from policy import PROFILES,rank,require
from selector42 import Selector as BaseSelector

GENERATIONS=("base","1k","3k","10k")
LABELS={"base":"Tommy Base","1k":"Tommy 1K","3k":"Tommy 3K","10k":"Tommy 10K"}
def base_paths(path):
    p=Path(path)/"models"
    return p/"base",p/"ensemble.json",p/"release.json"
def validate_prepared(req):
    f=req["features"];cs=req["candidates"]
    require(req.get("version")=="4.0.3" and len(f["warehouses"])==3 and 10<=f["company"]["sku"]<=500,"Outside supported company domain")
    require(f["decisionContext"]["days"]==3650,"Require 10-year horizon")
    require(sum(c["kind"]=="keep" and c["readPolicy"]=="R2" for c in cs)==1 and sum(c["kind"]=="keep" for c in cs)==1,"Require one R2 keep plan")
    require(len({c["candidate"] for c in cs})==len(cs),"Duplicate candidates")
    return f,cs

class MegaSelector:
    def __init__(self,path):
        self.config,self.model,self.release=load_bundle(path,require_release=True)
    def recommend(self,req,profile="balanced"):
        start=time.perf_counter();f,cs=validate_prepared(req)
        require(profile in PROFILES,"Unknown risk profile")
        key=self.config["profileWinners"][profile]["winner"]
        spec=next(s for s in self.config["models"] if s["key"]==key)
        scale=sale_scale(f);rows=[{"candidate":c["candidate"],"kind":c["kind"],"scale":scale} for c in cs]
        X=np.stack([project(f,c["features"],c["readPolicy"]) for c in cs])
        t=time.perf_counter();pred=to_predictions(predict_all(self.model,X)[spec["baseKey"]],rows);elapsed=time.perf_counter()-t
        ranking=rank(rows,pred,spec)
        gate=self.release["profiles"][profile]
        def warnings(i):
            lo=self.model["lo"];hi=self.model["hi"];v=X[i]
            outside=(v<lo-.405465)|(v>hi+.405465)
            w=[]
            if outside.any():w.append("Features beyond observed compact training range: "+", ".join(KEYS[j] for j in np.flatnonzero(outside)[:12]))
            if any(len(x.get("installed",[]))>1 for x in f["warehouses"]):w.append("Multiple incumbent devices per warehouse require additional review.")
            if f["company"].get("region") not in ("EC","PE","MX","CO","BR"):w.append("Region not represented by the training design.")
            return w
        alternatives=[]
        for i in ranking:
            c=cs[i];p=pred[i];err=spec["validationResidual"]*scale
            alternatives.append({**p,"plan":c["plan"],"readPolicy":c["readPolicy"],"labels":c["labels"],"equipmentByWarehouse":c["features"],"estimatedTransitionCost":c.get("estimatedTransitionCost"),"descriptiveResidualRange":[p["predictedDelta"]-err,p["predictedDelta"]+err],"domainWarnings":warnings(i)})
        top=alternatives[0];w=list(top["domainWarnings"])
        if not gate["passed"]:w.append("Research confirmation gate did not pass for this profile.")
        return {"version":"5.0","contractVersion":"2.0","generation":self.config["generation"],"model":key,"members":spec["members"],"status":"review_required" if w else "synthetic_model_estimate","recommended":None if w else top,"rankedAlternatives":alternatives,"allPredictions":pred,"excluded":req.get("excluded",[]),"warnings":w,"riskProfile":profile,"researchGate":gate,"horizonDays":3650,"currency":"USD","predictionSeconds":elapsed,"totalInferenceSeconds":time.perf_counter()-start,"industrialCalibration":False,"caveat":"Synthetic research estimate; feasibility score is not a calibrated probability. Verify costs and operating conditions. No future simulation executed."}

class Registry:
    def __init__(self,root):
        self.root=Path(root).resolve();self.root.mkdir(parents=True,exist_ok=True);self.cache={}
    def path(self,g):
        require(g in GENERATIONS,"Unknown generation")
        return self.root/("tommy-"+g)
    def catalog(self):
        out=[]
        for g in GENERATIONS:
            path=self.path(g);entry={"generation":g,"label":LABELS[g],"installed":False,"status":"pending","profiles":{}}
            try:
                if g=="base":
                    base,freeze,release=base_paths(path)
                    f=json.loads(freeze.read_text());rel=json.loads(release.read_text())
                    require(rel["frozenSha256"]==file_sha(freeze),"Release hash mismatch")
                    require(f["version"]=="4.2" and rel["version"]=="4.2" and (base/"freeze.json").is_file(),"Invalid Base bundle")
                else:
                    f=json.loads((path/"freeze.json").read_text());rel=json.loads((path/"release.json").read_text())
                    require(f["generation"]==g and rel["generation"]==g and rel["freezeSha256"]==file_sha(path/"freeze.json") and (path/"models.joblib").is_file(),"Invalid generation bundle")
                entry.update(installed=True,status=rel["status"],profiles=rel["profiles"],winner=f["winner"],companies=f.get("companies"),freshTestCompanies=rel.get("freshTestCompanies"))
            except FileNotFoundError:pass
            except Exception as e:entry.update(status="invalid_bundle",error=str(e)[:250])
            out.append(entry)
        return out
    def default(self,profile="balanced"):
        require(profile in PROFILES,"Unknown risk profile")
        valid=[r for r in self.catalog() if r["installed"] and r["profiles"].get(profile,{}).get("passed")]
        return valid[-1]["generation"] if valid else None
    def load(self,g):
        path=self.path(g)
        token=file_sha(base_paths(path)[2] if g=="base" else path/"release.json")
        if g not in self.cache or self.cache[g][0]!=token:
            if g=="base":
                a,b,c=base_paths(path);sel=BaseSelector(a,b,c)
            else:sel=MegaSelector(path)
            self.cache[g]=(token,sel)
        return self.cache[g][1]
    def recommend(self,req,g="auto",profile="balanced"):
        require(profile in PROFILES,"Unknown risk profile")
        if g=="auto":
            g=self.default(profile)
            require(g is not None,"No installed generation has passed this profile's confirmation gate")
        result=self.load(g).recommend(req,profile)
        result.update(generation=g,label=LABELS[g],applicationVersion="5.0")
        return result
    def compare(self,req,profile="balanced"):
        require(profile in PROFILES,"Unknown risk profile")
        results=[];unavailable=[]
        for x in self.catalog():
            if not x["installed"]:
                unavailable.append(x);continue
            try:results.append(self.recommend(req,x["generation"],profile))
            except Exception as e:unavailable.append({**x,"error":str(e)[:250]})
        return {"applicationVersion":"5.0","riskProfile":profile,"results":results,"unavailable":unavailable,"default":self.default(profile),"caveat":"Compare predictions on the same input, not actual economic performance. Only independent reports establish observed performance."}

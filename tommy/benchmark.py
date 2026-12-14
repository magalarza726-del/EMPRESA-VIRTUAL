"""Predeclared fresh synthetic comparison. No training or policy tuning in this script.
Seed 54026 is reserved for confirmatory test, not for future tuning.
"""
import argparse,json,time
from pathlib import Path
from collections import defaultdict,Counter
import numpy as np
from projection import vector
from registry import Registry
from scientific import digest
from learn import predict_all,to_predictions,file_sha
from policy import apply_rule,score,release_gates
from pack_reader import read_split,disjoint,require
from provenance import load_provenance
from glass import diagnostics,predict as glass_predict
from train import metrics,summarize
import joblib

SEED=54026
def pair_bootstrap(a,b,reps=4000):
    def group(ds):
        out=defaultdict(list)
        for d in ds:out[d["firm"]].append(d)
        return out
    aa=group(a);bb=group(b);require(set(aa)==set(bb),"Unpaired firms")
    firms=sorted(aa)
    for k in firms:require({d["group"] for d in aa[k]}=={d["group"] for d in bb[k]},"Unpaired markets")
    keys=("normalizedRegret","realizedDelta","infeasible","serviceViolation","top1")
    rng=np.random.default_rng(SEED+1);n=len(firms);out={}
    for key in keys:
        z=np.asarray([np.mean([r[key] for r in aa[k]])-np.mean([r[key] for r in bb[k]]) for k in firms])
        samples=np.asarray([z[rng.integers(n,size=n)].mean() for _ in range(reps)])
        out[key]={"difference_A_minus_B":float(z.mean()),"ci95":np.quantile(samples,[.025,.975]).tolist(),"firms":n}
    return out

def evaluate(root,models,glass_paths,out,profile):
    rows,tm=read_split(root,"test",seed=SEED,days=3650)
    require(all(f.startswith("V34-"+str(SEED)+"-test-") for f in tm["firms"]),"Unexpected confirmatory cohort")
    require(len(tm["firms"])>=20,"Minimum 20 firms for exploratory CI; target 200+ for confirmatory use")
    from train import require_coverage
    require_coverage(tm)
    X=np.stack([vector(r["features"]) for r in rows]);reg=Registry(models)
    results={};details={}
    def store(name,stats,ds,extra):
        require(name not in results,"Duplicate method")
        firmreg=defaultdict(list)
        for d in ds:firmreg[d["firm"]].append(d["normalizedRegret"])
        strata={}
        for key in ("state","mode","stratum","workforce"):
            strata[key]={k:summarize([d for d in ds if d[key]==k]) for k in sorted({d[key] for d in ds})}
        oracle=stats["normalizedDelta"]+stats["normalizedRegret"]
        stats={**stats,"normalizedCapture":stats["normalizedDelta"]/oracle if oracle>0 else None}
        results[name]={"metrics":stats,"regretQuantiles":np.quantile([np.mean(v) for v in firmreg.values()],[.5,.9,.95,.99]).tolist(),"strata":strata,**extra};details[name]=ds
    for name in ("manual","keep"):
        s,d=metrics(rows,None,baseline=name);store(name,s,d,{})
    for entry in reg.catalog():
        if not entry["installed"]:continue
        g=entry["generation"];sel=reg.load(g)
        if g=="base":
            for name in ("train","validation"):disjoint(sel.frozen[name],tm)
        else:
            for meta in load_provenance(reg.path(g)/"provenance.json.gz").values():disjoint(meta,tm)
        for spec in sel.config["models"]:
            if spec.get("profile")!=profile:continue
            t=time.perf_counter()
            if g=="base":pred,_=apply_rule(sel.models,rows,spec)
            else:pred=to_predictions(predict_all(sel.model,X)[spec["baseKey"]],rows)
            seconds=time.perf_counter()-t;s,d=score(rows,pred,spec)
            name=g+"__"+spec["key"]
            store(name,s,d,{"diagnostics":diagnostics(rows,pred),"seconds":seconds,"frozenConfigSHA256":digest(sel.config),"preselectedWinner":sel.config["profileWinners"][profile]["winner"]==spec["key"],"gate":release_gates(s)})
    for directory in glass_paths:
        p=Path(directory);f=json.loads((p/"freeze.json").read_text())
        require(f["status"]=="frozen before test","Glass not frozen")
        for n,k in [("glass.joblib","modelSha256"),("provenance.json.gz","provenanceSha256"),("rules.json","rulesSha256")]:require(file_sha(p/n)==f[k],"Glass hash mismatch")
        for meta in load_provenance(p/"provenance.json.gz").values():disjoint(meta,tm)
        b=joblib.load(p/"glass.joblib");t=time.perf_counter();pred=glass_predict(b,X,rows);seconds=time.perf_counter()-t
        s,d=score(rows,pred,f["policies"][profile]);name="glass__"+f["generation"]+"__"+("+".join(f["omittedGroups"]) or "all")
        store(name,s,d,{"diagnostics":diagnostics(rows,pred),"seconds":seconds,"freezeSHA256":file_sha(p/"freeze.json"),"gate":release_gates(s)})
    ref=next((k for k,v in results.items() if k.startswith("base__") and v.get("preselectedWinner")),None)
    require(ref is not None,"Official Base required for paired comparison")
    comparisons={k:pair_bootstrap(details[k],details[ref]) for k in details if k!=ref}
    p=Path(out);p.mkdir(parents=True,exist_ok=False)
    (p/"report.json").write_text(json.dumps({"seed":SEED,"profile":profile,"firms":len(tm["firms"]),"reference":ref,"primaryMetric":"normalizedRegret","results":results,"pairedComparisons":comparisons,"industrialCalibration":False,"noRetuning":True},indent=2,allow_nan=False))
    (p/"decisions.json").write_text(json.dumps(details,allow_nan=False))
    (p/"provenance.json").write_text(json.dumps(tm,allow_nan=False))
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--models",required=True);p.add_argument("--glass",action="append",default=[]);p.add_argument("--out",required=True);p.add_argument("--profile",choices=["balanced","growth","conservative"],default="balanced");a=p.parse_args();evaluate(a.root,a.models,a.glass,a.out,a.profile)

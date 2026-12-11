"""Evaluate immutable Tommy generations on held-out firms; never retune on test."""
import argparse,json,gc,shutil,time
from pathlib import Path
from collections import defaultdict,Counter
from projection import SCHEMA
from pack import load_pack
from learn import load_bundle,predict_all,to_predictions,file_sha
from provenance import paths,audit,disjoint,SIZES,PREVIOUS,load_provenance
from policy import PROFILES,DEFAULT,score,release_gates
from train import summarize,metrics
from test_eval import paired
from pack_reader import require

def summary(ds):
    st=summarize(ds)
    st["normalizedOracle"]=st["normalizedDelta"]+st["normalizedRegret"]
    st["normalizedCapture"]=st["normalizedDelta"]/st["normalizedOracle"] if st["normalizedOracle"]>0 else None
    st["monetaryCapture"]=st["realizedDelta"]/st["oracleDelta"] if st["oracleDelta"]>0 else None
    st["readPolicies"]=dict(Counter(x["selectedPolicy"] for x in ds))
    st["rfidPlans"]=sum(any("rfid" in k or k=="forklift" for k in x["selectedRefs"]) for x in ds)
    return st

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--root",required=True);p.add_argument("--models-root",required=True)
    p.add_argument("--generation",choices=list(SIZES),required=True)
    p.add_argument("--out",required=True);a=p.parse_args()
    gens=PREVIOUS[a.generation]+[a.generation]
    root=Path(a.models_root)
    frozen={};bundles={}
    for gen in gens:
        d=root/("tommy-frozen-"+gen)
        f,b,_=load_bundle(d)
        require(f["generation"]==gen and f["companies"]==SIZES[gen]*200,"Unexpected generation")
        require(file_sha(d/"provenance.json.gz")==f["provenanceSha256"],"Provenance checksum mismatch")
        frozen[gen]=f;bundles[gen]=b
    ps=paths(a.root,"test",a.generation);tm=audit(ps,"test")
    for gen in gens:
        meta=load_provenance(root/("tommy-frozen-"+gen)/"provenance.json.gz")
        for split in ("train","validation"):disjoint(tm,meta[split])
    current=frozen[a.generation]
    first_new=SIZES[gens[-2]] if len(gens)>1 else 0
    all_ds=defaultdict(list);new_ds=defaultdict(list);times=defaultdict(float)
    for path in ps:
        wave=int(path.name.split("-")[2]);X,rows,m=load_pack(path)
        new=wave>=first_new
        for gen in gens:
            t=time.perf_counter();pred=predict_all(bundles[gen],X);times[gen]+=time.perf_counter()-t
            f=frozen[gen]
            specs=f["models"] if gen==a.generation else [next(s for s in f["models"] if s["key"]==f["winner"])]
            pp={name:to_predictions(v,rows) for name,v in pred.items()}
            for spec in specs:
                key=gen+"/"+spec["key"];_,ds=score(rows,pp[spec["baseKey"]],spec)
                all_ds[key].extend(ds)
                if new:new_ds[key].extend(ds)
            del pp,pred
        for baseline in ("keep","manual"):
            _,ds=metrics(rows,None,baseline=baseline)
            all_ds[baseline].extend(ds)
            if new:new_ds[baseline].extend(ds)
        del X,rows;gc.collect()
    records=[]
    for key,ds in sorted(all_ds.items()):
        records.append({"key":key,"cumulative":summary(ds),"fresh":summary(new_ds[key])})
    gates={};comparisons={}
    for profile,w in current["profileWinners"].items():
        k=a.generation+"/"+w["winner"];gates[profile]=release_gates(summary(new_ds[k]))
        comparisons[profile]={"ensembleVsIndividualFresh":paired(new_ds[a.generation+"/"+w["ensemble"]],new_ds[a.generation+"/"+w["individual"]])}
    champion=a.generation+"/"+current["winner"]
    for gen in gens[:-1]:
        key=gen+"/"+frozen[gen]["winner"]
        comparisons["balanced"]["currentVs"+gen]=paired(new_ds[champion],new_ds[key])
    report={"version":"4.3","generation":a.generation,"companies":current["companies"],"testCompanies":len(tm["firms"]),"freshTestCompanies":(SIZES[a.generation]-first_new)*40,"testMarkets":tm["groups"],"testCandidates":tm["sourceCandidates"],"winnerFrozenOnValidation":current["winner"],"profileWinners":current["profileWinners"],"results":records,"comparisons":comparisons,"releaseGates":gates,"predictionSecondsAllMethods":dict(times),"industrialCalibration":False,"caveat":"Synthetic independent test within frozen finite candidate set. Fresh cohort gates only; prior held-out cohorts are descriptive. All models compared on identical new firms. No test-based selection."}
    out=Path(a.out);out.mkdir(parents=True,exist_ok=False)
    src=root/("tommy-frozen-"+a.generation)
    for n in ("freeze.json","models.joblib","provenance.json.gz","frontier.json"):shutil.copy2(src/n,out/n)
    release={"version":"4.3","generation":a.generation,"freezeSha256":file_sha(out/"freeze.json"),"winner":current["winner"],"profiles":gates,"status":"research_ready" if gates[DEFAULT]["passed"] else "review_required","industrialCalibration":False,"testCompanies":report["testCompanies"],"freshTestCompanies":report["freshTestCompanies"]}
    for n,obj in (("report.json",report),("release.json",release),("decisions.json",all_ds)):
        (out/n).write_text(json.dumps(obj,indent=2 if n!="decisions.json" else None,allow_nan=False))
    print("TOMMY_CONFIRMED",json.dumps({"generation":a.generation,"companies":current["companies"],"freshTestCompanies":report["freshTestCompanies"],"winner":current["winner"],"defaultMetrics":summary(new_ds[champion]),"release":release}),flush=True)
if __name__=="__main__":main()

"""Build browser model bundles from trusted official CI artifacts and check exact prediction parity."""
import sys,json,gzip,hashlib,os,shutil,subprocess,tempfile
from pathlib import Path
import numpy as np
import joblib
from sklearn.dummy import DummyClassifier,DummyRegressor
from sklearn.ensemble import ExtraTreesClassifier,ExtraTreesRegressor,RandomForestClassifier,RandomForestRegressor,HistGradientBoostingClassifier,HistGradientBoostingRegressor
from sklearn.linear_model import Ridge,LogisticRegression
ROOT=Path(__file__).resolve().parent
DEV=Path(os.environ.get("TOMMY_SOURCE","_tommy_checkout")).resolve()
sys.path.insert(0,str(DEV/"tommy"))
sys.path.insert(0,str(DEV/"v403"))
from projection import KEYS,SCHEMA,vector
from features import encode,sale_scale
from registry import Registry,base_paths
from learn import load_bundle,predict_all
from runtime import load_base,tensor
from portable import scores,recommend
Gens=("base","1k","3k","10k")
RUNS={"base":48804555555,"1k":48849037256,"3k":48849037256,"10k":48849037256}
NAMES={"base":"v5-final-integration",**{g:"tommy-model-"+g for g in Gens[1:]}}
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def flat_tree(t,cls=False,index=0):
    v=t.value[:,0,:]
    if cls:
        den=v.sum(axis=1);v=np.divide(v[:,index],den,out=np.zeros(len(den)),where=den>0)
    else:v=v[:,0]
    return {"f":t.feature.tolist(),"l":t.children_left.tolist(),"r":t.children_right.tolist(),"cut":t.threshold.tolist(),"v":v.tolist()}
def estimator(m,cls=False):
    if cls and 1 not in m.classes_:return {"kind":"constant","value":0.}
    if isinstance(m,DummyClassifier):return {"kind":"constant","value":float(m.class_prior_[list(m.classes_).index(1)])}
    if isinstance(m,DummyRegressor):return {"kind":"constant","value":float(m.constant_.ravel()[0])}
    if isinstance(m,(Ridge,LogisticRegression)):
        return {"kind":"linear","coef":m.coef_.ravel().tolist(),"intercept":float(np.asarray(m.intercept_).ravel()[0]),"logistic":cls}
    if isinstance(m,(ExtraTreesClassifier,ExtraTreesRegressor,RandomForestClassifier,RandomForestRegressor)):
        idx=list(m.classes_).index(1) if cls else 0
        return {"kind":"forest","trees":[flat_tree(t.tree_,cls,idx) for t in m.estimators_]}
    if isinstance(m,(HistGradientBoostingClassifier,HistGradientBoostingRegressor)):
        trees=[]
        for it in m._predictors:
            if len(it)!=1:raise ValueError("Multiclass not supported")
            n=it[0].nodes
            if n["is_categorical"].any():raise ValueError("Categorical split unsupported")
            trees.append({"f":n["feature_idx"].tolist(),"l":n["left"].tolist(),"r":n["right"].tolist(),"cut":np.nan_to_num(n["num_threshold"],nan=0.,posinf=np.finfo(float).max,neginf=-np.finfo(float).max).tolist(),"v":n["value"].tolist()})
        return {"kind":"boost","baseline":float(m._baseline_prediction.ravel()[0]),"trees":trees,"logistic":cls}
    raise ValueError("Unsupported estimator "+type(m).__name__)
def export(gen,path,req,out):
    f=req["features"];features=[encode(f,c["features"],c["readPolicy"]) for c in req["candidates"]]
    rows=[{"candidate":c["candidate"],"kind":c["kind"],"features":x,"scale":sale_scale(f)} for c,x in zip(req["candidates"],features)]
    registry=Registry(path.parent)
    local=registry.load(gen)
    if gen=="base":
        base,freeze,release=base_paths(path);config=json.loads(freeze.read_text());rel=json.loads(release.read_text());_,models=load_base(base)
        specs=[next(s for s in config["models"] if s["key"]==w["winner"]) for w in config["profileWinners"].values()]
        members=sorted({k for s in specs for k in s["members"]})
        selected={}
        for k in members:
            m=models[k];selected[k]={"keys":m["vectorizer"].feature_names_,"scale":m["scaler"].scale_.tolist(),"feasible":estimator(m["feasible"],True),"value":estimator(m["delta"]),"service":estimator(m["service"])}
        pool=models["extra_trees__all"]
        bundle={"generation":gen,"config":{"profileWinners":config["profileWinners"],"models":specs},"release":rel,"models":selected,"domain":{"keys":pool["vectorizer"].feature_names_,"scale":pool["scaler"].max_abs_.tolist()}}
        # Compare actual final predictions below, including same ranking.
    else:
        config,m,rel=load_bundle(path,require_release=True)
        selected={k:{"feasible":estimator(v["feasible"],True),"value":estimator(v["value"]),"service":estimator(v["service"])} for k,v in m["models"].items()}
        bundle={"generation":gen,"config":{"profileWinners":config["profileWinners"],"models":config["models"]},"release":rel,"models":selected,"mask":m["mask"].tolist(),"lo":m["lo"].tolist(),"hi":m["hi"].tolist()}
        actual=predict_all(m,np.stack([vector(x) for x in features]));port=scores(bundle,features)
        for k in actual:np.testing.assert_allclose(port[k],actual[k],rtol=2e-5,atol=2e-7)
    for profile in ("conservative","balanced","growth"):
        a=local.recommend(req,profile);b=recommend(bundle,req,profile)
        assert [x["candidate"] for x in a["rankedAlternatives"]]==[x["candidate"] for x in b["rankedAlternatives"]],(gen,profile,"ranking mismatch")
        assert a["status"]==b["status"],(gen,profile,"status mismatch")
        for field in ("probabilityFeasible","predictedDelta","predictedServiceDelta"):
            np.testing.assert_allclose([x[field] for x in b["allPredictions"]],[x[field] for x in a["allPredictions"]],rtol=2e-5,atol=.02 if field=="predictedDelta" else 2e-7)
    with gzip.open(out,"wt",encoding="utf-8",compresslevel=6) as fh:json.dump(bundle,fh,separators=(",",":"),allow_nan=False)
    return {"generation":gen,"label":"Tommy "+("Base" if gen=="base" else gen.upper()),"installed":True,"status":rel["status"],"profiles":rel["profiles"],"winner":config["winner"],"file":out.name,"sha256":sha(out),"bytes":out.stat().st_size,"sourceRun":RUNS[gen],"parityCandidates":len(rows),"companies":config.get("companies")}
def main():
    out=Path(sys.argv[1]).resolve();out.mkdir(parents=True,exist_ok=True)
    req=json.loads(Path(sys.argv[2]).read_text());catalog=[]
    with tempfile.TemporaryDirectory() as d:
        d=Path(d)
        for g in Gens:
            path=d/("tommy-"+g);path.mkdir()
            # First check API; distinguish missing artifacts from a download failure.
            api=subprocess.run(["gh","api",f"repos/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/{RUNS[g]}/artifacts?name={NAMES[g]}&per_page=100"],check=True,capture_output=True,text=True)
            arts=[a for a in json.loads(api.stdout)["artifacts"] if a["name"]==NAMES[g] and not a["expired"]]
            if not arts:
                catalog.append({"generation":g,"label":"Tommy "+("Base" if g=="base" else g.upper()),"installed":False,"status":"pending","profiles":{},"sourceRun":RUNS[g]});continue
            subprocess.run(["gh","run","download",str(RUNS[g]),"--repo","magalarza726-del/EMPRESA-VIRTUAL","--name",NAMES[g],"--dir",str(path)],check=True)
            try:
                entry=export(g,path,req,out/(g+".json.gz"))
                print("TOMMY_PORTABLE_OK",json.dumps(entry),flush=True)
            except Exception as exc:
                (out/(g+".json.gz")).unlink(missing_ok=True)
                entry={"generation":g,"label":"Tommy "+("Base" if g=="base" else g.upper()),"installed":False,"status":"invalid_bundle","profiles":{},"sourceRun":RUNS[g],"error":"Exportación pendiente de verificación"}
                print("TOMMY_PORTABLE_REJECTED",g,repr(exc),flush=True)
            catalog.append(entry)
    valid=[a["generation"] for a in catalog if a["installed"] and a["profiles"].get("balanced",{}).get("passed")]
    (out/"catalog.json").write_text(json.dumps({"version":"5.0","models":catalog,"default":valid[-1] if valid else None},ensure_ascii=False,indent=2))
if __name__=="__main__":main()

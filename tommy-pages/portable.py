"""Portable Tommy inference: numpy only, no sklearn, no pickle, no server."""
import json, gzip, math, time, hashlib
import numpy as np
from features import encode,sale_scale
from projection import vector,KEYS
LABELS={"base":"Tommy Base","1k":"Tommy 1K","3k":"Tommy 3K","10k":"Tommy 10K"}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def tree(t,X):
    f,l,r,cut,val=[np.asarray(t[k]) for k in ("f","l","r","cut","v")]
    ids=np.zeros(len(X),dtype=np.int64);rows=np.arange(len(X))
    for _ in range(100):
        active=l[ids]!=r[ids]
        if not active.any():return val[ids]
        ix=rows[active];n=ids[ix]
        ids[ix]=np.where(X[ix,f[n]]<=cut[n],l[n],r[n])
    raise ValueError("Invalid tree")
def predict(m,X):
    kind=m["kind"]
    if kind=="constant":return np.full(len(X),m["value"],dtype=float)
    if kind=="linear":
        z=X@np.asarray(m["coef"])+m["intercept"]
    elif kind=="forest":
        z=sum((tree(t,X) for t in m["trees"]),np.zeros(len(X)))/len(m["trees"])
    elif kind=="boost":
        z=sum((tree(t,X) for t in m["trees"]),np.full(len(X),m["baseline"],dtype=float))
    else:raise ValueError("Unsupported portable estimator")
    if m.get("logistic"):z=1/(1+np.exp(-np.clip(z,-700,700)))
    return z
def scores(bundle,features,keys=None):
    out={}
    if bundle["generation"]=="base":
        for k,m in bundle["models"].items():
            if keys is not None and k not in keys:continue
            X=np.array([[r.get(f,0.) for f in m["keys"]] for r in features],dtype=np.float32)
            X/=np.asarray(m["scale"],dtype=np.float32)
            out[k]=np.column_stack([predict(m["feasible"],X),predict(m["value"],X)/1000,predict(m["service"],X)/100])
    else:
        XX=np.stack([vector(r) for r in features]);X=XX[:,bundle["mask"]]
        for k,m in bundle["models"].items():
            if keys is not None and k not in keys:continue
            out[k]=np.column_stack([predict(m["feasible"],X),predict(m["value"],X)/1000,predict(m["service"],X)/100])
        if "gradient_boosting" in out and "extra_trees" in out:out["committee"]=(out["gradient_boosting"]+out["extra_trees"])/2
    return out
def apply(bundle,features,spec):
    keys=spec["members"] if bundle["generation"]=="base" else (["gradient_boosting","extra_trees"] if spec["baseKey"]=="committee" else [spec["baseKey"]])
    a=scores(bundle,features,keys)
    if bundle["generation"]!="base":return a[spec["baseKey"]]
    x=np.stack([a[k] for k in spec["members"]]);rule=spec["rule"]
    if rule["kind"]=="median":return np.median(x,axis=0)
    w=np.asarray(rule["weights"],dtype=float)
    return np.einsum("mnc,cm->nc",x,w) if rule["kind"]=="stack" else np.einsum("mnc,m->nc",x,w)
def recommend(bundle,req,profile="balanced"):
    start=time.perf_counter();g=bundle["generation"];f=req["features"];cs=req["candidates"]
    require(req.get("version")=="4.0.3" and len(f["warehouses"])==3 and 10<=f["company"]["sku"]<=500 and f["decisionContext"]["days"]==3650,"Fuera del dominio de investigación")
    require(len({c["candidate"] for c in cs})==len(cs) and sum(c["kind"]=="keep" and c["readPolicy"]=="R2" for c in cs)==1 and sum(c["kind"]=="keep" for c in cs)==1,"Candidatos inválidos")
    config=bundle["config"];key=config["profileWinners"][profile]["winner"];spec=next(x for x in config["models"] if x["key"]==key)
    scale=sale_scale(f);features=[encode(f,c["features"],c["readPolicy"]) for c in cs]
    t=time.perf_counter();a=apply(bundle,features,spec);elapsed=time.perf_counter()-t
    require(a.shape==(len(cs),3) and np.isfinite(a).all(),"Predicciones no finitas")
    preds=[]
    for c,v in zip(cs,a):
        p={"candidate":c["candidate"],"probabilityFeasible":float(np.clip(v[0],0,1)),"predictedDelta":float(v[1]*scale),"predictedServiceDelta":float(np.clip(v[2],-1,1))}
        if c["kind"]=="keep":p.update(probabilityFeasible=1.,predictedDelta=0.,predictedServiceDelta=0.)
        preds.append(p)
    keep=next(i for i,c in enumerate(cs) if c["kind"]=="keep");floor=spec["serviceFloor"]
    eligible=[i for i,p in enumerate(preds) if i!=keep and not spec.get("keepOnly",False) and p["probabilityFeasible"]>=spec["threshold"] and p["predictedDelta"]>spec["margin"]*scale and (floor is None or p["predictedServiceDelta"]>=floor)]
    eligible.sort(key=lambda i:(-preds[i]["predictedDelta"],cs[i]["candidate"]))
    def warnings(i):
        row=features[i];w=[]
        if g=="base":
            keys=bundle["domain"]["keys"];bounds=np.asarray(bundle["domain"]["scale"])
            unknown=sorted(k for k,v in row.items() if k not in set(keys) and v!=0)
            x=np.array([row.get(k,0.) for k in keys],dtype=np.float32)
            outside=int(np.count_nonzero(np.abs(x)>np.maximum(bounds,1e-9)*1.5))
            if unknown:w.append("Categorías no observadas: "+", ".join(unknown[:12]))
            if outside:w.append(f"{outside} variables exceden el 150% del rango de entrenamiento")
        else:
            x=vector(row);outside=(x<np.asarray(bundle["lo"])-.405465)|(x>np.asarray(bundle["hi"])+.405465)
            if outside.any():w.append("Fuera del rango de entrenamiento: "+", ".join(KEYS[j] for j in np.flatnonzero(outside)[:12]))
            if any(len(x.get("installed",[]))>1 for x in f["warehouses"]):w.append("Varios equipos existentes por almacén requieren revisión.")
            if f["company"].get("region") not in ("EC","PE","MX","CO","BR"):w.append("Región no representada.")
        return w
    alternatives=[]
    for i in (eligible+[keep])[:3]:
        c=cs[i];p=preds[i];err=spec["validationResidual"]*scale
        alternatives.append({**p,"plan":c["plan"],"readPolicy":c["readPolicy"],"labels":c["labels"],"equipmentByWarehouse":c["features"],"estimatedTransitionCost":c.get("estimatedTransitionCost"),"descriptiveResidualRange":[p["predictedDelta"]-err,p["predictedDelta"]+err],"domainWarnings":warnings(i)})
    top=alternatives[0];gate=bundle["release"]["profiles"][profile];w=list(top["domainWarnings"])
    if not gate["passed"]:w.append("El perfil no superó la confirmación científica.")
    return {"applicationVersion":"5.0","contractVersion":"2.0","generation":g,"label":LABELS[g],"model":key,"members":spec["members"],"status":"review_required" if w else "synthetic_model_estimate","recommended":None if w else top,"rankedAlternatives":alternatives,"allPredictions":preds,"excluded":req.get("excluded",[]),"warnings":w,"riskProfile":profile,"researchGate":gate,"horizonDays":3650,"currency":"USD","predictionSeconds":elapsed,"totalInferenceSeconds":time.perf_counter()-start,"industrialCalibration":False,"caveat":"Estimaciones sintéticas; factibilidad no es una probabilidad calibrada. No se simula el futuro."}
def digest(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()

def category(k):
    if k.startswith("labor.") or k=="c.wage" or k.startswith("workforce"): return "labor"
    if k.startswith("cost.") or k.startswith("c.budget") or k.startswith("c.workingCapital"): return "economics"
    if k.startswith("market."): return "market"
    if ".new" in k or ".interaction" in k or k.startswith("readPolicy"): return "proposed_technology"
    if ".old" in k: return "incumbent"
    if ".tagFractions" in k or ".supplierTagFractions" in k: return "tagging"
    if ".p." in k or k.startswith("total") or k=="salesEstimate": return "products_demand"
    if k.startswith("w"): return "warehouse"
    return "company_context"

def shapley_groups(target,reference,keys,predict,permutations=32,seed=51026):
    """Permutation estimator; each path telescopes exactly. Returns USD/score/service."""
    x=np.asarray(target,dtype=float); b=np.asarray(reference,dtype=float)
    if x.shape!=b.shape or x.ndim!=1 or len(keys)!=len(x): raise ValueError("Feature shape mismatch")
    groups=sorted(set(category(k) for k in keys))
    masks=[np.array([category(k)==g for k in keys]) for g in groups]
    rng=np.random.default_rng(seed);paths=[];orders=[]
    for _ in range(permutations):
        order=rng.permutation(len(groups));orders.append(order);v=b.copy();paths.append(v.copy())
        for i in order:
            v[masks[i]]=x[masks[i]];paths.append(v.copy())
    vals=np.asarray(predict(np.stack(paths)),dtype=float).reshape(permutations,len(groups)+1,3)
    if not np.isfinite(vals).all(): raise ValueError("Nonfinite explanation")
    acc=np.zeros((permutations,len(groups),3))
    for p,order in enumerate(orders):
        for j,i in enumerate(order):acc[p,i]=vals[p,j+1]-vals[p,j]
    mean=acc.mean(axis=0);start=vals[0,0];end=vals[0,-1]
    if not np.allclose(start+mean.sum(axis=0),end,atol=1e-6,rtol=1e-8):raise ValueError("Explanation additivity failed")
    return {"method":"grouped_permutation_shapley_relative_to_keep_features","permutations":permutations,"seed":seed,
            "outputs":["feasibility_score","incremental_usd","service_delta"],"referencePrediction":start.tolist(),"modelPrediction":end.tolist(),
            "groups":[{"group":g,"contribution":mean[i].tolist(),"permutationSD":acc[:,i].std(axis=0).tolist()} for i,g in enumerate(groups)],
            "additivityError":(end-start-mean.sum(axis=0)).tolist(),"causal":False}


def explain(bundle,req,profile):
    result=recommend(bundle,req,profile);f=req["features"];cs=req["candidates"]
    config=bundle["config"];key=config["profileWinners"][profile]["winner"];spec=next(x for x in config["models"] if x["key"]==key)
    scale=sale_scale(f);by={p["candidate"]:p for p in result["allPredictions"]};trace=[]
    for c in cs:
        p=by[c["candidate"]];why=[]
        if c["kind"]!="keep":
            if spec.get("keepOnly"):why.append("keep_only_policy")
            if p["probabilityFeasible"]<spec["threshold"]:why.append("feasibility_threshold")
            if p["predictedDelta"]<=spec["margin"]*scale:why.append("economic_hurdle")
            if spec["serviceFloor"] is not None and p["predictedServiceDelta"]<spec["serviceFloor"]:why.append("service_floor")
        trace.append({**p,"kind":c["kind"],"eligible":not why,"reasons":why})
    top=next(c for c in cs if c["candidate"]==result["rankedAlternatives"][0]["candidate"]);keep=next(c for c in cs if c["kind"]=="keep")
    attribution=None
    if top["kind"]!="keep":
        a=encode(f,top["features"],top["readPolicy"]);b=encode(f,keep["features"],keep["readPolicy"]);keys=sorted(set(a)|set(b))
        def predictor(X):
            rows=[{k:float(v) for k,v in zip(keys,row)} for row in X]
            v=apply(bundle,rows,spec).copy();v[:,0]=np.clip(v[:,0],0,1);v[:,1]*=scale;v[:,2]=np.clip(v[:,2],-1,1);return v
        attribution=shapley_groups([a.get(k,0.) for k in keys],[b.get(k,0.) for k in keys],keys,predictor,permutations=16)
        p=result["rankedAlternatives"][0]
        require(np.allclose(attribution["modelPrediction"],[p["probabilityFeasible"],p["predictedDelta"],p["predictedServiceDelta"]],rtol=1e-6,atol=.02),"Explanation parity failed")
    return {"version":"5.1-experimental-web","inputSHA256":digest(req),"preparedInput":req,"modelIdentity":{"generation":bundle["generation"],"configSHA256":digest(config),"releaseSHA256":digest(bundle["release"])},
            "decision":result,"trace":{"policy":{k:spec.get(k) for k in ("key","threshold","margin","serviceFloor","keepOnly","members")},"economicHurdleUSD":scale*spec["margin"],"candidates":trace,"excludedBeforePrediction":req.get("excluded",[])},"attribution":attribution,
            "caveat":"Explicación contrastiva respecto a las características del plan conservar; no causal. Los híbridos de variables pueden ser irreales. El plan conservar se fuerza a cero en la regla de decisión."}
BUNDLES={}
def run_file(path,g,req,profile,mode='recommend'):
    if g not in BUNDLES:
        with gzip.open(path,"rt",encoding="utf-8") as f:BUNDLES[g]=json.load(f)
        require(BUNDLES[g]["generation"]==g,"Generación incorrecta")
    return json.dumps((explain if mode=='explain' else recommend)(BUNDLES[g],json.loads(req),profile),allow_nan=False)

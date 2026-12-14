"""V5.1: faithful, opt-in explanations of frozen Tommy predictions.
Grouped permutation Shapley estimates relative to the same firm's keep plan.
Hybrid feature vectors are diagnostic, not realizable interventions or causal effects.
"""
import hashlib,json
import numpy as np
from projection import encode,project,sale_scale,KEYS
from learn import predict_all,to_predictions
from policy import apply_rule,rank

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

def decision_trace(req,result,spec):
    f=req["features"];scale=sale_scale(f);by={p["candidate"]:p for p in result["allPredictions"]}
    out=[]
    for c in req["candidates"]:
        p=by[c["candidate"]];why=[]
        if c["kind"]!="keep":
            if spec.get("keepOnly"):why.append("keep_only_policy")
            if p["probabilityFeasible"]<spec["threshold"]:why.append("feasibility_threshold")
            if p["predictedDelta"]<=spec["margin"]*scale:why.append("economic_hurdle")
            if spec["serviceFloor"] is not None and p["predictedServiceDelta"]<spec["serviceFloor"]:why.append("service_floor")
        out.append({**p,"kind":c["kind"],"eligible":not why,"reasons":why})
    rows=[{"candidate":c["candidate"],"kind":c["kind"],"scale":scale} for c in req["candidates"]]
    expected=[rows[i]["candidate"] for i in rank(rows,result["allPredictions"],spec)]
    if expected!=[c["candidate"] for c in result["rankedAlternatives"]]:raise ValueError("Ranking replay mismatch")
    return {"policy":{k:spec.get(k) for k in ("key","threshold","margin","serviceFloor","keepOnly","members")},
            "scale":scale,"economicHurdleUSD":spec["margin"]*scale,"candidates":out,"rank":expected,"excludedBeforePrediction":req.get("excluded",[])}

def explain(registry,req,g="auto",profile="balanced"):
    result=registry.recommend(req,g,profile);g=result["generation"];sel=registry.load(g)
    spec=next(s for s in sel.config["models"] if s["key"]==sel.config["profileWinners"][profile]["winner"])
    trace=decision_trace(req,result,spec);f=req["features"];cs=req["candidates"];scale=sale_scale(f)
    keep=next(c for c in cs if c["kind"]=="keep");topid=trace["rank"][0];top=next(c for c in cs if c["candidate"]==topid)
    def features(c):return encode(f,c["features"],c["readPolicy"])
    if g=="base":
        a,b=features(top),features(keep);keys=sorted(set(a)|set(b))
        def predict(X):
            rows=[{"candidate":str(i),"kind":"diagnostic","scale":scale,"features":{k:float(v) for k,v in zip(keys,row)}} for i,row in enumerate(X)]
            pp,_=apply_rule(sel.models,rows,spec)
            return np.asarray([[p["probabilityFeasible"],p["predictedDelta"],p["predictedServiceDelta"]] for p in pp])
        x=[a.get(k,0.) for k in keys];ref=[b.get(k,0.) for k in keys]
    else:
        keys=KEYS;x=project(f,top["features"],top["readPolicy"]);ref=project(f,keep["features"],keep["readPolicy"])
        def predict(X):
            v=predict_all(sel.model,np.asarray(X,dtype=np.float32))[spec["baseKey"]].copy()
            v[:,0]=np.clip(v[:,0],0,1);v[:,1]*=scale;v[:,2]=np.clip(v[:,2],-1,1)
            return v
    attribution=None
    if top["kind"]!="keep":
        attribution=shapley_groups(x,ref,keys,predict)
        p=result["rankedAlternatives"][0]
        if not np.allclose(attribution["modelPrediction"],[p["probabilityFeasible"],p["predictedDelta"],p["predictedServiceDelta"]],rtol=1e-6,atol=.02):raise ValueError("Explanation/predictor parity failed")
    tree_trace=None
    if top["kind"]!="keep":
        from tree_trace import economic_trace
        tree_trace=economic_trace(sel,g,spec,features(top),project(f,top["features"],top["readPolicy"]),scale)
    model_identity={"generation":g,"frozenConfigSHA256":digest(sel.config),"releaseSHA256":digest(sel.release),"members":spec["members"]}
    return {"version":"5.1-experimental","inputSHA256":digest(req),"preparedInput":req,"modelIdentity":model_identity,"decision":result,"trace":trace,"attribution":attribution,"economicTreeTrace":tree_trace,
            "caveat":"Explanations are relative to the keep feature vector, not a population expectation. The keep decision itself is forced to zero. Correlated hybrid features may be unrealistic. No causal or industrial claim."}

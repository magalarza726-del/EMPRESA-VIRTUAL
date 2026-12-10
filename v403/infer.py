"""Offline decision inference, no future simulation. Load only trusted local joblib artifacts."""
import argparse, hashlib, json, time
from pathlib import Path
import joblib
from features import encode,sale_scale
from train import predict,choose
def main():
    p=argparse.ArgumentParser();p.add_argument("--models",required=True);p.add_argument("--input",required=True);p.add_argument("--out");p.add_argument("--model");p.add_argument("--service-guard",action="store_true");a=p.parse_args()
    root=Path(a.models); frozen=json.loads((root/"freeze.json").read_text()); key=a.model or frozen["winner"]
    if frozen.get("version")!="4.0.3":raise ValueError("Incompatible model generation")
    spec=next(x for x in frozen["models"] if x["key"]==key); path=root/(key+".joblib")
    if hashlib.sha256(path.read_bytes()).hexdigest()!=spec["sha256"]:raise ValueError("Model hash mismatch")
    model=joblib.load(path); req=json.loads(Path(a.input).read_text())
    f=req["features"]; candidates=req["candidates"]
    if req.get("version")!="4.0.3" or len(f["warehouses"])!=3 or not 10<=f["company"]["sku"]<=500:raise ValueError("Outside supported V4 domain")
    if f["decisionContext"]["days"]!=3650 or sum(c["kind"]=="keep" for c in candidates)!=1:raise ValueError("Require ten-year horizon and one keep plan")
    if len({c["candidate"] for c in candidates})!=len(candidates):raise ValueError("Duplicate candidates")
    scale=sale_scale(f)
    start=time.perf_counter()
    rows=[{"candidate":c["candidate"],"kind":c["kind"],"features":encode(f,c["features"],c["readPolicy"]),"scale":scale} for c in candidates]
    pred,_=predict(model,rows)
    ranked=choose(rows,pred,spec["threshold"],a.service_guard,spec["margin"])
    k=next(i for i,c in enumerate(candidates) if c["kind"]=="keep")
    pred[k].update(probabilityFeasible=1.,predictedDelta=0.,predictedServiceDelta=0.)
    # Residual range from validation, descriptive only, not a guaranteed prediction interval.
    err=spec["validationResidual"]*scale
    # Extrapolation guard based on training feature maxima, including unknown categorical fields.
    known=set(model["vectorizer"].feature_names_);warnings=[]
    unknown=sorted({k for row in rows for k in row["features"] if k not in known and row["features"][k]!=0})
    if unknown:warnings.append("Unseen encoded fields/categories: "+", ".join(unknown[:20]))
    import numpy as np
    X=model["vectorizer"].transform([r["features"] for r in rows]); maxima=model["scaler"].max_abs_
    if np.any(np.abs(X)>np.maximum(maxima,1e-9)*1.5):warnings.append("Some features exceed 150% of training maximum magnitude; extrapolation risk.")
    results=[]
    for i in ranked:
        c=candidates[i];r=pred[i]
        results.append({**r,"plan":c["plan"],"readPolicy":c["readPolicy"],"labels":c["labels"],"estimatedTransitionCost":c.get("estimatedTransitionCost"),"descriptiveResidualRange":[r["predictedDelta"]-err,r["predictedDelta"]+err]})
    report={"version":"4.0.3","model":key,"status":"review_required" if warnings else "synthetic_model_estimate","recommended":results[0] if not warnings else None,"rankedAlternatives":results,"allPredictions":pred,"excluded":req.get("excluded",[]),"warnings":warnings,"seconds":time.perf_counter()-start,"caveat":"Prototype trained on synthetic companies. Feasibility score is not calibrated probability. Verify actual quotes and operation before investment. No future simulations performed."}
    s=json.dumps(report,indent=2)
    if a.out:Path(a.out).write_text(s)
    else:print(s)
if __name__=="__main__":main()

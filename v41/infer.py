"""V5-ready offline prediction contract. Raw company requests are prepared by the Node CLI."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"v403"))
import argparse,json,hashlib,time
import numpy as np
from features import encode,sale_scale
from train import choose
from runtime import load_base,apply_rule,require
class Selector:
    def __init__(self,base,ensemble,model=None):
        self.base=Path(base);self.frozen,self.models=load_base(self.base)
        self.config=json.loads(Path(ensemble).read_text())
        require(self.config["version"]=="4.1" and self.config["status"]=="frozen before test","Wrong ensemble version")
        require(hashlib.sha256((self.base/"freeze.json").read_bytes()).hexdigest()==self.config["baseFreezeSha256"],"Base freeze mismatch")
        self.key=model or self.config["winner"]
        self.spec=next(s for s in self.config["models"] if s["key"]==self.key)
    def recommend(self,request,service_guard=None):
        start=time.perf_counter();f=request["features"];cs=request["candidates"]
        require(request.get("version")=="4.0.3" and len(f["warehouses"])==3 and 10<=f["company"]["sku"]<=500,"Outside validated engineering domain")
        require(f["decisionContext"]["days"]==3650,"Require ten-year horizon")
        require(sum(c["kind"]=="keep" and c["readPolicy"]=="R2" for c in cs)==1 and sum(c["kind"]=="keep" for c in cs)==1,"Require one R2 keep")
        require(len({c["candidate"] for c in cs})==len(cs),"Duplicate candidate")
        scale=sale_scale(f)
        rows=[{"candidate":c["candidate"],"kind":c["kind"],"features":encode(f,c["features"],c["readPolicy"]),"scale":scale} for c in cs]
        pred,pred_seconds=apply_rule(self.models,rows,self.spec)
        guard=self.spec["serviceGuard"] if service_guard is None else bool(service_guard)
        ranking=choose(rows,pred,self.spec["threshold"],guard,self.spec["margin"])
        # Advisory domain check against pooled training feature vocabulary/ranges.
        # Extra safety check, separate from the tournament's raw selection metric.
        pool=self.models["extra_trees__all"];known=set(pool["vectorizer"].feature_names_)
        def warnings(i):
            feats=rows[i]["features"]
            unknown=sorted(k for k,v in feats.items() if k not in known and v!=0)
            X=pool["vectorizer"].transform([feats]);bounds=pool["scaler"].max_abs_
            outside=int(np.count_nonzero(np.abs(X)>np.maximum(bounds,1e-9)*1.5))
            w=[]
            if unknown:w.append("Unseen nonzero feature categories: "+", ".join(unknown[:12]))
            if outside:w.append(f"{outside} features exceed 150% of pooled training range")
            return w
        alternatives=[]
        for i in ranking:
            c=cs[i];p=pred[i];err=self.spec["validationResidual"]*scale
            alternatives.append({**p,"plan":c["plan"],"readPolicy":c["readPolicy"],"labels":c["labels"],"equipmentByWarehouse":c["features"],"estimatedTransitionCost":c.get("estimatedTransitionCost"),"descriptiveResidualRange":[p["predictedDelta"]-err,p["predictedDelta"]+err],"domainWarnings":warnings(i)})
        top=alternatives[0];review=bool(top["domainWarnings"])
        return {"version":"4.1","contractVersion":"1.0","model":self.key,"members":self.spec["members"],"status":"review_required" if review else "synthetic_model_estimate","recommended":None if review else top,"rankedAlternatives":alternatives,"allPredictions":pred,"excluded":request.get("excluded",[]),"warnings":top["domainWarnings"],"serviceGuard":guard,"horizonDays":3650,"currency":"USD","predictionSeconds":pred_seconds,"totalInferenceSeconds":time.perf_counter()-start,"industrialCalibration":False,"caveat":"Synthetic prototype, not a validated investment decision. Feasibility is a score, not a calibrated probability. Residual range is descriptive. Verify actual costs, compatibility, and operating conditions. No future simulation executed."}
def main():
    p=argparse.ArgumentParser();p.add_argument("--base",required=True);p.add_argument("--ensemble",required=True);p.add_argument("--input",required=True);p.add_argument("--out");p.add_argument("--model");p.add_argument("--service-guard",action="store_true",default=None);a=p.parse_args()
    selector=Selector(a.base,a.ensemble,a.model)
    report=selector.recommend(json.loads(Path(a.input).read_text()),a.service_guard)
    s=json.dumps(report,indent=2,allow_nan=False)
    if a.out:Path(a.out).write_text(s)
    else:print(s)
if __name__=="__main__":main()

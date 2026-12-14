"""V5.2: scenario-based prediction robustness, not empirical validation."""
import copy,json
from scientific import digest
from api42 import prepare

SCENARIOS={"reference":{}, "wage_low":{"laborCost":.75},"wage_high":{"laborCost":1.5},
           "budget_low":{"budget":.5},"budget_high":{"budget":1.5},
           "demand_low":{"demand":.7},"demand_high":{"demand":1.3},
           "error_high":{"errorRate":1.5},"combined":{"laborCost":1.5,"budget":.7,"demand":.7,"errorRate":1.5}}

def perturb(raw,changes):
    x=copy.deepcopy(raw);c=x["company"];changed=0
    for key,m in changes.items():
        if key in ("laborCost","budget"):
            if key in c:c[key]*=m;changed+=1
        elif key=="errorRate":
            for w in c["warehouses"]:
                if key in w:w[key]=min(1.,w[key]*m);changed+=1
        elif key=="demand":
            for w in c["warehouses"]:
                for p in w["products"]:
                    if key in p:p[key]*=m;changed+=1
        else:raise ValueError("Unsupported perturbation")
    if changes and not changed:raise ValueError("No affected inputs")
    return x

def stress(registry,raw,g="auto",profile="balanced"):
    outputs=[];resolved=g
    for name,changes in SCENARIOS.items():
        x=perturb(raw,changes)
        try:
            r=registry.recommend(prepare(x),resolved,profile)
            if name=="reference":resolved=r["generation"]
            top=r["rankedAlternatives"][0]
            outputs.append({"scenario":name,"multipliers":changes,"inputSHA256":digest(x),"status":r["status"],"candidate":top["candidate"],"labels":top["labels"],"readPolicy":top["readPolicy"],"predictedDelta":top["predictedDelta"],"service":top["predictedServiceDelta"],"score":top["probabilityFeasible"],"warnings":r["warnings"]})
        except (ValueError,KeyError,TypeError) as e:
            if name=="reference":raise
            outputs.append({"scenario":name,"multipliers":changes,"status":"invalid_scenario","error":str(e)})
    base=outputs[0]
    for r in outputs:
        if "candidate" in r:r["changedCandidate"]=r["candidate"]!=base["candidate"]
    return {"version":"5.2-experimental","generation":resolved,"profile":profile,"scenarios":outputs,"caveat":"Sensitivity of predictions only. Candidate IDs may vary with input; inspect labels. No outcomes or real-world effects established."}

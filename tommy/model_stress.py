"""Evaluate a frozen Tommy recommendation under unanticipated simulator stress.
Requires an actual 3650-day stress report. No model fitting or policy tuning.
"""
import argparse,json
from pathlib import Path
from registry import Registry
from scientific import digest

def compare(report,decision):
    data=report["data"];req=data["referenceRequest"];ids={c["candidate"] for c in req["candidates"]}
    keep=next(c["candidate"] for c in req["candidates"] if c["kind"]=="keep")
    top=decision["rankedAlternatives"][0]["candidate"];chosen=decision["recommended"]["candidate"] if decision["recommended"] else keep
    if top not in ids or chosen not in ids:raise ValueError("Prediction and actual portfolio differ")
    results=[]
    for s in data["scenarios"]:
        if {p["candidate"] for p in s["ranking"]}!=ids:raise ValueError("Unpaired candidate portfolio")
        by={p["candidate"]:p for p in s["ranking"]};a=by[chosen];raw=by[top];best=s["best"]
        results.append({"scenario":s["name"],"multipliers":s["multipliers"],"chosen":chosen,"actualFeasible":a["feasible"],"actualDelta":a["delta"],"actualServiceDelta":a["serviceDelta"],"actualIriDelta":a["iriDelta"],"oracleWithinPortfolio":best["candidate"],"regret":best["delta"]-a["delta"],"rawTopCandidate":top,"rawTopFeasible":raw["feasible"],"rawTopDelta":raw["delta"],"rawTopRegret":best["delta"]-raw["delta"]})
    return {"generation":decision["generation"],"model":decision["model"],"profile":decision["riskProfile"],"inputSHA256":digest(req),"modelStatus":decision["status"],"abstained":decision["recommended"] is None,"warnings":decision["warnings"],"scenarios":results,"industrialCalibration":False,"scope":"Exploratory fixed portfolio, frozen recommendation made before shock, keep fallback. Not generalization to real firms."}

def run(path,modelroot,g,profile):
    report=json.loads(Path(path).read_text())
    if report["mode"]!="stress" or report["confirmatory"] or any(s["days"]!=3650 for s in report["data"]["scenarios"]):raise ValueError("Require exploratory 3650-day stress report; short pilots cannot validate a 10-year predictor")
    r=Registry(modelroot);d=r.recommend(report["data"]["referenceRequest"],g,profile)
    return compare(report,d)

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--report",required=True);p.add_argument("--models",required=True);p.add_argument("--generation",default="base");p.add_argument("--profile",default="balanced");p.add_argument("--out",required=True);a=p.parse_args()
    with Path(a.out).open("x") as f:json.dump(run(a.report,a.models,a.generation,a.profile),f,indent=2,allow_nan=False)

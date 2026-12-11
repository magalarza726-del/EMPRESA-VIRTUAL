"""Bounded-risk economic selection. No future outcomes in ranking."""
import sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"v403"))
sys.path.insert(0,str(ROOT/"v41"))
import numpy as np
from train import metrics,choose,validation_margin
from runtime import require,load_base,tensor,blend,predictions,apply_rule

# Empirical development limits across decisions; NOT individual calibrated probabilities.
PROFILES={"conservative":0.0,"balanced":0.05,"growth":0.10}
DEFAULT="balanced"
def masked(rows,pred,spec):
    limit=spec["serviceFloor"]
    return [{**p,"probabilityFeasible":0.} if r["kind"]!="keep" and (spec.get("keepOnly",False) or (limit is not None and p["predictedServiceDelta"]<limit)) else p for r,p in zip(rows,pred)]
def rank(rows,pred,spec):
    return choose(rows,masked(rows,pred,spec),spec["threshold"],False,spec["margin"])
def score(rows,pred,spec):
    stats,ds=metrics(rows,masked(rows,pred,spec),spec["threshold"],False,spec["margin"])
    # Existing metrics use equal company weights and a common unrestricted feasible oracle.
    stats["normalizedOracle"]=stats["normalizedDelta"]+stats["normalizedRegret"]
    stats["normalizedCapture"]=stats["normalizedDelta"]/stats["normalizedOracle"] if stats["normalizedOracle"]>0 else None
    stats["monetaryCapture"]=stats["realizedDelta"]/stats["oracleDelta"] if stats["oracleDelta"]>0 else None
    return stats,ds
def admissible(stats,profile):
    return stats["infeasible"]<=1e-12 and stats["serviceViolation"]<=PROFILES[profile]+1e-12
def ordering(s):
    m=s["development"]
    return (m["normalizedRegret"],m["infeasible"],m["serviceViolation"],-m["top1"],len(s["members"]),s["key"])
def tune(rows,pred,base):
    residual=validation_margin(rows,pred)
    options=[]
    # Small economic hurdle expressed as fraction of estimated ten-year sales; residual only reported.
    for threshold in (.5,.75,.9,.95):
        for margin in (0.,.00005,.0002):
            for floor in (None,-.001,-.005):
                s={**base,"threshold":threshold,"margin":margin,"serviceFloor":floor,"keepOnly":False,"validationResidual":residual}
                s["development"]=score(rows,pred,s)[0];options.append(s)
    s={**base,"threshold":.5,"margin":0.,"serviceFloor":None,"keepOnly":True,"validationResidual":residual}
    s["development"]=score(rows,pred,s)[0];options.append(s)
    best={}
    for profile in PROFILES:
        valid=[x for x in options if admissible(x["development"],profile)]
        require(bool(valid),"No admissible configuration")
        best[profile]={**min(valid,key=ordering),"profile":profile}
    return best,options
def release_gates(stats):
    # Predeclared confirmation tolerances, not test-set tuning.
    gates={"positiveEconomicValue":stats["normalizedDelta"]>0,
           "captureAtLeastHalf":stats["normalizedCapture"] is not None and stats["normalizedCapture"]>=.5,
           "notDegenerate":stats["keep"]<.95,
           "infeasibilityAtMostTwoPercent":stats["infeasible"]<=.02,
           "serviceViolationAtMostTenPercent":stats["serviceViolation"]<=.10}
    return {"passed":all(gates.values()),"checks":gates,"industrialCalibration":False}

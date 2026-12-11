"""Fixed, interpretable compact projection for scalable Tommy training.
Same projection for raw observations, training and inference; no outcome inputs.
"""
import sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"v403"))
sys.path.insert(0,str(ROOT/"v41"))
sys.path.insert(0,str(ROOT/"v42"))
import numpy as np
from features import encode,sale_scale,COMPANY,LABOR,WAREHOUSE
from hashlib import sha256
CATEGORIES={"family":["manual","barcode","rfid","vision","depth","lidar","weight","radar","ultrasonic","ble","uwb","confirmation"],"platform":["handheld","mobile","portal","shelf","fixed","drone","robot","forklift","manual"],"granularity":["unit","case","pallet","bulk"],"strategy":["none","periodic","cycle","abc","continuous","adaptive"]}
NUMERIC=["price","integration","annualMaintenance","annualLicense","tagPrice","scanPrice","lifeYears","effectiveReadsPerSec","readProbability","falsePositiveRate","availability","coverage","setupMinutes","handlingSeconds","verifySeconds","operatorFraction","trainingHoursPerWorker","trainingFee","metalPenalty","liquidPenalty","occlusionPenalty","fleetSize","ageDays","interval","fraction"]
KEYS=["c."+k for k in COMPANY]+["labor."+k for k in LABOR]+["horizon","salesEstimate","totalUnits","totalStockValue","totalDemand","cost.gross","cost.salvage","cost.annual","cost.tagEstimate","cost.trainingTimeValue","cost.oldAnnual","cost.netEstimate","cost.netToBudget","cost.netToSales","market.count"]+["market.family."+k for k in CATEGORIES["family"]]
KEYS += ["readPolicy=R4","workforce=fixed","workforce=adaptive-common","workforce=contract-flex"]+["c.region="+k for k in ("EC","PE","MX","CO","BR")]+["c.sector="+k for k in ("Retail","E-commerce","Farmacia","Manufactura","Alimentos","Repuestos","Mayorista","Hospital","Construcción","Logística")]
for i in range(3):
    p=f"w{i}."
    KEYS += [p+k for k in WAREHOUSE]+[p+k for k in ("sku","units","value","demand","old.count","new.count")]
    KEYS += [p+"p."+k+".mean" for k in ("record","price","cost","demandEstimate","cv","volume","pack","palletUnits","heightM","metalFraction","liquidFraction","occlusion","weightVariation","bulk","uniformWeight","regularGeometry","levelMeasurable")]
    KEYS += [p+g+"."+k for g in ("tagFractions","supplierTagFractions") for k in ("rfid|unit","rfid|case","rfid|pallet","barcode|unit","barcode|case","ble|pallet","uwb|pallet")]
    for label,slots in (("old",1),("new",3)):
        for j in range(slots):
            q=p+label+str(j)+"."
            KEYS += [q+k for k in NUMERIC]
            KEYS += [q+k+"="+v for k,vs in CATEGORIES.items() for v in vs]
    for j in range(3):
        KEYS += [p+"interaction"+str(j)+"."+k for k in ("readWorkPerDay","readPolicyR4","priceToBudget")]
assert len(KEYS)==len(set(KEYS))
SCHEMA=sha256("\n".join(KEYS).encode()).hexdigest()
def vector(row):
    # Signed log compression is monotone per numeric feature and retains zero indicators.
    a=np.array([row.get(k,0.) for k in KEYS],dtype=np.float64)
    if not np.isfinite(a).all():raise ValueError("Nonfinite observable features")
    return (np.sign(a)*np.log1p(np.abs(a))).astype(np.float32)
def project(f,plan,policy):
    return vector(encode(f,plan,policy))

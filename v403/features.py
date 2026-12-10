"""V4.0.3: deterministic observable-feature encoder. No simulation or outcome fields."""
import math
from collections import Counter
import numpy as np

COMPANY = ("sku","budget","workingCapital","wage","discountRate","holdingRateDaily","shortageRate","renewableBudget","initialIriEstimate")
LABOR = ("shiftMinutes","minStaff","contractMinutes","overtimeMinutes","pickMinutesPerUnit","pickSetupMinutes","targetUtilization","hireHours","releaseHours","contractMultiplier","overtimeMultiplier","erpConstrainedFraction")
WAREHOUSE = ("staff","capacity","rackHeightM","routeDistanceM","fixedReadDistanceM","mobileAccess","droneAllowed","leadTimeDays","errorRate","shrinkRate","trainingLevel","reserve")
PRODUCT = ("record","price","cost","demandEstimate","cv","volume","pack","palletUnits","heightM","metalFraction","liquidFraction","occlusion","weightVariation","bulk","uniformWeight","regularGeometry","levelMeasurable")
EQUIPMENT = ("price","integration","annualMaintenance","annualLicense","tagPrice","scanPrice","lifeYears","nominalReadsPerSec","effectiveReadsPerSec","rangeM","readProbability","falsePositiveRate","availability","coverage","setupMinutes","handlingSeconds","verifySeconds","correctionMinutes","travelMps","autonomyMinutes","rechargeMinutes","operatorFraction","trainingHoursPerWorker","trainingFee","installDays","removalCost","salvageFraction","latencyDays","prevention","metalPenalty","liquidPenalty","occlusionPenalty","relativeMeasurementError","locationErrorM","tagSeconds")
CATS = ("family","platform","granularity")
def num(x, default=0.):
    return float(x) if isinstance(x,(int,float)) and math.isfinite(x) else default
def addnum(out,key,value):
    if value is None or not isinstance(value,(int,float)) or not math.isfinite(value):
        out[key+"#missing"]=1.
    else: out[key]=float(value)
def cat(out,key,value):
    out[key+"="+str(value if value is not None else "unknown")]=1.
def equipment(out,prefix,d):
    e=d["equipment"]; s=d["strategy"]
    for k in EQUIPMENT: addnum(out,prefix+k,e.get(k))
    for k in CATS: cat(out,prefix+k,e.get(k))
    addnum(out,prefix+"fleetSize",e.get("fleetSize",1))
    cat(out,prefix+"strategy",s.get("id"))
    for k in ("interval","fraction"): addnum(out,prefix+k,s.get(k))
    addnum(out,prefix+"ageDays",d.get("ageDays",0))
def sale_scale(f):
    # Ex ante demand estimate, NOT realized potential revenue.
    annual=sum(num(p.get("price"))*num(p.get("demandEstimate")) for w in f["warehouses"] for p in w["products"])*365
    return max(1000.,annual*max(1.,num(f.get("decisionContext",{}).get("days"),3650)/365))
def estimate_cost(f,plan):
    # Conservative diagnostic only; expected label quantities use recorded, not hidden, inventory.
    gross=0.; salvage=0.; annual=0.; tag=0.; training=0.; oldannual=0.; oldcost=0.
    for w,desired in zip(f["warehouses"],plan):
        old=list(w.get("installed",[])); used=set()
        for d in desired:
            e=d["equipment"]
            match=next((i for i,x in enumerate(old) if i not in used and x["equipment"]==e),None)
            annual+=num(e.get("annualMaintenance"))+num(e.get("annualLicense"))
            if match is not None:
                used.add(match); continue
            gross+=num(e.get("price"))+num(e.get("integration"))+num(e.get("trainingFee"))
            training+=num(e.get("trainingHoursPerWorker"))*num(w.get("staff"))*num(f["company"].get("wage"))
            kind=str(e.get("family"))+"|"+str(e.get("granularity"))
            if e.get("family") in ("rfid","barcode","ble","uwb"):
                for p in w["products"]:
                    grain=1 if e.get("granularity")=="unit" else max(1,num(p.get("pack" if e.get("granularity")=="case" else "palletUnits"),1))
                    tag+=max(0,num(p.get("record"))/grain)*(1-num(p.get("tagFractions",{}).get(kind)))*num(e.get("tagPrice"))
        for i,d in enumerate(old):
            e=d["equipment"]; oldannual+=num(e.get("annualMaintenance"))+num(e.get("annualLicense"))
            oldcost+=num(e.get("price"))
            if i not in used:
                gross+=num(e.get("removalCost")); salvage+=num(e.get("price"))*num(e.get("salvageFraction"))*max(0,1-num(d.get("ageDays"))/max(1,365*num(e.get("lifeYears"))))
    return {"gross":gross,"salvage":salvage,"annual":annual,"tagEstimate":tag,"trainingTimeValue":training,"oldAnnual":oldannual,"oldPrice":oldcost,"netEstimate":gross-salvage+tag}
def encode(f,plan,read_policy="R2"):
    if read_policy not in ("R2","R4"): raise ValueError("Unknown read policy")
    if len(plan)!=len(f["warehouses"]) or not f["warehouses"]: raise ValueError("Plan must cover each warehouse")
    # Slots preserve allocation and deployment order, and share global aggregate features.
    out={}
    cat(out,"readPolicy",read_policy)
    for k in COMPANY: addnum(out,"c."+k,f["company"].get(k))
    for k in ("sector","scale","region"): cat(out,"c."+k,f["company"].get(k))
    for k in LABOR: addnum(out,"labor."+k,f["company"].get("laborPolicy",{}).get(k))
    cat(out,"workforce",f.get("decisionContext",{}).get("workforce"))
    addnum(out,"horizon",f.get("decisionContext",{}).get("days"))
    out["warehouses"]=len(plan); out["salesEstimate"]=sale_scale(f)
    total_units=total_value=total_demand=0.
    for i,(w,desired) in enumerate(zip(f["warehouses"],plan)):
        pfx=f"w{i}."; products=w["products"]
        if not products: raise ValueError("Empty warehouse")
        for k in WAREHOUSE: addnum(out,pfx+k,w.get(k))
        out[pfx+"sku"]=len(products)
        for k in PRODUCT:
            vals=[num(p.get(k)) for p in products if p.get(k) is not None]
            if vals:
                out[pfx+"p."+k+".mean"]=float(np.mean(vals));out[pfx+"p."+k+".max"]=max(vals)
                out[pfx+"p."+k+".sd"]=float(np.std(vals))
            else:out[pfx+"p."+k+"#missing"]=1.
        units=sum(max(0,num(p.get("record"))) for p in products)
        value=sum(num(p.get("record"))*num(p.get("cost")) for p in products)
        demand=sum(num(p.get("demandEstimate")) for p in products)
        total_units+=units;total_value+=value;total_demand+=demand
        out[pfx+"units"]=units;out[pfx+"value"]=value;out[pfx+"demand"]=demand
        weekly=[p.get("weeklyDemandProfile") for p in products if isinstance(p.get("weeklyDemandProfile"),list) and len(p["weeklyDemandProfile"])==7]
        for j in range(7):addnum(out,pfx+"weekly."+str(j),float(np.mean([num(x[j]) for x in weekly])) if weekly else None)
        for key in ("tagFractions","supplierTagFractions"):
            for kind in ("rfid|unit","rfid|case","rfid|pallet","barcode|unit","barcode|case","ble|pallet","uwb|pallet"):
                out[pfx+key+"."+kind]=sum(num(p.get("record"))*num(p.get(key,{}).get(kind)) for p in products)/max(1,units)
        for label,ds in (("old",w.get("installed",[])),("new",desired)):
            out[pfx+label+".count"]=len(ds)
            for j,d in enumerate(ds): equipment(out,pfx+label+str(j)+".",d)
        # Engineering interaction estimates, not simulator outputs.
        for j,d in enumerate(desired):
            e=d["equipment"];s=d["strategy"]; q=pfx+"interaction"+str(j)+"."
            grain=e.get("granularity"); reads=sum(max(0,num(p.get("record")))/max(1,num(p.get("pack" if grain=="case" else "palletUnits"),1)) if grain in ("case","pallet") else max(0,num(p.get("record"))) for p in products)
            freq=num(s.get("fraction"))/max(1,num(s.get("interval"),1))
            out[q+"readWorkPerDay"]=reads*freq*(1/max(.01,num(e.get("effectiveReadsPerSec"),.01))+num(e.get("handlingSeconds")))*num(e.get("operatorFraction"))/60
            out[q+"readPolicyR4"]=float(read_policy=="R4" and e.get("family")=="rfid" and e.get("platform") not in ("portal","forklift"))
            out[q+"priceToBudget"]=num(e.get("price"))/max(1,num(f["company"].get("budget")))
    out["totalUnits"]=total_units;out["totalStockValue"]=total_value;out["totalDemand"]=total_demand
    for k,v in estimate_cost(f,plan).items():out["cost."+k]=v
    out["cost.netToBudget"]=out["cost.netEstimate"]/max(1,num(f["company"].get("budget")))
    out["cost.netToSales"]=out["cost.netEstimate"]/sale_scale(f)
    # Market descriptors give context for renewal, without commercial IDs.
    offers=[x["equipment"] for x in f.get("market",[]) if x.get("available") and x.get("erpCompatible")]
    out["market.count"]=len(offers)
    for family,count in Counter(x.get("family") for x in offers).items():out["market.family."+str(family)]=count
    return out

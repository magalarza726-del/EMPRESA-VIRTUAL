"""V5.17 literature-informed structural comparators. No industrial fit is implied.
Calibrate low-dimensional nonnegative economic weights on the SAME V5.9 firms
as frozen Robust, choose regularization and MCDA weights on validation only.
"""
import argparse,json,math
from pathlib import Path
import numpy as np
from scipy.optimize import lsq_linear
from reviewer import require,sha
from projection import sale_scale
from robust import load,rows,utility
from scientific import digest

SOURCE="5a4297d9f1aa032fbf371d706d56210ded47302a"
FEATURES=("negativeLifecycleCost","avoidedDiscrepancyExposure","avoidedHoldingExposure","avoidedMarginExposure","avoidedVariableLabor","avoidedPhysicalLossExposure")
def pv(x,t,r):
    require(r>=0 and t>=0,"Invalid discount")
    return x/(1+r)**t
def annuity(T,r):
    require(T>=0 and int(T)==T and r>=0,"Invalid horizon")
    return sum(pv(1,t,r) for t in range(1,int(T)+1))
def renewal_pv(e,age,T,r):
    life=e["lifeYears"];require(life>0 and 0<=age<life,"Invalid asset life/age")
    # Replacement at end of useful life, excluding a purchase exactly at terminal date.
    cost=e["price"]+e["integration"]+e["trainingFee"]+e["removalCost"]
    t=life-age;total=0.;last=-age
    while t<T-1e-10:
        total+=pv(cost,t,r);last=t;t+=life
    residual=e["price"]*e["salvageFraction"]*max(0.,1-(T-last)/life)
    return total-pv(residual-e["removalCost"],T,r)
def mean_age(interval,q,T):
    """Finite-horizon mean time since successful reset, starting from exact inventory.
    Discrete days, independent Bernoulli correction every interval; q=0 is no reset.
    Bounded exact recurrence for integer schedule and horizon.
    """
    require(interval>=1 and int(interval)==interval and 0<=q<=1 and T>=1 and int(T)==T,"Invalid renewal controls")
    # Use closed form by complete blocks and remainder; age measured before end-day reset.
    m,k=divmod(int(T),int(interval));h=float(interval);z=1-q
    if q<1e-9:return (T+1)/2
    # E[start age of block j] = h*z*(1-z**j)/q.
    geom=(1-z**m)/q
    sums=h*z/q*(m-geom)
    age=h*z/q*(1-z**m)
    return (h*sums+m*h*(h+1)/2+k*age+k*(k+1)/2)/T
def compatible(e,p,w):
    fam=e["family"];plat=e["platform"]
    if fam in ("ultrasonic","radar"):return p["bulk"] and p["levelMeasurable"]
    if p["bulk"]:return fam=="manual"
    if fam=="weight" and not p["uniformWeight"]:return False
    if fam in ("lidar","depth") and not p["regularGeometry"]:return False
    if plat in ("drone","robot") and not w["mobileAccess"]:return False
    if plat=="drone" and not w["droneAllowed"]:return False
    return True
def grain(e,p):
    return max(1,p["pack"] if e["granularity"]=="case" else p["palletUnits"] if e["granularity"]=="pallet" else p["record"] if e["granularity"]=="bulk" else 1)
def tagkey(e):
    return e["family"]+"|"+e["granularity"] if e["family"] in ("rfid","barcode","ble","uwb") else None
def is_event(e):
    return e["platform"] in ("portal","forklift") or e["family"] in ("confirmation","ble","uwb")
def prob(e,p,w):
    d=min(2,p["heightM"]) if e["platform"]=="drone" else w["fixedReadDistanceM"] if e["platform"] in ("portal","shelf","fixed") else max(.5,p["heightM"]-1.5)
    reach=1 if e["family"] in ("manual","weight","radar","ultrasonic") else min(1,e["rangeM"]/max(.1,d))
    rf=e["family"]=="rfid"
    z=e["readProbability"]*e["coverage"]*e["availability"]*reach
    z*= (1-p["metalFraction"]*e["metalPenalty"])*(1-p["liquidFraction"]*e["liquidPenalty"]) if rf else 1
    z*=1-p["occlusion"]*(.3 if rf else 1)*e["occlusionPenalty"]
    return float(np.clip(z,0,1))
def structural(req,extended=False):
    f=req["features"];co=f["company"];T=f["decisionContext"]["days"]//365;days=T*365;r=co["discountRate"];af=annuity(T,r);scale=sale_scale(f)
    require((1<=T<=20 if extended else T==10) and f["decisionContext"]["days"]==T*365,"Invalid structural horizon")
    from features import estimate_cost
    def state(plan,incumbent=False,old_plan=None):
        life=hours=discrep=holding=margin=physical=quality=0.
        for wi,(w,ds) in enumerate(zip(f["warehouses"],plan)):
            ages=[d.get("ageDays",0)/365 for d in ds] if incumbent else []
            if not incumbent:
                old=list(old_plan[wi]);used=set()
                for d in ds:
                    j=next((i for i,x in enumerate(old) if i not in used and x["equipment"]==d["equipment"]),None)
                    if j is not None:used.add(j)
                    ages.append(old[j].get("ageDays",0)/365 if j is not None else 0.)
            annual=0.;wh=0.
            for d,a in zip(ds,ages):
                e=d["equipment"];life+=renewal_pv(e,min(a,e["lifeYears"]-1e-9),T,r)
                annual+=e["annualMaintenance"]+e["annualLicense"]
            for p in w["products"]:
                n=max(0.,p["record"]);dem=max(0.,p["demandEstimate"]);cost=p["cost"];unit_margin=max(0.,p["price"]-cost)
                # Approximation: signed errors are not identifiable; use bounded exposure, not actual lost sales.
                reset=0.;prevent=0.;weighted_age=0.;weight=0.
                for d in ds:
                    e=d["equipment"];s=d["strategy"]
                    if s["id"]=="none" or not compatible(e,p,w):continue
                    q=prob(e,p,w);g=grain(e,p);k=tagkey(e)
                    if is_event(e):
                        # Event devices affect transaction discrepancy, not physical-count correction.
                        # Use current recorded tag coverage for incumbents; new plan assumes successful deployment.
                        tag=p["tagFractions"].get(k,0.) if incumbent and k else 1.
                        prevent=1-(1-prevent)*(1-q*e["prevention"]*tag)
                        reads=365*dem/g
                    else:
                        interval=max(1,int(s["interval"]));fraction=float(np.clip(s["fraction"],0,1))
                        tag=p["tagFractions"].get(k,0.) if incumbent and k else 1.
                        chance=q*fraction*tag
                        age=mean_age(interval,chance,days)+e["latencyDays"]
                        # Use best single effective reset age, conservative with multiple devices.
                        if chance>0:
                            weighted_age+=age;weight+=1
                            reset=max(reset,1/(1+age))
                        reads=365*n/g*fraction/interval
                    wh+=reads*(1/max(.01,e["effectiveReadsPerSec"])+e["handlingSeconds"])*e["operatorFraction"]/3600
                    annual+=reads*e["scanPrice"]
                    if k:annual+=365*dem/g*(1-p["supplierTagFractions"].get(k,0.))*e["tagPrice"]
                age=min((days+1)/2,1/reset-1) if reset>0 else (days+1)/2
                exposure=min(n,(dem*w["errorRate"]*(1-prevent)+n*w["shrinkRate"])*age)
                discrep+=exposure*cost
                holding+=exposure*cost*co["holdingRateDaily"]*365
                margin+=min(dem,exposure)*365*unit_margin
                physical+=min(n*365*w["shrinkRate"],dem*365)*cost
                quality+=n*cost*reset
            # Labor capacity has an opportunity cost only to the extent that audit work
            # competes with picking; fixed salary itself is not an avoidable cash cost.
            lp=co["laborPolicy"];cap=w["staff"]*lp["shiftMinutes"]*365/60
            pick=sum(p["demandEstimate"] for p in w["products"])*365*lp["pickMinutesPerUnit"]/60
            excess=max(0.,wh-max(0.,cap-pick))
            hours+=excess
            if f["decisionContext"]["workforce"]=="fixed":hours-=excess # fixed payroll: no direct avoidable wage
            life+=af*annual
        return np.array([life,discrep,holding,margin,hours*co["wage"],physical,quality],float)
    old=[w["installed"] for w in f["warehouses"]];baseline=state(old,True);out=[]
    for c in req["candidates"]:
        if c["kind"]=="keep":
            out.append({"candidate":c["candidate"],"kind":"keep","x":[0.]*len(FEATURES),"tco":0.,"capital":0.,"quality":0.,"labor":0.,"affordable":True});continue
        plan=c["features"];new=state(plan,False,old);quote=estimate_cost(f,plan)
        cap=max(0.,quote["netEstimate"])
        # Training-time opportunity cost is separate; not counted again as cash.
        tco=quote["netEstimate"]+new[0]-baseline[0]
        diff=baseline-new
        x=np.array([-tco,af*diff[1],af*diff[2],af*diff[3],af*diff[4],af*diff[5]])/scale*1000
        require(np.isfinite(x).all(),"Nonfinite structural inputs")
        out.append({"candidate":c["candidate"],"kind":c["kind"],"x":x.tolist(),"tco":float(tco),"capital":cap,"quality":float(new[6]-baseline[6]),"labor":float(diff[4]),"affordable":quote["netEstimate"]<=co["budget"]})
    return out
def topsis(a,w):
    a=np.asarray(a,float);w=np.asarray(w,float)
    require(a.ndim==2 and a.shape[1]==len(w) and (w>=0).all() and abs(w.sum()-1)<1e-8,"Bad TOPSIS matrix/weights")
    den=np.linalg.norm(a,axis=0);z=a/np.where(den>0,den,1)*w
    best=z.max(axis=0);worst=z.min(axis=0);dp=np.linalg.norm(z-best,axis=1);dm=np.linalg.norm(z-worst,axis=1)
    return np.divide(dm,dp+dm,out=np.full(len(a),.5),where=dp+dm>0)
def ranks(req,config,prepared=None):
    s=structural(req) if prepared is None else prepared;X=np.array([z["x"] for z in s]);u=X@np.array(config["coef"])
    keep=next(i for i,z in enumerate(s) if z["kind"]=="keep");ids=[z["candidate"] for z in s];scale=sale_scale(req["features"])
    # Engineering adjusted utility is not a calibrated probability or actual NPV.
    tco=np.array([z["tco"] for z in s]);capital=np.array([z["capital"] for z in s])
    # Discounted payoff per gross incremental capital (regularized denominator).
    ratio=u*scale/1000/np.maximum(1.,capital)
    crit=np.column_stack([u,np.array([z["quality"] for z in s]),np.array([z["labor"] for z in s]),-tco])
    w=np.array(config["weights"]);norm=np.linalg.norm(crit,axis=0);weighted=(crit/np.where(norm>0,norm,1))@w
    vals={"calibrated_npv":u,"lcc_tco":-tco,"calibrated_roi":ratio,"topsis":topsis(crit,w),"weighted_calibrated":weighted}
    orders={n:[ids[i] for i in sorted((i for i in range(len(s)) if i!=keep),key=lambda i:(not s[i]["affordable"],-v[i],ids[i]))] for n,v in vals.items()}
    pure={}
    for n,v in vals.items():
        eligible=[i for i,z in enumerate(s) if z["affordable"]]
        pure[n]=ids[max(eligible,key=lambda i:(v[i],i==keep,ids[i]))]
    return orders,pure,{"features":s,"utility":u.tolist(),"scores":{n:v.tolist() for n,v in vals.items()}}
def fit(train,val):
    a=load(train,"train");b=load(val,"validation")
    require(all(r["commit"]==SOURCE for r in a+b),"Wrong calibration source")
    require(not {r["company"] for r in a}&{r["company"] for r in b},"Cohort overlap")
    def prep(r):
        x=structural(r["request"]);g=rows(r);require([z["candidate"] for z in x]==[z["candidate"] for z in g],"Candidate mismatch")
        return x,g
    A=list(map(prep,a));B=list(map(prep,b))
    X=np.array([z["x"] for xx,g in A for z,q in zip(xx,g) if q["y"][3]==1])
    Y=np.array([utility(q) for xx,g in A for q in g if q["y"][3]==1])
    W=np.array([1/max(1,sum(q["y"][3]==1 for q in g)) for xx,g in A for q in g if q["y"][3]==1])
    # Dimensionless normalized target; column-scale regularization toward structural prior.
    sd=np.maximum(np.sqrt(np.average(X**2,axis=0,weights=W)),1e-8)
    prior=np.array([1.,.1,1.,1.,1.,0.])
    trials=[]
    for alpha in [0.,.001,.01,.1,1.,10.]:
        xx=X*np.sqrt(W[:,None]);yy=Y*np.sqrt(W)
        mat=np.vstack([xx,np.sqrt(alpha)*np.diag(sd)]);target=np.r_[yy,np.sqrt(alpha)*sd*prior]
        res=lsq_linear(mat,target,bounds=(0,20),tol=1e-10,max_iter=2000)
        require(res.success and np.isfinite(res.x).all(),"Constrained fit failed")
        cfg={"coef":res.x.tolist(),"weights":[.25]*4}
        losses=[]
        for r,(st,g) in zip(b,B):
            orders,pure,_=ranks(r["request"],cfg,st);idmap={q["candidate"]:q for q in g};q=idmap[pure["calibrated_npv"]]
            oracle=max(utility(z) for z in g if z["y"][3]==1)
            losses.append(oracle-utility(q)+10*(q["y"][3]!=1)+2*(q["y"][2]<-.5))
        trials.append((float(np.mean(losses)),alpha,cfg))
    loss,alpha,cfg=min(trials,key=lambda x:(x[0],x[1]))
    weights=[]
    # Predeclared simplex grid, choose separately using validation only.
    for i in range(5):
        for j in range(5-i):
            for k in range(5-i-j):
                w=[i/4,j/4,k/4,(4-i-j-k)/4]
                c={**cfg,"weights":w};losses=[]
                for r,(st,g) in zip(b,B):
                    _,pure,_=ranks(r["request"],c,st);m={q["candidate"]:q for q in g};q=m[pure["topsis"]]
                    losses.append(max(utility(z) for z in g if z["y"][3]==1)-utility(q)+10*(q["y"][3]!=1)+2*(q["y"][2]<-.5))
                weights.append((float(np.mean(losses)),w))
    score,w=min(weights,key=lambda x:(x[0],x[1]));cfg["weights"]=w
    return {"version":"5.17","status":"frozen before new evaluation","trainingSeed":59026,"sourceCommit":SOURCE,"train":[r["company"] for r in a],"validation":[r["company"] for r in b],"sourceDigests":{r["company"]:digest(r) for r in a+b},"features":FEATURES,"config":cfg,"alpha":alpha,"validationLoss":loss,"topsisValidationLoss":score,"trials":[{"alpha":a,"loss":l} for l,a,c in trials],"fitRows":len(Y),"industrialCalibration":False,"calibrationScope":"V5.9 simulated economic utility, not field cost/causal calibration; coefficients shared by calibrated NPV/ROI and MCDA; life-cycle TCO uses supplied costs, no independent real cost fit"}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--train",required=True);p.add_argument("--validation",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    out=fit(a.train,a.validation)
    with Path(a.out).open("x") as f:json.dump(out,f,indent=2,allow_nan=False)
    print("TOMMY_CALIBRATED_FROZEN",json.dumps(out["config"]),out["fitRows"])

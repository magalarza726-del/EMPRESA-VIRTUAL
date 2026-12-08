#!/usr/bin/env python3
"""Fit bounded empirical sales proxies, not observed demand or inventory errors.
M5 wide and Rossmann/Favorita long CSV; optional SEC companyfacts ratio extraction.
No raw source data is committed. Groups are separated by store before sampling.
"""
import argparse,csv,hashlib,json,math,statistics,os,urllib.request,time
from collections import defaultdict
from pathlib import Path
M5_URL="https://zenodo.org/records/10203108/files/sales_train_validation.csv?download=1"
M5_MD5="26a366a25beb57b0a8f4c7b148758f94"
SOURCES={"m5":"https://doi.org/10.5281/zenodo.10203108","rossmann":"https://www.kaggle.com/competitions/rossmann-store-sales/data","favorita":"https://www.kaggle.com/competitions/store-sales-time-series-forecasting/data"}
def digest(path,kind="sha256"):
    h=hashlib.new(kind)
    with open(path,"rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()
def download(path):
    errors=[]
    for url in [M5_URL,M5_URL,"https://huggingface.co/datasets/kashif/M5/resolve/main/sales_train_validation.csv"]:
        try:
            req=urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0 (compatible; EMPRESA-VIRTUAL research/3.0)"})
            with urllib.request.urlopen(req,timeout=120) as r,open(path,"wb") as f:
                while True:
                    b=r.read(1024*1024)
                    if not b:break
                    f.write(b)
            if digest(path,"md5")!=M5_MD5:raise ValueError("M5 archive checksum mismatch")
            return
        except Exception as exc:
            errors.append(str(exc));time.sleep(3)
    raise RuntimeError("Verified M5 download failed: "+"; ".join(errors))
def fit(seq,weekdays):
    vals=[max(0,float(x)) for x in seq];mean=statistics.fmean(vals)
    if mean<=0 or len(vals)<28:return None
    cv=statistics.pstdev(vals)/mean
    groups=[[v for v,d in zip(vals,weekdays) if d==j] for j in range(7)]
    return {"mean":mean,"cv":cv,"weekly":[statistics.fmean(g)/mean if g else 1 for g in groups],"days":len(vals)}
def split_stores(stores):
    stores=sorted(set(stores),key=lambda x:hashlib.sha256(x.encode()).hexdigest())
    if len(stores)<3:raise ValueError("At least three independent store groups needed")
    a=max(1,int(len(stores)*.6));b=max(a+1,int(len(stores)*.8));b=min(b,len(stores)-1)
    return {s:k for k,ss in [("train",stores[:a]),("validation",stores[a:b]),("test",stores[b:])] for s in ss}
def load(path,source):
    series=defaultdict(list)
    if source=="m5":
        with open(path,newline="",encoding="utf-8-sig") as f:
            r=csv.DictReader(f);days=[k for k in r.fieldnames if k.startswith("d_")];days.sort(key=lambda k:int(k[2:]))
            if len(days)<28:raise ValueError("Invalid M5 header")
            # deterministic, bounded profile sample; full rows read, no test-group leakage
            for row in r:
                store=row["store_id"];key=row["item_id"]
                if int(hashlib.sha256(key.encode()).hexdigest()[:8],16)%13:continue
                seq=[float(row[d]) for d in days[-365:]]
                x=fit(seq,[(int(d[2:])-1+5)%7 for d in days[-365:]])
                if x:series[store].append(x)
    else:
        import datetime
        groups=defaultdict(list)
        with open(path,newline="",encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                if source=="rossmann":
                    if row.get("Open")=="0":continue
                    store=row["Store"];key=store;date=row["Date"];value=row["Sales"]
                else:store=row["store_nbr"];key=row["family"];date=row["date"];value=row["sales"]
                groups[(store,key)].append((date,float(value)))
        for (store,key),rows in groups.items():
            rows=sorted(rows)[-365:];x=fit([v for _,v in rows],[datetime.date.fromisoformat(d).weekday() for d,_ in rows])
            if x:series[store].append(x)
    assignment=split_stores(series);out={}
    for split in ("train","validation","test"):
        stores=[s for s in sorted(series) if assignment[s]==split]
        profiles=[x for s in stores for x in series[s]]
        if not profiles:raise ValueError("Empty split "+split)
        out[split]={"stores":stores,"profiles":profiles,"mean":statistics.fmean(x["mean"] for x in profiles),"series":len(profiles)}
    return out
def edgar(path):
    raw=json.load(open(path));facts=raw["facts"]["us-gaap"]
    def years(tags):
        for t in tags:
            vals=facts.get(t,{}).get("units",{}).get("USD",[])
            result={v["end"]:v["val"] for v in vals if v.get("form")=="10-K" and v.get("fp")=="FY"}
            if result:return result
        return {}
    rev=years(["RevenueFromContractWithCustomerExcludingAssessedTax","Revenues","SalesRevenueNet"])
    inv=years(["InventoryNet"]);cost=years(["CostOfRevenue","CostOfGoodsAndServicesSold"])
    return {"cik":raw.get("cik"),"name":raw.get("entityName"),"ratios":[{"end":d,"inventory_to_revenue":inv[d]/rev[d],"gross_margin":1-cost[d]/rev[d]} for d in sorted(rev.keys()&inv.keys()&cost.keys()) if rev[d]>0],"use":"external financial comparison; not operational IRI data"}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--source",choices=SOURCES,default="m5");p.add_argument("--csv");p.add_argument("--download",action="store_true");p.add_argument("--edgar",nargs="*",default=[]);p.add_argument("--out",default="v3-calibration.json");a=p.parse_args()
    path=Path(a.csv or "m5-sales.csv")
    if a.download:
        if a.source!="m5":raise ValueError("Automated download is configured only for public M5")
        download(path)
    if not path.exists():raise FileNotFoundError(path)
    splits=load(path,a.source)
    result={"source":a.source,"url":SOURCES[a.source],"sha256":digest(path),"splits":splits,"edgar":[edgar(x) for x in a.edgar],"limitations":"Historical sales proxies only. Mean sales levels normalized; weekly pattern and variability fitted. No empirical IRI, sensor costs, demand censoring correction, or field causality. EDGAR ratios are comparison metadata."}
    Path(a.out).write_text(json.dumps(result),encoding="utf-8")
    print(json.dumps({"source":a.source,"sha256":result["sha256"],"splits":{k:{"stores":v["stores"],"series":v["series"]} for k,v in splits.items()}}))

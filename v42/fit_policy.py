"""Reuse completed V4.1 validation and test as development data; freeze before fresh test."""
import argparse,json,hashlib
from pathlib import Path
from policy import *
from data import read_split,disjoint
from train import require_coverage
SEED=42026
def main():
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--base",required=True);p.add_argument("--previous",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    root=Path(a.base);f,models=load_base(root);prior=json.loads(Path(a.previous).read_text())
    digest=hashlib.sha256((root/"freeze.json").read_bytes()).hexdigest()
    require(prior["version"]=="4.1" and prior["baseFreezeSha256"]==digest and prior["status"]=="frozen before test","Wrong V4.1 bundle")
    va,vm=read_split(a.root,"validation",14,41026);te,tm=read_split(a.root,"test",21,41026)
    require(vm["firms"]==prior["tune"]["firms"] and vm["equipment"]==prior["tune"]["equipment"],"V4.1 validation mismatch")
    disjoint(vm,tm)
    for meta in (vm,tm):
        require_coverage(meta)
        for old in (f["train"],f["validation"],prior["fit"]):disjoint(meta,old)
    rows=va+te
    keys=[x["key"] for x in f["models"]];ix={k:i for i,k in enumerate(keys)}
    x,seconds=tensor(models,rows,keys)
    all_specs=[];audit=[];frontier=[]
    for old in prior["models"]:
        pp=predictions(blend(x[[ix[k] for k in old["members"]]],old["rule"]),rows)
        legacy={k:old[k] for k in ("key","type","members","rule","threshold","margin","validationResidual")}
        legacy.update(serviceFloor=-.001 if old["serviceGuard"] else None,keepOnly=False)
        legacy["development"]=score(rows,pp,legacy)[0]
        audit.append({"key":old["key"],"legacyMargin":old["margin"],"legacyResidual":old["validationResidual"],"legacyServiceGuard":old["serviceGuard"],"legacyDevelopment":legacy["development"]})
        if old["key"] in (prior["winner"],"v403_original_champion"):
            legacy["key"]="v41_original_champion" if old["key"]==prior["winner"] else old["key"]
            legacy["type"]="historical_control";legacy["profile"]="historical";all_specs.append(legacy)
        if old["type"]=="historical_control":continue
        base={k:old[k] for k in ("key","type","members","rule")}
        best,opts=tune(rows,pp,base)
        for profile,s in best.items():
            s["baseKey"]=s["key"];s["key"]=profile+"__"+s["key"];all_specs.append(s)
        frontier.extend({"model":base["key"],"threshold":o["threshold"],"margin":o["margin"],"serviceFloor":o["serviceFloor"],"keepOnly":o["keepOnly"],"metrics":o["development"]} for o in opts)
        print("V42_TUNED",old["key"],json.dumps({k:v["development"] for k,v in best.items()}),flush=True)
    winners={}
    for profile in PROFILES:
        ss=sorted([s for s in all_specs if s["profile"]==profile],key=ordering)
        require(len(ss)==22,"Missing competitor")
        winners[profile]={"winner":ss[0]["key"],"individual":next(s["key"] for s in ss if s["type"]=="individual"),"ensemble":next(s["key"] for s in ss if s["type"]=="ensemble")}
    frozen={"version":"4.2","status":"frozen before test","seed":SEED,"baseFreezeSha256":digest,"previousFreezeSha256":hashlib.sha256(Path(a.previous).read_bytes()).hexdigest(),"winner":winners[DEFAULT]["winner"],"defaultProfile":DEFAULT,"profileWinners":winners,"riskBudgets":PROFILES,"models":all_specs,"development":[vm,tm],"priorMetaFit":prior["fit"],"industrialCalibration":False,"developmentRun":48717921512,"baseRun":48590689888,"selection":"minimize normalized regret subject to zero observed infeasibility and profile-specific service violation budget","historicalTestReusedAsDevelopment":True}
    out=Path(a.out);out.mkdir(parents=True,exist_ok=False)
    for name,v in (("ensemble",frozen),("policy-audit",audit),("frontier",frontier)):
        (out/(name+".json")).write_text(json.dumps(v,indent=2,allow_nan=False))
    print("V42_FROZEN",json.dumps({"profiles":winners,"developmentCompanies":len(vm["firms"])+len(tm["firms"]),"default":frozen["winner"]}),flush=True)
if __name__=="__main__":main()

#!/usr/bin/env python3
"""Recover a completed V3.2 run by exact artifact ID, never by a truncated wildcard."""
import argparse, concurrent.futures, hashlib, io, json, os, pathlib, re, subprocess, time, zipfile
METHODS = "none conventional static evolution bayes bandit qlearning belief business_conservative business_innovator business_financial business_operational business_adaptive business_experimental business_adaptive_hronly business_adaptive_cycle".split()
TECHS = ["tech_"+s for s in "manual cycle barcode barcode_gate rfid_hand rfid_gate rfid_shelf qr_mobile cam_fixed cam_depth drone_cam drone_rfid robot_rfid robot_vision lidar scale_bins scale_pallet ultrasonic radar ble uwb forklift picklight".split()]
STRESS = "adverse high_iri low_error labor_cost coverage equipment_cost renewable_budget fixed_budget expanded_devices".split()
def check(x, message):
    if not x: raise RuntimeError(message)
def api(endpoint):
    for attempt in range(5):
        p = subprocess.run(["gh","api","--method","GET",endpoint], capture_output=True)
        if p.returncode == 0: return p.stdout
        if attempt==4: raise RuntimeError(f"GitHub API failed: {endpoint}: {p.stderr.decode(errors='replace')[:500]}")
        time.sleep(2**attempt)
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--repo", required=True)
    p.add_argument("--run", required=True, type=int)
    p.add_argument("--out", default="recovered")
    p.add_argument("--companies", type=int, default=10000)
    p.add_argument("--download-full", action="store_true")
    args=p.parse_args()
    check(re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+",args.repo),"Invalid repository")
    check(args.run>0 and args.companies>=100 and args.companies<=10000 and args.companies%50==0,"Invalid run or cohort")
    root=pathlib.Path(args.out); root.mkdir(parents=True,exist_ok=True)
    data=root/"data"; data.mkdir(exist_ok=True)
    full=root/"annual-parts"
    if args.download_full: full.mkdir(exist_ok=True)
    prefix=f"repos/{args.repo}/actions"
    items=[]; page=1; total=None
    while True:
        page_json=json.loads(api(f"{prefix}/runs/{args.run}/artifacts?per_page=100&page={page}"))
        if total is None: total=page_json["total_count"]
        check(total==page_json["total_count"],"Artifact inventory changed while enumerating")
        batch=page_json["artifacts"]; items.extend(batch)
        if len(items)>=total or not batch: break
        page+=1
    check(len(items)==total and len({a["id"] for a in items})==total,f"Truncated or duplicate inventory: {len(items)}/{total}")
    by_name={}
    for a in items:
        if not a.get("expired",False): by_name.setdefault(a["name"],[]).append(a)
    def artifact(name):
        matches=by_name.get(name,[])
        check(len(matches)==1,f"Expected one unexpired artifact {name}, found {len(matches)}")
        a=matches[0]; check(a.get("size_in_bytes",0)>0,f"Empty artifact {name}")
        return a
    def download(name, dest, expected):
        a=artifact(name)
        raw=api(f"{prefix}/artifacts/{a['id']}/zip")
        digest=a.get("digest")
        if digest and digest.startswith("sha256:"):
            check(hashlib.sha256(raw).hexdigest()==digest.split(":",1)[1],f"Archive digest mismatch: {name}")
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            names=[x.filename for x in z.infolist() if not x.is_dir()]
            check(set(names)==set(expected) and len(names)==len(expected),f"Unexpected archive members: {name}: {names}")
            for n in names:
                check(pathlib.PurePosixPath(n).name==n and n not in (".",".."),f"Unsafe member: {n}")
                target=dest/n
                check(not target.exists(),f"Duplicate local file {target}")
                target.write_bytes(z.read(n))
        return a
    download("v32-calibration",root,["v32-calibration.json"])
    download("v32-frozen-selection",root,["selection.json"])
    selection=json.loads((root/"selection.json").read_text())
    config=selection["config"]; champion=selection["champion"]
    check(champion in METHODS and config["n"]==args.companies and config["days"]==3650,"Selection config incompatible")
    expected=[]
    def add(stage,method,scenario,shard):
        mode="test" if stage in ("tech","stress","test") else stage
        name=f"v32-data-{stage}-{scenario if stage=='stress' else method}-{shard}"
        stem=f"annual-{mode}-{method}-{shard}" if mode=="train" else f"annual-{mode}-{method}-{scenario}-{shard}"
        result=f"model-shard-{method}-{shard}.json" if mode=="train" else f"{mode}-{method}-{scenario}-{shard}.json"
        annual=f"v32-full-{mode}-{method}-{scenario}-{shard}"
        expected.append((name,result,"annual-manifest-"+stem+".json",annual,stem,mode,method,scenario,shard))
    for method in METHODS:
        for shard in range(8):
            for stage in ("train","validate","test"): add(stage,method,"reference",shard)
    for method in TECHS:
        for shard in range(8): add("tech",method,"reference",shard)
    for scenario in STRESS:
        for shard in range(8): add("stress",champion,scenario,shard)
    check(len(expected)==640 and len({x[0] for x in expected})==640 and len({x[3] for x in expected})==640,"Internal expected partition mismatch")
    for name,_,_,annual,*_ in expected: artifact(name); artifact(annual)
    actual_data={name for name in by_name if name.startswith("v32-data-")}
    actual_full={name for name in by_name if name.startswith("v32-full-")}
    check(actual_data=={x[0] for x in expected} and actual_full=={x[3] for x in expected},"Unexpected or missing artifact names")
    print(f"INVENTORY_OK total={total} compact={len(actual_data)} annual={len(actual_full)} champion={champion}",flush=True)
    def recover(spec):
        name,result,manifest,annual,stem,mode,method,scenario,shard=spec
        a=download(name,data,[result,manifest])
        m=json.loads((data/manifest).read_text())
        r=json.loads((data/result).read_text())
        check(m["config"]==config and r["config"]==config and m["method"]==method and m["mode"]==mode and m["scenario"]==scenario and m["shard"]==shard and m["artifact"]==annual and r["method"]==method and r["shard"]==shard,f"Partition identity mismatch: {name}")
        check(m["records"]==len(m["keys"]) and m["years"]==m["records"]*10,f"Manifest count mismatch: {name}")
        check(m["records"]==(args.companies*6//10//8+(1 if shard<args.companies*6//10%8 else 0) if mode=="train" else (args.companies*2//10//8+(1 if shard<args.companies*2//10%8 else 0))*(2 if mode=="test" else 1)),f"Unexpected partition size: {name}")
        check(len(m["files"])==2 and {f["name"] for f in m["files"]}=={stem+".jsonl.gz",stem+".csv.gz"},f"Missing annual files: {annual}")
        for f in m["files"]: check(f["bytes"]>0 and re.fullmatch(r"[0-9a-f]{64}",f["sha256"]),f"Bad annual checksum: {annual}")
        b=artifact(annual)
        if args.download_full:
            download(annual,full,[f["name"] for f in m["files"]])
            for f in m["files"]:
                path=full/f["name"]
                check(path.stat().st_size==f["bytes"] and hashlib.sha256(path.read_bytes()).hexdigest()==f["sha256"],f"Annual content mismatch: {annual}")
        return {"compact":{"name":name,"id":a["id"],"bytes":a["size_in_bytes"],"digest":a.get("digest")},"annual":{"name":annual,"id":b["id"],"bytes":b["size_in_bytes"],"digest":b.get("digest"),"files":m["files"]},"records":m["records"],"years":m["years"]}
    recovered=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for i, entry in enumerate(pool.map(recover,expected),1):
            recovered.append(entry)
            if i%40==0 or i==len(expected): print(f"RECOVERED {i}/{len(expected)}",flush=True)
    records=sum(x["records"] for x in recovered); years=sum(x["years"] for x in recovered)
    check(records==32*args.companies and years==320*args.companies,f"Global manifest count mismatch {records}, {years}")
    inventory={"sourceRun":args.run,"repository":args.repo,"config":config,"champion":champion,"totalSourceArtifacts":total,"compactPartitions":len(recovered),"annualPartitions":len(recovered),"records":records,"years":years,"annualPayloadsDownloadedAndChecked":args.download_full,"partitions":recovered}
    (root/"source-artifacts.json").write_text(json.dumps(inventory,indent=2)+"\n")
    print(f"RECOVERY_OK records={records} years={years} partitions={len(recovered)}",flush=True)
if __name__=="__main__": main()

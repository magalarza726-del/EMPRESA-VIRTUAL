"""Load audited partitions; do not use outcome metadata as predictors."""
import gzip, hashlib, json
from pathlib import Path
from collections import defaultdict
import numpy as np
from features import encode, sale_scale

def lines(path):
    with gzip.open(path,"rt",encoding="utf-8") as f:
        for line in f:
            if line.strip(): yield json.loads(line)
def require(ok,msg):
    if not ok: raise ValueError(msg)
def read_split(root,split,expected_shards=None,seed=43026,days=3650):
    root=Path(root); dirs=sorted(root.glob("v403-data-"+split+"-*"))
    require(bool(dirs),"No partitions for "+split)
    if expected_shards is not None:
        require({d.name for d in dirs}=={f"v403-data-{split}-{i}" for i in range(expected_shards)},"Missing or unexpected shards")
    records=[]; groups=set(); firms=set(); equipment=set(); manifests=[]; coverage=set()
    for d in dirs:
        s=json.loads((d/"summary.json").read_text()); a=json.loads((d/"DATASET-AUDIT.json").read_text()); cfg=s["config"]
        require(cfg["version"]=="4.0.3-corrected" and cfg["seed"]==seed and cfg["days"]==days and cfg["repeats"]>=2 and cfg["splits"]==[split],"Wrong simulation configuration")
        require(all(a.get(k) is True for k in ("splitIsolation","featureLeakageCheck","pairedSeeds","pairedDemand","completeAnnualHistories")),"Failed shard audit")
        for f in s["files"]:
            path=d/f["path"]; require(path.resolve().is_relative_to(d.resolve()),"Unsafe manifest path")
            h=hashlib.sha256()
            with path.open("rb") as inp:
                for chunk in iter(lambda:inp.read(1024*1024),b""):h.update(chunk)
            require(h.hexdigest()==f["sha256"] and path.stat().st_size==f["bytes"],"Checksum mismatch")
        p=d/split; cases={x["group"]:x for x in lines(p/"cases.jsonl.gz")}
        require(not groups.intersection(cases),"Duplicate group")
        groups.update(cases)
        local_firms={x["companyId"] for x in cases.values()}
        require(not firms.intersection(local_firms),"Duplicate company across shards")
        firms.update(local_firms)
        for e in lines(p/"equipment-index.jsonl.gz"):
            require(e["split"]==split,"Foreign equipment split")
            if not e["sharedReference"]: equipment.add(e["digest"])
        candidates={}; by_group=defaultdict(list)
        for x in lines(p/"candidates.jsonl.gz"):
            key=(x["group"],x["candidate"]); require(key not in candidates and x["group"] in cases,"Invalid candidate")
            candidates[key]=x
        outcomes=defaultdict(list)
        for o in lines(p/"outcomes.jsonl.gz"):
            key=(o["group"],o["candidate"]); require(key in candidates and o["split"]==split,"Invalid outcome")
            outcomes[key].append(o)
        require(set(outcomes)==set(candidates),"Missing labels")
        for key,x in candidates.items():
            c=cases[key[0]]; rr=outcomes[key]
            require(x.get("readPolicy") in ("R2","R4"),"Missing policy")
            require(len(rr)==c["repeats"] and {o["replicate"] for o in rr}==set(range(c["repeats"])),"Invalid repeats")
            feasible=all(o["status"]=="ok" for o in rr)
            scale=sale_scale(c["features"])
            delta=float(np.mean([o["delta"] for o in rr])) if feasible else None
            service=float(np.mean([o["service"]-o["baselineService"] for o in rr])) if feasible else None
            if feasible:
                require(np.isfinite(delta) and np.isfinite(service),"Nonfinite target")
                for ref in x.get("references",[]): coverage.add((c["mode"],ref))
                coverage.add((c["mode"],x["readPolicy"]))
            row={"group":key[0],"candidate":key[1],"firm":c["companyId"],"mode":c["mode"],"state":c["state"],"stratum":c["stratum"],"workforce":c["workforce"],"kind":x["kind"],"labels":x["labels"],"refs":x.get("references",[]),"readPolicy":x["readPolicy"],"scale":scale,"feasible":feasible,"delta":delta,"service":service,"features":encode(c["features"],x["features"],x["readPolicy"])}
            by_group[key[0]].append(row);records.append(row)
        for g,rs in by_group.items():
            require(sum(r["kind"]=="keep" and r["feasible"] and abs(r["delta"])<.001 for r in rs)==1,"Missing keep reference")
        require(len(candidates)==s["candidates"] and sum(len(v) for v in outcomes.values())==s["attempts"],"Shard count mismatch")
        manifests.append({"shard":d.name,"config":cfg,"files":s["files"]})
    return records,{"split":split,"firms":sorted(firms),"equipment":sorted(equipment),"groups":len(groups),"candidates":len(records),"manifests":manifests,"coverage":[list(x) for x in sorted(coverage)]}
def disjoint(a,b):
    require(not set(a["firms"]).intersection(b["firms"]),"Company leakage")
    require(not set(a["equipment"]).intersection(b["equipment"]),"Variable equipment leakage")

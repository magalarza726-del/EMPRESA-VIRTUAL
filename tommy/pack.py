"""Convert a verified raw shard to compact arrays; preserve all raw artifacts separately."""
import argparse,json,gzip,hashlib
from pathlib import Path
from collections import defaultdict
import numpy as np
from projection import vector,SCHEMA,KEYS
from pack_reader import read_split,require
TRAIN_LIMIT=16
def sample_group(rows,seed):
    # Every training firm/market is represented. Keep and best are explicit singleton strata;
    # sample feasible and infeasible remainder separately, inverse-inclusion weighting.
    if len(rows)<=TRAIN_LIMIT:return [(r,1.) for r in rows]
    keep=next(r for r in rows if r["kind"]=="keep")
    valid=[r for r in rows if r["feasible"] and r is not keep]
    best=max(valid,key=lambda r:r["delta"]) if valid else None
    selected=[(keep,1.)]+([(best,1.)] if best is not None else [])
    rest=[r for r in rows if r is not keep and r is not best]
    yes=[r for r in rest if r["feasible"]];no=[r for r in rest if not r["feasible"]]
    cap=TRAIN_LIMIT-len(selected);n_no=min(len(no),max(1,cap//4)) if no else 0
    n_yes=min(len(yes),cap-n_no);n_no=min(len(no),cap-n_yes)
    rng=np.random.default_rng(seed)
    for bucket,n in ((yes,n_yes),(no,n_no)):
        if n:
            for i in rng.choice(len(bucket),size=n,replace=False):selected.append((bucket[int(i)],len(bucket)/n))
    return selected
def save_pack(out,X,rows,meta):
    out=Path(out);out.mkdir(parents=True,exist_ok=False)
    np.savez_compressed(out/"X.npz",X=np.asarray(X,dtype=np.float32))
    with gzip.open(out/"rows.jsonl.gz","wt",encoding="utf-8") as f:
        for r in rows:f.write(json.dumps(r,separators=(",",":"),allow_nan=False)+"\n")
    meta={**meta,"schema":SCHEMA,"columns":len(KEYS),"rows":len(rows),"files":{}}
    for n in ("X.npz","rows.jsonl.gz"):meta["files"][n]=hashlib.sha256((out/n).read_bytes()).hexdigest()
    (out/"manifest.json").write_text(json.dumps(meta,separators=(",",":"),allow_nan=False))
def load_pack(path,with_X=True):
    path=Path(path);m=json.loads((path/"manifest.json").read_text())
    require(m["schema"]==SCHEMA and m["columns"]==len(KEYS),"Projection schema mismatch")
    for n,h in m["files"].items():require(hashlib.sha256((path/n).read_bytes()).hexdigest()==h,"Pack checksum mismatch")
    with gzip.open(path/"rows.jsonl.gz","rt",encoding="utf-8") as f:rows=[json.loads(l) for l in f if l.strip()]
    X=np.load(path/"X.npz",allow_pickle=False)["X"] if with_X else None
    require(len(rows)==m["rows"] and (X is None or X.shape==(len(rows),len(KEYS))),"Pack shape mismatch")
    return X,rows,m
def pack(root,split,out,days=3650):
    rows,m=read_split(root,split,None,43026,days)
    by=defaultdict(list)
    for r in rows:by[r["group"]].append(r)
    pairs=[]
    for g,rs in sorted(by.items()):
        seed=int.from_bytes(hashlib.sha256(g.encode()).digest()[:8],"little")
        pairs.extend(sample_group(rs,seed) if split=="train" else [(r,1.) for r in rs])
    X=np.stack([vector(r["features"]) for r,w in pairs])
    rs=[{**{k:v for k,v in r.items() if k!="features"},"samplingWeight":float(w)} for r,w in pairs]
    meta={"split":split,"firms":m["firms"],"equipment":m["equipment"],"groups":m["groups"],"coverage":m["coverage"],"sourceCandidates":len(rows),"manifests":m["manifests"],"seed":43026,"days":days}
    save_pack(out,X,rs,meta)
    print("TOMMY_PACK_OK",json.dumps({"split":split,"firms":len(m["firms"]),"rows":len(rs),"sourceCandidates":len(rows),"columns":len(KEYS)}),flush=True)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--split",required=True);p.add_argument("--out",required=True);p.add_argument("--days",type=int,default=3650);a=p.parse_args();pack(a.root,a.split,a.out,a.days)

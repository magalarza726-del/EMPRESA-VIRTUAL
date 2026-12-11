"""Aggregate 100 independently audited two-firm shards into one recoverable 200-firm wave."""
import argparse,json
from pathlib import Path
from collections import defaultdict
import numpy as np
from pack import load_pack,save_pack
from pack_reader import require
SPLITS=("train","validation","test")
def assignment(wave,slot):
    q,j=divmod(slot,5)
    return ("train",wave*60+q*3+j) if j<3 else (("validation" if j==3 else "test"),wave*20+q)
def expected_firms(wave,slot):
    split,i=assignment(wave,slot)
    return split,{f"V34-43026-{split}-{2*i+k}" for k in (0,1)}
def merge(root,out,wave,slots=100):
    root=Path(root);out=Path(out)
    dirs={p.name:p for p in root.iterdir() if p.is_dir()}
    names={f"tommy-pack-{wave:02d}-{slot}" for slot in range(slots)}
    require(set(dirs)==names,"Missing or unexpected shards in wave")
    by=defaultdict(list)
    for slot in range(slots):
        X,rows,m=load_pack(dirs[f"tommy-pack-{wave:02d}-{slot}"])
        split,firmset=expected_firms(wave,slot)
        require(m["split"]==split and set(m["firms"])==firmset and m["days"]==3650 and m["seed"]==43026 and m["groups"]==6,"Incorrect wave assignment")
        by[split].append((X,rows,m))
    firms=set();equipment_by_split={}
    for split,parts in by.items():
        seen=set();eq=set();coverage=set();rows=[];arrays=[];n=0
        for X,rr,m in parts:
            require(not seen.intersection(m["firms"]),"Duplicate firms in wave")
            seen.update(m["firms"]);eq.update(m["equipment"]);coverage.update(tuple(x) for x in m["coverage"]);n+=m["sourceCandidates"]
            rows.extend(rr);arrays.append(X)
        require(not firms.intersection(seen),"Cross split firm leakage")
        firms.update(seen);equipment_by_split[split]=eq
        require(len({r["group"] for r in rows})==3*len(seen),"Missing markets")
        save_pack(out/split,np.concatenate(arrays),rows,{"wave":wave,"split":split,"firms":sorted(seen),"equipment":sorted(eq),"coverage":[list(x) for x in sorted(coverage)],"sourceCandidates":n,"groups":3*len(seen),"seed":43026,"days":3650,"sourceShards":len(parts)})
    for i,a in enumerate(SPLITS):
        for b in SPLITS[i+1:]:require(not equipment_by_split[a].intersection(equipment_by_split[b]),"Cross split equipment leakage")
    require(len(firms)==2*slots,"Incorrect wave firm count")
    print("TOMMY_WAVE_OK",json.dumps({"wave":wave,"companies":len(firms),"splits":{k:len(v)*2 for k,v in by.items()}}),flush=True)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--out",required=True);p.add_argument("--wave",type=int,required=True);a=p.parse_args();merge(a.root,a.out,a.wave)

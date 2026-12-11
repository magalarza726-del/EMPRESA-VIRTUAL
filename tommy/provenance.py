"""Accumulate audited wave metadata, without loading every validation/test feature matrix."""
import json,gzip
from pathlib import Path
from pack_reader import require
from projection import SCHEMA
SIZES={"1k":5,"3k":15,"10k":50}
PREVIOUS={"1k":[],"3k":["1k"],"10k":["1k","3k"]}
def paths(root,split,generation,start=0):
    root=Path(root);stop=SIZES[generation]
    names={f"tommy-wave-{i:02d}-{split}" for i in range(start,stop)}
    dirs={p.name:p for p in root.glob(f"tommy-wave-*-{split}") if p.is_dir()}
    require(set(dirs)==names,"Missing or unexpected wave artifacts for "+split)
    return [dirs[f"tommy-wave-{i:02d}-{split}"] for i in range(start,stop)]
def audit(ps,split):
    firms=set();equipment=set();coverage=set();rows=source=groups=0
    for p in ps:
        m=json.loads((p/"manifest.json").read_text());wave=int(p.name.split("-")[2])
        n=120 if split=="train" else 40
        expected={f"V34-43026-{split}-{wave*n+i}" for i in range(n)}
        require(m["schema"]==SCHEMA and m["seed"]==43026 and m["days"]==3650 and m["split"]==split and m["wave"]==wave and set(m["firms"])==expected and m["groups"]==3*n,"Incorrect wave metadata")
        require(not firms.intersection(m["firms"]),"Duplicate firms across waves")
        firms.update(m["firms"]);equipment.update(m["equipment"]);coverage.update(tuple(v) for v in m["coverage"])
        rows+=m["rows"];source+=m["sourceCandidates"];groups+=m["groups"]
    from train import require_coverage
    m={"firms":sorted(firms),"equipment":sorted(equipment),"coverage":[list(v) for v in sorted(coverage)],"groups":groups,"rows":rows,"sourceCandidates":source,"waves":len(ps),"split":split}
    require_coverage(m)
    return m
def disjoint(a,b):
    require(not set(a["firms"]).intersection(b["firms"]),"Company leakage")
    require(not set(a["equipment"]).intersection(b["equipment"]),"Variable equipment leakage")
def save_provenance(path,meta):
    with gzip.open(path,"wt",encoding="utf-8") as f:json.dump(meta,f,separators=(",",":"))
def load_provenance(path):
    with gzip.open(path,"rt",encoding="utf-8") as f:return json.load(f)

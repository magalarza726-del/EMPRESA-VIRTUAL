"""Create/verify an immutable reproducibility manifest for a local research package."""
import argparse,json,hashlib,platform,sys
from pathlib import Path
from importlib.metadata import version
def sha(p):
    h=hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()
def create(root,commit):
    p=Path(root).resolve()
    return {"version":"5.15","commit":commit,"python":sys.version,"platform":platform.platform(),"packages":{n:version(n) for n in ("numpy","scipy","scikit-learn","joblib","threadpoolctl")},"files":{str(f.relative_to(p)):{"sha256":sha(f),"bytes":f.stat().st_size} for f in sorted(p.rglob("*")) if f.is_file() and not f.is_symlink() and f.name!="MANIFEST.json"},"industrialCalibration":False}
def verify(root):
    p=Path(root).resolve();m=json.loads((p/"MANIFEST.json").read_text())
    actual={str(f.relative_to(p)) for f in p.rglob("*") if f.is_file() and not f.is_symlink() and f.name!="MANIFEST.json"}
    if actual!=set(m["files"]):raise ValueError("Missing or unexpected files")
    for name,v in m["files"].items():
        f=(p/name).resolve()
        if not f.is_relative_to(p) or f.stat().st_size!=v["bytes"] or sha(f)!=v["sha256"]:raise ValueError("Corrupt or unsafe "+name)
    return len(actual)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("action",choices=["create","verify"]);p.add_argument("--root",required=True);p.add_argument("--commit");a=p.parse_args()
    if a.action=="create":
        if not a.commit:raise ValueError("Commit required")
        with (Path(a.root)/"MANIFEST.json").open("x") as f:json.dump(create(a.root,a.commit),f,indent=2)
    print("TOMMY_REPRODUCIBILITY_OK",verify(a.root))

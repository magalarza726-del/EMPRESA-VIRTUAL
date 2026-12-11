"""Install trusted extracted GitHub artifact directories. Never deserialize during import."""
import argparse,json,shutil,tempfile,os
from pathlib import Path
from registry import GENERATIONS,base_paths
from learn import file_sha
from pack_reader import require
def install(source,root,g,replace=False):
    src=Path(source).resolve();root=Path(root).resolve();root.mkdir(parents=True,exist_ok=True)
    require(g in GENERATIONS,"Unknown generation")
    dest=root/("tommy-"+g)
    require(src.is_dir() and src!=dest,"Provide an extracted trusted artifact directory")
    if g=="base":
        base,freeze,release=base_paths(src);f=json.loads(freeze.read_text());rel=json.loads(release.read_text());old=json.loads((base/"freeze.json").read_text())
        require(f["version"]=="4.2" and rel["version"]=="4.2" and rel["frozenSha256"]==file_sha(freeze),"Invalid Base release")
        require(f["baseFreezeSha256"]==file_sha(base/"freeze.json"),"Invalid original freeze")
        files=[freeze,release,base/"freeze.json"]
        for model in old["models"]:
            p=base/(model["key"]+".joblib");require(file_sha(p)==model["sha256"],"Base model checksum mismatch");files.append(p)
    else:
        freeze=src/"freeze.json";release=src/"release.json";f=json.loads(freeze.read_text());rel=json.loads(release.read_text())
        require(f["generation"]==g and rel["generation"]==g and rel["freezeSha256"]==file_sha(freeze),"Wrong generation or release")
        require(file_sha(src/"models.joblib")==f["modelSha256"],"Model checksum mismatch")
        files=[freeze,release,src/"models.joblib"]
        for n in ("report.json","frontier.json","provenance.json.gz"):
            if (src/n).is_file():files.append(src/n)
    require(not dest.exists() or replace,"Generation already installed; use --replace explicitly")
    stage=Path(tempfile.mkdtemp(prefix=".tommy-",dir=root))
    try:
        for p in files:
            relpath=p.relative_to(src);q=stage/relpath;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
        if dest.exists():
            backup=root/(dest.name+".previous")
            require(not backup.exists(),"Remove or rename previous backup first")
            dest.rename(backup)
            try:stage.rename(dest)
            except Exception:backup.rename(dest);raise
        else:stage.rename(dest)
    finally:
        if stage.exists():shutil.rmtree(stage)
    print(json.dumps({"installed":g,"path":str(dest),"status":rel["status"]}))
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--source",required=True);p.add_argument("--models-root",default="models");p.add_argument("--generation",choices=GENERATIONS,required=True);p.add_argument("--replace",action="store_true");a=p.parse_args();install(a.source,a.models_root,a.generation,a.replace)

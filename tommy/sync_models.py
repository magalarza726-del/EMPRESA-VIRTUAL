"""Fetch only available trusted artifacts using authenticated GitHub CLI; no training or polling."""
import argparse,json,subprocess,tempfile
from pathlib import Path
from install_model import install
from registry import Registry
REPO="magalarza726-del/EMPRESA-VIRTUAL"
def main():
    p=argparse.ArgumentParser();p.add_argument("--run-id",required=True,type=int);p.add_argument("--base-run-id",type=int,default=48804555555);p.add_argument("--models-root",default="models");a=p.parse_args()
    registry=Registry(a.models_root);catalog={x["generation"]:x for x in registry.catalog()}
    for gen,run,name in [("base",a.base_run_id,"v5-final-integration"),*[(g,a.run_id,"tommy-model-"+g) for g in ("1k","3k","10k")]]:
        if catalog[gen]["installed"]:
            print(gen+": already installed");continue
        with tempfile.TemporaryDirectory() as d:
            try:
                q=subprocess.run(["gh","run","download",str(run),"--repo",REPO,"--name",name,"--dir",d],capture_output=True,text=True,timeout=900)
            except FileNotFoundError:raise SystemExit("Install and authenticate GitHub CLI, or use install_model.py with a downloaded directory.")
            if q.returncode:
                print(gen+": not downloaded; artifact may not yet exist or GitHub access is unavailable.");continue
            install(d,a.models_root,gen)
    print(json.dumps(registry.catalog(),ensure_ascii=False,indent=2))
if __name__=="__main__":main()

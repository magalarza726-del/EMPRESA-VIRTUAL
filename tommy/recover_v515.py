"""Verify original V5.15 cohort hashes, then evaluate the unmodified freeze."""
import argparse,json
from pathlib import Path
from reviewer import read,require,frozen_cohorts,confirm,sha
from scientific import digest
SOURCE="fd2eaf8b0c2c1227e38f59e7d49148f51b8d12ff"
def run(root,models,frozen,out):
    f=json.loads((Path(frozen)/"freeze.json").read_text())
    require(f["commit"]==SOURCE and not f["pilot"],"Wrong source freeze")
    train,val=frozen_cohorts(f)
    rs=read(Path(root)/"train","train",expected=28)+read(Path(root)/"validation","validation",expected=14)
    require(set(train+val)=={r["company"] for r in rs},"Wrong cohort")
    require(all(r["commit"]==SOURCE and digest(r)==f["dataDigests"][r["company"]] for r in rs),"Archived training or validation digest mismatch")
    for n,h in f["files"].items():require(sha(Path(frozen)/n)==h,"Model checksum mismatch")
    print("TOMMY_V515_ORIGINAL_FREEZE_VERIFIED",len(train),len(val))
    confirm(Path(root)/"test",models,frozen,out,expected=14)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",required=True);p.add_argument("--models",required=True);p.add_argument("--frozen",required=True);p.add_argument("--out",required=True);a=p.parse_args()
    run(a.root,a.models,a.frozen,a.out)

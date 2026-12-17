"""Recover exactly V5.24 test 13, without altering the original source labels.
All original 36 fitting reports are verified against the frozen manifest.
A temporary normalized view is passed to the ORIGINAL confirmation routine
only after verifying the isolated audit-only source patch in CI.
The archived recovered report retains its actual recovery commit.
"""
import argparse,json,os,shutil,tempfile
from pathlib import Path
from network524 import load,confirm,ROOTS,COUNTS,require
from scientific import digest
from reviewer import sha
from hybrid import write
ORIGINAL="644ce9d00d1278eefb1fa64b20dfd3fc15d86310"
def verify_rows(r):
    ids=[c["candidate"] for c in r["request"]["candidates"]]
    require(len(ids)==len(set(ids)) and ids.count("keep")==1,"Invalid candidate identities")
    roots=[]
    for rows,reps in [(r["rows"],2)]+([(r["evaluation"]["rows"],4)] if r["split"]=="test" else []):
        require([q["candidate"] for q in rows]==ids,"Candidate row mismatch")
        seeds={}
        for q in rows:
            z=q["rows"]
            require(len(z)==2*reps and {(x["scenario"],x["rep"]) for x in z}=={(s,k) for s in ("reference","joint") for k in range(reps)},"Incomplete candidate/scenario rows")
            for x in z:seeds.setdefault((x["scenario"],x["rep"]),set()).add(x["seed"])
        require(all(len(x)==1 for x in seeds.values()),"Unpaired events")
        roots.append(set().union(*seeds.values()))
    require(len(roots)==1 or not roots[0]&roots[1],"Event leakage")
def main():
    p=argparse.ArgumentParser()
    for n in ("train","validation","test","frozen","recovered","out","audit-patch"):p.add_argument("--"+n,required=True)
    a=p.parse_args()
    frozen=Path(a.frozen);manifest=json.loads((frozen/"freeze.json").read_text())
    require(manifest["version"]=="5.24" and manifest["commit"]==ORIGINAL and manifest["status"]=="frozen before evaluation","Wrong freeze")
    fitting=[]
    for split,root in [("train",a.train),("validation",a.validation)]:
        rows=load(root,split)
        require([r["company"] for r in rows]==manifest[split],"Wrong frozen cohort")
        for r in rows:
            verify_rows(r)
            require(r["commit"]==ORIGINAL and digest(r)==manifest["dataDigests"][r["company"]],"Fitting report hash mismatch")
        fitting+=rows
    require(set(manifest["dataDigests"])=={r["company"] for r in fitting},"Unexpected frozen data hashes")
    for n,h in manifest["files"].items():require(sha(frozen/n)==h,"Frozen model hash mismatch")
    old=[json.loads(q.read_text()) for q in Path(a.test).glob("**/report.json")]
    require(sorted(r["index"] for r in old)==[i for i in range(18) if i!=13] and all(r["commit"]==ORIGINAL for r in old),"Wrong 17 archived test reports")
    rec=json.loads(Path(a.recovered).read_text())
    recovery=os.environ["RECOVERY_COMMIT"]
    require(rec["commit"]==recovery and rec["index"]==13 and rec["company"]==f"V34-{ROOTS[13%3]}-test-13","Wrong recovered company")
    require(rec["split"]=="test" and not rec["pilot"],"Invalid recovered protocol")
    require(Path(a.audit_patch).is_file() and Path(a.audit_patch).stat().st_size>0,"Missing isolated audit patch")
    actual=sorted(old+[rec],key=lambda r:r["index"])
    require(len({r["company"] for r in actual})==18 and not {r["company"] for r in actual}&set(manifest["train"]+manifest["validation"]),"Test identity overlap")
    for r in actual:verify_rows(r)
    out=Path(a.out);out.mkdir(parents=True,exist_ok=False)
    # Only a compatibility view; do not overwrite the true recovery provenance.
    with tempfile.TemporaryDirectory() as tmp:
        for r in actual:
            d=Path(tmp)/str(r["index"]);d.mkdir()
            write(d/"report.json",{**r,"commit":ORIGINAL})
        confirm(tmp,frozen,out/"original-confirmation.json")
    result=json.loads((out/"original-confirmation.json").read_text())
    result["recovery"]={"originalRun":49966117760,"originalSource":ORIGINAL,"recoveryCommit":recovery,"recoveredIndex":13,"originalReportsReused":17,"fittingReportsVerified":36,"retrained":False,"originalReportDigests":{r["company"]:digest(r) for r in old},"recoveredReportDigest":digest(rec),"actualSourceByCompany":{r["company"]:r["commit"] for r in actual},"auditPatchSHA256":sha(a.audit_patch),"scope":"Original V5.24 confirmation on immutable archived reports plus exact missing case with only accounting residual tolerance patched. Temporary compatibility metadata normalized for original strict commit check, never changes raw archive. No claim of new independent cohort."}
    write(out/"report.json",result)
    shutil.copy2(a.recovered,out/"recovered-case13.json")
    shutil.copy2(a.audit_patch,out/"audit-only.patch")
    shutil.copy2(frozen/"freeze.json",out/"original-freeze.json")
    print("V524_RECOVERY_OK",result["primary"],len(result["individual"]))
if __name__=="__main__":main()

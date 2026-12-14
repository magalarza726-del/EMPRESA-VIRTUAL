"""Exercise scientific interface using the actual immutable Base model."""
import json,sys
from pathlib import Path
from registry import Registry
from api42 import prepare
from scientific import explain
from stress_lab import stress

root=Path(sys.argv[1]);raw=json.loads(Path(sys.argv[2]).read_text())
r=Registry(root);req=prepare(raw);base=r.recommend(req,"base","balanced")
e=explain(r,req,"base","balanced")
assert e["trace"]["rank"][0]==base["rankedAlternatives"][0]["candidate"]
assert len(e["trace"]["candidates"])==len(req["candidates"])
if e["attribution"] is not None:assert max(map(abs,e["attribution"]["additivityError"]))<.02
s=stress(r,raw,"base","balanced")
assert len(s["scenarios"])==9 and s["scenarios"][0]["candidate"]==e["trace"]["rank"][0]
assert all(x["status"]!="invalid_scenario" for x in s["scenarios"])
print("TOMMY_SCIENTIFIC_BASE_OK",len(req["candidates"]),len(s["scenarios"]))

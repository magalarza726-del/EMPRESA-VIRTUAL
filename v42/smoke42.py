"""Integration smoke with actual base artifacts and loopback API, no future episodes."""
import argparse,json,hashlib,tempfile,threading,urllib.request,urllib.error
from pathlib import Path
from http.server import ThreadingHTTPServer
from selector42 import Selector
from api42 import make_handler,prepare
def main():
    p=argparse.ArgumentParser();p.add_argument("--base",required=True);p.add_argument("--raw",required=True);p.add_argument("--ensemble");p.add_argument("--release");p.add_argument("--out",required=True);a=p.parse_args()
    base=Path(a.base);f=json.loads((base/"freeze.json").read_text());old=next(x for x in f["models"] if x["key"]==f["winner"])
    with tempfile.TemporaryDirectory() as d:
        path=Path(a.ensemble) if a.ensemble else Path(d)/"ensemble.json"
        if not a.ensemble:
            spec={"key":"smoke_mean2","members":[f["winner"],next(x["key"] for x in f["models"] if x["key"]!=f["winner"])],"rule":{"kind":"mean","weights":[.5,.5]},"threshold":old["threshold"],"margin":old["margin"],"serviceFloor":None,"keepOnly":False,"validationResidual":old["validationResidual"]}
            path.write_text(json.dumps({"version":"4.2","status":"frozen before test","baseFreezeSha256":hashlib.sha256((base/"freeze.json").read_bytes()).hexdigest(),"winner":spec["key"],"defaultProfile":"balanced","profileWinners":{k:{"winner":spec["key"]} for k in ("conservative","balanced","growth")},"models":[spec]}))
        selector=Selector(base,path,a.release);raw=json.loads(Path(a.raw).read_text());prepared=prepare(raw)
        direct=selector.recommend(prepared)
        assert direct["contractVersion"]=="1.1" and direct["rankedAlternatives"] and 1<=len(direct["rankedAlternatives"])<=3
        assert direct["riskProfile"]=="balanced"
        if not a.release:assert direct["status"]=="review_required" and direct["recommended"] is None
        assert direct["horizonDays"]==3650 and direct["industrialCalibration"] is False
        assert all(x["readPolicy"] in ("R2","R4") for x in direct["rankedAlternatives"])
        assert all(len(x["plan"])==3 for x in direct["rankedAlternatives"])
        server=ThreadingHTTPServer(("127.0.0.1",0),make_handler(selector));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        url="http://127.0.0.1:"+str(server.server_port)
        try:
            with urllib.request.urlopen(url+"/health",timeout=60) as x:health=json.load(x)
            assert health["version"]=="4.2"
            req=urllib.request.Request(url+"/recommend",data=json.dumps(raw).encode(),headers={"Content-Type":"application/json"},method="POST")
            with urllib.request.urlopen(req,timeout=90) as x:api=json.load(x)
            assert api["status"]==direct["status"] and api["rankedAlternatives"]==direct["rankedAlternatives"]
            invalid=urllib.request.Request(url+"/recommend",data=b"{}",headers={"Content-Type":"application/json"},method="POST")
            try:urllib.request.urlopen(invalid,timeout=10);raise AssertionError("Malformed request accepted")
            except urllib.error.HTTPError as e:assert e.code==400
        finally:server.shutdown();server.server_close();thread.join()
        report={"status":"technical_smoke_passed","model":selector.key,"candidateCount":len(prepared["candidates"]),"recommendationStatus":direct["status"],"ranked":len(direct["rankedAlternatives"]),"directApiParity":True,"invalidRequestRejected":True,"industrialCalibration":False,"result":direct}
        Path(a.out).write_text(json.dumps(report,indent=2,allow_nan=False))
        print("V42_V5_SMOKE_OK",json.dumps({k:v for k,v in report.items() if k!="result"}),flush=True)
if __name__=="__main__":main()

"""Unit and actual short-simulator integration tests; no synthetic release approval."""
import argparse,json,tempfile,threading,urllib.request,sys
from pathlib import Path
from http.server import ThreadingHTTPServer
import numpy as np
import joblib
from projection import vector,KEYS,SCHEMA
from pack import sample_group,load_pack
from wave import assignment,expected_firms
from provenance import SIZES
from learn import train_models,predict_all,file_sha
from fit_mega import tune
from registry import Registry
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from tommy.server import make_handler
from api42 import prepare

def units():
    seen=set();counts={"train":0,"validation":0,"test":0}
    for wave in range(50):
        for slot in range(100):
            split,ids=expected_firms(wave,slot)
            assert not seen.intersection(ids);seen.update(ids);counts[split]+=len(ids)
        if wave in (4,14,49):
            n=(wave+1)*200
            assert counts=={"train":n*3//5,"validation":n//5,"test":n//5}
    assert len(seen)==10000
    r=[{"candidate":str(i),"kind":"keep" if i==0 else "single","delta":i if i<24 else None,"feasible":i<24} for i in range(40)]
    s=sample_group(r,42)
    assert len(s)==16 and len({q["candidate"] for q,w in s})==16
    assert abs(sum(w for q,w in s)-40)<1e-9
    assert {"0","23"}.issubset({q["candidate"] for q,w in s})
    assert np.array_equal(vector({"salesEstimate":100}),vector({"salesEstimate":100,"outcome":999,"delta":50}))
    assert len(vector({}))==len(KEYS)
    print("TOMMY_LAYOUT_OK",counts,flush=True)

def smoke(train,validation,example):
    X,rows,tm=load_pack(train);Y,rr,vm=load_pack(validation)
    assert tm["split"]=="train" and vm["split"]=="validation"
    assert not set(tm["firms"]).intersection(vm["firms"])
    assert len(rows)<=16*tm["groups"] and len(rr)==vm["sourceCandidates"]
    bundle=train_models(X,rows)
    specs,winners,frontier=tune(bundle,[Path(validation)])
    assert len(specs)==9 and set(winners)=={"conservative","balanced","growth"} and len(frontier)==147
    pred=predict_all(bundle,Y)
    assert all(a.shape==(len(rr),3) and np.isfinite(a).all() for a in pred.values())
    raw=json.loads(Path(example).read_text());req=prepare(raw)
    with tempfile.TemporaryDirectory() as tmp:
        registry=Registry(Path(tmp)/"models")
        assert len(registry.catalog())==4 and registry.default() is None
        dest=registry.path("1k");dest.mkdir()
        joblib.dump(bundle,dest/"models.joblib",compress=3)
        f={"version":"4.3","generation":"1k","companies":1000,"status":"frozen before test","schema":SCHEMA,"modelSha256":file_sha(dest/"models.joblib"),"winner":winners["balanced"]["winner"],"defaultProfile":"balanced","profileWinners":winners,"models":specs}
        (dest/"freeze.json").write_text(json.dumps(f))
        rel={"generation":"1k","version":"4.3","status":"review_required","freezeSha256":file_sha(dest/"freeze.json"),"profiles":{k:{"passed":False,"checks":{"smokeNotConfirmation":False}} for k in winners}}
        (dest/"release.json").write_text(json.dumps(rel))
        assert registry.default() is None and registry.catalog()[1]["installed"]
        result=registry.recommend(req,"1k")
        assert result["status"]=="review_required" and result["recommended"] is None and result["rankedAlternatives"]
        assert len(registry.compare(req)["results"])==1
        server=ThreadingHTTPServer(("127.0.0.1",0),make_handler(registry));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            url="http://127.0.0.1:"+str(server.server_port)
            with urllib.request.urlopen(url+"/",timeout=20) as response:assert b"Tommy" in response.read()
            with urllib.request.urlopen(url+"/api/models",timeout=20) as response:assert len(json.load(response)["models"])==4
            payload=json.dumps({"companyInput":raw,"generation":"1k","riskProfile":"balanced"}).encode()
            request=urllib.request.Request(url+"/api/recommend",data=payload,headers={"Content-Type":"application/json"})
            with urllib.request.urlopen(request,timeout=90) as response:assert json.load(response)["recommended"] is None
        finally:server.shutdown();server.server_close();thread.join()
    print("TOMMY_V5_SMOKE_OK",json.dumps({"trainRows":len(rows),"validationRows":len(rr),"candidateCount":len(req["candidates"]),"generations":4,"technicalOnly":True}),flush=True)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--train");p.add_argument("--validation");p.add_argument("--example");a=p.parse_args();units()
    if a.train and a.validation and a.example:smoke(a.train,a.validation,a.example)

import unittest
import numpy as np
from features import encode, sale_scale
from train import fit_model,predict,metrics,choose,METHODS,validation_margin
from data import disjoint

def fixture():
    e={"family":"rfid","platform":"human","granularity":"unit","price":2000,"effectiveReadsPerSec":1.5}
    p={"record":100,"price":20,"cost":10,"demandEstimate":2,"pack":12,"palletUnits":96,"tagFractions":{"rfid|unit":.5}}
    w={"staff":2,"products":[p],"installed":[]}
    f={"company":{"sku":10,"budget":5000,"wage":10},"warehouses":[w,w,w],"market":[],"decisionContext":{"days":3650,"workforce":"fixed"}}
    return f,[[],[{"equipment":e,"strategy":{"id":"cycle","interval":7,"fraction":.28}}],[]]
class SelectorTests(unittest.TestCase):
    def test_observable_encoder(self):
        f,p=fixture();a=encode(f,p)
        f["warehouses"][0]["products"][0]["stock"]=999999
        f["company"]["id"]="unseen"
        p[1][0]["equipment"]["name"]="brand"
        self.assertEqual(a,encode(f,p))
        self.assertGreater(sale_scale(f),0)
        self.assertNotEqual(a,encode(f,p,"R4"))
        p[1][0]["equipment"]["fleetSize"]=2
        self.assertNotEqual(a,encode(f,p,"R2"))
    def test_fit_predict_and_ranking(self):
        rows=[]
        for i in range(12):
            for k in range(4):
                feasible=k!=3
                rows.append({"firm":str(i),"group":"G"+str(i),"candidate":str(k),"kind":"keep" if k==0 else "single","mode":"random","state":"greenfield","stratum":"market","workforce":"fixed","labels":[str(k)],"refs":[],"features":{"budget":1000+i*100,"price":k*500,"speed":k*2},"scale":100000.,"feasible":feasible,"delta":k*100. if feasible else None,"service":0. if feasible else None})
        for m in METHODS:
            model=fit_model(m,rows); pred,t=predict(model,rows)
            self.assertEqual(len(pred),len(rows));self.assertTrue(all(np.isfinite(p["predictedDelta"]) for p in pred))
            stats,ds=metrics(rows,pred);self.assertEqual(stats["firms"],12);self.assertGreaterEqual(stats["regret"],0)
        self.assertGreaterEqual(validation_margin(rows,pred),0)
    def test_fallback_and_infeasible(self):
        rr=[{"candidate":"a","kind":"keep","scale":1000.},{"candidate":"b","kind":"single","scale":1000.}]
        pp=[{"probabilityFeasible":1.,"predictedDelta":0.,"predictedServiceDelta":0.},{"probabilityFeasible":.2,"predictedDelta":100.,"predictedServiceDelta":0.}]
        self.assertEqual(choose(rr,pp),[0])
    def test_split_leakage(self):
        with self.assertRaises(ValueError):disjoint({"firms":["a"],"equipment":[]},{"firms":["a"],"equipment":[]})
        with self.assertRaises(ValueError):disjoint({"firms":["a"],"equipment":["e"]},{"firms":["b"],"equipment":["e"]})
if __name__=="__main__":unittest.main()

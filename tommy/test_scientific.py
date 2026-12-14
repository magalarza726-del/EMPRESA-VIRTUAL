import unittest
import numpy as np
from scientific import shapley_groups,digest,decision_trace
from stress_lab import perturb

class ScientificTests(unittest.TestCase):
    def test_shapley_additivity(self):
        def model(X):return np.column_stack((X[:,0]*2+X[:,1],X[:,0]*X[:,1],X[:,1]-X[:,0]))
        e=shapley_groups([2,3],[0,0],["c.wage","cost.gross"],model,64)
        np.testing.assert_allclose(e["modelPrediction"],[7,6,1])
        np.testing.assert_allclose(np.sum([g["contribution"] for g in e["groups"]],axis=0),[7,6,1])
    def test_digest_order(self):
        self.assertEqual(digest({"a":1,"b":2}),digest({"b":2,"a":1}))
    def test_perturb_immutable(self):
        r={"company":{"laborCost":4,"budget":10,"warehouses":[{"errorRate":.9,"products":[{"demand":10}]}]}}
        x=perturb(r,{"laborCost":2,"errorRate":2,"demand":.5})
        self.assertEqual(x["company"]["laborCost"],8)
        self.assertEqual(x["company"]["warehouses"][0]["errorRate"],1)
        self.assertEqual(r["company"]["laborCost"],4)
    def test_glass_rules_and_predictions(self):
        from projection import KEYS
        from glass import fit_tree,predict
        X=np.zeros((100,len(KEYS)),dtype=np.float32);X[:,0]=np.arange(100)
        rows=[{"candidate":str(i),"kind":"single","firm":str(i//5),"samplingWeight":1.,"scale":10000.,"feasible":i%2==0,"delta":i*10.,"service":i/1000} for i in range(100)]
        b=fit_tree(X,rows);p=predict(b,X,rows)
        self.assertEqual(len(p),100)
        self.assertLessEqual(b["value"].get_depth(),4)
        self.assertTrue(all(np.isfinite(x["predictedDelta"]) for x in p))
    def test_evidence(self):
        from evidence import dictionary
        from projection import KEYS
        d=dictionary()
        self.assertEqual(len(d["projection"]),len(KEYS))
        self.assertTrue(all(not x["independentValidation"] for x in d["fields"]))
    def test_tree_reconstruction(self):
        from sklearn.ensemble import HistGradientBoostingRegressor,ExtraTreesRegressor
        from tree_trace import trace_regressor
        X=np.arange(100,dtype=np.float32).reshape(-1,1);y=X.ravel()**2
        for m in [HistGradientBoostingRegressor(max_iter=5),ExtraTreesRegressor(n_estimators=5,random_state=1)]:
            m.fit(X,y);t=trace_regressor(m,X[42],["x"])
            self.assertAlmostEqual(t["prediction"],t["reconstructed"],places=4)
    def test_paired_bootstrap(self):
        from benchmark import pair_bootstrap
        keys=("normalizedRegret","realizedDelta","infeasible","serviceViolation","top1")
        a=[{"firm":str(i),"group":str(i),**{k:1 for k in keys}} for i in range(4)]
        b=[{"firm":str(i),"group":str(i),**{k:0 for k in keys}} for i in range(4)]
        self.assertEqual(pair_bootstrap(a,b,20)["normalizedRegret"]["ci95"],[1.,1.])
    def test_actual_stress_fallback(self):
        from model_stress import compare
        k={"candidate":"keep","kind":"keep","feasible":True,"delta":0.,"serviceDelta":0.,"iriDelta":0.}
        a={**k,"candidate":"a","kind":"single","delta":10.}
        report={"data":{"referenceRequest":{"candidates":[k,a]},"scenarios":[{"name":"reference","multipliers":{},"ranking":[k,a],"best":a}]}}
        dec={"generation":"base","model":"frozen","riskProfile":"balanced","rankedAlternatives":[a],"recommended":None,"status":"review_required","warnings":["domain"]}
        s=compare(report,dec);self.assertTrue(s["abstained"]);self.assertEqual(s["scenarios"][0]["regret"],10.)
        self.assertEqual(s["scenarios"][0]["rawTopRegret"],0.)
if __name__=="__main__":unittest.main()

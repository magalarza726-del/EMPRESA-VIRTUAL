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
if __name__=="__main__":unittest.main()

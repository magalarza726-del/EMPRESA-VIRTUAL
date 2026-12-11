import unittest
import numpy as np
from policy import tune,score,release_gates,PROFILES,rank
class TestPolicy(unittest.TestCase):
    def fixture(self):
        rows=[];pp=[]
        for i in range(20):
            for j in range(3):
                rows.append({"firm":str(i),"group":str(i),"candidate":str(j),"kind":"keep" if j==0 else "single","mode":"random","state":"greenfield","stratum":"market","workforce":"fixed","labels":[str(j)],"refs":["manual"] if j else [],"readPolicy":"R2","scale":100000.,"feasible":j!=2,"delta":0. if j==0 else 500. if j==1 else None,"service":0. if j==0 else (-.002 if i==0 else 0.) if j==1 else None})
                pp.append({"candidate":str(j),"probabilityFeasible":1. if j<2 else .1,"predictedDelta":0. if j==0 else 500. if j==1 else 900.,"predictedServiceDelta":0. if j==0 else (-.002 if i==0 else 0.) if j==1 else -.03})
        return rows,pp
    def test_risk_budget_non_degenerate(self):
        rows,pp=self.fixture()
        base={"key":"fixture","type":"individual","members":["fixture"],"rule":{"kind":"mean","weights":[1.]}}
        best,opts=tune(rows,pp,base)
        self.assertEqual(len(opts),37)
        self.assertEqual(best["balanced"]["development"]["keep"],0.)
        self.assertAlmostEqual(best["balanced"]["development"]["serviceViolation"],.05)
        self.assertEqual(best["balanced"]["development"]["infeasible"],0.)
        self.assertLess(best["conservative"]["development"]["serviceViolation"],1e-9)
        self.assertGreater(best["conservative"]["development"]["normalizedDelta"],0.)
        self.assertTrue(release_gates(best["balanced"]["development"])["passed"])
        keep=next(x for x in opts if x["keepOnly"])
        self.assertFalse(release_gates(keep["development"])["passed"])
    def test_ranking_no_future_outcome(self):
        rows,pp=self.fixture()
        spec={"threshold":.5,"margin":0.,"serviceFloor":None,"keepOnly":False}
        before=rank(rows[:3],pp[:3],spec)
        for r in rows[:3]:r["delta"]=-99999;r["feasible"]=False
        self.assertEqual(before,rank(rows[:3],pp[:3],spec))
        self.assertEqual(before,[1,0])
if __name__=="__main__":unittest.main()

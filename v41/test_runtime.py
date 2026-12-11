import unittest
import numpy as np
from infer import Selector
from runtime import blend,predictions,tune,score,rank_key
from fit import fit_weights
from test_eval import paired
class TestCommittee(unittest.TestCase):
    def fixture(self):
        rows=[]
        for i in range(8):
            for j in range(3):
                rows.append({"firm":str(i),"group":str(i),"candidate":str(j),"kind":"keep" if j==0 else "single","mode":"random","state":"greenfield","stratum":"market","workforce":"fixed","labels":[str(j)],"refs":["manual"] if j else [],"readPolicy":"R2","scale":100000.,"feasible":j!=2,"delta":500. if j==1 else 0. if j==0 else None,"service":0. if j!=2 else None})
        x=np.array([[[1.,0.,0.],[.9,.005,0.],[.1,.01,-.01]]*8,[[1.,0.,0.],[.8,.003,0.],[.2,.02,-.02]]*8])
        return rows,x
    def test_convex_weights_and_common_keep(self):
        rows,a=self.fixture()
        for j in range(3):
            w=fit_weights(a,rows,j);self.assertAlmostEqual(sum(w),1.);self.assertTrue(all(x>=0 for x in w))
        b=blend(a,{"kind":"stack","weights":[[.5,.5]]*3})
        pp=predictions(b,rows);self.assertEqual(pp[0]["predictedDelta"],0.);self.assertEqual(pp[0]["probabilityFeasible"],1.)
        spec=tune(rows,pp);stats,ds=score(rows,pp,spec)
        self.assertEqual(stats["infeasible"],0.);self.assertEqual(stats["regret"],0.)
        self.assertEqual(paired(ds,ds)["mean"]["incrementalValueAdvantage"],0.)
    def test_median_and_no_extrapolation(self):
        rows,a=self.fixture()
        self.assertTrue(np.allclose(blend(a,{"kind":"median"}),a.mean(axis=0)))
        with self.assertRaises(ValueError):blend(a,{"kind":"mean","weights":[1.2,-.2]})
if __name__=="__main__":unittest.main()

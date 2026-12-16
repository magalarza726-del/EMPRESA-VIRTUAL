import unittest
import numpy as np
from reviewer import fit_model,conventional,curve,group,KEYS,METHODS
from robust import predict,choose
def g(i):
    a=np.zeros(len(KEYS),np.float32);b=a.copy();b[0]=i+1
    base={"candidate":"keep","labels":["keep"],"kind":"keep","x":a,"scale":1000.,"y":np.array([0.,0.,0.,1.]),"scenarios":[{"name":"reference","delta":0}]}
    return [base,{**base,"candidate":"new","kind":"single","x":b,"y":np.array([1.,4.,0.,1.]),"scenarios":[{"name":"reference","delta":1.}]}]
class Tests(unittest.TestCase):
    def test_all_models(self):
        for name in METHODS:
            m=fit_model([g(i) for i in range(12)],name)
            p=predict(m,g(0));self.assertTrue(np.isfinite(p).all());np.testing.assert_array_equal(p[0],[0,0,0,1])
    def test_curves_missing_are_not_invented(self):
        r=curve([g(i) for i in range(8)],[g(9)],seed_list=[515026])
        self.assertEqual([x["firms"] for x in r["results"]],[8]);self.assertIn(10000,r["unavailableSizes"])
if __name__=="__main__":unittest.main()

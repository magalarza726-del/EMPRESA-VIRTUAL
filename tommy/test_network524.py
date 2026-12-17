import unittest
import numpy as np
from network524 import pool,fit,predict,pure,best
class Tests(unittest.TestCase):
    def test_pool_permutation_and_empty(self):
        np.testing.assert_allclose(pool([1,2,5]),pool([5,1,2]));self.assertEqual(pool([]),[0.]*5)
    def test_fit_keep_and_budget(self):
        def g(i):
            return [{"id":"keep","x":np.array([0.,i]),"y":np.array([0.,0.,1.]),"metrics":{"eligible":True,"utility":0.},"scale":1000.},
                    {"id":"a","x":np.array([1.,i]),"y":np.array([4.,0.,1.]),"metrics":{"eligible":True,"utility":4.},"scale":1000.}]
        m=fit([g(i) for i in range(8)],"ridge",{"alpha":.01},42)
        p=predict(m,g(1));np.testing.assert_array_equal(p[0],[0.,0.,1.]);self.assertEqual(pure(g(1),p),"a");self.assertEqual(best(g(1),["keep"]),"keep")
if __name__=="__main__":unittest.main()

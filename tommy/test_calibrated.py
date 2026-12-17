import unittest
import numpy as np
from calibrated import pv,annuity,renewal_pv,mean_age,topsis
class Tests(unittest.TestCase):
    def test_pv(self):
        self.assertAlmostEqual(pv(110,1,.1),100)
        self.assertAlmostEqual(annuity(3,.1),(1-(1.1)**-3)/.1)
        self.assertEqual(annuity(10,0),10)
    def test_replacement(self):
        e={"lifeYears":5,"price":100,"integration":0,"trainingFee":0,"removalCost":0,"salvageFraction":.2}
        self.assertEqual(renewal_pv(e,0,10,0),100)
        self.assertEqual(renewal_pv(e,0,3,0),-8)
    def test_age_exact_independent_recurrence(self):
        for T in (1,7,33,365):
            for h in (1,3,14):
                for q in (0,.01,.4,1):
                    a=total=0.
                    for d in range(1,T+1):
                        a+=1;total+=a
                        if d%h==0:a*=1-q
                    self.assertAlmostEqual(mean_age(h,q,T),total/T,places=7)
    def test_topsis(self):
        a=np.array([[1,1],[3,3],[2,2]],float);p=topsis(a,[.5,.5])
        self.assertAlmostEqual(p[1],1);self.assertAlmostEqual(p[0],0)
        np.testing.assert_allclose(p,topsis(a*np.array([100,2]),[.5,.5]))
        np.testing.assert_allclose(topsis(np.ones((3,2)),[.5,.5]),.5)
if __name__=="__main__":unittest.main()

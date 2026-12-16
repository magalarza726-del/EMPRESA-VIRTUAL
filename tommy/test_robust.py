import unittest
import numpy as np
from robust import choose,actual,utility,model_fit,predict,tune,KEYS

def group(i):
    a=np.zeros(len(KEYS),dtype=np.float32);b=a.copy();b[0]=i+1
    return [{"candidate":"keep","labels":["keep"],"kind":"keep","x":a,"y":np.array([0.,0.,0.,1.]),"scale":1000.,"scenarios":[{"name":"reference","delta":0}]},{"candidate":"x","labels":["rfid"],"kind":"single","x":b,"y":np.array([5.,20.,-1.,1.]),"scale":1000.,"scenarios":[{"name":"reference","delta":5}]}]
class RobustTests(unittest.TestCase):
    def test_risk_and_service_gate(self):
        g=group(1);p=np.array([[0,0,0,1],[5,20,-1,1]])
        s={"risk":0,"feas":.8,"service":-2,"margin":0}
        self.assertEqual(choose(g,p,s),1)
        self.assertEqual(choose(g,p,{**s,"risk":1}),0)
        self.assertEqual(choose(g,p,{**s,"service":-.5}),0)
        self.assertEqual(actual(g,1)["regret"],5.)
    def test_fit_and_keep_identity(self):
        gs=[group(i) for i in range(20)]
        for glass in (True,False):
            m=model_fit(gs,glass);p=predict(m,gs[0]);np.testing.assert_array_equal(p[0],[0,0,0,1])
            self.assertTrue(np.isfinite(p).all())
            s=tune(m,gs);self.assertEqual(choose(gs[0],p,s),0)
if __name__=="__main__":unittest.main()

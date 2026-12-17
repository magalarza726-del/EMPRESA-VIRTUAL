import unittest
from calibrated_hybrid import race
class TestRace(unittest.TestCase):
    def test_budget_and_no_second_stage_leakage(self):
        ids=["keep","a","b","c","d"]
        def report(hidden):
            return {"scenarios":[{"name":s,"rows":[{"candidate":x,"rep":i,"seed":i,"feasible":True,"delta":(0 if x=="keep" else ({"a":10,"b":8,"c":2,"d":1}[x] if i==0 else hidden if x=="c" else 3)),"serviceDelta":0,"iriDelta":0} for x in ids for i in (0,1)]} for s in ("reference","demand_up","joint")]}
        a,co,trace=race(report(0),ids[1:],"keep",2);b,co2,trace2=race(report(1e12),ids[1:],"keep",2)
        self.assertEqual(a,b);self.assertEqual(co["episodes"],18);self.assertEqual(trace["finalists"],["a"]);self.assertEqual(trace,trace2)
if __name__=="__main__":unittest.main()

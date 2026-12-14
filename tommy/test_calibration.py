import json,unittest,copy
from pathlib import Path
from calibration import audit,session_metrics,validate_session

class CalibrationTests(unittest.TestCase):
    def setUp(self):
        self.d=json.loads((Path(__file__).resolve().parents[1]/"data/tommy-field-measurement-template.json").read_text())
        self.r=self.d["sessions"][0]
    def test_measurements_distinct(self):
        m=session_metrics(validate_session(self.r))
        self.assertEqual(m["locationCoverage"],.9)
        self.assertEqual(m["relativeAbsoluteCountError"],.02)
        self.assertAlmostEqual(m["idRecall"],.97)
        self.assertAlmostEqual(m["idPrecision"],97/98)
        a=audit(self.d);self.assertTrue(a["synthetic"]);self.assertFalse(a["industrialCalibration"])
        self.assertIsNone(a["groups"][0]["estimates"]["idRecall"]["ci95"])
    def test_leakage(self):
        self.d["sessions"].append({**self.r,"sessionId":"2","split":"external_validation"})
        with self.assertRaisesRegex(ValueError,"Firm leakage"):audit(self.d)
    def test_invalid_identity_counts(self):
        self.r["falseNegativeIds"]=1
        with self.assertRaisesRegex(ValueError,"inconsistent"):audit(self.d)
    def test_cluster_weight(self):
        rows=[]
        for i in range(5):
            rows.append({**self.r,"sessionId":str(i),"firmId":str(i),"siteId":str(i)})
        self.d["sessions"]=rows
        g=audit(self.d)["groups"][0]["estimates"]["idRecall"]
        self.assertAlmostEqual(g["mean"],.97);self.assertEqual(g["firms"],5)
        self.assertAlmostEqual(g["ci95"][0],.97)
    def test_zero_truth(self):
        r={**self.r,"trueQty":0,"observedQty":0,"truePositiveIds":0,"falseNegativeIds":0,"falsePositiveIds":0}
        m=session_metrics(validate_session(r));self.assertIsNone(m["idRecall"]);self.assertIsNone(m["relativeAbsoluteCountError"]);self.assertEqual(m["exactCount"],1.)
if __name__=="__main__":unittest.main()

import unittest
from reviewer import frozen_cohorts,METHODS
class TestManifest(unittest.TestCase):
    def test_legacy_recovery(self):
        t=[f"V34-515026-train-{i}" for i in range(28)]
        v=[f"V34-515026-validation-{i}" for i in range(14)]
        f={"commit":"fd2eaf8b0c2c1227e38f59e7d49148f51b8d12ff","train":t,"validation":{n:{} for n in METHODS},"dataDigests":{n:"a"*64 for n in t+v}}
        a,b=frozen_cohorts(f);self.assertEqual(set(a),set(t));self.assertEqual(set(b),set(v))
        del f["dataDigests"][v[0]]
        with self.assertRaises(ValueError):frozen_cohorts(f)
    def test_new_manifest(self):
        f={"train":["a"],"validation":["b"],"dataDigests":{"a":"a"*64,"b":"b"*64}}
        self.assertEqual(frozen_cohorts(f),(["a"],["b"]))
        f["validation"]=["a"]
        with self.assertRaises(ValueError):frozen_cohorts(f)
if __name__=="__main__":unittest.main()

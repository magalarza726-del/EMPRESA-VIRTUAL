"""Matched exploratory comparisons; no imputation of infeasible RFID alternatives."""
import argparse,json
from pathlib import Path
from collections import Counter
import numpy as np
ARMS=('base','r4','r5','source_tag','no_scan_fee','field_rate_stress','adaptive_labor','combined','r7','paid_fleet','combined_r7')
VOLUMES=(1,4,16)
CASES=(0,1,2,3,4,6,7,8)
def mean(xs):return float(np.mean(xs)) if xs else None
def load(root):
    rs=[json.loads(p.read_text()) for p in Path(root).glob('**/report.json')]
    assert {(r['index'],r['volume']) for r in rs}=={(i,v) for i in CASES for v in VOLUMES} and len(rs)==24
    assert len({r['commit'] for r in rs})==1
    for r in rs:
        assert r['version']=='5.27' and not r['pilot'] and r['years']==3 and r['repeats']==2 and r['scenarios']==['reference','joint']
        assert tuple(x['arm'] for x in r['results'])==ARMS
        keys=None
        for a in r['results']:
            k={(x['candidate'],x['scenario'],x['rep'],x['seed']) for x in a['rows']}
            assert len(k)==len(a['rows'])==len(r['library'])*4
            assert keys is None or keys==k;keys=k
    return rs
def gap(a):
    m,f=a['bestManual'],a['bestRFID']
    return None if m is None or f is None else f['utility']-m['utility']
def pair_boot(xs):
    if not xs:return None
    x=np.asarray(xs);rng=np.random.default_rng(526839)
    return {'n':len(x),'mean':float(x.mean()),'ci95':np.quantile(x[rng.integers(len(x),size=(4000,len(x)))].mean(axis=1),[.025,.975]).tolist()}
def report(rs):
    groups={}
    for v in VOLUMES:
        rr=[r for r in rs if r['volume']==v];groups[str(v)]={}
        for arm in ARMS:
            aa=[next(a for a in r['results'] if a['arm']==arm) for r in rr]
            bb=[r['results'][0] for r in rr]
            gaps=[gap(a) for a in aa];bgs=[gap(b) for b in bb]
            delta=[x-y for x,y in zip(gaps,bgs) if x is not None and y is not None]
            diag={}
            for ref in ('manual','barcode','rfid_hand','rfid_shelf','rfid_gate','drone_rfid'):
                rows=[x for a in aa for x in a['rows'] if x['candidate']==ref and x['feasible']]
                if not rows:continue
                diag[ref]={'episodes':len(rows),'npvDelta':mean([x['delta'] for x in rows]),'serviceDelta':mean([x['serviceDelta'] for x in rows]),'iriDelta':mean([x['iriDelta'] for x in rows])}
                for k in ('readMinutes','verificationMinutes','correctionMinutes','fullRecounts','skippedAudits','tagMinutes','tagCost','auditMinutes','paidIdleMinutes','erpBlockedDemand','hires','releases','rfidPasses','correctedAudits'):
                    diag[ref][k]=mean([x['observed']['metrics'][k] for x in rows])
                for k in ('transition','monitoring','payroll','externalCost','overtimeCost','trainingCost','shortage','revenue'):
                    diag[ref]['ledger_'+k]=mean([x['observed']['ledger'][k] for x in rows])
            groups[str(v)][arm]={'firms':len(aa),'selected':dict(Counter(a['selected']['reference'] for a in aa)),'manualSelected':sum(a['selected']['reference']=='manual' for a in aa),'rfidSelected':sum('rfid' in a['selected']['reference'] for a in aa),'bothEligible':sum(x is not None for x in gaps),'rfidMinusManualUSD':pair_boot([x for x in gaps if x is not None]),'changeFromBaseGapUSD':pair_boot(delta),'diagnostics':diag}
    return {'version':'5.27','matchedFirms':8,'firmVolumeCells':24,'groups':groups,'scope':'R7 is an uncalibrated observable-only policy; paid fleet is an engineering stress scenario. Matched same-case contrasts at volume 1/4/16. Each stratum has only eight companies; bootstrap descriptive; repeated volumes not independent. Conditional eligible-only gap, missingness reported; no field calibration. Source labeling scenario shifts cost to suppliers; no total supply-chain ROI. Field rate scenario is a stress proxy, not a calibrated observation. Combined arm changes several factors; no separate interaction attribution. Three-year horizon, two scenarios and two seeds each; best alternatives chosen ex post for mechanism diagnosis, not a predictive holdout.'}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--root',required=True);p.add_argument('--out',required=True);a=p.parse_args()
    rs=load(a.root);r=report(rs);Path(a.out).write_text(json.dumps(r,indent=2,allow_nan=False));print('V526_SUMMARY_OK',len(rs))

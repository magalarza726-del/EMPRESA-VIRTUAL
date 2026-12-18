"""Firm-level paired summaries; all 1000 cases must be present before publication."""
import argparse,csv,json,math,random
from collections import Counter,defaultdict
from pathlib import Path

ARMS={'L0':None,'L1':.2,'L2':.1,'L3':.05,'L4':0}
YEARS=3
SCENARIOS={'reference','demand_up'}
COUNT=1000
FIELDS=('npv','service','iri','unservedLabor','hires','releases','blocked','paidIdleMinutes','regularCapacityMinutes','overtimeMinutes','externalMinutes','auditMinutes','readMinutes','verificationMinutes','skippedAudits','payroll','hrCost','overtimeCost','externalCost','transition','monitoring','staffEnd')

def check(ok,msg):
    if not ok: raise ValueError(msg)

def mean(a): return sum(a)/len(a) if a else None
def family(ref):
    if ref=='keep': return 'keep'
    if 'rfid' in ref: return 'RFID'
    if ref=='manual': return 'manual'
    if ref.startswith('barcode'): return 'barcode'
    return 'other'

def ci(values):
    if not values: return {'n':0,'mean':None,'ci95':None}
    rng=random.Random(528026); n=len(values)
    z=sorted(sum(rng.choices(values,k=n))/n for _ in range(1500))
    return {'n':n,'mean':mean(values),'ci95':[z[37],z[1462]]}

def validate(r,expected_count,pilot):
    check(r['version']=='5.28' and r['pilot']==pilot and r['root']==528026,'Wrong version/cohort')
    check(r['years']==(1 if pilot else YEARS),'Wrong horizon')
    scenarios={'reference'} if pilot else SCENARIOS
    check(set(r['scenarios'])==scenarios and r['siteCount']==3,'Wrong scenarios/sites')
    lib={a['id']:a['ref'] for a in r['library']}
    check(len(lib)==len(r['library']) and lib.get('keep')=='keep','Invalid library')
    check([a['arm'] for a in r['results']]==list(ARMS),'Missing or duplicated arm')
    for a in r['results']:
        check(a['rate']==ARMS[a['arm']],'Incorrect recruitment rule')
        rows=a['rows']
        check({(x['candidate'],x['scenario']) for x in rows}=={(c,s) for c in lib for s in scenarios} and len(rows)==len(lib)*len(scenarios),'Missing or duplicate candidate run')
        check({x['id'] for x in a['candidates']}==set(lib),'Candidate mismatch')
        for x in rows:
            check(x['reference']==lib[x['candidate']],'Reference mismatch')
            if not x['feasible']: continue
            o=x['observed']; h=o['staffing']
            check(len(h)==r['years'] and h[0]['initialStaff']==r['initialStaff'],'Invalid initial staff/horizon')
            check(abs(o['conservation'])<1e-5,'Stock conservation')
            check(all(math.isfinite(o[k]) for k in FIELDS),'Nonfinite outcome')
            check(math.isclose(o['potentialRevenue'],r['potentialRevenue'][x['scenario']],abs_tol=.001,rel_tol=1e-9),'Unpaired potential sales')
            for j,v in enumerate(h):
                q=None if a['rate'] is None else math.floor(v['initialStaff']*a['rate']+1e-9)
                check(v['year']==j+1 and v['rate']==a['rate'] and v['quota']==q,'Year/quota mismatch')
                check(v['initialStaff']+v['hires']-v['releases']==v['endingStaff'] and (q is None or v['hires']<=q),'Staffing constraint violation')
                if j:check(h[j-1]['endingStaff']==v['initialStaff'],'Staffing continuity')
            check(sum(v['hires'] for v in h)==o['hires'] and sum(v['releases'] for v in h)==o['releases'] and sum(v['blocked'] for v in h)==o['blocked'] and h[-1]['endingStaff']==o['staffEnd'],'Staff totals mismatch')
        check(a['selected'] and a['selected']['eligible'],'Missing selected eligible candidate')
    return r

def thin(r,a):
    selected=a['selected']; rows=[x for x in a['rows'] if x['candidate']==selected['id']]
    check(all(x['feasible'] for x in rows),'Selected infeasible')
    denom=max(1,mean(list(r['potentialRevenue'].values())))
    m=a['bestManual']; t=a['bestRFID']; gap=t['utility']-m['utility'] if m and t else None
    return {'index':r['index'],'company':r['company'],'sector':r['sector'],'region':r['region'],'market':r['market'],'state':r['state'],'band':r['band'],'sku':r['sku'],'initialStaff':r['initialStaff'],'arm':a['arm'],'rate':a['rate'],'selected':selected['id'],'family':family(selected['reference']),'bestManual':m['id'] if m else None,'bestRFID':t['id'] if t else None,'eligibleManual':bool(m),'eligibleRFID':bool(t),'rfidMinusManualUSD':gap,'rfidMinusManualNormalized':gap/denom if gap is not None else None,'selectedUtility':selected['utility'],'selectedUtilityNormalized':selected['utility']/denom,'eligibleCount':sum(x['eligible'] for x in a['candidates']),'candidateCount':len(a['candidates']),'firstYearQuota':rows[0]['observed']['staffing'][0]['quota'],**{k:mean([x['observed'][k] for x in rows]) for k in FIELDS}}

def aggregate(rows):
    a={}
    base={x['index']:x for x in rows if x['arm']=='L0'}
    for arm in ARMS:
        xs=[x for x in rows if x['arm']==arm]; both=[x for x in xs if x['rfidMinusManualUSD'] is not None]
        paired=[x for x in both if base[x['index']]['rfidMinusManualUSD'] is not None]
        a[arm]={'firms':len(xs),'byFamily':dict(Counter(x['family'] for x in xs)),'byCandidate':dict(Counter(x['selected'] for x in xs)),
          'eligibleManual':sum(x['eligibleManual'] for x in xs),'eligibleRFID':sum(x['eligibleRFID'] for x in xs),'bothEligible':len(both),
          'rfidMinusManualUSD':ci([x['rfidMinusManualUSD'] for x in both]),
          'rfidMinusManualNormalized':ci([x['rfidMinusManualNormalized'] for x in both]),
          'changeFromL0GapUSD':ci([x['rfidMinusManualUSD']-base[x['index']]['rfidMinusManualUSD'] for x in paired]),
          'changeFromL0GapNormalized':ci([x['rfidMinusManualNormalized']-base[x['index']]['rfidMinusManualNormalized'] for x in paired]),
          'rfidSelectionShare':mean([int(x['family']=='RFID') for x in xs]),
          'pairedRFIDSelectionChange':ci([int(x['family']=='RFID')-int(base[x['index']]['family']=='RFID') for x in xs]),
          'transitionFromL0':dict(Counter(base[x['index']]['family']+'->'+x['family'] for x in xs)),
          'firmsWithBlockedHire':sum(x['blocked']>0 for x in xs),
          'zeroInitialQuota':sum(x['firstYearQuota']==0 for x in xs),
          'means':{k:mean([x[k] for x in xs]) for k in FIELDS+('selectedUtility','selectedUtilityNormalized')},
          'pairedSelectedOutcomeChange':{k:ci([x[k]-base[x['index']][k] for x in xs]) for k in ('npv','service','iri','unservedLabor','payroll','hires','overtimeMinutes')}}
    return a

def main():
    p=argparse.ArgumentParser();p.add_argument('--root',required=True);p.add_argument('--out',required=True);p.add_argument('--pilot',action='store_true');args=p.parse_args()
    files=list(Path(args.root).glob('**/firm-*.json'))
    expected={0,6} if args.pilot else set(range(COUNT))
    check(len(files)==len(expected),'Incomplete firm artifacts')
    rows=[]; ids=set(); indices=set(); commits=set(); episodes=0
    for f in files:
        r=validate(json.loads(f.read_text()),len(expected),args.pilot)
        check(r['index'] not in indices and r['company'] not in ids,'Duplicate company/index')
        indices.add(r['index']);ids.add(r['company']);commits.add(r['commit'])
        for a in r['results']:
            rows.append(thin(r,a));episodes+=len(a['rows'])
    check(indices==expected and len(commits)==1,'Inconsistent cohort/commit')
    rows.sort(key=lambda x:(x['index'],x['arm']))
    strata={}
    for k,fn in [('skuBand',lambda x:str(x['band'])),('initialStaff',lambda x:'3-4' if x['initialStaff']<5 else '5-9' if x['initialStaff']<10 else '10-19' if x['initialStaff']<20 else '20+'),('market',lambda x:x['market']),('state',lambda x:x['state'])]:
        groups=defaultdict(list)
        for x in rows: groups[fn(x)].append(x)
        strata[k]={g:aggregate(v) for g,v in sorted(groups.items())}
    report={'version':'5.28','pilot':args.pilot,'firms':len(indices),'arms':ARMS,'candidateScenarioCells':episodes,'years':1 if args.pilot else YEARS,'commit':next(iter(commits)),'overall':aggregate(rows),'strata':strata,'scope':'Synthetic paired mechanism diagnosis; selected plans chosen ex post using same two scenarios, one event seed per scenario. No predictive holdout or industrial calibration. All candidates face identical workforce rules and scenario shocks. Gross annual hiring cap uses floor(rate * start-of-year total firm staff), no rollover or release credits; L4 strict recruitment freeze, not just a net growth ceiling. Overtime paid under existing policy; no external staffing in adaptive-common. Existing 30-day management and deterministic warehouse order retained. Conditional eligible gaps report missingness. Bootstrap resamples firms, exploratory not multiplicity-adjusted. Absolute service and NPV shown separately; relative service criterion matches temporal engine. Static deployment over three years, not ten-year transition optimization.'}
    out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
    (out/'report.json').write_text(json.dumps(report,allow_nan=False,indent=2))
    with (out/'firm-arm.csv').open('w',newline='') as fp:
        w=csv.DictWriter(fp,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
    print('V528_SUMMARY_OK',len(indices),len(rows),episodes)
if __name__=='__main__':main()

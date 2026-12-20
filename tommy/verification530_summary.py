"""Paired factorial analysis. Fail closed on incomplete firm/cell coverage."""
import argparse,csv,json,math
from collections import Counter,defaultdict
from pathlib import Path
from labor528_summary import ARMS, FIELDS as BASE_FIELDS, check, mean, family, ci

CONFIGS={'P4':(0,30),'P3S':(.05,30),'Q0':(0,30),'Q15':(.025,15),'Q30':(.05,30),'Q60':(.10,60),'QHIGH':(.10,30)}
CELLS={(a,p) for a in ARMS for p in CONFIGS}
RATIOS=(1,1.1,1.25,1.5,2,None)
FIELDS=BASE_FIELDS+('correctionMinutes','fullRecounts','deferredDiscrepancies','rfidPasses','exceptionCounts','validationRepeats','validationMinutes','unverifiedPosts','inaccuratePosts','postAbsoluteError','worsenedPosts','sampleScheduled','sampleCompleted','sampleSkipped','sampleMinutes','erpBlockedDemand','sampleReplacedReads','iriValue','relativeIri','relativeValueIri','exactSkuShare','stockUnitDays','stockValueDays','exactSkuDays','phantomUnits','hiddenUnits','falseEmptyDays','phantomPositiveDays','skuDays')
COMPARE=('npv','service','iri','iriValue','relativeIri','relativeValueIri','exactSkuShare','auditMinutes','verificationMinutes','unservedLabor','hires','erpBlockedDemand')
def close(a,b): return math.isclose(a,b,rel_tol=1e-9,abs_tol=.001)
def choose(candidates):
    return sorted((c for c in candidates if c['eligible']),key=lambda c:(-c['utility'],c['id'],c['protocol']))[0] if any(c['eligible'] for c in candidates) else None

def validate(r,pilot):
    check(r['version']=='5.30' and r['pilot']==pilot and r['root']==528026,'Wrong cohort/version')
    check(r['years']==(1 if pilot else 3) and r['siteCount']==3,'Wrong horizon/sites')
    sc={'reference'} if pilot else {'reference','demand_up'}
    check(set(r['scenarios'])==sc and set(r['seeds'])==sc,'Wrong scenarios')
    lib={a['id']:a['ref'] for a in r['library']}
    check(len(lib)==len(r['library']) and lib.get('keep')=='keep','Invalid library')
    cells={(a['arm'],a['protocol']):a for a in r['results']}
    check(set(cells)==CELLS and len(r['results'])==len(CELLS),'Incomplete/duplicate cells')
    for (arm,p),a in cells.items():
        check(a['rate']==ARMS[arm] and (a['sampleRate'],a['sampleInterval'])==CONFIGS[p],'Wrong arm')
        keys={(x['candidate'],x['scenario']) for x in a['rows']}
        check(keys=={(c,s) for c in lib for s in sc} and len(keys)==len(a['rows']),'Missing/duplicate candidate-scenario')
        check({c['id'] for c in a['candidates']}==set(lib) and len(a['candidates'])==len(lib),'Wrong candidate set')
        winner=choose(a['candidates']); selected=a['selected']
        check((winner is None and selected is None) or (winner is not None and selected in a['candidates'] and selected['eligible'] and close(winner['utility'],selected['utility'])),'Wrong within-policy choice')
        base={x['scenario']:x['observed'] for x in cells[(arm,'P4')]['rows'] if x['candidate']=='keep'}
        for x in a['rows']:
            check(x['reference']==lib[x['candidate']],'Reference mismatch')
            if not x['feasible']: continue
            o=x['observed']; h=o['staffing']
            check(len(h)==r['years'] and h[0]['initialStaff']==r['initialStaff'],'Staffing horizon')
            check(abs(o['conservation'])<1e-5 and all(math.isfinite(o[k]) for k in FIELDS),'Invalid outcome')
            check(close(o['potentialRevenue'],r['potentialRevenue'][x['scenario']]),'Unpaired sales')
            b=base[x['scenario']]
            for k,d in [('npv','delta'),('service','serviceDelta'),('iri','iriDelta')]:
                check(close(o[k]-b[k],x[d]),'Incorrect common benchmark')
            for j,v in enumerate(h):
                quota=None if a['rate'] is None else math.floor(v['initialStaff']*a['rate']+1e-9)
                check(v['year']==j+1 and v['rate']==a['rate'] and v['quota']==quota,'Year/quota mismatch')
                check(v['initialStaff']+v['hires']-v['releases']==v['endingStaff'] and (quota is None or v['hires']<=quota),'Staff quota violation')
                if j:check(h[j-1]['endingStaff']==v['initialStaff'],'Staffing continuity')
            for k in ['hires','releases','blocked']:check(sum(v[k] for v in h)==o[k],'Staff totals mismatch')
            check(h[-1]['endingStaff']==o['staffEnd'],'Staff end mismatch')
            check(0<=o['inaccuratePosts']<=o['unverifiedPosts'] and 0<=o['worsenedPosts']<=o['inaccuratePosts'],'Post audit counters')
            check(o['sampleScheduled']==o['sampleCompleted']+o['sampleSkipped'],'Sample accounting')
            if CONFIGS[p][0]==0:check(o['sampleScheduled']==0,'Unexpected sample')
            check(o['iri']>=0 and o['iriValue']>=0 and 0<=o['exactSkuShare']<=1,'Invalid quality')
            check(close(o['iri']*o['skuDays'],o['phantomUnits']+o['hiddenUnits']),'Unit discrepancy accounting')
            check(close(o['exactSkuShare']*o['skuDays'],o['exactSkuDays']),'Exact SKU-day accounting')
            check(o['sampleReplacedReads']>=0 and (o['sampleCompleted']>0 or o['sampleReplacedReads']==0),'Unexpected sample replacement')
    for arm in ARMS:
        strict=cells[(arm,'P4')]['selected']
        provided=r['qualityChoices'][arm]
        check(strict is not None and provided['strict']==strict['id'],'Wrong strict reference')
        bas={x['scenario']:x['observed'] for x in cells[(arm,'P4')]['rows'] if x['candidate']==strict['id']}
        options=[]
        for (a,p),cell in cells.items():
            if a!=arm:continue
            byid=defaultdict(list)
            for x in cell['rows']:byid[x['candidate']].append(x)
            options.extend((c,byid[c['id']]) for c in cell['candidates'] if c['eligible'])
        check([c['ratio'] for c in provided['choices']]==list(RATIOS),'Wrong quality ratios')
        for selection in provided['choices']:
            ratio=selection['ratio']
            allowed=[c for c,rs in options if ratio is None or all(x['feasible'] and all(x['observed'][k]<=bas[x['scenario']][k]*ratio+1e-9 for k in ('iri','iriValue')) for x in rs)]
            winner=choose(allowed);matches=[c for c in allowed if c['protocol']==selection['protocol'] and c['id']==selection['id']]
            check(winner is not None and len(matches)==1 and close(winner['utility'],matches[0]['utility']) and close(matches[0]['utility'],selection['utility']),'Wrong quality-constrained choice')
    return cells

def row(r,a,selected=None):
    selected=a['selected'] if selected is None else selected
    meta={k:r[k] for k in ('index','company','sector','region','market','state','band','sku','initialStaff')}
    m,t=a['bestManual'],a['bestRFID']
    gap=t['utility']-m['utility'] if m and t else None
    out={**meta,'arm':a['arm'],'protocol':a['protocol'],'rate':a['rate'],'selected':selected['id'] if selected else None,'family':family(selected['reference']) if selected else 'ineligible','utility':selected['utility'] if selected else None,'rfidMinusManualUSD':gap,'rfidMinusManualNormalized':gap/max(1,mean(list(r['potentialRevenue'].values()))) if gap is not None else None,'eligibleCount':sum(c['eligible'] for c in a['candidates'])}
    obs=[x['observed'] for x in a['rows'] if selected and x['candidate']==selected['id'] and x['feasible']]
    return {**out,**{k:mean([o[k] for o in obs]) for k in FIELDS}}

def aggregate(rows,baseline):
    valid=[x for x in rows if x['selected'] is not None]
    paired=[x for x in valid if baseline[x['index']]['selected'] is not None]
    gaps=[x for x in rows if x['rfidMinusManualUSD'] is not None]
    return {'firms':len(rows),'eligibleFirms':len(valid),'byFamily':dict(Counter(x['family'] for x in rows)),'byCandidate':dict(Counter(x['selected'] or 'ineligible' for x in rows)),'bothEligible':len(gaps),
      'rfidMinusManualUSD':ci([x['rfidMinusManualUSD'] for x in gaps]),'rfidMinusManualNormalized':ci([x['rfidMinusManualNormalized'] for x in gaps]),
      'rfidSelectionChange':ci([int(x['family']=='RFID')-int(baseline[x['index']]['family']=='RFID') for x in rows]),
      'means':{k:mean([x[k] for x in valid]) for k in FIELDS},
      'pairedSelectionOutcomeChange':{k:ci([x[k]-baseline[x['index']][k] for x in paired]) for k in COMPARE}}

def main():
    p=argparse.ArgumentParser();p.add_argument('--root',required=True);p.add_argument('--out',required=True);p.add_argument('--pilot',action='store_true');args=p.parse_args()
    files=list(Path(args.root).glob('**/firm-*.json'));expected={0,6} if args.pilot else set(range(1000))
    check(len(files)==len(expected),'Incomplete firm artifacts')
    indices=set();ids=set();commits=set();rows=[];joint=[];episodes=0
    # Same candidate AND scenario within the same firm: paired hardware contrasts,
    # aggregated descriptively by candidate ID, not by treating cells as independent firms.
    fixed=defaultdict(lambda:{'pairedFirms':0,'sums':{k:0. for k in COMPARE}})
    for f in files:
        r=json.loads(f.read_text());cells=validate(r,args.pilot)
        check(r['index'] not in indices and r['company'] not in ids,'Duplicate firm')
        indices.add(r['index']);ids.add(r['company']);commits.add(r['commit'])
        for (arm,protocol),a in cells.items():
            rows.append(row(r,a));episodes+=len(a['rows'])
            control='P3S' if protocol=='Q30' else 'P4'
            base={(x['candidate'],x['scenario']):x['observed'] for x in cells[(arm,control)]['rows'] if x['feasible']}
            bycand=defaultdict(list)
            for x in a['rows']:
                key=(x['candidate'],x['scenario'])
                if x['feasible'] and key in base:bycand[x['candidate']].append({k:x['observed'][k]-base[key][k] for k in COMPARE})
            for cand,obs in bycand.items():
                if len(obs)!=len(r['scenarios']):continue
                z=fixed[(arm,protocol,cand)];z['pairedFirms']+=1
                for k in COMPARE:z['sums'][k]+=mean([x[k] for x in obs])
        for arm in ARMS:
            for choice in r['qualityChoices'][arm]['choices']:
                sel=next(c for c in cells[(arm,choice['protocol'])]['candidates'] if c['id']==choice['id'])
                joint.append({**row(r,cells[(arm,sel['protocol'])],sel),'qualityRatio':choice['ratio']})
    check(indices==expected and len(commits)==1,'Inconsistent cohort/commit')
    rows.sort(key=lambda x:(x['index'],x['arm'],x['protocol']));joint.sort(key=lambda x:(x['index'],x['arm']))
    overall={};joint_summary={}
    for arm in ARMS:
        baseline={x['index']:x for x in rows if x['arm']==arm and x['protocol']=='P4'}
        overall[arm]={p:aggregate([x for x in rows if x['arm']==arm and x['protocol']==p],baseline) for p in CONFIGS}
        joint_summary[arm]={}
        for ratio in RATIOS:
            xs=[x for x in joint if x['arm']==arm and x['qualityRatio']==ratio]
            joint_summary[arm][str(ratio)]={**aggregate(xs,baseline),'byProtocol':dict(Counter(x['protocol'] for x in xs))}
    report={'version':'5.30','pilot':args.pilot,'firms':len(indices),'years':1 if args.pilot else 3,'cellsPerFirm':len(CELLS),'candidateScenarioCells':episodes,'commit':next(iter(commits)),'overall':overall,'jointChoiceByQualityRatio':joint_summary,'fixedCandidateContrasts':[{'arm':a,'protocol':p,'control':'P3S' if p=='Q30' else 'P4','candidate':c,'pairedFirms':v['pairedFirms'],'meanDifference':{k:s/v['pairedFirms'] for k,s in v['sums'].items()}} for (a,p,c),v in sorted(fixed.items())],
      'scope':'Paired synthetic mechanism experiment. P4 best feasible service-eligible strategy per labor arm is the quality benchmark for each scenario. Unit and monetary absolute discrepancies per SKU-day are capped jointly at ratio 1 (primary), with sensitivity and unrestricted diagnostic. Monetary discrepancy is not realized financial loss. Ex-post selection, not predictive AI or industrial validation. Q30 fixed-candidate contrasts use P3S; others P4. CI exploratory, resampling firms.'}
    out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
    (out/'report.json').write_text(json.dumps(report,allow_nan=False,indent=2))
    for filename,data in [('firm-policy.csv',rows),('firm-joint-choice.csv',joint)]:
        with (out/filename).open('w',newline='') as fp:
            w=csv.DictWriter(fp,fieldnames=list(data[0]));w.writeheader();w.writerows(data)
    print('V530_SUMMARY_OK',len(indices),len(rows),len(joint),episodes)
if __name__=='__main__':main()

"""Paired factorial analysis. Fail closed on incomplete firm/cell coverage."""
import argparse,csv,json,math
from collections import Counter,defaultdict
from pathlib import Path
from labor528_summary import ARMS, FIELDS as BASE_FIELDS, check, mean, family, ci

PROTOCOLS=('P0','P1','P2','P3','P4')
CELLS={(a,p) for a in ARMS for p in PROTOCOLS}|{('L4','P3S')}
FIELDS=BASE_FIELDS+('correctionMinutes','fullRecounts','deferredDiscrepancies','rfidPasses','exceptionCounts','validationRepeats','validationMinutes','unverifiedPosts','inaccuratePosts','postAbsoluteError','worsenedPosts','sampleScheduled','sampleCompleted','sampleSkipped','sampleMinutes','erpBlockedDemand')
COMPARE=('npv','service','iri','auditMinutes','verificationMinutes','unservedLabor','hires','erpBlockedDemand')
def close(a,b): return math.isclose(a,b,rel_tol=1e-9,abs_tol=.001)
def choose(candidates):
    return sorted((c for c in candidates if c['eligible']),key=lambda c:(-c['utility'],c['id'],c['protocol']))[0] if any(c['eligible'] for c in candidates) else None

def validate(r,pilot):
    check(r['version']=='5.29' and r['pilot']==pilot and r['root']==528026,'Wrong cohort/version')
    check(r['years']==(1 if pilot else 3) and r['siteCount']==3,'Wrong horizon/sites')
    sc={'reference'} if pilot else {'reference','demand_up'}
    check(set(r['scenarios'])==sc and set(r['seeds'])==sc,'Wrong scenarios')
    lib={a['id']:a['ref'] for a in r['library']}
    check(len(lib)==len(r['library']) and lib.get('keep')=='keep','Invalid library')
    cells={(a['arm'],a['protocol']):a for a in r['results']}
    check(set(cells)==CELLS and len(r['results'])==len(CELLS),'Incomplete/duplicate cells')
    for (arm,p),a in cells.items():
        check(a['rate']==ARMS[arm] and a['sampleRate']==(.05 if p=='P3S' else 0),'Wrong arm')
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
            if p in ('P0','P1'):check(o['verificationMinutes']==0 and o['fullRecounts']==0,'Unexpected physical verification')
            if p=='P0':check(o['validationRepeats']==0,'P0 repeated observation')
            if p!='P3S':check(o['sampleScheduled']==0,'Unexpected sample')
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
            control='P3' if protocol=='P3S' else 'P4'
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
            options=[c for (a,p),v in cells.items() if a==arm and p!='P3S' for c in v['candidates']]
            sel=choose(options);check(sel is not None,'Common P4 keep not eligible')
            joint.append(row(r,cells[(arm,sel['protocol'])],sel))
    check(indices==expected and len(commits)==1,'Inconsistent cohort/commit')
    rows.sort(key=lambda x:(x['index'],x['arm'],x['protocol']));joint.sort(key=lambda x:(x['index'],x['arm']))
    overall={};joint_summary={}
    for arm in ARMS:
        baseline={x['index']:x for x in rows if x['arm']==arm and x['protocol']=='P4'}
        overall[arm]={p:aggregate([x for x in rows if x['arm']==arm and x['protocol']==p],baseline if p!='P3S' else {x['index']:x for x in rows if x['arm']==arm and x['protocol']=='P3'}) for a,p in sorted(CELLS) if a==arm}
        xs=[x for x in joint if x['arm']==arm]
        joint_summary[arm]={**aggregate(xs,baseline),'byProtocol':dict(Counter(x['protocol'] for x in xs))}
    report={'version':'5.29','pilot':args.pilot,'firms':len(indices),'years':1 if args.pilot else 3,'cellsPerFirm':len(CELLS),'candidateScenarioCells':episodes,'commit':next(iter(commits)),'overall':overall,'jointChoice':joint_summary,'fixedCandidateContrasts':[{'arm':a,'protocol':p,'candidate':c,'pairedFirms':v['pairedFirms'],'meanDifference':{k:s/v['pairedFirms'] for k,s in v['sums'].items()}} for (a,p,c),v in sorted(fixed.items())],
      'scope':'Paired synthetic mechanism experiment; P4/R2 keep is common benchmark within each labor arm. P3S versus P3 is optional monthly 5% sample under L4 only, excluded from primary joint choice. P0/P1 have no secondary physical verification during scheduled count; ordinary failed-pick investigations remain. Unverified posting errors are assessed at observation time before latency, not actual eventual applied corrections. Joint choice is ex post, not predictive AI. Engineering priors, no industrial calibration. CI exploratory, resampling firms; fixed candidate contrasts paired in both scenarios.'}
    out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
    (out/'report.json').write_text(json.dumps(report,allow_nan=False,indent=2))
    for filename,data in [('firm-policy.csv',rows),('firm-joint-choice.csv',joint)]:
        with (out/filename).open('w',newline='') as fp:
            w=csv.DictWriter(fp,fieldnames=list(data[0]));w.writeheader();w.writerows(data)
    print('V529_SUMMARY_OK',len(indices),len(rows),len(joint),episodes)
if __name__=='__main__':main()

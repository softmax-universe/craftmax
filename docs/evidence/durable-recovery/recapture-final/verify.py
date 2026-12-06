#!/usr/bin/env python3
"""Verify retained physical diagnostics and their source/command provenance."""
import gzip, hashlib, importlib.util, json, re, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parent
OLD=ROOT.parent/'matrix-91d5dfb3'
spec=importlib.util.spec_from_file_location('prior_coverage',OLD/'verify.py')
assert spec is not None and spec.loader is not None
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
prior=module.collect()
seen={}
files=[]
for base, label in [(OLD,'91d5dfb3'),(ROOT,'665fefb8')]:
    for p in sorted(base.glob('*.tap*')):
        text=gzip.decompress(p.read_bytes()).decode() if p.suffix=='.gz' else p.read_text()
        baseline=set();found=[]
        for line in text.splitlines():
            match=re.fullmatch(r'\s*# (\{.*\})',line)
            if not match:continue
            d=json.loads(match[1])
            if 'fault' not in d:continue
            if d['fault']=='baseline':baseline.add(d['kind']);continue
            key=(d['kind'],d['fault'],d['trial'])
            assert key[0] in baseline,('missing successful local baseline',p,key)
            assert key[0] in module.FAMILIES and key[1] in module.FAULTS and 0<=key[2]<20,key
            assert key not in seen,('duplicate diagnostic',key,p,seen.get(key))
            assert d['signal']=='SIGKILL' and d['cut']>0 and d['cutKind'] and isinstance(d['proof'],dict),d
            seen[key]={'file':str(p.relative_to(ROOT.parent)),'capture':label}
            found.append(key)
        lines=text.splitlines()
        totals={k:int(m[1]) for k in ['tests','pass','fail','cancelled','skipped'] if (m:=re.search(r'^# '+k+r' (\d+)$',text,re.M))}
        full=totals.get('tests',0)>0 and totals.get('tests')==totals.get('pass') and all(totals.get(k)==0 for k in ['fail','cancelled','skipped'])
        files.append({'file':str(p.relative_to(ROOT.parent)),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'successful_fault_diagnostics':len(found),'whole_command_pass':full,'totals':totals})
oldhash=json.loads((OLD/'source-hashes.json').read_text())['files']
newhash=json.loads((ROOT/'source-hashes.json').read_text())
assert newhash['files']==oldhash,'recovery source bytes changed'
plan=json.loads((ROOT/'planned-jobs.json').read_text())
planned={(j['family'],j['fault'],i) for j in plan for i in range(j['start'],j['start']+j['count'])}
oldkeys={(g['family'],g['fault'],i) for g in prior['groups'] for i in g['successful_trials']}
assert planned.isdisjoint(oldkeys) and len(planned|oldkeys)==540
results=json.loads((ROOT/'command-results.json').read_text()) if (ROOT/'command-results.json').exists() else []
coverage={'required':540,'successful_fault_diagnostics':len(seen),'complete':len(seen)==540,'previous_diagnostics':len(oldkeys),'new_diagnostics':len(set(seen)-oldkeys),'capture_head':newhash['capture_head'],'unchanged_recovery_source_hashes':oldhash,'groups':[{'family':f,'fault':a,'successful_trials':[i for i in range(20) if (f,a,i) in seen],'missing_trials':[i for i in range(20) if (f,a,i) not in seen]} for f in module.FAMILIES for a in module.FAULTS],'files':files,'command_results':results}
if '--complete' in sys.argv:
    assert coverage['complete'],coverage['successful_fault_diagnostics']
    assert len(results)==len(plan) and all(r['returncode']==0 for r in results),'a planned command failed or is unfinished'
    assert all(f['whole_command_pass'] for f in files if f['file'].startswith(ROOT.name+'/')),'new command missing full passing TAP'
print(json.dumps(coverage,indent=2))

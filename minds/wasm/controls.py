#!/usr/bin/env python3
"""Real-engine refusal controls for an already completed spike run."""
import argparse
import json
import pathlib
import subprocess
from measure import command,dump

def controls(coglet,run,build,out):
    out.mkdir(parents=True,exist_ok=False)
    trace=json.loads((run/'cold-000/trace.json').read_text())
    trace['final_hash']='0'*64;dump(out/'corrupt.json',trace)
    corrupt=subprocess.run([str(coglet),'replay',str(out/'corrupt.json'),'--package',str(run/'cold-package')],capture_output=True,text=True,timeout=60)
    if corrupt.returncode==0:raise AssertionError('corrupted trace accepted')
    manifest=json.loads((run/'manifest.json').read_text());manifest['budgets']['compute']=1000
    dump(out/'manifest.json',manifest)
    proof=json.loads((build/'build.json').read_text())
    command([coglet,'build','--wasm',build/'cold.wasm','--manifest',out/'manifest.json',
             '--source-tree',proof['source_tree'],'--recipe',run/'recipe.txt','--policy',run/'policy.txt','--output',out/'package'])
    events=json.loads((run/'cold-000/events.json').read_text());dump(out/'events.json',events[:1])
    result=command([coglet,'run',out/'package','--events',out/'events.json','--catalog',run/'catalog.json',
                    '--grants',run/'grants.json','--output',out/'budget-trace.json'])
    failed=json.loads((out/'budget-trace.json').read_text())['records']
    if len(failed)!=1 or failed[0]['status']!='aborted' or failed[0]['usage']['compute']!=1000:
        raise AssertionError('compute control did not actually exhaust')
    if failed[0]['actions'] or '/data/memory.json' in failed[0]['output_files']:
        raise AssertionError('aborted step leaked effects or memory')
    summary={'corrupt_archive':{'exit':corrupt.returncode,'stderr':corrupt.stderr.strip()},
             'compute_exhaustion':{'status':failed[0]['status'],'compute':failed[0]['usage']['compute'],
                                   'actions':len(failed[0]['actions']),'memory_written':False},
             'controls_passed':2}
    dump(out/'controls.json',summary);print('PASS: 2/2 actual native refusal controls');print(json.dumps(summary,indent=2))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for k in ['coglet','run','build','output']:p.add_argument('--'+k,type=pathlib.Path,required=True)
    a=p.parse_args();controls(a.coglet.resolve(),a.run.resolve(),a.build.resolve(),a.output.resolve())

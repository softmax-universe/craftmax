#!/usr/bin/env python3
"""Replay an AIDE haul tape through two fresh-instance coglet packages."""
import argparse
import hashlib
import gzip
import json
import math
import pathlib
import platform
import subprocess
import time

HERE=pathlib.Path(__file__).resolve().parent
CID='coglet:'+'c'*64
OPS=['mc.query','mc.goto','mc.view_container','mc.take','mc.store','mc.stop','mc.reply']

def dump(path,value):
    path.write_text(json.dumps(value,indent=2)+'\n')

def command(args):
    p=subprocess.run(list(map(str,args)),capture_output=True,text=True,timeout=300)
    if p.returncode:raise RuntimeError(f'{args[0]} {args[1]} exit {p.returncode}: {p.stderr[-6000:]}')
    return json.loads(p.stdout)

def events(rows,initial,offset):
    batches=[]
    for n,row in enumerate(rows):
        payload={'event':row['event']}
        if n==0:payload['initial']=initial
        index=offset+n
        batches.append([{'source':'surface:'+'a'*64,'kind':'craftmax.replay','seq':index,
                         'logical_time':index*100000,'correlation_id':f'{index:032x}',
                         'payload':{'json':json.dumps(payload,separators=(',',':'))}}])
    return batches

def prepare(out):
    manifest={'version':'1.0','id':CID,'subscriptions':['craftmax.replay'],
              'required_capabilities':OPS,'exclusive_outputs':[],
              'budgets':{'compute_mode':'wamr-2.4.3-fast-cumulative-v1','compute':100000000,
                         'memory_pages':256,'host_bytes':4194304,'wall_time_us':5000000,'max_events':1}}
    dump(out/'manifest.json',manifest)
    dump(out/'catalog.json',[{'events':['craftmax.replay'],'reads':[],'actions':OPS,'exclusive':[]}])
    dump(out/'grants.json',{'coglet':CID,'operations':['craftmax.replay']+OPS,'resources':[]})
    return manifest

def stats(values):
    ordered=sorted(values)
    return {'n':len(values),'p50':ordered[math.ceil(.5*len(values))-1],
            'p99':ordered[math.ceil(.99*len(values))-1],'max':max(values)}

def effect(action,logical_time):
    identity=f'{int(action["correlation_id"].rsplit(":",1)[1]):032x}'
    return {'id':identity,'coglet':CID,'capability':action['kind'],
            'args':{'body':action['body'],**action['payload']},'deadline':logical_time+10000000,
            'correlation_id':identity}

def file_json(record,path):
    return json.loads(bytes.fromhex(record['output_files'][path]))

def verify(records,rows,offset):
    if len(records)!=len(rows):raise AssertionError('record count mismatch')
    samples=[]
    for n,(record,row) in enumerate(zip(records,rows)):
        if record['status']!='committed':raise AssertionError(f'guest step {offset+n} aborted')
        actual=file_json(record,f'/data/output-{n}.json')
        if actual!=row['output']:raise AssertionError(f'actions/memory differ at {offset+n}')
        if file_json(record,'/data/memory.json')!=actual['memory']:raise AssertionError('persisted memory mismatch')
        expected=[effect(a,(offset+n)*100000) for a in row['output']['actions']]
        if record['actions']!=expected:raise AssertionError(f'staged effects differ at {offset+n}')
        if record['llm_requests']:raise AssertionError('model requests forbidden')
        metrics=file_json(record,f'/data/metrics-{n}.json')
        samples.append({'index':offset+n,'usage':record['usage'],'memory':metrics,
                        'output_sha256':hashlib.sha256(bytes.fromhex(record['output_files'][f'/data/output-{n}.json'])).hexdigest(),
                        'state_hash':record['output_hash'],'actions':len(expected)})
    return samples,file_json(records[-1],'/data/memory.json')

def main(a):
    out=a.output.resolve();out.mkdir(parents=True,exist_ok=True)
    raw=a.tape.read_bytes()
    if a.tape.suffix=='.gz':raw=gzip.decompress(raw)
    tape=json.loads(raw)
    if tape.get('provenance',{}).get('kind')!='real AIDE surface.event/bubblewrap replay of actual Paper receipts':
        raise ValueError('requires actual AIDE replay tape provenance')
    if tape['provenance'].get('liveModels')!=0 or tape['provenance'].get('verifiedZeroExits')!=len(tape.get('rows',[])):
        raise ValueError('incomplete AIDE replay provenance')
    if not tape.get('rows'):raise ValueError('empty tape')
    if tape['rows'][-1]['output']['memory']['job']['status']!='done':raise ValueError('incomplete haul tape')
    manifest=prepare(out)
    build_proof=json.loads((a.build/'build.json').read_text())
    for name,expected in build_proof['sources'].items():
        if hashlib.sha256((HERE.parent.parent/name).read_bytes()).hexdigest()!=expected:
            raise ValueError('stale build source: '+name)
    for variant in ['cold','snapshot']:
        if hashlib.sha256((a.build/(variant+'.wasm')).read_bytes()).hexdigest()!=build_proof['sha256'][variant+'.wasm']:
            raise ValueError('stale Wasm: '+variant)
    (out/'recipe.txt').write_text((HERE/'build.py').read_text())
    (out/'policy.txt').write_text('Offline spike only; fixed 256-page/100M-compute/5s reference fast-loop envelope. No live dispatch or model.\n')
    # Operator assertion of source bytes, not an ADR-0035 tree attestation or Git ID.
    source_hash=hashlib.sha256()
    for p in sorted([*HERE.glob('*.js'),*HERE.glob('*.mjs'),*HERE.glob('*.c'),*HERE.glob('*.py'),*HERE.glob('*.sh'),*HERE.parent.joinpath('core').glob('*.js')]):
        source_hash.update(p.relative_to(HERE.parent).as_posix().encode()+b'\0'+p.read_bytes())
    report={'host':platform.node(),'platform':platform.platform(),'tape_sha256':hashlib.sha256(raw).hexdigest(),
            'source_tree':build_proof['source_tree'],'runner_sources_sha256':source_hash.hexdigest(),'budgets':manifest['budgets'],
            'budget_authority':'Existing coglet fast-loop example envelope, not an approved #373 interpreted-guest budget',
            'segments_reason':'CLI trace limit is 64 MiB; full traces repeat code per step. Eight-step archives retain independently replayable custody; segment N+1 starts from actual committed guest memory of N.',
            'variants':{}}
    for variant in ['cold','snapshot']:
        package=out/(variant+'-package')
        command([a.coglet,'build','--wasm',a.build/(variant+'.wasm'),'--manifest',out/'manifest.json',
                 '--source-tree',build_proof['source_tree'],'--recipe',out/'recipe.txt','--policy',out/'policy.txt','--output',package])
        memory=tape['initial'];samples=[];segments=[]
        for offset in range(0,len(tape['rows']),8):
            directory=out/f'{variant}-{offset:03d}';directory.mkdir()
            rows=tape['rows'][offset:offset+8]
            dump(directory/'events.json',events(rows,memory,offset))
            start=time.perf_counter_ns()
            run=command([a.coglet,'run',package,'--events',directory/'events.json','--catalog',out/'catalog.json',
                         '--grants',out/'grants.json','--output',directory/'trace.json'])
            elapsed=(time.perf_counter_ns()-start)/1000000
            trace=json.loads((directory/'trace.json').read_text())
            actual,memory=verify(trace['records'],rows,offset);samples.extend(actual)
            replay=command([a.coglet,'replay',directory/'trace.json','--package',package])
            if replay['final_hash']!=run['final_hash'] or replay['state_hashes']!=[r['output_hash'] for r in trace['records']]:
                raise AssertionError('independent replay state hashes differ')
            segments.append({'offset':offset,'steps':len(rows),'final_hash':run['final_hash'],'replayed':True,
                             'trace_sha256':hashlib.sha256((directory/'trace.json').read_bytes()).hexdigest(),
                             'trace_bytes':(directory/'trace.json').stat().st_size,'cli_elapsed_ms':elapsed})
            print(f'{variant} segment {offset}: {len(rows)}/{len(rows)} exact actions/memory/effects and replay hashes',flush=True)
        variant_report={'steps':len(samples),'actions':sum(s['actions'] for s in samples),'segments':segments,'samples':samples,
                        'wasm_bytes':(a.build/(variant+'.wasm')).stat().st_size,
                        **{key:stats([s['usage'][key] for s in samples]) for key in ['wall_time_us','compute','memory_pages','host_bytes']},
                        **{key:stats([s['memory'][key] for s in samples]) for key in ['linear_pages','quickjs_malloc_bytes','quickjs_used_bytes']}}
        report['variants'][variant]=variant_report;dump(out/'measurements.json',report)
    cold,snapshot=(report['variants'][k] for k in ['cold','snapshot'])
    if [s['output_sha256'] for s in cold['samples']]!=[s['output_sha256'] for s in snapshot['samples']]:raise AssertionError('cold/snapshot reducer output bytes differ')
    report['exact_output_bytes_equal']=True
    dump(out/'measurements.json',report)
    print(f'PASS T-WASM-spike: {cold["steps"]} steps, {cold["actions"]} actions per variant; exact reducer bytes, staged effects, persisted memory and independent replay hashes')
    print(json.dumps({k:{f:v for f,v in r.items() if f not in ['samples','segments']} for k,r in report['variants'].items()},indent=2))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--tape',type=pathlib.Path,required=True)
    p.add_argument('--coglet',type=pathlib.Path,required=True)
    p.add_argument('--build',type=pathlib.Path,default=HERE/'.build')
    p.add_argument('--output',type=pathlib.Path,required=True)
    a=p.parse_args();a.coglet=a.coglet.resolve();a.build=a.build.resolve();main(a)

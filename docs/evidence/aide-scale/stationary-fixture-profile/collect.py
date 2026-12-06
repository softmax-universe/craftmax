from pathlib import Path
import collections,gzip,hashlib,json,os,platform,sys
root=Path(__file__).resolve().parents[4]
runs=Path(sys.argv[1]).resolve()
out=root/'docs/evidence/aide-scale/stationary-fixture-profile'
def digest(b): return hashlib.sha256(b).hexdigest()
def put(name,b):
    for n in [2,100,300]:
        for s in ['rcon.secret','adapter.token']:
            p=runs/str(n)/'world'/s
            if p.exists(): assert p.read_bytes().strip() not in b, name
    (out/(name+'.gz')).write_bytes(gzip.compress(b,mtime=0))
    return digest(b)
def cpu(b):
    d=json.loads(b);nodes={n['id']:n for n in d['nodes']};parents={c:n['id'] for n in d['nodes'] for c in n.get('children',[])}
    totals=collections.Counter();total=sum(d['timeDeltas'])
    for sid,delta in zip(d['samples'],d['timeDeltas']):
        f=nodes[sid]['callFrame']
        if f['functionName']=='Version' and 'minecraft-data' in f['url']:totals['VersionSelf']+=delta
        cur=sid;seen=set();found=False
        while cur in nodes and cur not in seen:
            seen.add(cur);f=nodes[cur]['callFrame']
            if f['functionName']=='doPhysics' and 'mineflayer' in f['url']:found=True
            cur=parents.get(cur)
        if found:totals['doPhysicsInclusive']+=delta
    return {'samples':len(d['samples']),'sampleWindowMs':total/1000,**{k+'Percent':100*totals[k]/total for k in ['VersionSelf','doPhysicsInclusive']}}
summary={'scope':'fixture-only, no AIDE; 300 helpers/16 physical cores/p99<250ms remains an UNAPPROVED STAND-IN, not a gate','sourceHashes':{},'runs':{},'files':{}}
for f in ['driver/src/owner.mjs','evals/owner/player.mjs','ops/aide-scale/reference.mjs','docs/evidence/aide-scale/loaded-fixture-profile/profile.mjs']:
    summary['sourceHashes'][f]=digest((root/f).read_bytes())
for n in [100,300]:
    r=runs/str(n);d=json.loads((r/'result.json').read_text());assert d['status']=='complete'
    for src,label in [('result.json','result.json'),('result.json.jsonl','operations.jsonl'),('result.json.samples.jsonl','samples.jsonl'),('fixture.cpuprofile','fixture.cpuprofile'),('profile-summary.json','profile-summary.json'),('world/paper.log','paper.log')]:
        summary['files'][f'{n}-{label}.gz']=put(f'{n}-{label}',(r/src).read_bytes())
    login=[x for x in (r/'world/paper.log').read_text().splitlines() if 'logged in with entity id' in x and 'Scale' in x]
    assert len(login)==n
    summary['runs'][str(n)]={'adapterJarSha256':digest((r/'world/paper/plugins/craftmax-adapter.jar').read_bytes()),'serverProperties':dict(line.split('=',1) for line in (r/'world/paper/server.properties').read_text().splitlines() if line.startswith(('view-distance=','simulation-distance=','online-mode=','level-type='))),'paperMaxPlayersCli':400,'status':d['status'],'setupMs':d['stages'][0]['ms'],'stages':d['stages'],'wallMs':d['wallMs'],'mappings':len(d['mapping']),'logons':sum(x['op']=='owner.logOn' and x['outcome']=='ok' for x in d['rows']),'logoffs':sum(x['op']=='owner.logOff' and x['outcome']=='ok' for x in d['rows']),'paperLogins':len(login),'instructions':len(d['instructions']),'peakSampledNodeRss':max(s['memory']['rss'] for s in d['samples']),'maxSampledLoopDelayMs':max(s['loopMaxMs'] for s in d['samples']),'profile':cpu((r/'fixture.cpuprofile').read_bytes())}
base=root/'docs/evidence/aide-scale/loaded-fixture-profile'
summary['beforeProfile']=cpu(gzip.decompress((base/'fixture.cpuprofile.gz').read_bytes()))
put('two-owner-three-view-smoke.log',(runs/'2/smoke.log').read_bytes())
p=Path('/sys/fs/cgroup'+Path('/proc/self/cgroup').read_text().strip().split('::')[1])
host={'platform':platform.platform(),'visibleCpuCount':os.cpu_count(),'collectorAffinity':list(os.sched_getaffinity(0)),'slot':str(p),'cpu.max':(p/'cpu.max').read_text().strip(),'memory.max':(p/'memory.max').read_text().strip(),'note':'Slot quotas are CPU-time and memory limits, not physical-core or capacity acceptance; liveProfileProcess, when supplied, records the measured process affinity separately.'}
if (runs/'profile-host.json').exists(): host['liveProfileProcess'] = json.loads((runs/'profile-host.json').read_text())
(out/'host.json').write_text(json.dumps(host,indent=2)+'\n')
(out/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary['runs'],indent=2))
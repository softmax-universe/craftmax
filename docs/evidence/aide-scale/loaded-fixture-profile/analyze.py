import collections,json,sys
from pathlib import Path
p=Path(sys.argv[1]); data=json.loads(p.read_text()); nodes={n['id']:n for n in data['nodes']}; parents={c:n['id'] for n in data['nodes'] for c in n.get('children',[])}
weights=collections.Counter();inclusive=collections.Counter(); bins=collections.defaultdict(collections.Counter);elapsed=0
for sid,delta in zip(data['samples'],data['timeDeltas']):
    elapsed+=delta;weights[sid]+=delta;bins[int(elapsed//100000000)][sid]+=delta
    seen=set();cur=sid
    while cur in nodes and cur not in seen:
        seen.add(cur);inclusive[cur]+=delta;cur=parents.get(cur)
def row(k,v,total):
    f=nodes[k]['callFrame'];return {'function':f['functionName'] or '(anonymous)','url':f['url'],'line':f['lineNumber']+1,'ms':round(v/1000,3),'percent':round(100*v/total,3)}
def tops(c,n=25):
    total=sum(c.values())
    return [row(k,v,total) for k,v in c.most_common(n)]
total=sum(weights.values());report={'scope':'sampled V8 stacks, includes idle/GC; not whole-system CPU or causal memory attribution','profile':p.name,'startTime':data['startTime'],'endTime':data['endTime'],'samples':len(data['samples']),'deltas':len(data['timeDeltas']),'sampleWindowMs':total/1000,'self':tops(weights,30),'inclusive':[row(k,v,total) for k,v in inclusive.most_common(30)],'bins100s':{str(k):tops(v,12) for k,v in bins.items()}}
Path(sys.argv[2]).write_text(json.dumps(report,indent=2)); print(json.dumps({k:v for k,v in report.items() if k!='bins100s'},indent=2))
"""Reproducible product-only extension of the reviewed Slice 1 catalog."""
import copy
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
base = json.loads((ROOT / '../../connector/runtime/minecraft.catalog.v1.json').read_text())

def lit(s): return {'op': 'literal', 'value': s}
def field(n, t): return {'name': n, 'optional': False, 'type': t}
def rec(**fields): return {'op': 'record', 'fields': [field(n, t) for n, t in fields.items()]}
def union(*items): return {'op': 'union', 'items': list(items)}
def text(n): return {'op': 'intersection', 'items': [{'op': 'primitive', 'name': 'tstr'}, {'op': 'size', 'min': 1, 'max': n}]}
def integer(lo, hi): return {'op': 'range', 'min': lo, 'max': hi}
pos = base['rules']['minecraft-position']
act = base['rules']['intent-request']['items'][0]
payload = next(f for f in act['fields'] if f['name'] == 'payload')['type']['items']
payload += [rec(op=lit('mc.follow'), args=rec(player=text(128), dist=integer(2, 8), seconds=integer(1, 60))),
            rec(op=lit('mc.place'), args=rec(block=text(128), x=integer(-10000,10000), y=integer(-64,319), z=integer(-10000,10000)))]
command = copy.deepcopy(act)
for f in command['fields']:
    if f['name'] == 'kind': f['type'] = lit('minecraft.helper.command')
    if f['name'] == 'payload':
        f['type'] = union(*[rec(command=lit(s)) for s in ['follow','stop','status','menu']],
                          rec(command=lit('come here'), at=pos),
                          rec(command=lit('build-shelter'), at=pos, block=union(lit('minecraft:oak_planks'),lit('minecraft:cobblestone'))),
                          *[rec(command=lit(s), at=pos) for s in ['gather-wood','scout-stash']])
for variant in next(f for f in command['fields'] if f['name'] == 'payload')['type']['items']:
    variant['fields'].append(field('body', text(128)))
base['rules']['intent-request']['items'].append(command)
raw = (json.dumps(base, sort_keys=True, separators=(',', ':')) + '\n').encode()
(ROOT / 'helper.catalog.v1.json').write_bytes(raw)
(ROOT / 'helper.catalog.v1.sha256').write_text(hashlib.sha256(raw).hexdigest() + '\n')

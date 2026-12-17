"""Diagnostic for the captured #917 scan; not a product regression test."""
import json
from pathlib import Path

capture = json.loads(Path(__file__).with_name('bench-917-investigation.json').read_text())
cells = capture['scans'][1]['nonAir']
blocks = {tuple(c['pos'][a] for a in ('x', 'y', 'z')): c['block'] for c in cells}
assert len(blocks) == 13
for x in (247, 249):
    for z in (7, 9):
        assert blocks[(x, 77, z)] == 'minecraft:oak_log'
for x in range(247, 250):
    assert blocks[(x, 79, 9)] == 'minecraft:oak_planks'
    assert (x, 78, 9) not in blocks
    for z in (7, 8):
        assert blocks[(x, 78, z)] == 'minecraft:oak_planks'
print('PASS: captured failure has four supports and back, missing exactly the rear seat row')

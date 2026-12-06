#!/usr/bin/env python3
"""Read retained per-trial diagnostics, not claimed whole-command totals."""
import hashlib
import gzip
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
FAMILIES = ('build', 'haul', 'mine', 'move-block', 'collect', 'come', 'follow', 'wait', 'give')
FAULTS = ('drop', 'sigkill', 'server-restart')


def collect():
    seen = {}
    files = []
    for path in sorted(ROOT.glob('*.tap*')):
        text = gzip.decompress(path.read_bytes()).decode() if path.suffix == '.gz' else path.read_text()
        baseline = False
        found = []
        for line in text.splitlines():
            match = re.fullmatch(r'\s*# (\{.*\})', line)
            if not match:
                continue
            d = json.loads(match[1])
            if 'fault' not in d:
                continue
            if d['fault'] == 'baseline':
                baseline = True
                continue
            key = (d['kind'], d['fault'], d['trial'])
            assert baseline, ('no successful local baseline', path.name, key)
            assert key not in seen, ('duplicate diagnostic', key)
            assert key[0] in FAMILIES and key[1] in FAULTS and 0 <= key[2] < 20, key
            assert d['signal'] == 'SIGKILL' and d['proof'] is not None, d
            seen[key] = path.name
            found.append(d)
        files.append({'file': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                      'successful_fault_diagnostics': len(found),
                      'whole_command_pass': all(s in text.splitlines() for s in
                          ('# fail 0', '# cancelled 0', '# skipped 0', '# tests 22', '# pass 22')),
                      'tap_summary': text.splitlines()[-9:]})
    groups = [{'family': family, 'fault': fault,
               'successful_trials': [i for i in range(20) if (family, fault, i) in seen],
               'missing_trials': [i for i in range(20) if (family, fault, i) not in seen]}
              for family in FAMILIES for fault in FAULTS]
    return {'source_sha': '91d5dfb354226fd1093732e30942b666038d24a6',
            'required': 540, 'successful_fault_diagnostics': len(seen),
            'groups': groups, 'files': files}


if __name__ == '__main__':
    coverage = collect()
    print(json.dumps(coverage, indent=2))

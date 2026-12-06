#!/usr/bin/env python3
"""Snapshot only fixture log/audit; never copy server configs, tokens or TLS keys."""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time


def capture(state, output, phase):
    output.mkdir(parents=True, exist_ok=True)
    target = Path(tempfile.mkdtemp(prefix=phase + '-', dir=output))
    manifest = {'time_ms': time.time_ns() // 1_000_000, 'phase': phase, 'files': []}
    for name in ('paper.log', 'paper/plugins/CraftmaxAdapter/actions.jsonl'):
        source = state / name
        try:
            # Keep the opened inode through copying, even if the path is replaced.
            with source.open('rb') as incoming:
                stat = os.fstat(incoming.fileno())
                with (target / source.name).open('wb') as outgoing:
                    shutil.copyfileobj(incoming, outgoing)
                manifest['files'].append({'path': name, 'device': stat.st_dev, 'inode': stat.st_ino,
                                          'size_before': stat.st_size, 'size_copied': (target/source.name).stat().st_size})
        except FileNotFoundError:
            manifest['files'].append({'path': name, 'missing': True})
    (target / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    return target


if __name__ == '__main__':
    capture(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])

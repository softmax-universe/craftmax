#!/usr/bin/env python3
"""Measure only same-job minds install overhead, not whole CI/Paper runtime."""
import json
from pathlib import Path
import statistics
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
COMMAND = ['npm', '--prefix', 'minds', 'ci', '--ignore-scripts', '--no-audit', '--no-fund']


def measure(count):
    start = time.perf_counter()
    for _ in range(count):
        subprocess.run(COMMAND, cwd=ROOT, check=True, capture_output=True)
    return time.perf_counter() - start


def main():
    measure(1)  # warm the same package cache for both variants
    samples = {name: [] for name in ('before', 'after')}
    for index in range(5):
        order = [('before', 2), ('after', 1)]
        for name, count in order[::1 if index % 2 == 0 else -1]:
            samples[name].append(measure(count))
    medians = {name: statistics.median(values) for name, values in samples.items()}
    print(json.dumps({
        'scope': 'Local warm-cache paper-smoke minds install sequence only; no Paper/test time or hosted CI speedup claimed',
        'command': COMMAND,
        'before_installs': 2, 'after_installs': 1,
        'seconds': samples, 'median_seconds': medians,
        'median_saved_seconds': medians['before'] - medians['after'],
        'node': subprocess.check_output(['node', '--version'], text=True).strip(),
        'npm': subprocess.check_output(['npm', '--version'], text=True).strip(),
    }, indent=2))


if __name__ == '__main__':
    main()

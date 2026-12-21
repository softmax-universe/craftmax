"""Summarize scanner output without publishing source snippets or matched secrets.

TRIVY must be an installed/pinned executable. Network/database failures fail closed.
"""
import argparse
import json
from pathlib import Path
import os
import subprocess
import sys


def scan(target, *, image=False, secrets_only=False):
    command = [os.environ.get('TRIVY', 'trivy'), 'image' if image else 'fs',
               '--scanners', 'secret' if secrets_only else 'secret,vuln',
               '--format', 'json', '--quiet']
    command += ['--input', str(target)] if image else [str(target)]
    run = subprocess.run(command, capture_output=True, timeout=600)
    if run.returncode:
        raise ValueError('security scanner failed (diagnostics suppressed)')
    report = json.loads(run.stdout)
    # Missing/malformed scanner output is not a clean scan. Trivy can omit Results
    # when it found no supported files, so callers require a typed report/version.
    if not isinstance(report, dict) or type(report.get('SchemaVersion')) is not int:
        raise ValueError('invalid security scanner report')
    results = report.get('Results', [])
    if not isinstance(results, list) or any(not isinstance(r, dict) for r in results):
        raise ValueError('invalid security scanner results')
    secrets = sum(len(r.get('Secrets', [])) for r in results)
    vulns = [v for r in results for v in r.get('Vulnerabilities', [])]
    if secrets:
        raise ValueError('credential material detected (value suppressed)')
    return dict(target='image' if image else 'connector', secrets=secrets,
                vulnerabilities=len(vulns), ids=sorted({v['VulnerabilityID'] for v in vulns}))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', help='docker-save archive; otherwise scan connector source')
    parser.add_argument('--qualification-out', type=Path,
                        help='enforce qualification zero budget, retain private metadata here')
    parser.add_argument('--cache-dir', type=Path, help='private qualification scanner cache')
    args = parser.parse_args()
    if args.qualification_out:
        if not args.image or not args.cache_dir:
            parser.error('qualification requires --image and --cache-dir')
        # Never fall back to the counts-only scan below.
        checker = Path(__file__).resolve().parents[2] / 'scripts' / 'qualification-budget.py'
        return subprocess.run([sys.executable, str(checker), '--image', args.image,
            '--out', str(args.qualification_out), '--cache-dir', str(args.cache_dir),
            '--trivy', os.environ.get('TRIVY', 'trivy')], check=False).returncode
    try:
        print(json.dumps(scan(args.image or 'connector', image=bool(args.image))))
    except Exception:
        parser.exit(1, 'security scanner failed (diagnostics suppressed to avoid credential reflection)\n')
    # All secret findings block. Image OS/fixture vulnerability inventory remains
    # visible, with disposition in ADR-001; dependency audits separately block.
    return 0


if __name__ == '__main__':
    sys.exit(main())

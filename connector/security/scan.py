"""Summarize scanner output without publishing source snippets or matched secrets.

TRIVY must be an installed/pinned executable. Network/database failures fail closed.
Qualification-image vulnerability scans also apply the fail-closed classified budget
(vulnerability_policy.py); source and secrets-only scans are unchanged.
"""
import argparse
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vulnerability_policy import evaluate, load_policy, scanner_provenance  # noqa: E402


class BudgetRejected(ValueError):
    def __init__(self, summary):
        super().__init__('qualification vulnerability budget rejected')
        self.summary = summary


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
    if image and not secrets_only:
        trivy = os.environ.get('TRIVY', 'trivy')
        summary = evaluate(report, load_policy(), scanner_provenance(trivy))
        summary = dict(target='image', **summary)
        if not summary['accepted']:
            raise BudgetRejected(summary)
        return summary
    return dict(target='image' if image else 'connector', secrets=secrets,
                vulnerabilities=len(vulns), ids=sorted({v['VulnerabilityID'] for v in vulns}))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', help='docker-save archive; otherwise scan connector source')
    args = parser.parse_args()
    try:
        print(json.dumps(scan(args.image or 'connector', image=bool(args.image))))
    except BudgetRejected as rejected:
        print(json.dumps(rejected.summary))  # sanitized provenance and counts only
        parser.exit(1, 'qualification vulnerability budget rejected\n')
    except Exception:
        parser.exit(1, 'security scanner failed (diagnostics suppressed to avoid credential reflection)\n')
    # All secret findings block. Image OS/fixture vulnerability inventory remains
    # visible, with disposition in ADR-001; dependency audits separately block.


if __name__ == '__main__':
    main()

"""Summarize scanner output without publishing source snippets or matched secrets.

TRIVY must be an installed/pinned executable. Network/database failures fail closed.
"""
import argparse
import json
import os
import subprocess
import sys

parser = argparse.ArgumentParser()
parser.add_argument('--image', help='docker-save archive; otherwise scan connector source')
args = parser.parse_args()
command = [os.environ.get('TRIVY', 'trivy'), 'image' if args.image else 'fs',
           '--scanners', 'secret,vuln', '--format', 'json', '--quiet']
command += ['--input', args.image] if args.image else ['connector']
run = subprocess.run(command, capture_output=True)
if run.returncode:
    sys.exit('security scanner failed (diagnostics suppressed to avoid credential reflection)')
report = json.loads(run.stdout)
secrets = sum(len(r.get('Secrets', [])) for r in report.get('Results', []))
vulns = [v for r in report.get('Results', []) for v in r.get('Vulnerabilities', [])]
print(json.dumps(dict(target='image' if args.image else 'connector', secrets=secrets,
    vulnerabilities=len(vulns), ids=sorted({v['VulnerabilityID'] for v in vulns}))))
# All secret findings block. Image OS/fixture vulnerability inventory remains
# visible, with disposition in ADR-001; dependency audits separately block.
if secrets:
    sys.exit(1)

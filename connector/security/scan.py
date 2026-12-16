"""Summarize scanner output without publishing source snippets or matched secrets.

TRIVY must be an installed/pinned executable. Network/database failures fail closed.
"""
import argparse
import json
import os
import subprocess


def summarize(raw):
    report = json.loads(raw.decode('utf-8'))
    if (not isinstance(report, dict)
            or type(report.get('SchemaVersion')) is not int
            or report['SchemaVersion'] != 2):
        raise ValueError('invalid scanner report')
    # Trivy omits Results when no supported files are found. A schema marker is
    # still required; an arbitrary empty object is not evidence of a clean scan.
    results = report.get('Results', [])
    if not isinstance(results, list):
        raise ValueError('invalid scanner results')
    secrets = 0
    vulns = []
    for result in results:
        if not isinstance(result, dict):
            raise ValueError('invalid scanner result')
        for field, identity in (('Secrets', 'RuleID'),
                                ('Vulnerabilities', 'VulnerabilityID')):
            findings = result.get(field)
            # Trivy's omitempty arrays may be absent or null, but not another
            # type (even an empty object/string must never count as clean).
            if findings is None:
                continue
            if not isinstance(findings, list):
                raise ValueError('invalid scanner findings')
            for finding in findings:
                if (not isinstance(finding, dict)
                        or not isinstance(finding.get(identity), str)
                        or not finding[identity].strip()):
                    raise ValueError('invalid scanner finding')
            if field == 'Secrets':
                secrets += len(findings)
            else:
                vulns.extend(findings)
    return dict(secrets=secrets, vulnerabilities=len(vulns),
                ids=sorted({v['VulnerabilityID'] for v in vulns}))


def scan(target, *, image=False, secrets_only=False):
    command = [os.environ.get('TRIVY', 'trivy'), 'image' if image else 'fs',
               '--scanners', 'secret' if secrets_only else 'secret,vuln',
               '--format', 'json', '--quiet']
    command += ['--input', str(target)] if image else [str(target)]
    run = subprocess.run(command, capture_output=True, timeout=600)
    if run.returncode:
        raise ValueError('security scanner failed (diagnostics suppressed)')
    summary = summarize(run.stdout)
    if summary['secrets']:
        raise ValueError('credential material detected (value suppressed)')
    return dict(target='image' if image else 'connector', **summary)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', help='docker-save archive; otherwise scan connector source')
    args = parser.parse_args()
    try:
        print(json.dumps(scan(args.image or 'connector', image=bool(args.image))))
    except Exception:
        parser.exit(1, 'security scanner failed (diagnostics suppressed to avoid credential reflection)\n')
    # All secret findings block. Image OS/fixture vulnerability inventory remains
    # visible, with disposition in ADR-001; dependency audits separately block.


if __name__ == '__main__':
    main()

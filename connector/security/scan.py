"""Summarize scanner output without publishing source snippets or matched secrets.

TRIVY must be an installed/pinned executable. Network/database failures fail closed.
"""
import argparse
import json
import os
import subprocess
import sys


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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', help='docker-save archive; otherwise scan connector source')
    args = parser.parse_args()
    command = [os.environ.get('TRIVY', 'trivy'), 'image' if args.image else 'fs',
               '--scanners', 'secret,vuln', '--format', 'json', '--quiet']
    command += ['--input', args.image] if args.image else ['connector']
    try:
        run = subprocess.run(command, capture_output=True)
        if run.returncode:
            raise ValueError('scanner failed')
        summary = summarize(run.stdout)
    except (OSError, ValueError, RecursionError):
        # Do not interpolate exceptions: JSON/Unicode errors can reflect bytes
        # from scanner output, including credential matches or private paths.
        sys.exit('security scanner failed (diagnostics suppressed to avoid credential reflection)')
    print(json.dumps(dict(target='image' if args.image else 'connector', **summary)))
    # All secret findings block. Image OS/fixture vulnerability inventory remains
    # visible, with disposition in ADR-001; dependency audits separately block.
    if summary['secrets']:
        sys.exit(1)


if __name__ == '__main__':
    main()

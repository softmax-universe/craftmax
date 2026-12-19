#!/usr/bin/env python3
"""Fail-closed Trivy qualification gate. Never emit raw scanner diagnostics/secrets."""
import argparse
import collections
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile

SEVERITIES = {'UNKNOWN', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'}
DISPOSITIONS = ('not-reachable', 'fix-unavailable', 'upstream-bundled')
IDENTITY = ('target', 'class', 'type', 'id', 'package', 'version', 'severity')
FINDING_FIELDS = set(IDENTITY) | {'status', 'fixed_version'}
BASE = 'sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070'


def digest(path):
    h = hashlib.sha256()
    with open(path, 'rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(chunk)
    return 'sha256:' + h.hexdigest()


def timestamp(value):
    result = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    if result.tzinfo is None:
        raise ValueError('timestamp requires timezone')
    return result


def require(condition, message):
    if not condition:
        raise ValueError(message)


def classify(report):
    """Project package metadata only; raw Secrets (including matches) never leave here."""
    require(report.get('SchemaVersion') == 2, 'unsupported report schema')
    require(report.get('ArtifactType') == 'container_image', 'not an image scan')
    image = report.get('Metadata', {}).get('ImageID', '')
    require(re.fullmatch(r'sha256:[0-9a-f]{64}', image) is not None, 'missing image identity')
    results = report.get('Results')
    require(isinstance(results, list) and bool(results), 'missing scan results')
    findings, secrets = [], 0
    for result in results:
        secrets += len(result.get('Secrets') or [])
        for vuln in result.get('Vulnerabilities') or []:
            target = result.get('Target')
            # Trivy prefixes OS targets with the caller's archive path. Keep the
            # exact distro identity, independent of the private output directory.
            os_info = report.get('Metadata', {}).get('OS', {})
            if result.get('Class') == 'os-pkgs':
                distro = f"{os_info.get('Family')} {os_info.get('Name')}"
                if isinstance(target, str) and target.endswith(' (' + distro + ')'):
                    target = distro
            row: dict[str, str] = dict(zip(IDENTITY, (target, result.get('Class'),
                result.get('Type'), vuln.get('VulnerabilityID'), vuln.get('PkgName'),
                vuln.get('InstalledVersion'), vuln.get('Severity'))))
            status = vuln.get('Status') or 'unknown'
            fixed = vuln.get('FixedVersion') or ''
            require(all(isinstance(v, str) and v for v in row.values()), 'incomplete finding')
            require(isinstance(status, str) and status and '*' not in status, 'invalid status')
            require(isinstance(fixed, str) and '*' not in fixed, 'invalid fixed_version')
            require(row['severity'] in SEVERITIES, 'unknown severity')
            row['status'] = status
            row['fixed_version'] = fixed
            findings.append(row)
    return image, findings, secrets


def evaluate(evidence, policy, now=None):
    now = now or dt.datetime.now(dt.timezone.utc)
    require(policy.get('schema') == 1 and evidence.get('schema') == 1, 'unsupported gate schema')
    require(policy.get('base_digest') == BASE, 'unreviewed base')
    provenance = evidence['provenance']
    require(provenance['base_digest'] == policy['base_digest'], 'base mismatch')
    for key in ('archive_sha256', 'report_sha256', 'image_id'):
        require(re.fullmatch(r'sha256:[0-9a-f]{64}', provenance[key]) is not None,
                'missing provenance digest')
    scanner = provenance['scanner']
    require(isinstance(scanner['Version'], str) and bool(scanner['Version']), 'missing scanner version')
    require(scanner['Version'] == policy['scanner_version'], 'scanner version changed')
    scanned = timestamp(provenance['scanned_at'])
    require(dt.timedelta(0) <= now - scanned <= dt.timedelta(hours=24), 'stale/future scan')
    for db_name in ('VulnerabilityDB', 'JavaDB'):
        database = scanner[db_name]
        require(type(database['Version']) is int and database['Version'] > 0, 'missing database version')
        updated = timestamp(database['UpdatedAt'])
        downloaded = timestamp(database['DownloadedAt'])
        require(updated <= downloaded <= scanned, 'invalid database chronology')
        require(dt.timedelta(0) <= scanned - updated <= dt.timedelta(hours=24), 'stale database')
        require(timestamp(database['NextUpdate']) > scanned, 'database needs refresh')
    require(type(evidence['secrets']) is int and evidence['secrets'] == 0, 'secret findings block')
    rows = evidence['findings']
    require(isinstance(rows, list), 'missing findings')
    exceptions = {}
    for entry in policy['exceptions']:
        key = tuple(entry[field] for field in IDENTITY)
        require(all(isinstance(v, str) and v for v in key), 'wildcard/incomplete exception')
        require(not any('*' in v for v in key), 'wildcard exception')
        require(key not in exceptions, 'duplicate exception')
        require(entry['disposition'] in DISPOSITIONS, 'invalid disposition')
        for field in ('owner', 'reason'):
            require(isinstance(entry[field], str) and bool(entry[field].strip()), 'unowned/unjustified exception')
        expiry = timestamp(entry['expires'])
        require(now < expiry <= now + dt.timedelta(days=30), 'expired/overlong exception')
        exceptions[key] = entry
    counts, used, blocking = collections.Counter(), set(), 0
    for row in rows:
        require(set(row) == FINDING_FIELDS, 'invalid finding fields')
        key = tuple(row[field] for field in IDENTITY)
        require(all(isinstance(v, str) and v for v in key), 'incomplete finding')
        require(isinstance(row['status'], str) and row['status'] and '*' not in row['status'],
                'invalid status')
        require(isinstance(row['fixed_version'], str) and '*' not in row['fixed_version'],
                'invalid fixed_version')
        require(row['severity'] in SEVERITIES, 'unknown severity')
        entry = exceptions.get(key)
        if entry is None:
            blocking += 1
        else:
            if entry['disposition'] == 'upstream-bundled':
                require(row['class'] == 'lang-pkgs' and row['type'] == 'jar',
                        'upstream-bundled requires a jar finding')
                require(all(entry.get(field) == row[field]
                            for field in ('status', 'fixed_version')),
                        'upstream-bundled fix metadata changed')
            if entry['disposition'] == 'fix-unavailable':
                require(not row['fixed_version'] and row['status'] in {
                    'affected', 'will_not_fix', 'fix_deferred', 'end_of_life'},
                    'fix-unavailable contradicted or unsupported by scanner')
            used.add(key)
            counts[entry['disposition'] + ':' + row['severity']] += 1
    require(used == set(exceptions), 'stale exception absent from scan')
    budgets = policy['budgets']
    expected = {d + ':' + s for d in DISPOSITIONS for s in SEVERITIES}
    require(set(budgets) == expected, 'incomplete classified budget')
    require(all(type(v) is int and v >= 0 for v in budgets.values()), 'invalid budget')
    require(blocking == 0, 'unclassified/blocking vulnerabilities')
    require(all(counts[k] <= budgets[k] for k in expected), 'classified vulnerability budget exceeded')
    return {'qualified': True, 'occurrences': len(rows), 'counts': dict(sorted(counts.items())),
            'secrets': 0, 'provenance': provenance}


def run_json(command):
    result = subprocess.run(command, capture_output=True, check=False,
                            env={k: v for k, v in os.environ.items() if not k.startswith('TRIVY_')})
    require(result.returncode == 0, 'scanner failed; diagnostics suppressed')
    return json.loads(result.stdout)


def archive_identity(image):
    """Read config bytes without extracting archive members onto the filesystem."""
    with tarfile.open(image) as archive:
        manifest_file = archive.extractfile('manifest.json')
        if manifest_file is None:
            raise ValueError('missing docker-save manifest')
        manifests = json.load(manifest_file)
        require(isinstance(manifests, list) and len(manifests) == 1, 'ambiguous archive')
        config_file = archive.extractfile(manifests[0]['Config'])
        if config_file is None:
            raise ValueError('missing image config')
        config_bytes = config_file.read()
        config = json.loads(config_bytes)
        require(config['config']['Labels']['org.craftmax.qualification.base'] == BASE,
                'wrong qualification base label')
        return 'sha256:' + hashlib.sha256(config_bytes).hexdigest()


def scan(image, trivy, cache):
    archive_hash = digest(image)
    expected_image = archive_identity(image)
    # No ignore files, severity filter, ignore-unfixed or suppressed findings.
    # Empty config/ignore paths avoid ambient local suppression policy.
    version = run_json([trivy, '--cache-dir', str(cache), '--version', '--format', 'json'])
    report = run_json([trivy, '--cache-dir', str(cache), 'image', '--config', '/dev/null',
        '--ignorefile', '/dev/null', '--scanners', 'vuln,secret', '--format', 'json',
        '--quiet', '--input', str(image)])
    # Version read after scanning captures newly downloaded database metadata.
    version = run_json([trivy, '--cache-dir', str(cache), '--version', '--format', 'json'])
    image_id, findings, secrets = classify(report)
    require(image_id == expected_image, 'scanner/archive image mismatch')
    require(digest(image) == archive_hash, 'archive changed during scan')
    return {'schema': 1, 'secrets': secrets, 'findings': findings, 'provenance': {
        'base_digest': BASE, 'image_id': image_id, 'archive_sha256': archive_hash,
        'report_sha256': 'sha256:' + hashlib.sha256(json.dumps(report, sort_keys=True).encode()).hexdigest(),
        'scanner': version, 'scanned_at': dt.datetime.now(dt.timezone.utc).isoformat()}}


def zero_policy():
    """Reviewed fail-closed default; no inventory is implicitly grandfathered."""
    return {'schema': 1, 'base_digest': BASE, 'scanner_version': '0.77.0',
            'exceptions': [], 'budgets': {
                d + ':' + s: 0 for d in DISPOSITIONS for s in SEVERITIES}}


def reviewed_policy():
    """Load the checked-in, reviewed fixture policy; never ambient overrides."""
    text = (Path(__file__).resolve().parents[1] / 'demo/qualification-image.md').read_text()
    start = '<!-- qualification-policy:start -->\n```json\n'
    end = '\n```\n<!-- qualification-policy:end -->'
    require(text.count(start) == 1 and text.count(end) == 1, 'missing/ambiguous policy')
    return json.loads(text.split(start, 1)[1].split(end, 1)[0])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--image', type=Path, required=True)
    parser.add_argument('--policy', type=Path, help='explicit reviewed JSON policy; default is the checked-in fixture policy')
    parser.add_argument('--out', type=Path, required=True, help='new private metadata evidence file')
    parser.add_argument('--trivy', default='trivy')
    parser.add_argument('--cache-dir', type=Path, required=True)
    args = parser.parse_args()
    try:
        policy = json.loads(args.policy.read_text()) if args.policy else reviewed_policy()
        evidence = scan(args.image, args.trivy, args.cache_dir)
        # Retain metadata even when the gate fails; never overwrite earlier evidence.
        with os.fdopen(os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600),
                       'w', encoding='utf-8') as stream:
            json.dump(evidence, stream, sort_keys=True, indent=2)
        result = evaluate(evidence, policy)
        print(json.dumps(result, sort_keys=True))
        return 0
    except (ValueError, KeyError, TypeError, OSError, tarfile.TarError):
        # No parser/source/scanner error strings: they may reflect credential material.
        print('qualification budget: UNQUALIFIED; inspect private metadata and prerequisites', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())

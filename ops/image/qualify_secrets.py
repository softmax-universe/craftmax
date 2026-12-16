"""Read-only #45 qualification of an approved saved image and fresh owned mesh.

Inputs are trusted operator artifacts, not enrollment authority. No build, load,
dial, reconnect or deployment occurs. Only digest/count metadata leaves this CLI.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
LOGS = ('events.jsonl', 'actions.jsonl', 'paper.log')
CAPTURE_FILES = (*LOGS, 'summary.json')


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


manifest = load('qualification_manifest', ROOT / 'ops/image/manifest.py')
exact = load('qualification_exact', ROOT / 'connector/security/image_secrets.py')
generic = load('qualification_generic', ROOT / 'connector/security/scan.py')


def sha(path):
    with open(path, 'rb') as stream:
        return 'sha256:' + hashlib.file_digest(stream, 'sha256').hexdigest()


def regular(path, private=False):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
        raise ValueError('owned regular input required')
    if private and (info.st_mode & 0o077 or path.resolve().is_relative_to(ROOT)):
        raise ValueError('external private canary required')
    if info.st_size == 0:
        raise ValueError('empty input')


def canary(path):
    regular(path, private=True)
    if path.stat().st_size > 4096:
        raise ValueError('invalid canary')
    raw = path.read_bytes().removesuffix(b'\n')
    if not re.fullmatch(rb'[A-Za-z0-9_-]{32,128}', raw):
        raise ValueError('generated canary required')
    return raw


def qualify(archive, image_manifest, pin, image_id, capture, capture_pin, old, new):
    paths = [archive, image_manifest, capture / 'qualification.json',
             *(capture / name for name in CAPTURE_FILES)]
    for path in paths:
        regular(path)
    before = [sha(path) for path in paths]
    if manifest.verify(archive, image_manifest, pin) != image_id:
        raise ValueError('wrong image identity')
    values = [canary(old), canary(new)]
    if values[0] == values[1]:
        raise ValueError('distinct canaries required')
    receipt_raw = manifest.bounded(capture / 'qualification.json')
    if manifest.digest(receipt_raw) != capture_pin:
        raise ValueError('wrong capture identity')
    receipt = manifest.decode(receipt_raw)
    if (receipt.get('schema') != 1 or receipt.get('kind') != 'owned-paper-mesh'
            or receipt.get('status') != 'passed'
            or receipt.get('canarySha256') != [manifest.digest(v) for v in values]):
        raise ValueError('wrong mesh/canary identity')
    started, finished = receipt['startedMs'] / 1000, receipt['finishedMs'] / 1000
    now = time.time()
    if not 0 <= now - finished <= 3600 or not 0 < finished - started <= 1800:
        raise ValueError('fresh complete capture required')
    expected_sources = ('connector/index.mjs', 'connector/mesh.mjs',
                        'connector/credentials.mjs', 'connector/paper/mesh.mjs',
                        'connector/paper/verify-mesh.mjs')
    if receipt['sourceSha256'] != {name: sha(ROOT / name) for name in expected_sources}:
        raise ValueError('wrong capture source identity')
    log_hashes = {name: sha(capture / name) for name in CAPTURE_FILES}
    if receipt['files'] != log_hashes:
        raise ValueError('capture incomplete or changed')
    verified = subprocess.run(['node', str(ROOT / 'connector/paper/verify-mesh.mjs'), str(capture)],
                              capture_output=True, timeout=30)
    if verified.returncode:
        raise ValueError('mesh verification failed')
    image_counts = exact.scan_image(archive, values)
    log_counts = {}
    for name in LOGS:
        with (capture / name).open('rb') as stream:
            exact.scan_stream(stream, values)
        log_counts[name] = {'sha256': log_hashes[name], 'bytes': (capture / name).stat().st_size}
    # Scan only explicit inputs. No repository, private canary directory or live
    # server state is handed to the generic scanner; its diagnostics stay private.
    scans = [generic.scan(archive, image=True, secrets_only=True)]
    scans += [generic.scan(capture / name, secrets_only=True) for name in LOGS]
    if before != [sha(path) for path in paths]:
        raise ValueError('inputs changed during scan')
    return dict(schema=1, status='passed', scope='saved-runtime-image-and-owned-paper-mesh-only',
                imageId=image_id, manifestPin=pin, archiveSha256=before[0],
                capturePin=capture_pin, logs=log_counts, image=image_counts,
                genericScans=len(scans), genericFindings=0)


class SafeParser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, 'qualification arguments invalid (details suppressed)\n')


def main():
    parser = SafeParser(description=__doc__)
    for name in ('archive', 'manifest', 'pin', 'image-id', 'capture', 'capture-pin', 'old', 'new'):
        parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    try:
        result = qualify(Path(args.archive), Path(args.manifest), args.pin, args.image_id,
                         Path(args.capture), args.capture_pin, Path(args.old), Path(args.new))
    except Exception:
        # Archive/JSON/scanner/assertion errors can contain canaries or paths.
        parser.exit(1, 'secrecy qualification failed (details suppressed)\n')
    print(json.dumps(result, sort_keys=True))


if __name__ == '__main__':
    main()

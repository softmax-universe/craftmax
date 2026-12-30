#!/usr/bin/env python3
"""Disposable #45 image/log proof. No registry operations; no secret output.

Reuse the existing exact-value scanner, including its streaming byte matcher.
Exit 0 = measured pass, 1 = failure, 2 = Docker unavailable (acceptance OPEN).
--offline exercises the fixture/scanner but never qualifies an image.
"""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'connector/security'))
from image_secrets import scan_image, scan_stream


def digest(data):
    return hashlib.sha256(data).hexdigest()


def tar_bytes(entries):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode='w') as archive:
        for name, data in entries.items():
            item = tarfile.TarInfo(name)
            item.size = len(data)
            archive.addfile(item, io.BytesIO(data))
    return out.getvalue()


def controls(directory, canaries):
    """Synthetic disposable layer/log controls; NOT runtime image evidence."""
    detected = 0
    archive = directory / 'seed.tar'
    for canary in canaries:
        layer = tar_bytes({'seed': b'x' * 65530 + canary})
        archive.write_bytes(tar_bytes({'layer.tar': layer, 'config.json': b'{}',
            'manifest.json': b'[{"Config":"config.json","Layers":["layer.tar"]}]'}))
        try:
            scan_image(archive, [canary])
        except ValueError:
            detected += 1
        else:
            raise RuntimeError('layer control missed')
        try:
            scan_stream(io.BytesIO(b'x' * 65530 + canary), [canary])
        except ValueError:
            detected += 1
        else:
            raise RuntimeError('log control missed')
    archive.unlink()
    return {'seededLayerDetections': detected // 2, 'seededLogDetections': detected // 2}


def prove(engine='docker', offline=False):
    report = {'schema': 1, 'status': 'failed', 'imageId': None, 'commands': []}
    # Record only safe argv, exits and output digests; never subprocess output.
    def run(argv, *, data=None, output=None, env=None, timeout=600):
        try:
            result = subprocess.run(argv, cwd=ROOT, input=data, stdout=output or subprocess.PIPE,
                                    stderr=subprocess.PIPE, env=env, timeout=timeout, check=False)
            row = {'argv': list(map(str, argv)), 'exit': result.returncode,
                   'stdoutSha256': digest(result.stdout or b''), 'stderrSha256': digest(result.stderr)}
            report['commands'].append(row)
            return result
        except (OSError, subprocess.TimeoutExpired):
            report['commands'].append({'argv': list(map(str, argv)), 'exit': None, 'unavailableOrTimeout': True})
            return None

    revision = run(['git', 'rev-parse', 'HEAD'])
    report['sourceRevision'] = revision.stdout.decode().strip() if revision and revision.returncode == 0 else None
    report['sourceHashes'] = {p: digest((ROOT / p).read_bytes()) for p in [
        'ops/image/mesh-secrets.py', 'ops/image/mesh-rotation.mjs',
        'ops/image/context.py', 'ops/image/Dockerfile', 'connector/security/image_secrets.py',
        'connector/test/endpoint.mjs', 'connector/index.mjs', 'connector/mesh.mjs', 'connector/wire-log.mjs']}
    tag = 'craftmax-mesh-proof:' + secrets.token_hex(12)
    container = 'craftmax-mesh-proof-' + secrets.token_hex(12)
    fixture_container = container + '-rotation'
    built = False
    created = False
    fixture_started = False
    code = 1
    # TemporaryDirectory is outside the build context; mode 0700, files 0600.
    with tempfile.TemporaryDirectory(prefix='mesh-proof-') as name:
        directory = Path(name)
        try:
            if directory.is_relative_to(ROOT):
                raise RuntimeError('scratch must be outside checkout')
            canaries = [secrets.token_urlsafe(32).encode() for _ in range(2)]
            for filename, value in zip(['old', 'new'], canaries):
                (directory / filename).write_bytes(value + b'\n')
                (directory / filename).chmod(0o600)
            report['canarySha256'] = [digest(c) for c in canaries]
            report['controls'] = controls(directory, canaries)
            if offline:
                fixture = run(['node', 'ops/image/mesh-rotation.mjs', name], timeout=30)
            else:
                available = run([engine, 'info'], timeout=30)
                if not available or available.returncode:
                    report['status'] = 'unavailable'
                    return report, 2
                context = run(['python3', 'ops/image/context.py'])
                if not context or context.returncode:
                    raise RuntimeError('context failed')
                report['contextSha256'] = digest(context.stdout)
                # Set before build: cleanup also attempts partially completed builds.
                built = True
                build = run([engine, 'build', '-f', 'ops/image/Dockerfile', '--target', 'runtime', '-t', tag, '-'], data=context.stdout)
                if not build or build.returncode:
                    raise RuntimeError('build failed')
                identity = run([engine, 'image', 'inspect', tag, '--format', '{{.Id}}'])
                if not identity or identity.returncode:
                    raise RuntimeError('inspect failed')
                image = identity.stdout.decode().strip()
                if len(image) != 71 or not image.startswith('sha256:') or any(c not in '0123456789abcdef' for c in image[7:]):
                    raise RuntimeError('invalid image ID')
                report['imageId'] = image
                with (directory / 'image.tar').open('wb') as out:
                    saved = run([engine, 'save', image], output=out)
                if not saved or saved.returncode:
                    raise RuntimeError('save failed')
                with (directory / 'image.tar').open('rb') as stream:
                    report['imageArchiveSha256'] = hashlib.file_digest(stream, 'sha256').hexdigest()
                report['layers'] = scan_image(directory / 'image.tar', canaries)
                created = True
                made = run([engine, 'create', '--name', container, image])
                if not made or made.returncode:
                    raise RuntimeError('create failed')
                with (directory / 'final.tar').open('wb') as out:
                    exported = run([engine, 'export', container], output=out)
                if not exported or exported.returncode:
                    raise RuntimeError('export failed')
                final_files = 0
                with tarfile.open(directory / 'final.tar') as archive:
                    for member in archive:
                        if member.isfile():
                            scan_stream(archive.extractfile(member), canaries)
                            final_files += 1
                if not final_files:
                    raise RuntimeError('empty final rootfs')
                report['final'] = {'files': final_files, 'leaks': 0}
                fixture_started = True
                fixture = run([engine, 'run', '--name', fixture_container, '--network', 'none', '--read-only',
                    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', f'{os.getuid()}:{os.getgid()}',
                    '--mount', f'type=bind,src={name},dst=/proof',
                    '--mount', f'type=bind,src={name}/old,dst=/proof/old,readonly',
                    '--mount', f'type=bind,src={name}/new,dst=/proof/new,readonly',
                    '--mount', f'type=bind,src={ROOT}/ops/image/mesh-rotation.mjs,dst=/app/ops/image/mesh-rotation.mjs,readonly',
                    '--mount', f'type=bind,src={ROOT}/connector/test/endpoint.mjs,dst=/app/connector/test/endpoint.mjs,readonly',
                    '--entrypoint', 'node', image, '/app/ops/image/mesh-rotation.mjs', '/proof'], timeout=30)
            if not fixture or fixture.returncode:
                raise RuntimeError('fixture failed')
            expected = {'authenticatedOld': 1, 'authenticatedNew': 1, 'adapterResults': 2, 'cancelled': 0}
            if json.loads(fixture.stdout) != expected:
                raise RuntimeError('fixture evidence invalid')
            report['rotation'] = expected
            # Include real fixture stdout/stderr and both authenticated logs.
            scan_stream(io.BytesIO(fixture.stdout + fixture.stderr), canaries)
            report['logs'] = []
            for filename in ['wire.jsonl', 'events.jsonl']:
                path = directory / filename
                if not path.stat().st_size:
                    raise RuntimeError('empty log')
                with path.open('rb') as stream:
                    scan_stream(stream, canaries)
                report['logs'].append({'name': filename, 'sha256': digest(path.read_bytes()), 'bytes': path.stat().st_size, 'leaks': 0})
            report['status'] = 'offline-only' if offline else 'passed'
            code = 0 if not offline else 2
        except Exception:
            # Assertions/scanner errors/engine diagnostics can contain secret values.
            report['status'] = 'failed'
        finally:
            cleanup = []
            if fixture_started:
                result = run([engine, 'rm', '-f', fixture_container], timeout=30)
                cleanup.append(bool(result and result.returncode == 0))
            if created:
                result = run([engine, 'rm', '-f', container], timeout=30)
                cleanup.append(bool(result and result.returncode == 0))
            if built:
                result = run([engine, 'image', 'rm', '-f', tag], timeout=30)
                cleanup.append(bool(result and result.returncode == 0))
            report['cleanup'] = {'engineResourcesRemoved': all(cleanup)}
            if not all(cleanup):
                report['status'] = 'failed'
                code = 1
    return report, code


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', default=os.environ.get('CONTAINER_ENGINE', 'docker'))
    parser.add_argument('--offline', action='store_true')
    args = parser.parse_args()
    report, code = prove(args.engine, args.offline)
    print(json.dumps(report, indent=2))
    sys.exit(code)

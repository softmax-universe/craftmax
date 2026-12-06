"""Scan Docker-save config and EVERY layer, including deleted lower-layer files.

Use synthetic tokens only for canaries. Never print a matched value or contents.
This exact-value check complements (does not replace) Trivy's generic secret scan.
"""
import argparse
import json
import os
import re
import tarfile

# Broader secret classification belongs to Trivy. PEM-looking binary strings
# alone are not a credential classifier. Exact canaries still match any bytes.
PATTERN = re.compile(rb'(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})')
PRIVATE = {'adapter.token', 'rcon.secret', '.env'}


def scan_stream(stream, canaries):
    overlap = max([256] + [len(c) for c in canaries])
    tail = b''
    while chunk := stream.read(65536):
        data = tail + chunk
        if PATTERN.search(data) or any(c in data for c in canaries):
            raise ValueError('credential material detected (value suppressed)')
        tail = data[-overlap:]


def scan_image(path, canaries=()):
    layers = 0
    files = 0
    with tarfile.open(path) as archive:
        manifest = json.load(archive.extractfile('manifest.json'))
        configs = {m['Config'] for m in manifest}
        layer_names = {p for m in manifest for p in m['Layers']}
        for name in configs:
            scan_stream(archive.extractfile(name), canaries)
        for name in layer_names:
            layers += 1
            with tarfile.open(fileobj=archive.extractfile(name), mode='r|*') as layer:
                for member in layer:
                    if member.name.rsplit('/', 1)[-1] in PRIVATE:
                        raise ValueError('credential file present in layer (path suppressed)')
                    if member.isfile():
                        files += 1
                        scan_stream(layer.extractfile(member), canaries)
    if not layers:
        raise ValueError('no image layers inspected')
    return dict(layers=layers, files=files, configs=len(configs), leaks=0)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('image', help='docker save archive; not an exported flattened rootfs')
    args = parser.parse_args()
    # Optional synthetic canary, never a broker-vended credential.
    canary = os.environ.get('CRAFTMAX_SECRET_CANARY')
    print(json.dumps(scan_image(args.image, [canary.encode()] if canary else [])))

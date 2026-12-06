"""Local docker-save custody, not a publisher signature or registry digest.

Verify the separately approved manifest pin BEFORE loading the archive. Never
extract archive paths or execute a candidate image in order to identify it.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import tarfile

LIMIT = 1024 * 1024
DIGEST = re.compile(r'sha256:[0-9a-f]{64}')


def digest(raw):
    return 'sha256:' + hashlib.sha256(raw).hexdigest()


def unique(pairs):
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError('duplicate JSON key')
        value[key] = item
    return value


def decode(raw):
    return json.loads(raw, object_pairs_hook=unique)


def bounded(path):
    with open(path, 'rb') as stream:
        raw = stream.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError('metadata too large')
    return raw


def archive_identity(path):
    # A whole-archive digest also covers layers, tags and all non-config bytes.
    with open(path, 'rb') as stream:
        archive_hash = 'sha256:' + hashlib.file_digest(stream, 'sha256').hexdigest()
    with tarfile.open(path, 'r:') as archive:
        members = {}
        for member in archive:
            if member.name in members or len(members) >= 100000:
                raise ValueError('duplicate or excessive archive members')
            members[member.name] = member

        def metadata(name):
            member = members[name]
            if not member.isfile() or member.size > LIMIT:
                raise ValueError('metadata must be a bounded regular file')
            stream = archive.extractfile(member)
            if stream is None:
                raise ValueError('missing archive metadata')
            with stream:
                return stream.read(LIMIT + 1)

        entries = decode(metadata('manifest.json'))
        if not isinstance(entries, list) or len(entries) != 1:
            raise ValueError('exactly one saved image required')
        config_name = entries[0]['Config']
        if not isinstance(config_name, str):
            raise ValueError('invalid image config path')
        config_raw = metadata(config_name)
        config_id = digest(config_raw)
        # Docker classic and OCI-backed docker save use these two config paths.
        if config_name not in (config_id[7:] + '.json', 'blobs/sha256/' + config_id[7:]):
            raise ValueError('image config path does not match content digest')
        image_id = config_id
        # The containerd store uses the OCI manifest ID, classic Docker the config
        # ID. Validate index -> manifest -> config; never derive identity from tags.
        if 'index.json' in members:
            index = decode(metadata('index.json'))
            descriptors = index['manifests']
            roots = [d for d in descriptors if 'io.containerd.manifest.subject' not in d.get('annotations', {})]
            if index['schemaVersion'] != 2 or not 1 <= len(descriptors) <= 32 or len(roots) != 1:
                raise ValueError('exactly one OCI image root required')
            image_id = roots[0]['digest']

            visited = 0
            bound_images = set()

            def resolve(descriptor, depth=0, referrer=False):
                nonlocal visited
                visited += 1
                if visited > 128:
                    raise ValueError('excessive OCI descriptors')
                if depth > 4:
                    raise ValueError('excessive OCI index nesting')
                identity = descriptor['digest']
                if not isinstance(identity, str) or not DIGEST.fullmatch(identity):
                    raise ValueError('invalid OCI image digest')
                raw = metadata('blobs/sha256/' + identity[7:])
                image = decode(raw)
                if (digest(raw) != identity or type(descriptor['size']) is not int
                        or descriptor['size'] != len(raw) or image['schemaVersion'] != 2):
                    raise ValueError('inconsistent OCI image descriptor')
                if 'manifests' in image:
                    # BuildKit wraps the runnable image and provenance attestation
                    # in an index. Hash-check every child, but count only manifests
                    # bound to the exact config selected by docker-save metadata.
                    if referrer:
                        raise ValueError('referrer cannot be an image index')
                    children = image['manifests']
                    if not isinstance(children, list) or not 1 <= len(children) <= 32:
                        raise ValueError('invalid OCI index children')
                    return sum(resolve(child, depth + 1) for child in children)
                config = image['config']
                if config['digest'] != config_id:
                    platform = descriptor.get('platform', {})
                    if not referrer and (platform.get('os') != 'unknown' or platform.get('architecture') != 'unknown'):
                        raise ValueError('inconsistent OCI config identity')
                    return 0
                if referrer:
                    raise ValueError('image cannot masquerade as a referrer')
                if config['size'] != len(config_raw):
                    raise ValueError('inconsistent OCI config descriptor')
                bound_images.add(identity)
                return 1

            if resolve(roots[0]) != 1:
                raise ValueError('inconsistent OCI index: exactly one matching image required')
            for descriptor in descriptors:
                if descriptor is roots[0]:
                    continue
                subject = descriptor['annotations']['io.containerd.manifest.subject']
                if subject not in bound_images:
                    raise ValueError('referrer subject is not the saved image')
                resolve(descriptor, referrer=True)
        config = decode(config_raw)['config']
        labels = config['Labels']
        version = dict(version=labels['org.opencontainers.image.version'],
                       interfaceVersion=labels['io.craftmax.interface.version'],
                       scope=labels['io.craftmax.scope'])
        if config['User'] != '10001:10001':
            raise ValueError('unexpected runtime user')
        return dict(formatVersion=1, archiveSha256=archive_hash,
                    imageId=image_id, configSha256=config_id, **version)


def create(archive, manifest, version):
    actual = archive_identity(archive)
    expected = decode(bounded(version))
    if any(actual[key] != expected[key] for key in ('version', 'interfaceVersion', 'scope')):
        raise ValueError('archive version differs from reviewed version stamp')
    raw = (json.dumps(actual, sort_keys=True, indent=2) + '\n').encode()
    # Refuse accidental replacement of an already approved manifest.
    with open(manifest, 'xb') as output:
        output.write(raw)
    return digest(raw)


def verify(archive, manifest, pin):
    if not DIGEST.fullmatch(pin):
        raise ValueError('explicit approved sha256 manifest pin required')
    raw = bounded(manifest)
    if digest(raw) != pin:
        raise ValueError('manifest differs from approved pin')
    value = decode(raw)
    if (not isinstance(value, dict) or type(value.get('formatVersion')) is not int
            or value['formatVersion'] != 1
            or set(value) != {'formatVersion', 'archiveSha256', 'imageId', 'configSha256', 'version', 'interfaceVersion', 'scope'}):
        raise ValueError('unsupported manifest')
    if archive_identity(archive) != value:
        raise ValueError('archive differs from approved manifest')
    return value['imageId']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    for command in ('create', 'verify'):
        sub = commands.add_parser(command)
        sub.add_argument('--archive', required=True)
        sub.add_argument('--manifest', required=True)
        if command == 'create':
            sub.add_argument('--version', default=str(Path(__file__).with_name('version.json')))
        else:
            sub.add_argument('--pin', required=True)
    args = parser.parse_args()
    try:
        if args.command == 'create':
            print(create(args.archive, args.manifest, args.version))
        else:
            print(verify(args.archive, args.manifest, args.pin))
    except (ValueError, KeyError, TypeError, OSError, tarfile.TarError):
        # Never echo untrusted archive strings or private paths.
        parser.exit(1, 'local image manifest validation failed\n')


if __name__ == '__main__':
    main()

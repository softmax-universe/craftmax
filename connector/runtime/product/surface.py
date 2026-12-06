"""Private product-owned binding child. No user-facing config or new authority."""
import argparse
import os
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(ROOT / 'ops/image'))
from service import read_private, open_binding, serve
from contract import parse_json, ContractError


def read_bearer(path):
    value = read_private(path, 4096).removesuffix('\n')
    if not value or any(c.isspace() or ord(c) < 33 or ord(c) == 127 for c in value):
        raise ContractError('INVALID_BEARER_FILE')
    return value


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', required=True)
    parser.add_argument('--provision', action='store_true')
    args = parser.parse_args()
    value = parse_json(read_private(args.config, 65536))
    expected = {'configVersion','interfaceVersion','state','surface','runtime_uid','runtime_pid','servers','bindings','grant_us','minIntervalMs'}
    if set(value) != expected or value['configVersion'] != 1 or value['interfaceVersion'] != '0.1' or os.getuid() == 0:
        raise ValueError('invalid private binding handoff')
    state = Path(value.pop('state'))
    value.pop('configVersion');value.pop('interfaceVersion')
    # These paths came from the validated v2 snapshot, not game/model input.
    value['servers'] = [dict(id=s['id'], url=s['url'], token=read_bearer(s['tokenFile'])) for s in value['servers']]
    binding = open_binding(value, state, create=args.provision)
    try:
        if not args.provision:
            serve(binding, 8080)
    finally:
        binding.close()


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('product binding unavailable', file=sys.stderr)
        sys.exit(1)

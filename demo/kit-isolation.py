"""Qualification preflight: only loopback may be usable, not merely named lo."""
import json
import socket
import subprocess


def validate(interfaces, routes):
    assert any(i['ifname'] == 'lo' and 'LOOPBACK' in i['flags'] for i in interfaces), 'missing loopback'
    for interface in interfaces:
        if interface['ifname'] == 'lo':
            continue
        # Kernels may expose fallback tunnel devices even with --network none.
        # They are harmless only while down, unaddressed and unrouted. The
        # workload has no NET_ADMIN capability to activate them afterward.
        assert 'UP' not in interface['flags'], f'non-loopback interface up: {interface}'
        assert not interface['addr_info'], f'non-loopback address: {interface}'
    assert all(r.get('dev') == 'lo' for r in routes), f'non-loopback route: {routes}'


def ip(*args):
    return json.loads(subprocess.check_output(['ip', '-j', *args], text=True))


def main():
    interfaces = ip('address', 'show')
    routes = ip('-4', 'route', 'show', 'table', 'all') + ip('-6', 'route', 'show', 'table', 'all')
    print('isolation interfaces:', json.dumps(interfaces), flush=True)
    print('isolation routes:', json.dumps(routes), flush=True)
    validate(interfaces, routes)
    with socket.socket() as connection:
        connection.settimeout(1)
        try:
            connection.connect(('192.0.2.1', 443))
        except OSError:
            pass
        else:
            raise SystemExit('external networking unexpectedly available')
    print('isolation PASS: only loopback usable; external connection refused', flush=True)


if __name__ == '__main__':
    main()

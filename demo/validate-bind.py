#!/usr/bin/env python3
"""Fail closed on public/wildcard/off-tailnet binds and malformed whitelists."""
import ipaddress
import re
import subprocess
import sys


def validate(bind, whitelist, tailnet_addresses=()):
    if bind == '127.0.0.1':
        return
    address = ipaddress.ip_address(bind)
    if address.version != 4 or address not in ipaddress.ip_network('100.64.0.0/10'):
        raise ValueError('BIND must be loopback or this host\'s tailscale IPv4 address')
    if bind not in tailnet_addresses:
        raise ValueError('BIND must match tailscale ip -4 on this host')
    names = whitelist.split()
    if not names or any(not re.fullmatch(r'[A-Za-z0-9_]{1,16}', n) for n in names):
        raise ValueError('WHITELIST needs space-separated Minecraft names (1–16 letters/digits/underscores)')


if __name__ == '__main__':
    try:
        bind, whitelist = sys.argv[1:]
        addresses = ()
        if bind != '127.0.0.1':
            result = subprocess.run(['tailscale', 'ip', '-4'], check=True, capture_output=True, text=True, timeout=5)
            addresses = result.stdout.split()
        validate(bind, whitelist, addresses)
    except (ValueError, OSError, subprocess.SubprocessError):
        sys.exit('server.sh: unsafe BIND/WHITELIST; use 127.0.0.1 or this host\'s tailscale IPv4 with explicit Minecraft names')

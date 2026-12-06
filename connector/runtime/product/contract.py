"""Strict, side-effect-free product configuration and journal contracts."""
import hashlib
import ipaddress
import json
import math
from pathlib import Path
import posixpath
import re
from urllib.parse import urlsplit

from jsonschema import Draft202012Validator, ValidationError, validators

MAX_JSON_BYTES = 1024 * 1024


class ContractError(ValueError):
    """Stable machine-readable code; never include input or credentials in text."""

    def __init__(self, code):
        self.code = code
        super().__init__('Contract validation failed.')


def _fail(code):
    raise ContractError(code)


def _pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            _fail('INVALID_JSON')
        result[key] = value
    return result


def _constant(_value):
    _fail('INVALID_JSON')


def parse_json(raw):
    """Parse the already-opened private snapshot, never reopen a mutable path."""
    try:
        if isinstance(raw, str):
            raw = raw.encode('utf-8')
        if len(raw) > MAX_JSON_BYTES:
            _fail('JSON_TOO_LARGE')
        value = json.loads(raw.decode('utf-8'), object_pairs_hook=_pairs, parse_constant=_constant)
        _json_bytes(value)
        return value
    except ContractError:
        raise
    except (ValueError, TypeError, RecursionError, OverflowError):
        raise ContractError('INVALID_JSON') from None


def load_json(path):
    """Read at most 1 MiB of strict UTF-8 JSON; no filesystem custody claims."""
    try:
        with open(path, 'rb') as stream:
            raw = stream.read(MAX_JSON_BYTES + 1)
        if len(raw) > MAX_JSON_BYTES:
            _fail('JSON_TOO_LARGE')
        value = json.loads(raw.decode('utf-8'), object_pairs_hook=_pairs,
                           parse_constant=_constant)
        _json_bytes(value)
        return value
    except ContractError:
        raise
    except (OSError, ValueError, TypeError, RecursionError, OverflowError):
        raise ContractError('INVALID_JSON') from None


def _json_bytes(value):
    """Reject Python-only values, cycles, non-string keys and non-finite floats."""
    def check(item):
        if type(item) is dict:
            for key, child in item.items():
                if type(key) is not str:
                    _fail('INVALID_JSON')
                check(child)
        elif type(item) is list:
            for child in item:
                check(child)
        elif type(item) is float:
            if not math.isfinite(item):
                _fail('INVALID_JSON')
        elif type(item) not in (str, int, bool, type(None)):
            _fail('INVALID_JSON')
    try:
        check(value)
        encoded = json.dumps(value, sort_keys=True, separators=(',', ':'),
                             allow_nan=False).encode('utf-8')
    except (ValueError, TypeError, RecursionError, OverflowError):
        raise ContractError('INVALID_JSON') from None
    if len(encoded) > MAX_JSON_BYTES:
        _fail('JSON_TOO_LARGE')
    return encoded


def _pattern(_validator, pattern, value, _schema):
    # Identifier anchors mean actual end-of-string, not before a final newline.
    strict = pattern[:-1] + r'\Z' if pattern.endswith('$') else pattern
    if type(value) is str and re.search(strict, value) is None:
        yield ValidationError('Invalid string pattern.')


# JSON Schema ordinarily accepts 1.0 as integer; this wire contract does not.
_StrictValidator = validators.extend(
    Draft202012Validator, {'pattern': _pattern},
    type_checker=Draft202012Validator.TYPE_CHECKER.redefine(
        'integer', lambda _checker, value: type(value) is int))


def _validator(filename):
    schema = load_json(Path(__file__).with_name(filename))
    Draft202012Validator.check_schema(schema)
    return _StrictValidator(schema)


_CONFIG = _validator('config-v2.schema.json')
_JOB = _validator('job-v1.schema.json')


def _schema(value, validator, version, expected):
    _json_bytes(value)
    if (type(value) is not dict or type(value.get(version)) is not int
            or value[version] != expected):
        _fail('INVALID_VERSION')
    if not validator.is_valid(value):
        _fail('INVALID_SCHEMA')


def _path(value):
    if (not value.startswith('/') or value.startswith('//')
            or posixpath.normpath(value) != value or '\\' in value
            or any(ord(c) < 32 or ord(c) == 127 for c in value)):
        _fail('INVALID_PATH')


def _url(value, secure, local):
    try:
        if (any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in value)
                or any(c in value for c in ('\\', '?', '#'))):
            _fail('INVALID_URL')
        parts = urlsplit(value)
        host = parts.hostname
        if (parts.scheme not in (secure, local) or not host or not parts.netloc
                or parts.username is not None or parts.password is not None
                or '@' in parts.netloc or '%' in host
                or (parts.port is not None and not 1 <= parts.port <= 65535)
                or parts.netloc.endswith(':')):
            _fail('INVALID_URL')
        try:
            loopback = ipaddress.ip_address(host).is_loopback
        except ValueError:
            loopback = host == 'localhost'
            if not all(c.isascii() and (c.isalnum() or c in '.-') for c in host):
                _fail('INVALID_URL')
        if parts.scheme != secure and not loopback:
            _fail('TLS_REQUIRED')
    except ContractError:
        raise
    except ValueError:
        raise ContractError('INVALID_URL') from None


def _goal(value):
    if value['params']['from'] == value['params']['to']:
        _fail('INVALID_GOAL')


def validate_config(value):
    """Validate without coercion or mutation; return the identical input object."""
    _schema(value, _CONFIG, 'configVersion', 2)
    _goal(value['job'])
    if value['health']['port'] == 8080:
        _fail('RESERVED_HEALTH_PORT')
    _path(value['state'])
    _path(value['recordedModel']['tokenFile'])
    _url(value['recordedModel']['url'], 'https', 'http')
    seen = set()
    for server in value['servers']:
        if server['id'] in seen:
            _fail('DUPLICATE_SERVER')
        seen.add(server['id'])
        _path(server['tokenFile'])
        _url(server['url'], 'wss', 'ws')
    if not {'mc.stop', 'mc.goto', 'mc.dig', 'mc.place', 'mc.reply'} <= set(value['binding']['operations']):
        _fail('MISSING_OPERATIONS')
    if not {'body.appeared', 'body.gone', 'mc.state'} <= set(value['binding']['events']):
        _fail('MISSING_EVENTS')
    return value


def validate_job(value):
    """Check persisted identity/evidence, not its authenticity or resumability."""
    _schema(value, _JOB, 'schemaVersion', 1)
    _goal(value['job'])
    if hashlib.sha256(_json_bytes(value['job'])).hexdigest() != value['goalHash']:
        _fail('GOAL_HASH_MISMATCH')
    logical_ids, wire_ids = set(), set()
    for entry in value['actions']:
        wire = entry['wire']
        action = wire['action']
        if entry['logicalId'] in logical_ids or action['id'] in wire_ids:
            _fail('DUPLICATE_ACTION')
        logical_ids.add(entry['logicalId'])
        wire_ids.add(action['id'])
        if (action['coglet'] != value['authorization']['coglet']
                or wire['grant_epoch'] != value['authorization']['grantEpoch']):
            _fail('ACTION_AUTHORIZATION_MISMATCH')
        outcome = entry['outcome']
        if entry['status'] == 'prepared' and outcome is not None:
            _fail('INVALID_OUTCOME')
        if outcome is not None:
            if (outcome.get('id') != action['id']
                    or outcome.get('correlation_id') != action['correlation_id']):
                _fail('INVALID_OUTCOME')
        success = outcome is not None and outcome.get('status') == 'succeeded'
        if (entry['status'] == 'succeeded') != success:
            _fail('INVALID_OUTCOME')
        if success:
            result = outcome.get('result')
            if (type(result) is not dict or result.get('source') != 'adapter'
                    or type(result.get('result')) is not dict
                    or not result['result'] or result['result'].get('status') != 'done'):
                _fail('INVALID_OUTCOME')
    return value


def require_resume(job, now_us, authenticated_authority=None):
    """Reserved, unconditionally closed until server-owned custody is qualified."""
    raise ContractError('RESUME_AUTHORITY_UNAVAILABLE')

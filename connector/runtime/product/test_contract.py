"""Offline contract tests. No credentials, sockets, recovery, or live runtime."""
import copy
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest

try:
    from .contract import (ContractError, MAX_JSON_BYTES, load_json,
                           require_resume, validate_config, validate_job)
except ImportError:
    from contract import (ContractError, MAX_JSON_BYTES, load_json,
                          require_resume, validate_config, validate_job)

REVISION = 'a95c88151e4b7ad1cbe33f611f37be59cb43a2a1'
COGLET = 'coglet:' + '1' * 64
SURFACE = 'surface:' + '2' * 64
OWNER = 'p_' + '3' * 64


def goal():
    return dict(id='move-1', kind='move-block', params={
        'from': dict(x=0, y=64, z=0), 'to': dict(x=1, y=64, z=0),
        'block': 'minecraft:stone'})


def goal_hash(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True,
                                    separators=(',', ':')).encode()).hexdigest()


def config():
    return dict(configVersion=2, interfaceVersion='0.1', state='/private/state',
                surface=SURFACE, binding=dict(coglet=COGLET, body='h_12345678',
                owner=OWNER, operations=['mc.stop', 'mc.goto', 'mc.dig', 'mc.place', 'mc.reply'],
                events=['body.appeared', 'body.gone', 'mc.state']),
                servers=[dict(id='local', url='ws://127.0.0.1:8000/api',
                              tokenFile='/private/server-token')],
                backend=dict(revision=REVISION),
                recordedModel=dict(url='https://model.example/api',
                                   tokenFile='/private/model-token'),
                limits=dict(grantUs=1000000, minIntervalMs=1,
                            actionDeadlineUs=2000000, shutdownMs=100),
                health=dict(port=8001), job=goal())


def action():
    return dict(logicalId='dig-1', wire=dict(grant_epoch=1, action=dict(
        id='a' * 32, coglet=COGLET, capability='mc.dig', args={}, deadline=100,
        correlation_id='e' * 32)), status='prepared', outcome=None)


def job():
    return dict(schemaVersion=1, job=goal(), goalHash=goal_hash(goal()), memory={},
                actions=[action()], status='running', authorization=dict(
                    owner=OWNER, body='h_12345678', coglet=COGLET, surface=SURFACE,
                    session='b' * 32, grantEpoch=1, backendRevision=REVISION,
                    routeEpoch='route-1'), audit=dict(sourceHash='c' * 64,
                    configHash='d' * 64), resumeAuthority=None)


def outcome():
    return dict(id='a' * 32, correlation_id='e' * 32, status='succeeded',
                result=dict(source='adapter', result=dict(status='done')))


def authority():
    return dict(producer='server', claimRevision='claim', custodyRevision='296',
                resources=[dict(identity='block:0:64:0', aliases=[])],
                authenticated=True, observedAtUs=1, expiresAtUs=1000)


def set_at(value, path, replacement):
    parent = value
    for key in path[:-1]:
        parent = parent[key]
    parent[path[-1]] = replacement


class ContractTests(unittest.TestCase):
    def test_actual_wire_identifiers_not_uuid_owner_assumptions(self):
        value = config()
        value['binding']['body'] = 'h_391d2b65-1595-4100-acc5-4de44947758b'
        value['binding']['owner'] = 'p_' + 'f' * 64
        self.assertIs(validate_config(value), value)
        for key, invalid in [('body', 'h_'+'a'*71), ('owner', '00000000-0000-0000-0000-000000000001')]:
            changed = copy.deepcopy(value)
            changed['binding'][key] = invalid
            self.rejected(validate_config, changed)

    def rejected(self, validator, value, code=None):
        with self.assertRaises(ContractError) as caught:
            validator(value)
        self.assertEqual(str(caught.exception), 'Contract validation failed.')
        if code:
            self.assertEqual(caught.exception.code, code)
        return caught.exception

    def test_valid_inputs_return_identity_without_mutation(self):
        for factory, validator in [(config, validate_config), (job, validate_job)]:
            value = factory()
            before = copy.deepcopy(value)
            self.assertIs(validator(value), value)
            self.assertEqual(before, value)

    def test_versions_no_boolean_float_or_coercion(self):
        for factory, validator, key in [(config, validate_config, 'configVersion'),
                                         (job, validate_job, 'schemaVersion')]:
            for version in [True, False, '1', '2', 1.0, 2.0, 0, 3, None]:
                with self.subTest(key=key, version=version):
                    value = factory()
                    value[key] = version
                    self.rejected(validator, value, 'INVALID_VERSION')

    def test_unknown_closed_nested_fields(self):
        paths = [(), ('binding',), ('servers', 0), ('backend',),
                 ('recordedModel',), ('limits',), ('health',), ('job',),
                 ('job', 'params'), ('job', 'params', 'from'),
                 ('job', 'params', 'to')]
        for path in paths:
            with self.subTest(path=path):
                value = config()
                nested = value
                for key in path:
                    nested = nested[key]
                nested['unexpected'] = 'secret-never-in-errors'
                self.rejected(validate_config, value, 'INVALID_SCHEMA')
        paths = [(), ('job',), ('job', 'params'), ('job', 'params', 'from'),
                 ('job', 'params', 'to'), ('authorization',), ('audit',),
                 ('actions', 0), ('actions', 0, 'wire'),
                 ('actions', 0, 'wire', 'action'), ('resumeAuthority',),
                 ('resumeAuthority', 'resources', 0)]
        for path in paths:
            with self.subTest(path=path):
                value = job()
                value['resumeAuthority'] = authority()
                nested = value
                for key in path:
                    nested = nested[key]
                nested['unexpected'] = True
                self.rejected(validate_job, value, 'INVALID_SCHEMA')

    def test_required_fields(self):
        for factory, validator in [(config, validate_config), (job, validate_job)]:
            for key in factory():
                with self.subTest(factory=factory.__name__, key=key):
                    value = factory()
                    del value[key]
                    self.rejected(validator, value)

    def test_integer_fields_reject_bools_strings_and_floats(self):
        groups = [(config, validate_config, [ ('limits', 'grantUs'),
                   ('limits', 'minIntervalMs'), ('limits', 'actionDeadlineUs'),
                   ('limits', 'shutdownMs'), ('health', 'port'),
                   ('job', 'params', 'from', 'x')]),
                  (job, validate_job, [('authorization', 'grantEpoch'),
                   ('actions', 0, 'wire', 'grant_epoch'),
                   ('actions', 0, 'wire', 'action', 'deadline')])]
        for factory, validator, paths in groups:
            for path in paths:
                for bad in [True, False, '1000000', 1000000.0, None]:
                    with self.subTest(path=path, bad=bad):
                        value = factory()
                        set_at(value, path, bad)
                        self.rejected(validator, value)

    def test_action_deadline_requires_wire_rounding_margin(self):
        value = config()
        value['limits']['actionDeadlineUs'] = 1000000
        self.rejected(validate_config, value, 'INVALID_SCHEMA')
        value['limits']['actionDeadlineUs'] = 2000000
        self.assertIs(validate_config(value), value)

    def test_bounds_and_exact_backend(self):
        for path, bad in [(('health', 'port'), 1023), (('health', 'port'), 65536),
                          (('limits', 'shutdownMs'), 5001),
                          (('job', 'params', 'from', 'x'), 30000001),
                          (('backend', 'revision'), '0' * 40),
                          (('binding', 'coglet'), COGLET + '\n')]:
            value = config()
            set_at(value, path, bad)
            self.rejected(validate_config, value)
        value = job()
        value['authorization']['backendRevision'] = '0' * 40
        self.rejected(validate_job, value)

    def test_canonical_absolute_paths(self):
        for path in [('state',), ('servers', 0, 'tokenFile'),
                     ('recordedModel', 'tokenFile')]:
            for bad in ['relative', '', '//private/a', '/private/../a',
                        '/private/./a', '/private//a', '/private/a/',
                        '/private/a\x00', '/private/a\n', '/private\\a']:
                with self.subTest(path=path, bad=bad):
                    value = config()
                    set_at(value, path, bad)
                    self.rejected(validate_config, value)

    def test_url_rejections(self):
        for path, scheme in [(('servers', 0, 'url'), 'wss'),
                             (('recordedModel', 'url'), 'https')]:
            for bad in ['file:///private/a', 'ftp://host/a', scheme + '://',
                        scheme + '://user:secret@example.com/a',
                        scheme + '://example.com/a?', scheme + '://example.com/a#',
                        scheme + '://example.com/a?q=secret',
                        scheme + '://example.com/a#secret',
                        scheme + '://example.com:bad', scheme + '://example.com:0',
                        scheme + '://example.com:65536', scheme + '://example.com:',
                        scheme + '://example.com/\n', scheme + '://example.com\\a',
                        scheme + '://%6cocalhost/a', scheme + '://[broken/a']:
                with self.subTest(path=path, bad=bad):
                    value = config()
                    set_at(value, path, bad)
                    self.rejected(validate_config, value)
        for bad in ['ws://example.com', 'ws://localhost.evil', 'ws://192.168.1.2',
                    'ws://0.0.0.0', 'ws://127.1', 'ws://2130706433']:
            value = config()
            value['servers'][0]['url'] = bad
            self.rejected(validate_config, value, 'TLS_REQUIRED')
        value = config()
        value['recordedModel']['url'] = 'http://example.com'
        self.rejected(validate_config, value, 'TLS_REQUIRED')

    def test_loopback_and_secure_urls(self):
        for host in ['localhost', '127.0.0.1', '127.0.0.2', '[::1]']:
            value = config()
            value['servers'][0]['url'] = 'ws://' + host + ':8080/api'
            value['recordedModel']['url'] = 'http://' + host + ':8081/api'
            validate_config(value)
        value = config()
        value['servers'][0]['url'] = 'wss://remote.example/api'
        validate_config(value)

    def test_duplicate_servers_and_required_binding(self):
        value = config()
        value['servers'].append(copy.deepcopy(value['servers'][0]))
        self.rejected(validate_config, value, 'DUPLICATE_SERVER')
        for field in ['operations', 'events']:
            for missing in config()['binding'][field]:
                value = config()
                value['binding'][field].remove(missing)
                self.rejected(validate_config, value)
        value = config()
        value['binding']['operations'].append('mc.stop')
        self.rejected(validate_config, value)

    def test_distinct_goal_coordinates(self):
        for factory, validator in [(config, validate_config), (job, validate_job)]:
            value = factory()
            value['job']['params']['to'] = copy.deepcopy(value['job']['params']['from'])
            if 'goalHash' in value:
                value['goalHash'] = goal_hash(value['job'])
            self.rejected(validator, value, 'INVALID_GOAL')

    def test_goal_hash_covers_all_goal_identity(self):
        for path, replacement in [(('id',), 'changed'),
                                  (('params', 'from', 'x'), 2),
                                  (('params', 'to', 'z'), 3),
                                  (('params', 'block'), 'minecraft:dirt')]:
            value = job()
            set_at(value['job'], path, replacement)
            self.rejected(validate_job, value, 'GOAL_HASH_MISMATCH')
        value = job()
        value['goalHash'] = hashlib.sha256(json.dumps(value['job']).encode()).hexdigest()
        self.rejected(validate_job, value, 'GOAL_HASH_MISMATCH')
        value = job()
        value['job'] = dict(reversed(list(value['job'].items())))
        validate_job(value)

    def test_action_identity_and_authorization(self):
        for duplicate in ['logical', 'wire']:
            value = job()
            second = copy.deepcopy(value['actions'][0])
            if duplicate == 'logical':
                second['wire']['action']['id'] = 'e' * 32
            else:
                second['logicalId'] = 'different'
            value['actions'].append(second)
            self.rejected(validate_job, value, 'DUPLICATE_ACTION')
        for path, replacement in [(('wire', 'grant_epoch'), 2),
                                  (('wire', 'action', 'coglet'), 'coglet:' + 'f' * 64)]:
            value = job()
            set_at(value['actions'][0], path, replacement)
            self.rejected(validate_job, value, 'ACTION_AUTHORIZATION_MISMATCH')
        value = job()
        value['actions'][0].update(status='succeeded', outcome=outcome())
        validate_job(value)
        for field, replacement in [('id', 'f' * 32), ('correlation_id', 'f' * 32)]:
            changed = copy.deepcopy(value)
            changed['actions'][0]['wire']['action'][field] = replacement
            self.rejected(validate_job, changed, 'INVALID_OUTCOME')

    def test_no_success_promotion(self):
        for status in ['prepared', 'failed', 'uncertain']:
            value = job()
            value['actions'][0].update(status=status, outcome=outcome())
            self.rejected(validate_job, value, 'INVALID_OUTCOME')
        for bad in [None, {}, dict(accepted=True), dict(status='succeeded'),
                    dict(outcome(), status='failed'), dict(outcome(), result={}),
                    dict(outcome(), result=dict(source='adapter', result={})),
                    dict(outcome(), result=dict(source='model', result=dict(status='done'))),
                    dict(outcome(), result=dict(source='adapter', result=dict(status='accepted'))),
                    dict(outcome(), id='f' * 32), dict(outcome(), correlation_id='forged')]:
            with self.subTest(bad=bad):
                value = job()
                value['actions'][0].update(status='succeeded', outcome=bad)
                self.rejected(validate_job, value, 'INVALID_OUTCOME')
        value = job()
        value['actions'][0]['outcome'] = dict(outcome(), status='failed')
        self.rejected(validate_job, value, 'INVALID_OUTCOME')
        value['actions'][0]['status'] = 'failed'
        validate_job(value)

    def test_resume_always_closed_even_with_forged_authority(self):
        value = job()
        value['resumeAuthority'] = authority()
        validate_job(value)  # Shape validation never confers authenticity.
        for supplied in [None, True, authority(), {'authenticated': True}, object()]:
            for now in [None, True, 0, 50, 1001]:
                with self.subTest(supplied=supplied, now=now):
                    self.rejected(lambda v: require_resume(v, now, supplied), value,
                                  'RESUME_AUTHORITY_UNAVAILABLE')
        self.rejected(lambda v: require_resume(v, 50), None,
                      'RESUME_AUTHORITY_UNAVAILABLE')
        value['resumeAuthority']['observedAtUs'] = True
        self.rejected(validate_job, value)

    def test_json_only_python_values_and_finiteness(self):
        for bad in [float('nan'), float('inf'), float('-inf'), (1,), {1: 'bad'}, object()]:
            value = job()
            value['memory']['bad'] = bad
            self.rejected(validate_job, value)
        value = job()
        value['memory']['self'] = value
        self.rejected(validate_job, value)

    def test_json_loader_strict_duplicates_nonfinite_utf8_and_size(self):
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as tmp:
            path = Path(tmp) / 'document.json'
            for raw in [b'{"a":1,"a":2}', b'{"nested":{"a":1,"a":2}}',
                        b'{"a":1,"\\u0061":2}', b'NaN', b'Infinity', b'-Infinity',
                        b'{"x":1e999}', b'\xff', b'{} trailing', b'\xef\xbb\xbf{}',
                        b'{', b'[' * 2000 + b']' * 2000]:
                with self.subTest(raw=raw[:50]):
                    path.write_bytes(raw)
                    self.rejected(load_json, path, 'INVALID_JSON')
            path.write_bytes(b' ' * (MAX_JSON_BYTES - 2) + b'{}')
            self.assertEqual(load_json(path), {})
            path.write_bytes(b' ' * (MAX_JSON_BYTES - 1) + b'{}')
            self.rejected(load_json, path, 'JSON_TOO_LARGE')
            path.write_text(json.dumps(config()), encoding='utf-8')
            validate_config(load_json(path))
            self.rejected(load_json, Path(tmp) / 'nonexistent-secret-name', 'INVALID_JSON')

    def test_in_memory_size_bound(self):
        value = job()
        value['memory']['large'] = 'x' * MAX_JSON_BYTES
        self.rejected(validate_job, value, 'JSON_TOO_LARGE')


if __name__ == '__main__':
    unittest.main()

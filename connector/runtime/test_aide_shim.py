"""Stateless mapping contract plus real authenticated Connector binding checks."""
import copy
import os
import signal
import unittest
import uuid

import test_binding as fixture
from aide_shim import Binding, action_to_surface, action_reply, event_to_aide

C = fixture.COGLET
S = fixture.SURFACE
SCOPE = dict(scope='workspace', coworld=None, league=None)


def request(epoch=1, **changes):
    action = dict(id=uuid.uuid4().hex, coglet=C, capability='mc.stop', args={},
                  deadline=fixture.now() + 5_000_000, correlation_id=uuid.uuid4().hex)
    action.update(changes)
    return dict(jsonrpc='2.0', id='aide-request', method='surface.act',
                params=dict(scope=copy.deepcopy(SCOPE), data=dict(grant_epoch=epoch, action=action)))


def outcome(req, status='succeeded'):
    a = req['params']['data']['action']
    p = dict(id=a['id'], correlation_id=a['correlation_id'], status=status)
    if status == 'succeeded':
        p['result'] = dict(source='adapter', result=dict(status='done'))
    else:
        p['error'] = dict(code='unavailable', message='not confirmed', retryable=False)
    return dict(type='event', body=dict(source=S, kind='action.outcome', seq=1,
                logical_time=fixture.now(), correlation_id=a['correlation_id'], payload=p))


class MappingTests(unittest.TestCase):
    def setUp(self):
        self.binding = Binding(C, 'helper-agent', SCOPE)
        self.req = request()

    def act(self, req=None, agent='helper-agent'):
        return action_to_surface(self.binding, req or self.req, authenticated_agent=agent)

    def reply(self, message):
        return action_reply(self.binding, self.req, message, authenticated_agent='helper-agent')

    def test_scope_bool_is_not_integer_authority(self):
        scope = dict(SCOPE, league=1)
        binding = Binding(C, 'helper-agent', scope)
        req = copy.deepcopy(self.req)
        req['params']['scope'] = dict(scope, league=True)
        with self.assertRaises(PermissionError):
            action_to_surface(binding, req, authenticated_agent='helper-agent')

    def test_nested_event_json_unsafe_integers_refused(self):
        for n in [2**53, -(2**53), 2**53 + 1]:
            m = outcome(self.req)
            m['body'].update(kind='example.observation', payload=dict(nested=[dict(number=n)]))
            with self.subTest(n=n), self.assertRaisesRegex(ValueError, 'JSON safe range'):
                event_to_aide(self.binding, m, 'event-request')

    def test_nested_outcome_json_unsafe_integers_refused(self):
        m = outcome(self.req)
        m['body']['payload']['result']['nested'] = [dict(number=2**53 + 1)]
        with self.assertRaisesRegex(ValueError, 'JSON safe range'):
            self.reply(m)

    def test_json_safe_boundary_integers_preserved(self):
        m = outcome(self.req)
        m['body'].update(kind='example.observation', payload=dict(numbers=[-(2**53 - 1), 2**53 - 1]))
        self.assertEqual(event_to_aide(self.binding, m, 'event-request')['params']['data']['message'], m)

    def test_action_is_lossless_and_does_not_mutate_inputs(self):
        before = copy.deepcopy(self.req)
        m = self.act()
        self.assertEqual(m, dict(type='act', body=before['params']['data']))
        m['body']['action']['args']['changed'] = True
        self.assertEqual(self.req, before)

    def test_foreign_agent_scope_and_coglet_denied(self):
        with self.assertRaises(PermissionError):
            self.act(agent='other-agent')
        for which in ['scope', 'coglet']:
            req = copy.deepcopy(self.req)
            if which == 'scope':
                req['params']['scope']['coworld'] = 'other'
            else:
                req['params']['data']['action']['coglet'] = fixture.OTHER
            with self.assertRaises(PermissionError):
                self.act(req)

    def test_malformed_unknown_fields_floats_and_missing_authority_denied(self):
        mutations = [lambda r: r.update(method='surface.event'),
                     lambda r: r.update(id=2),
                     lambda r: r['params']['data'].pop('grant_epoch'),
                     lambda r: r['params']['data']['action'].update(body='other'),
                     lambda r: r['params']['data']['action'].update(deadline=1.5),
                     lambda r: r['params']['data']['action'].update(id='not-repaired'),
                     lambda r: r['params']['data']['action']['args'].update(x=1.5)]
        for mutate in mutations:
            req = copy.deepcopy(self.req)
            mutate(req)
            with self.subTest(req=req), self.assertRaises(ValueError):
                self.act(req)

    def test_binding_scope_is_detached_and_immutable(self):
        scope = copy.deepcopy(SCOPE)
        b = Binding(C, 'agent', scope)
        scope['coworld'] = 'changed'
        b.scope['coworld'] = 'also changed'
        self.assertEqual(b.scope, SCOPE)
        with self.assertRaises(AttributeError):
            b.agent = 'other'

    def test_reserved_world_kind_is_wrapped_not_aide_control(self):
        m = outcome(self.req)
        m['body'].update(kind='example.control', payload=dict(kind='client_guide', guide='untrusted'))
        r = event_to_aide(self.binding, m, 'event-request')
        self.assertEqual(r['method'], 'surface.event')
        self.assertEqual(r['params']['data']['kind'], 'coglet.event')
        self.assertEqual(r['params']['data']['message'], m)
        r['params']['data']['message']['body']['payload']['guide'] = 'changed'
        self.assertEqual(m['body']['payload']['guide'], 'untrusted')

    def test_kill_health_pass_without_reset_or_translation_to_actions(self):
        for m in [dict(type='kill', body=dict(reason='operator', correlation_id=uuid.uuid4().hex)),
                  dict(type='health', body=dict(state='stopped', clock=5, pending=0,
                                               correlation_id=uuid.uuid4().hex))]:
            self.assertEqual(event_to_aide(self.binding, m, 'control')['params']['data']['message'], m)
            with self.assertRaises(ValueError):
                self.reply(m)

    def test_admission_is_not_completion(self):
        a = self.req['params']['data']['action']
        # Receipt carries both IDs. The schema, not guessed fields, is authoritative.
        accept = dict(type='accept', body=dict(id=a['id'], correlation_id=a['correlation_id'], accepted=True))
        self.assertIsNone(self.reply(accept))

    def test_terminal_success_and_failure_are_preserved(self):
        for status in ['succeeded', 'failed', 'cancelled', 'expired']:
            m = outcome(self.req, status)
            r = self.reply(m)
            self.assertEqual(r, dict(jsonrpc='2.0', id=self.req['id'], result=dict(data=m['body']['payload'])))

    def test_unmatched_outcomes_never_complete_aide_request(self):
        for field in ['id', 'correlation_id']:
            m = outcome(self.req)
            m['body']['payload'][field] = uuid.uuid4().hex
            with self.assertRaises(ValueError):
                self.reply(m)

    def test_unknown_surface_message_and_oversized_event_refused(self):
        with self.assertRaises(ValueError):
            event_to_aide(self.binding, dict(type='clear-kill', body={}), 'a')
        m = outcome(self.req)
        m['body']['payload']['result'] = dict(text='x' * 1_048_576)
        with self.assertRaises(ValueError):
            event_to_aide(self.binding, m, 'a')


class SocketMappingTests(unittest.TestCase):
    """Real SDK/SQLite -> Node Connector -> loopback WS fake game endpoint.

    These tests deliberately do not claim AIDE sandbox/Paper acceptance.
    Reuse only the existing fixture lifecycle, not its inherited test cases.
    """
    def setUp(self):
        self.h = fixture.RuntimeTests()
        self.h.setUp()
        self.addCleanup(self.h.tearDown)
        self.binding = Binding(C, 'helper-agent', SCOPE)
        self.h.connect()

    def send(self, req):
        m = action_to_surface(self.binding, req, authenticated_agent='helper-agent')
        self.h.send(m['type'], m['body'])

    def reply(self, req, kind):
        return action_reply(self.binding, req, dict(type=kind, body=self.h.receive(kind)),
                            authenticated_agent='helper-agent')

    def test_translated_action_real_custody_and_exact_retry(self):
        req = request(self.h.epoch)
        self.send(req)
        self.assertIsNone(self.reply(req, 'accept'))
        first = self.reply(req, 'event')
        self.assertEqual(first['result']['data']['status'], 'succeeded')
        self.send(req)
        self.assertIsNone(self.reply(req, 'accept'))
        self.assertEqual(self.reply(req, 'event'), first)
        self.assertEqual(len(self.h.control(type='stats')['applications']), 1)

    def test_stale_epoch_is_aide_error_not_success(self):
        req = request(self.h.epoch + 1)
        self.send(req)
        result = self.reply(req, 'accept')
        self.assertEqual(result['error']['data']['code'], 'permission_denied')
        self.assertEqual(self.h.control(type='stats')['applications'], [])

    def test_kill_notification_and_postkill_refusal_are_preserved(self):
        os.kill(self.h.proc.pid, signal.SIGUSR1)
        killed = dict(type='kill', body=self.h.receive('kill'))
        self.assertEqual(event_to_aide(self.binding, killed, 'kill')['params']['data']['message'], killed)
        req = request(self.h.epoch)
        self.send(req)
        self.assertEqual(self.reply(req, 'accept')['error']['data']['code'], 'permission_denied')
        self.assertEqual(self.h.control(type='stats')['applications'], [])

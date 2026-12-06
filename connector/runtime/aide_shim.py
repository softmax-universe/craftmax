"""Stateless AIDE/surface-0.1 translation. No transport, authority or helper logic.

The supervisor supplies an authenticated agent identity and a one-agent binding.
The transport owner keeps negotiation, grants, pending RPCs and kill state. AIDE
surface.event acknowledgement is NOT action completion. See aide-shim.md.
"""
from dataclasses import dataclass
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / 'vendor'))
from coglet_surface.codec import encode_profile, decode_profile, validate
from coglet_surface.surface import wire_schema

MAX_MESSAGE = 1_048_576


def snapshot(value):
    """Validate without coercion and detach caller-owned mutable values."""
    raw = encode_profile(value)
    if len(raw) > MAX_MESSAGE:
        raise ValueError('surface frame limit')
    copy = decode_profile(raw)
    def json_safe(value):
        if type(value) is int and not -(2**53 - 1) <= value <= 2**53 - 1:
            raise ValueError('integer outside AIDE JSON safe range')
        if isinstance(value, dict):
            for k, v in value.items():
                json_safe(k)
                json_safe(v)
        elif isinstance(value, list):
            for v in value:
                json_safe(v)
    json_safe(copy)
    return copy


def wire(message):
    copy = snapshot(message)
    validate('surface::surface-message', copy, wire_schema('0.1'))
    return copy


def rpc(request):
    if (type(request) is not dict or set(request) != {'jsonrpc', 'id', 'method', 'params'}
            or request['jsonrpc'] != '2.0' or request['method'] != 'surface.act'
            or type(request['id']) is not str or not request['id']
            or type(request['params']) is not dict
            or set(request['params']) != {'scope', 'data'}):
        raise ValueError('expected AIDE surface.act request with text id')
    return snapshot(request)


@dataclass(frozen=True, init=False)
class Binding:
    """One trusted supervisor mapping, never taken from a world event/action."""
    coglet: str
    agent: str
    _scope: bytes

    def __init__(self, coglet, agent, scope):
        validate('common::coglet-id', coglet)
        if type(agent) is not str or not agent or len(agent.encode()) > 128:
            raise ValueError('explicit bounded agent identity required')
        if type(scope) is not dict:
            raise ValueError('explicit AIDE scope required')
        object.__setattr__(self, 'coglet', coglet)
        object.__setattr__(self, 'agent', agent)
        object.__setattr__(self, '_scope', encode_profile(snapshot(scope)))

    @property
    def scope(self):
        return decode_profile(self._scope)

    def authorize(self, request, authenticated_agent):
        request = rpc(request)
        if authenticated_agent != self.agent or encode_profile(request['params']['scope']) != self._scope:
            raise PermissionError('agent/scope not enrolled')
        return request


def event_to_aide(binding, message, request_id):
    """Forward the complete surface envelope under a non-reserved AIDE kind.

    The caller must already authenticate this per-helper surface, check its
    current grants/epoch/sequence and latch kill BEFORE scheduling this RPC.
    Capabilities/grants are forwarded as control input, not installed by AIDE.
    """
    message = wire(message)
    if message['type'] not in {'event', 'kill', 'health', 'capabilities', 'grants'}:
        raise ValueError('not a surface event/control message')
    if type(request_id) is not str or not request_id:
        raise ValueError('explicit request id required')
    return snapshot(dict(jsonrpc='2.0', id=request_id, method='surface.event',
                         params=dict(scope=binding.scope, data=dict(
                             kind='coglet.' + message['type'], agent=binding.agent,
                             message=message))))


def action_to_surface(binding, request, *, authenticated_agent):
    """No ID/epoch/deadline/argument rewriting and no retry or default grant."""
    request = binding.authorize(request, authenticated_agent)
    message = wire(dict(type='act', body=request['params']['data']))
    if message['body']['action']['coglet'] != binding.coglet:
        raise PermissionError('action coglet not enrolled')
    return message


def action_reply(binding, request, message, *, authenticated_agent):
    """Return None for admission; return AIDE's reply only for refusal/outcome.

    The host retains the original request until a matched terminal result, never
    returning admission or surface.event acknowledgement as world success.
    """
    request = binding.authorize(request, authenticated_agent)
    action = action_to_surface(binding, request, authenticated_agent=authenticated_agent)['body']['action']
    message = wire(message)
    body = message['body']
    if message['type'] == 'accept':
        if body['id'] != action['id'] or body['correlation_id'] != action['correlation_id']:
            raise ValueError('unmatched admission')
        if body['accepted']:
            return None
        return snapshot(dict(jsonrpc='2.0', id=request['id'], error=dict(
            code=-32000, message='surface action rejected', data=body['error'])))
    if message['type'] != 'event' or body['kind'] != 'action.outcome':
        raise ValueError('expected terminal action.outcome')
    outcome = body['payload']
    validate('common::action-outcome', outcome)
    if (outcome['id'] != action['id']
            or outcome['correlation_id'] != action['correlation_id']
            or body['correlation_id'] != action['correlation_id']):
        raise ValueError('unmatched terminal action')
    return snapshot(dict(jsonrpc='2.0', id=request['id'], result=dict(data=outcome)))

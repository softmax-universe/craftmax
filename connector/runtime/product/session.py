"""AIDE-neutral, live-only owner of the authenticated surface SDK socket.

One enrolled coglet, absolute monotonic grants, bounded pending actions and
raw surface JSONL controls. No scope translation, retry or reconnect queue.
"""
import asyncio
import json
import socket
import struct
import time
import uuid

from pathlib import Path
import sys

# The SDK dependency is explicit; importing a historical shim is not bootstrap.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'vendor'))
from coglet_surface.codec import encode_profile, decode_profile, validate
from coglet_surface.surface import wire_schema
from coglet_surface.transport import frame

MAX_MESSAGE = 1_048_576


def snapshot(value):
    """Validate the CBOR/JSON integer profile and detach caller-owned values."""
    raw = encode_profile(value)
    if len(raw) > MAX_MESSAGE:
        raise ValueError('surface frame limit')
    copy = decode_profile(raw)
    def json_safe(value):
        if type(value) is int and not -(2**53 - 1) <= value <= 2**53 - 1:
            raise ValueError('integer outside JSON safe range')
        if isinstance(value, dict):
            for item in value.values():
                json_safe(item)
        elif isinstance(value, list):
            for item in value:
                json_safe(item)
    json_safe(copy)
    return copy


def wire(message):
    message = snapshot(message)
    validate('surface::surface-message', message, wire_schema('0.1'))
    return message


def request_snapshot(request):
    if (type(request) is not dict or set(request) != {'id', 'wire'}
            or type(request['id']) is not str or not request['id']):
        raise ValueError('expected backend action with text id and wire')
    request = snapshot(request)
    wire(dict(type='act', body=request['wire']))
    return request


def action_reply(request, message):
    """Admission is not completion; only refusal or matched outcome settles."""
    action = request['wire']['action']
    message = wire(message)
    body = message['body']
    if message['type'] == 'accept':
        if body['id'] != action['id'] or body['correlation_id'] != action['correlation_id']:
            raise ValueError('unmatched admission')
        if body['accepted']:
            return None
        return snapshot(dict(id=request['id'], error=dict(
            code=-32000, message='surface action rejected', data=body['error'])))
    if message['type'] != 'event' or body['kind'] != 'action.outcome':
        raise ValueError('expected terminal action.outcome')
    outcome = body['payload']
    validate('common::action-outcome', outcome)
    if (outcome['id'] != action['id']
            or outcome['correlation_id'] != action['correlation_id']
            or body['correlation_id'] != action['correlation_id']):
        raise ValueError('unmatched terminal action')
    return snapshot(dict(id=request['id'], result=outcome))


class Session:
    def __init__(self, coglet, surface, *, writer, peer_uid, peer_pid):
        if not isinstance(writer, asyncio.StreamWriter):
            raise TypeError("backend JSONL StreamWriter required, not an async emit callback")
        validate('common::coglet-id', coglet)
        self.coglet, self.surface, self.backend_writer = coglet, surface, writer
        self.peer_uid, self.peer_pid = peer_uid, peer_pid
        self.reader = self.writer = None
        self.start_task = None
        self.start_claimed = False
        self.tasks = []
        self.pending = {}
        self.admitted = set()
        self.sent = set()
        self.events = asyncio.Queue(maxsize=128)
        self.stopped = True
        self.revoked = False
        self.delivery = None
        self.expiry_timer = None
        self.epoch = None
        self.expires = 0
        self.sequence = -1
        self.send_lock = asyncio.Lock()

    def clock(self):
        return time.monotonic_ns() // 1000

    async def read(self):
        async def packet():
            size = int.from_bytes(await self.reader.readexactly(4), 'big')
            if not 0 < size <= 1_048_576:
                raise ValueError('surface frame limit')
            return wire(decode_profile(await self.reader.readexactly(size)))
        return await asyncio.wait_for(packet(), 3)

    async def send(self, message):
        async with self.send_lock:
            if self.writer is None or self.writer.is_closing():
                raise ConnectionError('surface closed')
            self.writer.write(frame(encode_profile(wire(message))))
            await asyncio.wait_for(self.writer.drain(), .5)

    async def start(self, path):
        if self.start_claimed or self.revoked:
            raise RuntimeError('no concurrent start or reconnect within a session')
        self.start_claimed = True
        self.start_task = asyncio.current_task()
        try:
            self.reader, self.writer = await asyncio.wait_for(asyncio.open_unix_connection(path), 3)
            sock = self.writer.get_extra_info('socket')
            pid, uid, _ = struct.unpack('3i', sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
            if (uid, pid) != (self.peer_uid, self.peer_pid):
                raise PermissionError('surface peer not enrolled')
            hello = await self.read()
            if (hello['type'] != 'hello' or hello['body']['surface'] != self.surface
                    or '0.1' not in hello['body']['offer']['versions']):
                raise ValueError('wrong surface/version')
            # SO_PEERCRED authenticates a same-host peer: both use CLOCK_MONOTONIC.
            # A delayed hello must never translate/extend absolute deadlines.
            await self.send(dict(type='hello_reply', body=dict(selection=dict(version='0.1'),
                                  correlation_id=hello['body']['correlation_id'])))
            caps, grants = await self.read(), await self.read()
            if caps['type'] != 'capabilities' or grants['type'] != 'grants':
                raise ValueError('missing capabilities/grants')
            entries = grants['body']['entries']
            if len(entries) != 1 or entries[0]['coglet'] != self.coglet:
                raise PermissionError('one enrolled helper grant required')
            self.epoch = grants['body']['epoch']
            self.expires = entries[0]['expires']
            if self.expires <= self.clock():
                raise PermissionError('expired grant')
            self.stopped = False
            # Exclusive authority deadline, independent of heartbeat/peer progress.
            self.expiry_timer = asyncio.get_running_loop().call_later(
                max(0, (self.expires - self.clock()) / 1_000_000), self.stop, 'grant expired')
            self.events.put_nowait(caps)
            self.events.put_nowait(grants)
            self.delivery = asyncio.create_task(self.deliver())
            self.tasks = [asyncio.create_task(self.receive()), asyncio.create_task(self.heartbeat()),
                          self.delivery]
        except BaseException:
            await self.close()
            raise
        finally:
            self.start_task = None
        return self

    @staticmethod
    def terminal(message):
        kind, body = message['type'], message['body']
        return (kind == 'kill' or (kind == 'health' and body['state'] == 'stopped')
                or (kind == 'grants' and not body['entries']))

    def stop(self, reason, control=None):
        # Purge queued private messages; the synchronous write also checks authority.
        self.stopped = True
        if self.writer:
            self.writer.close()
        if self.revoked:
            return
        self.revoked = True
        if self.expiry_timer:
            self.expiry_timer.cancel()
        if self.delivery and self.delivery is not asyncio.current_task():
            self.delivery.cancel()
        while not self.events.empty():
            self.events.get_nowait()
        if control is not None and self.terminal(control):
            self.events.put_nowait(control)
            self.delivery = asyncio.create_task(self.deliver())
            self.tasks.append(self.delivery)
        for _, future in self.pending.values():
            if not future.done():
                future.set_exception(ConnectionError(reason))

    async def close(self):
        self.stop('session closed')
        startup = self.start_task
        if startup and startup is not asyncio.current_task() and not startup.done():
            startup.cancel()
            await asyncio.gather(startup, return_exceptions=True)
        for task in self.tasks:
            task.cancel()
        await asyncio.gather(*self.tasks, return_exceptions=True)
        if self.writer:
            try:
                await asyncio.wait_for(self.writer.wait_closed(), 1)
            except (OSError, asyncio.TimeoutError):
                pass

    async def act(self, request):
        request = request_snapshot(request)
        message = wire(dict(type='act', body=request['wire']))
        if message['body']['action']['coglet'] != self.coglet:
            raise PermissionError('action coglet not enrolled')
        action = message['body']['action']
        if self.stopped or self.clock() >= self.expires:
            raise PermissionError('session stopped/expired')
        if message['body']['grant_epoch'] != self.epoch:
            raise PermissionError('stale local epoch')
        if len(self.pending) >= 64 or action['id'] in self.pending:
            raise ValueError('pending action duplicate/limit')
        remaining = (min(action['deadline'], self.expires) - self.clock()) / 1_000_000
        if not 0 < remaining <= 60:
            raise ValueError('deadline outside session window')
        future = asyncio.get_running_loop().create_future()
        self.pending[action['id']] = (request, future)
        try:
            # Check again after lock contention: no queued action crosses kill.
            async with self.send_lock:
                payload = frame(encode_profile(message))
                self.authority(message['body']['grant_epoch'], action['deadline'])
                if self.writer is None or self.writer.is_closing():
                    raise ConnectionError('surface closed')
                self.writer.write(payload)
                self.sent.add(action['id'])
                await asyncio.wait_for(self.writer.drain(), .5)
            remaining = (min(action["deadline"], self.expires) - self.clock()) / 1_000_000
            reply = await asyncio.wait_for(future, max(0, remaining))
            # A result may have arrived while surface drain was blocked.
            self.authority(message["body"]["grant_epoch"], action["deadline"])
            return reply
        except BaseException:
            # This caller may fail before it ever awaits the reply future.
            if not future.done():
                future.cancel()
            elif not future.cancelled():
                future.exception()
            self.stop('action interrupted; no retry')
            raise
        finally:
            self.pending.pop(action['id'], None)
            self.admitted.discard(action['id'])
            self.sent.discard(action['id'])

    async def receive(self):
        try:
            while not self.stopped:
                message = await self.read()
                kind, body = message['type'], message['body']
                if kind == 'event':
                    if body['source'] != self.surface or body['seq'] <= self.sequence:
                        raise ValueError('foreign/reordered event')
                    self.sequence = body['seq']
                if kind in {'kill', 'grants'} or (kind == 'health' and body['state'] == 'stopped'):
                    self.stop('kill/revocation/stopped', control=message)
                    return
                if kind == 'accept' or (kind == 'event' and body['kind'] == 'action.outcome'):
                    aid = body['id'] if kind == 'accept' else body['payload']['id']
                    req, future = self.pending[aid]
                    if aid not in self.sent:
                        raise ValueError('receipt before action write')
                    if kind == 'accept':
                        if aid in self.admitted or future.done():
                            raise ValueError('repeated admission')
                    elif aid not in self.admitted:
                        raise ValueError('outcome before positive admission')
                    reply = action_reply(req, message)
                    if kind == 'accept' and body['accepted']:
                        self.admitted.add(aid)
                    if reply is not None:
                        if future.done():
                            raise ValueError('repeated terminal result')
                        future.set_result(reply)
                else:
                    self.events.put_nowait(message)
        except Exception:
            self.stop('surface receive failure')
            raise

    async def heartbeat(self):
        try:
            while not self.stopped:
                if self.clock() >= self.expires:
                    self.stop('grant expired')
                    return
                await self.send(dict(type='health', body=dict(state='ready', clock=self.clock(),
                                      pending=len(self.pending), correlation_id=uuid.uuid4().hex)))
                await asyncio.sleep(.5)
        except Exception:
            self.stop('heartbeat failure')
            raise

    def authority(self, epoch, deadline):
        if (self.stopped or self.revoked or epoch != self.epoch
                or self.clock() >= min(deadline, self.expires)):
            raise PermissionError('session authority revoked/expired')

    async def write_backend(self, message, *, terminal=False):
        # No private data enters an arbitrary async callback. Only this owner
        # serializes and synchronously writes JSONL, after readiness and encoding.
        epoch = self.epoch
        if terminal and not self.terminal(wire(message)):
            raise ValueError('terminal delivery requires a terminal surface control')
        message = snapshot(message)
        await self.backend_writer.drain()
        payload = json.dumps(message, separators=(',', ':')).encode() + b'\n'
        if len(payload) > MAX_MESSAGE:
            raise ValueError('backend JSONL frame limit')
        if not terminal:
            self.authority(epoch, self.expires)
        if self.backend_writer.is_closing():
            raise ConnectionError('backend closed')
        self.backend_writer.write(payload)  # no await between absolute check and write
        await self.backend_writer.drain()

    async def deliver(self):
        try:
            while True:
                message = await self.events.get()
                if message['type'] not in {'event', 'kill', 'health', 'capabilities', 'grants'}:
                    raise ValueError('not a surface event/control message')
                if not self.terminal(message) and (self.stopped or self.clock() >= self.expires):
                    self.stop('private delivery authority expired')
                    return
                budget = 3 if self.terminal(message) else min(3, (self.expires - self.clock()) / 1_000_000)
                await asyncio.wait_for(self.write_backend(
                    wire(message),
                    terminal=self.terminal(message)), max(0, budget))
                if self.stopped and self.events.empty():
                    return
        except Exception:
            self.stop('backend event delivery failure')
            raise

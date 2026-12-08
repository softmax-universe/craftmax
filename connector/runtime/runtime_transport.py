"""Binding-specific SIGUSR1 output fence; wire/framing/queues remain pinned SDK.

The pinned generic serve loop has no local signal/output critical section. Keep
that integration here rather than modifying any byte-pinned upstream artifact.
"""
import os
import select
import signal
import time

from coglet_surface.transport import Frames, Output, ProtocolError


def write_runtime(binding, pending, fd, killed):
    # One nonblocking syscall only: do not mask the off-switch around SQLite,
    # framing, logging, select or queues. A signal before this section makes us
    # defer to the next control turn; a signal during it applies AFTER the write.
    previous = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGUSR1})
    try:
        if binding.kill_requested and not killed:
            return 0
        if pending.frames[0][2]:  # SDK-classified private frame, including partial
            grants = binding.surface.grants
            if not grants or any(g['expires'] <= binding.surface.clock() for g in grants):
                return 0  # next control turn revokes, or closes a partial frame
        try:
            return os.write(fd, pending.peek())
        except BlockingIOError:
            return 0
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, previous)


def serve_binding(binding, fd):
    surface = binding.surface
    old = os.get_blocking(fd)
    pending, parser = Output(), Frames()
    pending.append(surface.open(), surface.revocation)
    was_ready = False
    blocked_since = None
    try:
        os.set_blocking(fd, False)
        while True:
            binding.poll()
            surface.tick()
            killed = bool(surface._get('killed'))
            pending.revoke(surface.revocation, killed=killed)
            for raw in surface.drain():
                binding.endpoint.heartbeat()
                pending.append(raw, surface.revocation)
            if pending:
                if blocked_since is None:
                    blocked_since = time.monotonic()
                if time.monotonic() - blocked_since >= 3:
                    raise ProtocolError('blocked peer output')
            else:
                blocked_since = None
            readable, writable, _ = select.select([fd], [fd] if pending else [], [], .01)
            if writable:
                try:
                    sent = write_runtime(binding, pending, fd, killed)
                except BrokenPipeError:
                    # Only the authenticated runtime socket write is covered.
                    # Peer close may race queued health/output; the finally
                    # below still revokes authority and stops effects. Child
                    # pipe errors from binding.poll() remain visible.
                    return
                if sent:
                    pending.consume(sent)
                    blocked_since = None
            if readable:
                try:
                    data = os.read(fd, 65536)
                except BlockingIOError:
                    continue
                if not data:
                    parser.eof()
                    return
                for raw in parser.feed(data):
                    binding.endpoint.heartbeat()
                    surface.receive(raw)
                    if surface.state == 'ready' and not was_ready:
                        was_ready = True
                        binding.configure()
    finally:
        try:
            surface.disconnect()
        finally:
            os.set_blocking(fd, old)

package com.softmax.craftmax.adapter.wire;

import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import javax.net.ssl.*;

/** Bounded NDJSON over TLS. Handshake completes before any application bytes are read. */
final class TlsListener implements AutoCloseable {
    interface Events {
        Object opened(Peer peer);
        void message(Object state, String text);
        void closed(Object state, int code);
        void pong(Object state);
    }
    static final String PING = "{\"jsonrpc\":\"2.0\",\"method\":\"transport.ping\",\"params\":{}}";
    static final String PONG = "{\"jsonrpc\":\"2.0\",\"method\":\"transport.pong\",\"params\":{}}";
    private final ServerSocket listener;
    private final SSLContext context;
    private final boolean mutual;
    private final Events events;
    private final Codec codec;
    private final Set<Socket> sockets = ConcurrentHashMap.newKeySet();
    private volatile boolean running;
    TlsListener(SSLContext context, String bind, int port, boolean mutual, Codec codec, Events events) {
        this.events = events;
        this.codec = codec;
        this.context = context;
        this.mutual = mutual;
        try {
            listener = new ServerSocket();
            listener.setReuseAddress(true);
            listener.bind(new InetSocketAddress(bind, port));
        } catch (IOException e) { throw new IllegalStateException("cannot bind TLS endpoint", e); }
    }
    int port() { return listener.getLocalPort(); }
    void start() {
        running = true;
        Thread.ofVirtual().name("craftmax-tls-accept").start(() -> {
            while (running) {
                try {
                    Socket socket = listener.accept();
                    if (sockets.size() >= 128) { socket.close(); continue; }
                    sockets.add(socket);
                    Thread.ofVirtual().name("craftmax-tls-peer").start(() -> serve(socket));
                } catch (IOException e) { if (running) close(); }
            }
        });
    }
    private void serve(Socket transport) {
        Object state = null;
        int code = 1006;
        try (transport) {
            // Interactive NDJSON must not wait for delayed ACKs between small TLS records.
            transport.setTcpNoDelay(true);
            // Keep the underlying socket so forced teardown never waits on JSSE's blocked write lock.
            SSLSocket socket = (SSLSocket)context.getSocketFactory().createSocket(transport,
                transport.getInetAddress().getHostAddress(), transport.getPort(), true);
            socket.setUseClientMode(false);
            socket.setNeedClientAuth(mutual);
            socket.setSoTimeout(10_000);
            socket.startHandshake(); // mTLS rejection MUST happen before opened() or read().
            socket.setSoTimeout(0);
            class StreamPeer implements Peer {
                private final java.util.concurrent.atomic.AtomicBoolean open = new java.util.concurrent.atomic.AtomicBoolean(true);
                private final java.util.concurrent.CompletableFuture<Void> flushed = new java.util.concurrent.CompletableFuture<>();
                void awaitClose() {
                    if (open.get()) return;
                    try { flushed.get(500, java.util.concurrent.TimeUnit.MILLISECONDS); }
                    catch (Exception ignored) {}
                }
                public boolean isOpen() { return open.get() && !socket.isClosed(); }
                private final java.util.concurrent.locks.ReentrantLock writeLock = new java.util.concurrent.locks.ReentrantLock();
                private void write(String text) throws IOException {
                    writeLock.lock();
                    try {
                        // One complete NDJSON line per write/record, including the delimiter.
                        socket.getOutputStream().write((text + '\n').getBytes(StandardCharsets.UTF_8));
                        socket.getOutputStream().flush();
                    } finally { writeLock.unlock(); }
                }
                public void send(String text) {
                    if (!isOpen()) return;
                    byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
                    if (bytes.length > EndpointConfig.MAX_RECEIPT_FRAME_BYTES) { close(1009, "too large"); return; }
                    try { write(text); }
                    catch (IOException e) { open.set(false); try { socket.close(); } catch (IOException ignored) {} }
                }
                public void close(int closeCode, String reason) {
                    if (!open.compareAndSet(true, false)) return;
                    // Neither a full outbox nor liveness may block the server/scheduler on a slow reader.
                    Thread.ofVirtual().start(() -> {
                        try { write("{\"jsonrpc\":\"2.0\",\"method\":\"transport.close\",\"params\":{\"code\":" + closeCode + "}}"); }
                        catch (IOException ignored) {}
                        finally { flushed.complete(null); try { socket.close(); } catch (IOException ignored) {} }
                    });
                    Thread.ofVirtual().start(() -> {
                        try { Thread.sleep(250); transport.close(); }
                        catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                        catch (IOException ignored) {}
                    });
                }
                private final java.util.concurrent.atomic.AtomicBoolean pingPending = new java.util.concurrent.atomic.AtomicBoolean();
                public void ping() {
                    if (!isOpen() || !pingPending.compareAndSet(false, true)) return;
                    Thread.ofVirtual().name("craftmax-tls-ping").start(() -> {
                        try { send(PING); }
                        finally { pingPending.set(false); }
                    });
                }
            }
            StreamPeer peer = new StreamPeer();
            state = events.opened(peer);
            var input = new BufferedInputStream(socket.getInputStream());
            var line = new ByteArrayOutputStream();
            while (peer.isOpen()) {
                int b = input.read();
                if (b == -1) break; // an incomplete last line is never dispatched
                if (b != '\n') {
                    if (line.size() == EndpointConfig.MAX_FRAME_BYTES) { peer.close(1009, "line too large"); code = 1009; break; }
                    line.write(b); continue;
                }
                String text;
                try {
                    text = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                        .decode(ByteBuffer.wrap(line.toByteArray())).toString();
                } catch (CharacterCodingException e) { peer.close(1007, "invalid UTF-8"); code = 1007; break; }
                line.reset();
                if (isPong(text)) events.pong(state);
                else events.message(state, text);
            }
            peer.awaitClose();
        } catch (IOException ignored) { // failed certificate, handshake timeout, or peer loss
        } finally {
            sockets.remove(transport);
            if (state != null) events.closed(state, code);
        }
    }
    private boolean isPong(String text) {
        try { return codec.mapper().readTree(PONG).equals(codec.mapper().readTree(text)); }
        catch (IOException e) { return false; }
    }
    @Override public void close() {
        running = false;
        try { listener.close(); } catch (IOException ignored) {}
        for (Socket socket : sockets) try { socket.close(); } catch (IOException ignored) {}
    }
}

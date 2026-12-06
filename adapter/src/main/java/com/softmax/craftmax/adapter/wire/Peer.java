package com.softmax.craftmax.adapter.wire;

/** Minimal ordered text transport; no game-server dependencies. */
interface Peer {
    boolean isOpen();
    void send(String text);
    void close(int code, String reason);
    void ping();
}

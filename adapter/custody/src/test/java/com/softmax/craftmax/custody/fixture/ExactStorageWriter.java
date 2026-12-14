package com.softmax.craftmax.custody.fixture;

import com.softmax.craftmax.custody.ExactWriterProvenanceTest.Writer;

/** Loaded through a disposable transformer loader by the exact-path tests. */
public final class ExactStorageWriter implements Writer {
    private int value = 1;
    @Override public void write() { value = 1; }
    @Override public void write(int next) { value = next; }
    @Override public void detour() { write(); }
    @Override public void callback(Runnable callback) { callback.run(); }
}

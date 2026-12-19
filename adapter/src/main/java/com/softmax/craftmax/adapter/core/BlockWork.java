package com.softmax.craftmax.adapter.core;

import java.util.Map;

/** Platform-free block task lifecycle. The host rechecks rules before an atomic commit. */
public final class BlockWork {
    public interface Port {
        /** Null means allowed; otherwise a stable refusal code. */
        String check(Action action, String original);
        /** True only for the body itself, never another entity or a solid target. */
        default boolean selfOverlap(Action action) { return false; }
        /** Check claim/reach/visibility before a composite reads a block identity. */
        default String observeCheck(Action action) { return null; }
        /** Server-only clear no-op probe: true only for loaded, authorized air.
         * Must not load chunks or disclose any non-air identity. Unsupported ports
         * retain the ordinary observation path. Never used to authorize a dig. */
        default boolean clearAir(Action action) { return false; }
        /** Planning only: check claim/reach/LOS from hypothetical feet without moving or reading material. */
        default String observeCheckFrom(Action action, Vec3 feet) { return "out_of_reach"; }
        /** Opt-in host policy; only clear_area uses immediate, bounded dig batches. */
        default boolean creativeClear() { return false; }
        /** Fabric creative area placement only; single place and survival retain timing. */
        default boolean creativeAreaPlace() { return false; }
        String block(Action action);
        default String snapshot(Action action) { return block(action); }
        long breakMillis(Action action);
        void progress(Action action, float fraction);
        /** Must recheck after protection callbacks, then commit block+hand on the server thread. */
        Result commit(Action action, String original, java.util.function.BooleanSupplier active);
        Map<String, Object> query(String what);
        default Map<String,Object> query(String what, Map<String,Object> args) { return query(what); }
        /** True when this host cannot answer the query; inverted so unmocked ports stay supported. */
        default boolean unsupportedQuery(String what) { return false; }
    }
    private final Port port;
    private final Action action;
    private final String original;
    private final long started, duration;
    private boolean cancelled;
    public BlockWork(Port port, Action action, long now) {
        this(port, action, now, false);
    }
    public BlockWork(Port port, Action action, long now, boolean immediateArea) {
        this.port = port; this.action = action; original = port.snapshot(action);
        started = now; duration = action.op().equals("mc.dig")
            ? (immediateArea && port.creativeClear() ? 0 : Math.max(1, port.breakMillis(action)))
            : (immediateArea && action.op().equals("mc.place") && port.creativeAreaPlace() ? 0 : 1);
    }
    public String check() { return port.check(action, original); }
    public Result tick(long now, java.util.function.BooleanSupplier active) {
        if (cancelled || !active.getAsBoolean()) return null;
        String failure = check();
        if (cancelled || !active.getAsBoolean()) return null;
        if (failure != null) { clear(); return new Result("failed", "interrupted", failure, Map.of()); }
        if (now - started >= duration) { clear(); return port.commit(action, original, () -> !cancelled && active.getAsBoolean()); }
        if (!cancelled && active.getAsBoolean() && action.op().equals("mc.dig")) port.progress(action, (float)(now - started) / duration);
        return null;
    }
    public void cancel() { cancelled = true; clear(); }
    public void clear() { if (action.op().equals("mc.dig")) port.progress(action, 0); }
}

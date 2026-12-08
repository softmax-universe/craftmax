package com.softmax.craftmax.custody;

import java.lang.instrument.*;
import java.security.ProtectionDomain;
import java.util.*;

/** TEST-ONLY bootstrap support. Absent from both production monitor jars.
 * The test ledger deliberately tests a partial semantic catalogue in isolation;
 * it is not MonitorRuntime's hard-disabled production ledger.
 */
public final class NativeProbeSupport {
    private static final CustodyLedger LEDGER = new CustodyLedger(() -> true, 16);
    private static final CustodyLedger.Resource RESOURCE = new CustodyLedger.Resource("probe", "pdc-storage");
    private static final CustodyLedger.Resource API_RESOURCE = new CustodyLedger.Resource("probe", "native-api-targets");
    public static void bindBlock(Object block) { retryBinding(() -> BOUNDARY.bindBlock(block, List.of(API_RESOURCE))); }
    public static void bindIdentity(Object storage) { retryBinding(() -> BOUNDARY.bind(storage, List.of(API_RESOURCE))); }
    private static void retryBinding(Runnable binding) {
        long deadline = System.nanoTime() + 2_000_000_000L;
        while (true) {
            try { binding.run(); return; }
            catch (IllegalStateException e) {
                if (!"native mutations are still in flight".equals(e.getMessage()) || System.nanoTime() >= deadline) throw e;
                Thread.yield();
            }
        }
    }
    private static CustodyLedger.Lease lease;
    private static CustodyLedger.Receipt old;
    private static final Set<String> transformed = new TreeSet<>();
    private static volatile Throwable failure;
    private static final WriteBoundary BOUNDARY = new WriteBoundary(LEDGER, 262_144);
    private static NativeGraph pdcGraph;
    public static void bindPdc(Object pdc) throws Exception {
        if (pdcGraph == null) pdcGraph = new NativeGraph(new PaperPdcGraph(pdc.getClass(), 8192), 16384, 32768);
        long deadline = System.nanoTime() + 2_000_000_000L;
        while (true) {
            try { BOUNDARY.bindGraph(pdc, List.of(RESOURCE), pdcGraph); return; }
            catch (IllegalStateException e) {
                if (!"native mutations are still in flight".equals(e.getMessage()) || System.nanoTime() >= deadline) throw e;
                Thread.yield();
            }
        }
    }
    public static void start(Instrumentation instrumentation) {
        if (NativeProbeSupport.class.getClassLoader() != null) throw new IllegalStateException("not bootstrap");
        JdkStorageGraph.open(instrumentation);
        BoundaryHooks.install(BOUNDARY);
        PaperSemanticTransformer semantic = new PaperSemanticTransformer();
        StoreTransformer stores = new StoreTransformer();
        instrumentation.addTransformer(new ClassFileTransformer() {
            @Override public byte[] transform(ClassLoader loader, String name, Class<?> redefining,
                                               ProtectionDomain domain, byte[] bytes) {
                if (!MonitorRuntime.eligible(loader, name)) return null;
                try {
                    if (redefining != null) throw new IllegalStateException("redefinition");
                    byte[] result = stores.transform(semantic.transform(name, bytes, loader), loader);
                    if (NativeInputs.watches(name)) NativeInputs.record(loader, name, bytes);
                    if (semantic.owners().contains(name)) synchronized (transformed) { transformed.add(name); }
                    return result;
                } catch (Throwable e) {
                    failure = e; LEDGER.stop("probe transform failure");
                    e.printStackTrace(); return null;
                }
            }
        });
    }
    public static void arm() {
        if (failure != null) throw new IllegalStateException("native probe transformer failed", failure);
        if (lease != null) LEDGER.release(lease);
        long deadline = System.nanoTime() + 2_000_000_000L;
        while (true) {
            try {
                synchronized (LEDGER) {
                    lease = LEDGER.acquire("test-helper", List.of(RESOURCE, API_RESOURCE));
                    old = LEDGER.receipt(lease);
                    if (!LEDGER.validate(old)) throw new AssertionError("positive test grant invalid: " + result());
                }
                break;
            }
            catch (IllegalStateException e) {
                if (!"native mutations are still in flight".equals(e.getMessage()) || System.nanoTime() >= deadline) throw e;
                Thread.yield();
            }
        }
    }
    public static String result() {
        var receipt = LEDGER.receipt(lease);
        return "state=" + receipt.state() + " oldValid=" + LEDGER.validate(old)
            + " generation=" + receipt.leaseGeneration() + " sequence=" + receipt.sequence()
            + " attempts=" + receipt.foreignAttempts() + " reason=" + receipt.reason();
    }
    public static void requireLost() {
        if (LEDGER.receipt(lease).state() != CustodyLedger.State.LOST || LEDGER.validate(old))
            throw new AssertionError("native attempt did not synchronously invalidate custody: " + result());
    }
    public static void requireHeld() {
        if (!LEDGER.validate(old)) throw new AssertionError("unexpected test lease loss: " + result());
    }
    public static void helper(Class<?> anchor, Class<?> nativeType, Runnable commit) throws Exception {
        var provenance = new WriterProvenance(anchor, "nativePdcCommit",
            "(Lorg/bukkit/persistence/PersistentDataContainer;Lorg/bukkit/NamespacedKey;[B)V", List.of(nativeType));
        var prior = LEDGER.receipt(lease);
        LEDGER.helperWrite(lease, List.of(RESOURCE), provenance, commit::run);
        var current = LEDGER.receipt(lease);
        if (current.state() != CustodyLedger.State.HELD || current.helperWrites() <= prior.helperWrites()
            || current.sequence() <= prior.sequence() || LEDGER.validate(prior) || !LEDGER.validate(current))
            throw new AssertionError("exact native helper commit failed: " + result());
        old = current;
    }
    public static void disarm() { if (lease != null) LEDGER.release(lease); lease = null; }
    public static String transformed() { synchronized (transformed) { return transformed.toString(); } }
}

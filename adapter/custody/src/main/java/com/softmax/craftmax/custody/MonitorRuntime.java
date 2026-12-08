package com.softmax.craftmax.custody;

import java.lang.instrument.*;
import java.security.ProtectionDomain;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Startup transformer lifecycle. Installed barriers are not sufficient evidence
 * of complete Paper custody; unsupported coverage must not create a grant.
 */
public final class MonitorRuntime {
    public record Status(boolean installed, boolean qualified, long transformedClasses,
                         long transformationFailures, List<String> gaps) {}
    private static final List<String> UNQUALIFIED = List.of(
        "Pinned Paper native root/alias binder not qualified",
        "API attempts before equal-value shortcuts not exhaustively qualified",
        "Uninstrumented JDK, native, method-handle and Unsafe mutation paths not qualified",
        "Complete plugin/server writer census and helper commit integration not qualified");
    private static final AtomicLong transformed = new AtomicLong(), failures = new AtomicLong();
    private static volatile boolean installed;
    // No public setter, command, environment switch or agent argument can turn
    // this incomplete coverage catalogue into continuous-custody authority.
    private static final CustodyLedger LEDGER = new CustodyLedger(() -> false, 65_536);
    private MonitorRuntime() {}

    public static synchronized void start(Instrumentation instrumentation) {
        if (MonitorRuntime.class.getClassLoader() != null)
            throw new IllegalStateException("custody runtime must be bootstrap owned");
        if (installed) throw new IllegalStateException("custody runtime already installed");
        JdkStorageGraph.open(instrumentation);
        for (Class<?> type : instrumentation.getAllLoadedClasses()) {
            String name = type.getName();
            if (name.startsWith("net.minecraft.") || name.startsWith("org.bukkit.craftbukkit."))
                throw new IllegalStateException("server classes predate write-boundary installation: " + name);
        }
        BoundaryHooks.install(new WriteBoundary(LEDGER, 262_144));
        StoreTransformer stores = new StoreTransformer();
        PaperSemanticTransformer semantic = new PaperSemanticTransformer();
        instrumentation.addTransformer(new ClassFileTransformer() {
            @Override public byte[] transform(ClassLoader loader, String name, Class<?> redefining,
                                               ProtectionDomain domain, byte[] bytes) {
                if (!eligible(loader, name)) return null;
                if (redefining != null) {
                    failures.incrementAndGet(); LEDGER.stop("class redefinition invalidated custody");
                    return null;
                }
                try {
                    byte[] result = stores.transform(semantic.transform(name, bytes, loader), loader);
                    if (NativeInputs.watches(name)) NativeInputs.record(loader, name, bytes);
                    transformed.incrementAndGet();
                    return result;
                } catch (Throwable failure) {
                    failures.incrementAndGet();
                    LEDGER.stop("write-barrier transformation failed for " + name);
                    System.err.println("craftmax custody: transform failed for " + name + ": " + failure);
                    // JVM ignores transformer exceptions. Returning unchanged
                    // bytes is safe ONLY because custody was synchronously lost.
                    return null;
                }
            }
        }, false);
        installed = true;
    }
    static boolean eligible(ClassLoader loader, String name) {
        if (loader == null || name == null) return false;
        return !(name.startsWith("com/softmax/craftmax/custody/") || name.startsWith("java/")
            || name.startsWith("javax/") || name.startsWith("jdk/") || name.startsWith("sun/")
            || name.startsWith("com/sun/") || name.startsWith("org/objectweb/asm/"));
    }
    public static Status status() {
        return new Status(installed, false, transformed.get(), failures.get(), UNQUALIFIED);
    }
    /** Resume-authority callers can validate, but unsupported servers cannot acquire. */
    public static CustodyLedger ledger() { return LEDGER; }
}

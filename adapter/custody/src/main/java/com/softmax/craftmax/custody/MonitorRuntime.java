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
    private static volatile boolean enforcementHealthy;
    private static volatile PaperCustodyBinder binder;
    // No public setter, command, environment switch or agent argument can turn
    // this incomplete coverage catalogue into continuous-custody authority.
    private static final CustodyLedger LEDGER = CustodyLedger.production(() -> enforcementHealthy, ignored -> false, 65_536);
    private MonitorRuntime() {}

    public static synchronized void start(Instrumentation instrumentation) {
        if (MonitorRuntime.class.getClassLoader() != null)
            throw new IllegalStateException("custody runtime must be bootstrap owned");
        if (installed) throw new IllegalStateException("custody runtime already installed");
        JdkStorageGraph.open(instrumentation);
        requireStartupCensus(instrumentation, "com.softmax.craftmax.custody.agent.CustodyAgent");
        try { HiddenDefinitions.install(instrumentation, () -> {
            enforcementHealthy = false;
            failures.incrementAndGet();
            LEDGER.stop("hidden-definition boundary coverage lost");
        }); }
        catch (Exception failure) { throw new IllegalStateException("hidden-definition interception failed", failure); }
        for (Class<?> type : instrumentation.getAllLoadedClasses()) {
            String name = type.getName();
            if (name.startsWith("net.minecraft.") || name.startsWith("org.bukkit.craftbukkit."))
                throw new IllegalStateException("server classes predate write-boundary installation: " + name);
        }
        WriteBoundary boundary = new WriteBoundary(LEDGER, 262_144);
        BoundaryHooks.install(boundary);
        binder = new PaperCustodyBinder(new CustodyAdmission(LEDGER,boundary));
        StoreTransformer stores = new StoreTransformer();
        PaperSemanticTransformer semantic = new PaperSemanticTransformer();
        // No transformed hook can execute before registration. Mark the hook
        // path healthy first, but keep ALL resource admissions independently OFF.
        enforcementHealthy = true;
        try { instrumentation.addTransformer(new ClassFileTransformer() {
            @Override public byte[] transform(ClassLoader loader, String name, Class<?> redefining,
                                               ProtectionDomain domain, byte[] bytes) {
                if (!eligible(loader, name)) return null;
                if (redefining != null) {
                    enforcementHealthy = false;
                    failures.incrementAndGet(); LEDGER.stop("class redefinition invalidated custody");
                    return null;
                }
                try {
                    byte[] result = stores.transform(semantic.transform(name, bytes, loader), loader);
                    if (NativeInputs.watches(name)) NativeInputs.record(loader, name, bytes);
                    transformed.incrementAndGet();
                    return result;
                } catch (Throwable failure) {
                    enforcementHealthy = false;
                    failures.incrementAndGet();
                    LEDGER.stop("write-barrier transformation failed for " + name);
                    System.err.println("craftmax custody: transform failed for " + name + ": " + failure);
                    // JVM ignores transformer exceptions. Returning unchanged
                    // bytes is safe ONLY because custody was synchronously lost.
                    return null;
                }
            }
        }, false); }
        catch (RuntimeException | Error failure) {
            enforcementHealthy = false;
            LEDGER.stop("write-barrier registration failed");
            throw failure;
        }
        installed = true;
    }
    static boolean eligible(ClassLoader loader, String name) {
        // A namespace is not a trust boundary: plugins can define writers in
        // our package, ASM's package, javax.*, or com.sun.*. Only actual JVM
        // bootstrap/platform definitions are outside the application census.
        // Their indirect/native mutation paths require separate qualification.
        if (loader == null || loader == ClassLoader.getPlatformClassLoader() || name == null) return false;
        // java.base defines its reflection trampoline in a private MethodUtil
        // loader, not the null/platform loader. Check that ACTUAL bootstrap
        // loader class, never a plugin-chosen name or a URLClassLoader base.
        if (name.equals("sun/reflect/misc/Trampoline")) {
            Class<?> owner = loader.getClass();
            if (owner.getClassLoader() == null && owner.getModule() == Object.class.getModule()
                    && owner.getName().equals("sun.reflect.misc.MethodUtil")) return false;
        }
        return true;
    }
    static void requireStartupCensus(Instrumentation instrumentation, String agentName) {
        Class<?> agent;
        try { agent = Class.forName(agentName, false, ClassLoader.getSystemClassLoader()); }
        catch (ClassNotFoundException failure) { throw new IllegalStateException("missing startup agent identity", failure); }
        for (Class<?> type : instrumentation.getAllLoadedClasses()) {
            ClassLoader loader = type.getClassLoader();
            if (loader == null || loader == ClassLoader.getPlatformClassLoader() || type.isArray() || type == agent) continue;
            throw new IllegalStateException("application code predates write-boundary installation: " + type.getName());
        }
    }
    public static Status status() {
        return new Status(installed, false, transformed.get(), failures.get(), UNQUALIFIED);
    }
    /** Explicit adapter-owned instruction admission, not resume/reacquisition.
     * Unsupported profiles return false without publishing a partial binding.
     * The registered native binder authenticates the entry and derives roots;
     * production coverage remains independently unqualified. */
    public static boolean beginInstruction(Object inventory) {
        PaperCustodyBinder current=binder;
        if (!installed || !enforcementHealthy || current==null) return false;
        try { return current.begin(inventory); }
        catch (IllegalArgumentException | IllegalStateException refused) { return false; }
    }
    /** Resume-authority callers can validate, but unsupported servers cannot acquire. */
    public static CustodyLedger ledger() { return LEDGER; }
    /** Optional adapter bridge. Null means NO resume authority, never a grant.
     * Only the native binder can install an original helper/session binding. */
    public static CustodySession session(Object helper) { return SessionBindings.find(helper); }
}

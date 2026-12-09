package com.softmax.craftmax.adapter.paper;

import java.lang.reflect.*;
import java.util.Objects;

/** Optional bootstrap-monitor link. The adapter does not bundle or emulate the
 * monitor. Missing monitor/session permits ordinary non-resume operation only;
 * it can never authorize recovery. Operations retain their original session;
 * only the trusted binder's explicit new-instruction mapping can supersede it. */
final class CustodyGuard {
    static final class Refused extends IllegalStateException {
        Refused(String reason) { super(reason); }
    }
    private static final String RUNTIME = "com.softmax.craftmax.custody.MonitorRuntime";
    private static final String SESSION = "com.softmax.craftmax.custody.CustodySession";
    private final Object session;
    private final Method expected, resume, commit;

    private CustodyGuard(Object session) throws ReflectiveOperationException {
        Class<?> type = Class.forName(SESSION, false, null);
        if (type.getClassLoader() != null) throw new IllegalStateException("custody session is not bootstrap owned");
        if (session.getClass() != type) throw new IllegalStateException("foreign custody session implementation");
        this.session = session;
        expected = type.getMethod("expected");
        Class<?> receipt = expected.getReturnType();
        resume = type.getMethod("resume", receipt);
        commit = type.getMethod("commit", receipt, Runnable.class);
    }

    /** Admission is only for an explicit new server-side instruction. A false
     * result never authorizes resume and must not replace the original guard. */
    static boolean beginInstruction(Object inventory) {
        Class<?> runtime;
        try { runtime=Class.forName(RUNTIME,false,null); }
        catch(ClassNotFoundException absent) { return false; }
        if(runtime.getClassLoader()!=null) throw new IllegalStateException("custody runtime is not bootstrap owned");
        try { return Boolean.TRUE.equals(invoke(runtime.getMethod("beginInstruction",Object.class),null,inventory)); }
        catch(ReflectiveOperationException failure) { throw new IllegalStateException("custody admission link unavailable",failure); }
    }
    static CustodyGuard find(Object helper) {
        return current(helper,null);
    }
    /** Preserve wrapper identity for one session so a transaction can detect a
     * binder transition without refreshing its original observation. A missing
     * mapping after discovery must never re-enable unleased legacy mutation. */
    static CustodyGuard current(Object helper, CustodyGuard previous) {
        Class<?> runtime;
        try { runtime = Class.forName(RUNTIME, false, null); }
        catch (ClassNotFoundException absent) { return previous; }
        if (runtime.getClassLoader() != null) throw new IllegalStateException("custody runtime is not bootstrap owned");
        try {
            Object session = invoke(runtime.getMethod("session", Object.class), null, helper);
            if (session == null || (previous != null && previous.session == session)) return previous;
            return new CustodyGuard(session);
        } catch (ReflectiveOperationException failure) {
            throw new IllegalStateException("custody monitor link unavailable", failure);
        }
    }
    Object expected() { return invoke(expected, session); }
    boolean resume(Object supplied) {
        // Type/shape failures are denial, not coercion or a fresh observation.
        return supplied != null && expected.getReturnType().isInstance(supplied)
            && Boolean.TRUE.equals(invoke(resume, session, supplied));
    }
    void commit(Object supplied, Runnable mutation) {
        Objects.requireNonNull(mutation);
        if (!resume(supplied)) throw new Refused("resume custody unavailable or stale");
        invoke(commit, session, supplied, mutation);
    }
    private static Object invoke(Method method, Object target, Object... arguments) {
        try { return method.invoke(target, arguments); }
        catch (InvocationTargetException wrapper) {
            Throwable cause = wrapper.getCause();
            if (cause instanceof RuntimeException failure) throw failure;
            if (cause instanceof Error failure) throw failure;
            throw new IllegalStateException("custody operation failed", cause);
        } catch (ReflectiveOperationException failure) {
            throw new IllegalStateException("custody monitor link unavailable", failure);
        }
    }
}

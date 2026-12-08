package com.softmax.craftmax.custody;

import java.lang.invoke.*;
import java.lang.reflect.*;
import java.util.*;

/** A handle is safe to invoke without an opaque scope only when its real target
 * is a non-native instrumented application METHOD, or an adaptation performed
 * here of such a handle. No public caller-selected target/boolean can tag one.
 * Field setters, constructors, native/bootstrap targets and unknown combinators
 * remain opaque. This conveys no helper permit: target barriers still execute. */
final class InstrumentedHandles {
    private static final Map<MethodHandle,Boolean> SAFE = Collections.synchronizedMap(new WeakHashMap<>());
    private static final int LIMIT = 65_536;
    private InstrumentedHandles() {}
    static boolean safe(MethodHandle handle) {
        if (SAFE.containsKey(handle)) return true;
        try {
            Method method = MethodHandles.reflectAs(Method.class, handle);
            if (!NativeInputs.observed(method.getDeclaringClass()) || Modifier.isNative(method.getModifiers())) return false;
            remember(handle); return true;
        } catch (RuntimeException failure) { return false; }
    }
    private static void remember(MethodHandle result) {
        synchronized (SAFE) { if (SAFE.size() < LIMIT) SAFE.put(result, Boolean.TRUE); }
    }
    private static MethodHandle adapted(MethodHandle source, MethodHandle result) {
        if (safe(source)) remember(result);
        return result;
    }
    static MethodHandle asType(MethodHandle source, MethodType type) { return adapted(source, source.asType(type)); }
    static MethodHandle bindTo(MethodHandle source, Object value) { return adapted(source, source.bindTo(value)); }
    static MethodHandle asFixedArity(MethodHandle source) { return adapted(source, source.asFixedArity()); }
    static MethodHandle asVarargsCollector(MethodHandle source, Class<?> array) { return adapted(source, source.asVarargsCollector(array)); }
    static MethodHandle asSpreader(MethodHandle source, Class<?> array, int length) { return adapted(source, source.asSpreader(array,length)); }
    static MethodHandle asCollector(MethodHandle source, Class<?> array, int length) { return adapted(source, source.asCollector(array,length)); }
}

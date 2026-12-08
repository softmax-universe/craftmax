package com.softmax.craftmax.custody;

/** Bootstrap-visible, authority-free entry point for injected pre-write hooks. */
public final class BoundaryHooks {
    private static volatile WriteBoundary boundary;
    private BoundaryHooks() {}
    static synchronized void install(WriteBoundary value) {
        if (boundary != null) throw new IllegalStateException("write boundary already installed");
        boundary = java.util.Objects.requireNonNull(value);
    }
    public static Object before(Object storage, Object newReference, String site) {
        WriteBoundary current = boundary;
        return current == null ? null : current.before(storage, newReference, site);
    }
    /** Whole-method conservative fence, not a helper authorization entry point. */
    public static Object opaque(String site) {
        WriteBoundary current = boundary;
        return current == null ? null : current.opaque(site);
    }
    /** Native attempt fence, before equal-value/no-op early returns. */
    public static Object semantic(String site) {
        WriteBoundary current = boundary;
        return current == null ? null : current.semantic(site);
    }
    /** Destination-owned native attempt scope; targets convey no write authority. */
    public static Object targetedSemantic(Object[] targets, String site) {
        WriteBoundary current = boundary;
        return current == null ? null : current.targetedSemantic(targets, site);
    }
    public static void after(Object token) {
        if (token != null) ((CustodyLedger.Write)token).close();
    }
    public static void failed(Object token) {
        if (token != null) ((CustodyLedger.Write)token).failed();
    }
    public static Object beforeStatic(Class<?> owner, String name, String descriptor,
                                      Object reference, String site) {
        return before(declaring(owner, name, descriptor), reference, site);
    }
    public static Object beforeReflective(java.lang.reflect.Field field, Object receiver,
                                          Object reference, String site) {
        Object storage = java.lang.reflect.Modifier.isStatic(field.getModifiers())
            ? field.getDeclaringClass() : receiver;
        return before(storage, reference, site);
    }
    // JVMS 5.4.3.2: own fields, then recursively superinterfaces, then superclass.
    // Descriptor is part of identity; Java source's name-only lookup is not enough.
    private static Class<?> declaring(Class<?> owner, String name, String descriptor) {
        for (java.lang.reflect.Field field : owner.getDeclaredFields())
            if (field.getName().equals(name) && field.getType().descriptorString().equals(descriptor)) return owner;
        for (Class<?> iface : owner.getInterfaces()) {
            Class<?> found = findDeclaring(iface, name, descriptor);
            if (found != null) return found;
        }
        Class<?> parent = owner.getSuperclass();
        Class<?> found = parent == null ? null : findDeclaring(parent, name, descriptor);
        if (found == null) throw new NoSuchFieldError(owner.getName() + "." + name + descriptor);
        return found;
    }
    private static Class<?> findDeclaring(Class<?> owner, String name, String descriptor) {
        try { return declaring(owner, name, descriptor); }
        catch (NoSuchFieldError absent) { return null; }
    }

    // Out-of-line equivalents for methods that otherwise exceed the JVM 64KiB
    // code limit. These stores are inside the bootstrap monitor, not skipped.
    public static void array79(int[] array, int index, int value, String site) {
        Object token = before(array, null, site);
        try { array[index] = value; }
        catch (RuntimeException | Error e) { failed(token); throw e; }
        after(token);
    }
    public static void array80(long[] array, int index, long value, String site) {
        Object token = before(array, null, site);
        try { array[index] = value; }
        catch (RuntimeException | Error e) { failed(token); throw e; }
        after(token);
    }
    public static void array81(float[] array, int index, float value, String site) {
        Object token = before(array, null, site);
        try { array[index] = value; }
        catch (RuntimeException | Error e) { failed(token); throw e; }
        after(token);
    }
    public static void array82(double[] array, int index, double value, String site) {
        Object token = before(array, null, site);
        try { array[index] = value; }
        catch (RuntimeException | Error e) { failed(token); throw e; }
        after(token);
    }
    public static void array83(Object[] array, int index, Object value, String site) {
        Object token = before(array, value, site);
        try { array[index] = value; }
        catch (RuntimeException | Error e) { failed(token); throw e; }
        after(token);
    }
    public static void array84(Object array, int index, int value, String site) {
        Object token = before(array, null, site);
        try {
            if (array instanceof boolean[] booleans) booleans[index] = (value & 1) != 0;
            else ((byte[])array)[index] = (byte)value;
        }
        catch (RuntimeException | Error e) { failed(token); throw e; }
        after(token);
    }
    public static void array85(char[] array, int index, int value, String site) {
        Object token = before(array, null, site);
        try { array[index] = (char)value; }
        catch (RuntimeException | Error e) { failed(token); throw e; }
        after(token);
    }
    public static void array86(short[] array, int index, int value, String site) {
        Object token = before(array, null, site);
        try { array[index] = (short)value; }
        catch (RuntimeException | Error e) { failed(token); throw e; }
        after(token);
    }
}

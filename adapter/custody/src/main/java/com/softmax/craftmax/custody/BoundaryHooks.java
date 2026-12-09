package com.softmax.craftmax.custody;

/** Bootstrap-visible, authority-free entry point for injected pre-write hooks. */
public final class BoundaryHooks {
    private static volatile WriteBoundary boundary;
    private BoundaryHooks() {}
    static synchronized void install(WriteBoundary value) {
        if (boundary != null) throw new IllegalStateException("write boundary already installed");
        boundary = java.util.Objects.requireNonNull(value);
    }
    /** Hidden classes bypass instrumentation's ordinary definition callback.
     * Transform before definition, even before a boundary/lease exists: a hidden
     * writer can be retained indefinitely and used after future admissions.
     * Never fall back to the original bytes if transformation is unsupported.
     * The transformer's bytecode hierarchy is seeded with these supplied bytes,
     * so self references need no (nonexistent) loader resource for the hidden class. */
    public static java.lang.invoke.MethodHandles.Lookup defineHiddenClass(
            java.lang.invoke.MethodHandles.Lookup lookup, byte[] bytes, boolean initialize,
            java.lang.invoke.MethodHandles.Lookup.ClassOption[] options) throws IllegalAccessException {
        java.util.Objects.requireNonNull(lookup);
        byte[] transformed = HiddenDefinitions.installed() ? bytes
            : new StoreTransformer().transform(bytes.clone(), lookup.lookupClass().getClassLoader());
        return lookup.defineHiddenClass(transformed, initialize, options);
    }
    public static java.lang.invoke.MethodHandles.Lookup defineHiddenClassWithClassData(
            java.lang.invoke.MethodHandles.Lookup lookup, byte[] bytes, Object classData, boolean initialize,
            java.lang.invoke.MethodHandles.Lookup.ClassOption[] options) throws IllegalAccessException {
        java.util.Objects.requireNonNull(lookup);
        byte[] transformed = HiddenDefinitions.installed() ? bytes
            : new StoreTransformer().transform(bytes.clone(), lookup.lookupClass().getClassLoader());
        return lookup.defineHiddenClassWithClassData(transformed, classData, initialize, options);
    }

    /** The Java 21 native-definition byte operand, including reflection, dynamic
     * handles and JDK application factories. Ordinary definitions retain their
     * standard Instrumentation transform. Flag 2 is the pinned HIDDEN flag. */
    public static byte[] hiddenDefinitionBytes(byte[] bytes, java.lang.invoke.MethodHandles.Lookup lookup, int flags) {
        ClassLoader loader = lookup.lookupClass().getClassLoader();
        if ((flags & 2) == 0 || loader == null || loader == ClassLoader.getPlatformClassLoader()) return bytes;
        // Instrumentation adds monitor readability for ordinary transformed
        // classes. Hidden definitions bypass that service; never define a body
        // whose first barrier would fail linkage after a raw mutation prefix.
        if (!lookup.lookupClass().getModule().canRead(BoundaryHooks.class.getModule()))
            throw new IllegalStateException("hidden application module cannot read the custody boundary");
        return new StoreTransformer().transform(bytes.clone(), loader);
    }

    public static Object beforeHandle(java.lang.invoke.MethodHandle handle, String site) {
        return InstrumentedHandles.safe(handle) ? null : opaque(site);
    }
    public static java.lang.invoke.MethodHandle handleasType(java.lang.invoke.MethodHandle source, java.lang.invoke.MethodType type) {
        return InstrumentedHandles.asType(source,type);
    }
    public static java.lang.invoke.MethodHandle handlebindTo(java.lang.invoke.MethodHandle source, Object value) {
        return InstrumentedHandles.bindTo(source,value);
    }
    public static java.lang.invoke.MethodHandle handleasFixedArity(java.lang.invoke.MethodHandle source) {
        return InstrumentedHandles.asFixedArity(source);
    }
    public static java.lang.invoke.MethodHandle handleasVarargsCollector(java.lang.invoke.MethodHandle source, Class<?> array) {
        return InstrumentedHandles.asVarargsCollector(source,array);
    }
    public static java.lang.invoke.MethodHandle handleasSpreader(java.lang.invoke.MethodHandle source, Class<?> array, int length) {
        return InstrumentedHandles.asSpreader(source,array,length);
    }
    public static java.lang.invoke.MethodHandle handleasCollector(java.lang.invoke.MethodHandle source, Class<?> array, int length) {
        return InstrumentedHandles.asCollector(source,array,length);
    }
    public static Object before(Object storage, Object newReference, String site) {
        WriteBoundary current = boundary;
        return current == null ? null : current.before(storage, newReference, site);
    }
    /** Exact ordinary/reflective field coordinate; symbolic owners are resolved
     * using JVM field lookup, never by parsing a caller-provided site string. */
    public static Object beforeField(Object storage, Class<?> owner, String name, String descriptor,
                                     Object reference, String site) {
        WriteBoundary current = boundary;
        return current == null ? null : current.beforeField(storage, owner, name, descriptor, reference, site);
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
        if (token instanceof GeneratedArrays arrays) arrays.finish(false);
        else if (token != null) ((CustodyLedger.Write)token).close();
    }
    public static void failed(Object token) {
        if (token instanceof GeneratedArrays arrays) arrays.finish(true);
        else if (token != null) ((CustodyLedger.Write)token).failed();
    }

    /** Keep virtual toArray dispatch and generator invocation count/arguments.
     * Fence each ACTUAL generated destination before returning it to bootstrap
     * code, and retain its in-flight scope until the original call completes.
     * A generator is not assumed to allocate: it may return leased storage. */
    public static java.util.function.IntFunction<Object[]> generatedArrays(
            java.util.function.IntFunction<?> generator, String site) {
        return new GeneratedArrays(generator, site);
    }
    private static final class GeneratedArrays implements java.util.function.IntFunction<Object[]> {
        private final java.util.function.IntFunction<?> generator;
        private final String site;
        private final Thread owner = Thread.currentThread();
        private final java.util.ArrayList<Object> tokens = new java.util.ArrayList<>();
        private boolean closed;
        GeneratedArrays(java.util.function.IntFunction<?> generator, String site) {
            this.generator = generator; this.site = site;
        }
        @Override public Object[] apply(int length) {
            synchronized (this) {
                if (closed) throw new IllegalStateException("generated-array scope already completed");
            }
            // Never serialize arbitrary generator callbacks: parallel stream
            // generators may coordinate with another invocation of themselves.
            Object[] destination = (Object[])generator.apply(length);
            synchronized (this) {
                if (closed) throw new IllegalStateException("generated-array scope already completed");
                if (destination != null) {
                    // Bound retained scopes; refuse BEFORE releasing another array
                    // to bootstrap code. Previously returned arrays remain fenced.
                    if (tokens.size() == 1024) throw new IllegalStateException("generated-array scope capacity exhausted");
                    Object token = before(destination, null, site);
                    if (token != null) ((CustodyLedger.Write)token).completeOn(owner);
                    tokens.add(token);
                }
                return destination;
            }
        }
        synchronized void finish(boolean failed) {
            if (Thread.currentThread() != owner) throw new IllegalStateException("wrong generated-array completion thread");
            if (closed) throw new IllegalStateException("generated-array scope already completed");
            closed = true;
            // A parallel terminal operation may propagate a worker exception
            // without joining sibling writers already holding a destination.
            // Never equate exceptional return with native writer quiescence.
            if (failed && !tokens.isEmpty()) {
                WriteBoundary current = boundary;
                if (current != null) current.indeterminateGeneratedWrites(site);
            }
            Throwable first = null;
            for (int i = tokens.size() - 1; i >= 0; i--) try {
                if (failed || first != null) BoundaryHooks.failed(tokens.get(i));
                else BoundaryHooks.after(tokens.get(i));
            } catch (RuntimeException | Error failure) {
                if (first == null) first = failure; else first.addSuppressed(failure);
            }
            tokens.clear();
            if (first instanceof RuntimeException failure) throw failure;
            if (first instanceof Error failure) throw failure;
        }
    }
    private static boolean generatedArrayMethod(java.lang.reflect.Method method) {
        return method.getDeclaringClass().getClassLoader() == null
            && method.getDeclaringClass().getName().startsWith("java.util.")
            && !java.lang.reflect.Modifier.isStatic(method.getModifiers())
            && method.getName().equals("toArray") && method.getParameterCount() == 1
            && method.getParameterTypes()[0] == java.util.function.IntFunction.class
            && method.getReturnType() == Object[].class;
    }
    /** Clone only the reflective operand array, never modify caller storage.
     * Method.invoke itself stays in its original caller for access checks. */
    public static Object[] invocationArguments(java.lang.reflect.Method method, Object[] arguments, String site) {
        if (!generatedArrayMethod(method) || arguments == null || arguments.length != 1
                || arguments[0] != null && !(arguments[0] instanceof java.util.function.IntFunction<?>)) return arguments;
        return new Object[] {generatedArrays((java.util.function.IntFunction<?>)arguments[0], site)};
    }
    public static Object beforeStatic(Class<?> owner, String name, String descriptor,
                                      Object reference, String site) {
        Class<?> declared = declaring(owner, name, descriptor);
        return beforeField(declared, declared, name, descriptor, reference, site);
    }
    public static Object beforeReflective(java.lang.reflect.Field field, Object receiver,
                                          Object reference, String site) {
        if (field.getType().isPrimitive()) reference = null; // boxed Field.set is not reference publication
        Object storage = java.lang.reflect.Modifier.isStatic(field.getModifiers())
            ? field.getDeclaringClass() : receiver;
        return beforeField(storage, field.getDeclaringClass(), field.getName(), field.getType().descriptorString(), reference, site);
    }
    /** Instance/array VarHandles have an exact storage coordinate. They do not
     * execute application callbacks; equal/CAS-failed attempts are still writes.
     * Static handles cannot reveal their declaring owner and remain opaque. */
    public static Object beforeVarHandle(java.lang.invoke.VarHandle handle, Object coordinate,
                                         Object reference, String site) {
        if (handle.coordinateTypes().isEmpty()) return opaque(site);
        if (handle.varType().isPrimitive()) reference = null; // signature-polymorphic calls may box primitives
        return before(coordinate, reference, site);
    }
    /** Reflection into an instrumented body retains its ordinary barriers;
     * bootstrap mutators need an explicit destination, and unknown execution
     * loses the epoch before invocation rather than laundering a hidden writer. */
    public static Object beforeInvocation(java.lang.reflect.Method method, Object receiver,
                                          Object[] arguments, String site) {
        Class<?> owner = method.getDeclaringClass();
        if (owner.getClassLoader() == null && owner.getName().startsWith("com.softmax.craftmax.custody."))
            return null; // bootstrap monitor control/read API; never a native storage writer
        if (owner.getClassLoader() != null && NativeInputs.observed(owner)
                && !java.lang.reflect.Modifier.isNative(method.getModifiers()))
            return null; // actual body retains semantic + store/call barriers; readers are not writes
        if (!java.lang.reflect.Modifier.isStatic(method.getModifiers())
                && owner.getName().startsWith("java.util.") && StoreNames.collectionWrite(method.getName()))
            return before(receiver, null, site);
        if (!java.lang.reflect.Modifier.isStatic(method.getModifiers()) && owner.getName().startsWith("java.util.")
                && method.getName().equals("toArray") && method.getParameterCount()==1) {
            if(method.getParameterTypes()[0]==Object[].class) return before(arguments[0],null,site);
            if (generatedArrayMethod(method) && arguments[0] instanceof GeneratedArrays arrays) return arrays;
            return opaque(site); // unwrapped/unknown bootstrap array production
        }
        if (owner == java.lang.reflect.Array.class && method.getName().startsWith("set"))
            return before(arguments[0], null, site);
        if (owner == System.class && method.getName().equals("arraycopy"))
            return before(arguments[2], null, site);
        if ((owner == java.util.Arrays.class || owner == java.util.Collections.class)
                && StoreNames.bulkWrite(method.getName()))
            return before(arguments[0], null, site);
        return opaque(site);
    }
    // JVMS 5.4.3.2: own fields, then recursively superinterfaces, then superclass.
    // Descriptor is part of identity; Java source's name-only lookup is not enough.
    static Class<?> declaring(Class<?> owner, String name, String descriptor) {
        Boolean observed = NativeInputs.declaresField(owner, name, descriptor);
        if (Boolean.TRUE.equals(observed)) return owner;
        if (observed == null) for (java.lang.reflect.Field field : owner.getDeclaredFields())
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

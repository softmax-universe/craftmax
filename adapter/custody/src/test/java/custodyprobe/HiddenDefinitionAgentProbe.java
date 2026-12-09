package custodyprobe;

import com.softmax.craftmax.custody.*;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.lang.invoke.LambdaMetafactory;
import java.util.Arrays;
import java.nio.file.*;
import java.util.List;
import java.util.function.Consumer;

/** Forked real-agent linkage probe; never enables or replaces the production ledger. */
public final class HiddenDefinitionAgentProbe {
    @SuppressWarnings("unchecked")
    public static void main(String[] arguments) throws Exception {
        byte[] bytes = Files.readAllBytes(Path.of(arguments[0]));
        for (boolean data : List.of(false, true)) {
            var lookup = data
                ? MethodHandles.lookup().defineHiddenClassWithClassData(bytes, "bootstrap-data", false,
                    MethodHandles.Lookup.ClassOption.NESTMATE)
                : MethodHandles.lookup().defineHiddenClass(bytes, true);
            Class<?> type = lookup.lookupClass();
            if (!type.isHidden() || type.getClassLoader() != HiddenDefinitionAgentProbe.class.getClassLoader())
                throw new AssertionError("hidden definition lost its application loader");
            Consumer<Object> writer = (Consumer<Object>)type.getConstructor().newInstance();
            int[] array = {1}; writer.accept(array);
            if (array[0] != 1) throw new AssertionError("definition changed writer behavior");
            type.getMethod("selfWrite").invoke(writer);
            if (data && !"bootstrap-data".equals(type.getMethod("data").invoke(null)))
                throw new AssertionError("definition lost class data");
        }
        if (BoundaryHooks.class.getClassLoader() != null) throw new AssertionError("hooks not bootstrap owned");
        var status = MonitorRuntime.status();
        if (!status.installed() || status.qualified() || status.transformationFailures() != 0)
            throw new AssertionError("unexpected coverage: " + status);
        try {
            MonitorRuntime.ledger().acquire("helper", List.of(new CustodyLedger.Resource("cell", "hidden:0")));
            throw new AssertionError("hidden definition enabled production admission");
        } catch (IllegalStateException denied) {
            if (!"production custody requires atomic native binding".equals(denied.getMessage())) throw denied;
        }
        checkRetainedIndirectWriters(bytes);
        System.out.println("HIDDEN_BOOTSTRAP_TRANSFORM_OK " + status);
    }

    /** Separate TEST ledger only; never changes the production admission gate.
     * Definitions happen before binding so definition-time revocation cannot
     * satisfy these checks. Every observed loss must be the later hidden store. */
    @SuppressWarnings("unchecked")
    private static void checkRetainedIndirectWriters(byte[] bytes) throws Exception {
        var ctor = CustodyLedger.class.getDeclaredConstructor(java.util.function.BooleanSupplier.class, int.class);
        ctor.setAccessible(true);
        var testLedger = ctor.newInstance((java.util.function.BooleanSupplier)() -> true, 32);
        Class<?> boundaryType = Class.forName("com.softmax.craftmax.custody.WriteBoundary", true, null);
        var boundaryCtor = boundaryType.getDeclaredConstructor(CustodyLedger.class, int.class); boundaryCtor.setAccessible(true);
        Object testBoundary = boundaryCtor.newInstance(testLedger, 256);
        var bind = boundaryType.getDeclaredMethod("bind", Object.class, java.util.Collection.class); bind.setAccessible(true);
        var field = BoundaryHooks.class.getDeclaredField("boundary"); field.setAccessible(true);
        Object productionBoundary = field.get(null); field.set(null, testBoundary);
        try {
            var writers = new java.util.ArrayList<Consumer<Object>>();
            int index = 0;
            for (boolean data : List.of(false, true)) for (boolean dynamic : List.of(false, true)) {
                MethodHandles.Lookup lookup;
                if (dynamic) {
                    try {
                        var signature = data ? MethodType.methodType(MethodHandles.Lookup.class, byte[].class, Object.class,
                            boolean.class, MethodHandles.Lookup.ClassOption[].class)
                            : MethodType.methodType(MethodHandles.Lookup.class, byte[].class, boolean.class, MethodHandles.Lookup.ClassOption[].class);
                        var handle = MethodHandles.lookup().findVirtual(MethodHandles.Lookup.class,
                            data ? "defineHiddenClassWithClassData" : "defineHiddenClass", signature).asFixedArity();
                        lookup = data ? (MethodHandles.Lookup)handle.invokeExact(MethodHandles.lookup(), bytes,
                            (Object)"indirect-data", false, new MethodHandles.Lookup.ClassOption[0])
                            : (MethodHandles.Lookup)handle.invokeExact(MethodHandles.lookup(), bytes, true, new MethodHandles.Lookup.ClassOption[0]);
                    } catch (Throwable failure) { throw new AssertionError(failure); }
                } else {
                    var method = data ? MethodHandles.Lookup.class.getMethod("defineHiddenClassWithClassData", byte[].class,
                        Object.class, boolean.class, MethodHandles.Lookup.ClassOption[].class)
                        : MethodHandles.Lookup.class.getMethod("defineHiddenClass", byte[].class, boolean.class,
                            MethodHandles.Lookup.ClassOption[].class);
                    lookup = (MethodHandles.Lookup)method.invoke(MethodHandles.lookup(), data
                        ? new Object[]{bytes, "indirect-data", true, new MethodHandles.Lookup.ClassOption[0]}
                        : new Object[]{bytes, false, new MethodHandles.Lookup.ClassOption[0]});
                }
                writers.add((Consumer<Object>)lookup.lookupClass().getConstructor().newInstance());
            }
            // Runtime-built metafactory handles have no instrumented caller's
            // constant handle for IndirectWriters to bridge. Fence the generated
            // application lambda itself at the JDK definition boundary.
            int[] array = {1}; Runnable writer;
            try {
                var fill = MethodHandles.lookup().findStatic(Arrays.class, "fill", MethodType.methodType(void.class, int[].class, int.class));
                var site = LambdaMetafactory.metafactory(MethodHandles.lookup(), "run",
                    MethodType.methodType(Runnable.class, int[].class, int.class), MethodType.methodType(void.class), fill, MethodType.methodType(void.class));
                writer = (Runnable)site.getTarget().invokeExact(array, 1);
            } catch (Throwable failure) { throw new AssertionError(failure); }
            for (Consumer<Object> hidden : writers) {
                int[] storage = {1};
                var cell = new CustodyLedger.Resource("test-only", "indirect-hidden-" + ++index);
                bind.invoke(testBoundary, storage, List.of(cell));
                var grant = testLedger.acquire("test-helper", List.of(cell));
                var prior = testLedger.receipt(grant);
                if (!testLedger.validate(prior)) throw new AssertionError("initial indirect grant invalid");
                hidden.accept(storage);
                var lost = testLedger.receipt(grant);
                if (storage[0] != 1 || lost.state() != CustodyLedger.State.LOST || testLedger.validate(prior)
                        || !lost.reason().contains(":array")) throw new AssertionError("hidden identical store escaped: " + lost);
                System.out.println("HIDDEN_INDIRECT_DENIED case=" + index + " " + lost);
            }
            var resource = new CustodyLedger.Resource("test-only", "dynamic-lambda");
            bind.invoke(testBoundary, array, List.of(resource));
            var lease = testLedger.acquire("test-helper", List.of(resource));
            var original = testLedger.receipt(lease);
            if (!testLedger.validate(original)) throw new AssertionError("initial lambda grant invalid");
            writer.run();
            var after = testLedger.receipt(lease);
            if (array[0] != 1 || after.state() != CustodyLedger.State.LOST || testLedger.validate(original)
                    || !after.reason().contains("java/util/Arrays.fill")) throw new AssertionError("dynamic lambda escaped: " + after);
            System.out.println("DYNAMIC_LAMBDA_DENIED " + after);
        } finally { field.set(null, productionBoundary); }
    }
}

package com.softmax.craftmax.custody;

import java.io.*;
import java.lang.reflect.Field;
import java.util.*;
import it.unimi.dsi.fastutil.objects.Object2ObjectOpenHashMap;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/** Actual pinned library, no mock map implementation or relaxed hash switch. */
class PinnedFastutilGraphTest {
    private PinnedFastutilGraph reader;
    private NativeGraph graph;
    @BeforeAll static void recordInputs() throws Exception {
        // This graph-only test has no startup transformer. Explicitly supply the
        // exact original bytes; production has no resource-lookup fallback.
        for (Class<?> type : List.of(Object2ObjectOpenHashMap.class,
                Class.forName("it.unimi.dsi.fastutil.objects.AbstractObject2ObjectFunction"))) {
            try (InputStream in = type.getResourceAsStream("/" + type.getName().replace('.', '/') + ".class")) {
                NativeInputs.record(type.getClassLoader(), type.getName().replace('.', '/'), in.readAllBytes());
            }
        }
    }
    @BeforeEach void setup() throws Exception {
        reader = new PinnedFastutilGraph(getClass().getClassLoader(), 128);
        graph = new NativeGraph(value -> {
            if (reader.accepts(value)) return reader.children(value);
            if (value.getClass() == String.class || value.getClass() == byte[].class) return List.of();
            throw new IllegalArgumentException("unsupported test leaf: " + value.getClass());
        }, 256, 1024);
    }
    private static Object[] array(Object map, String name) throws Exception {
        Field field = Object2ObjectOpenHashMap.class.getDeclaredField(name);
        field.setAccessible(true); return (Object[]) field.get(map);
    }
    private static boolean containsIdentity(List<Object> closure, Object expected) {
        return closure.stream().anyMatch(value -> value == expected);
    }
    @Test void followsBackingArraysAndNestedValuesIncludingNullKey() throws Exception {
        var map = new Object2ObjectOpenHashMap<String,Object>();
        byte[] alias = {1}, nullKey = {2}; map.put("nested", new Object[]{alias}); map.put(null, nullKey);
        List<Object> closure = graph.closure(map);
        assertTrue(containsIdentity(closure, array(map, "key")));
        assertTrue(containsIdentity(closure, array(map, "value")));
        assertTrue(containsIdentity(closure, alias)); assertTrue(containsIdentity(closure, nullKey));
    }
    @Test void followsInheritedMutableDefaultReturnValue() {
        var map = new Object2ObjectOpenHashMap<String,Object>(); byte[] alias = {3};
        map.defaultReturnValue(alias);
        assertTrue(containsIdentity(graph.closure(map), alias));
    }
    @Test void rejectsSubclassesWithoutCallingTheirCallbacks() {
        var hostile = new Object2ObjectOpenHashMap<String,Object>() {
            @Override public int size() { throw new AssertionError("callback invoked"); }
            @Override public boolean isEmpty() { throw new AssertionError("callback invoked"); }
        };
        assertFalse(reader.accepts(hostile));
        assertThrows(IllegalArgumentException.class, () -> graph.closure(hostile));
    }
    @Test void boundsCapacityNotOnlyOccupiedEntries() throws Exception {
        var map = new Object2ObjectOpenHashMap<String,Object>(256);
        assertTrue(map.isEmpty());
        assertThrows(IllegalStateException.class, () -> graph.closure(map));
    }
    @Test void preservesIdentityWithCyclesAndDoesNotInvokeNodeEquality() {
        var map = new Object2ObjectOpenHashMap<String,Object>(); map.put("self", map);
        assertEquals(1L, graph.closure(map).stream().filter(v -> v == map).count());
    }
    @Test void verifiesDefiningClassResourceRatherThanUnrelatedLoaderResource() {
        ClassLoader alteredResources = new ClassLoader(getClass().getClassLoader()) {
            @Override public InputStream getResourceAsStream(String name) { return new ByteArrayInputStream(new byte[]{0}); }
        };
        // Classes are parent-owned, and verification deliberately follows the
        // actual defining Class resource, not an unrelated supplied loader.
        assertDoesNotThrow(() -> new PinnedFastutilGraph(alteredResources, 128));
        assertThrows(IllegalArgumentException.class, () -> new PinnedFastutilGraph(getClass().getClassLoader(), 0));
    }
    @Test void oldBackingArraysRemainFencedAfterRehashAndReacquisition() throws Exception {
        var map = new Object2ObjectOpenHashMap<String,Object>(1); map.put("one", new byte[]{1});
        Object[] oldValues = array(map, "value");
        CustodyLedger ledger = new CustodyLedger(() -> true, 16);
        WriteBoundary boundary = new WriteBoundary(ledger, 1024);
        Resource resource = new Resource("fastutil", "one");
        boundary.bindGraph(map, List.of(resource), graph);
        Lease first = ledger.acquire("helper", List.of(resource));
        // The real library rehash runs within a write-boundary scope; initial
        // and replacement arrays are closed before this scope completes.
        ledger.helperWrite(first, List.of(resource), () -> true, () -> {
            try (Write write = boundary.before(map, null, "fastutil ensureCapacity")) { map.ensureCapacity(32); }
        });
        assertNotSame(oldValues, array(map, "value"));
        assertTrue(ledger.validate(ledger.receipt(first)));
        ledger.release(first); Lease next = ledger.acquire("next", List.of(resource));
        Receipt original = ledger.receipt(next);
        try (Write write = boundary.before(oldValues, null, "retained old backing array identical store")) {
            oldValues[0] = oldValues[0];
            assertEquals(State.LOST, ledger.receipt(next).state());
        }
        assertFalse(ledger.validate(original));
    }
}

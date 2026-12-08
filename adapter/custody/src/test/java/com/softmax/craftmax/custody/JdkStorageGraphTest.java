package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

class JdkStorageGraphTest {
    private JdkStorageGraph reader;
    private NativeGraph graph;
    @BeforeEach void setup() throws Exception {
        reader = new JdkStorageGraph(256);
        graph = new NativeGraph(new NativeGraph.Reader() {
            @Override public Object owner(Object value) { return reader.owner(value); }
            @Override public List<Object> children(Object value) {
                if (reader.accepts(value)) return reader.children(value);
                if (value.getClass() == String.class || value.getClass() == byte[].class) return List.of();
                throw new IllegalArgumentException("unsupported test leaf: " + value.getClass());
            }
        }, 1024, 4096);
    }
    private static Object field(Object target, Class<?> owner, String name) throws Exception {
        Field field = owner.getDeclaredField(name); field.setAccessible(true); return field.get(target);
    }
    private static boolean containsIdentity(List<Object> values, Object expected) {
        return values.stream().anyMatch(value -> value == expected);
    }
    @Test void hashMapIncludesNativeTableAndEntryIdentities() throws Exception {
        HashMap<String,Object> map = new HashMap<>(); byte[] alias = {1}; map.put("key", alias);
        Object table = field(map, HashMap.class, "table"); Object entry = map.entrySet().iterator().next();
        List<Object> closure = graph.closure(map);
        assertTrue(containsIdentity(closure, table)); assertTrue(containsIdentity(closure, entry));
        assertTrue(containsIdentity(closure, alias));
    }
    @Test void arrayListIncludesSpareBackingSlotsNotOnlyLogicalContents() throws Exception {
        ArrayList<Object> list = new ArrayList<>(8);
        Object[] backing = (Object[])field(list, ArrayList.class, "elementData"); byte[] spare = {1}; backing[7] = spare;
        assertEquals(0, list.size());
        List<Object> closure = graph.closure(list);
        assertTrue(containsIdentity(closure, backing)); assertTrue(containsIdentity(closure, spare));
    }
    @Test void subclassesAreRefusedWithoutInvokingCollectionCallbacks() {
        HashMap<Object,Object> hostile = new HashMap<>() {
            @Override public Set<Entry<Object,Object>> entrySet() { throw new AssertionError("callback"); }
        };
        assertFalse(reader.accepts(hostile)); assertThrows(IllegalArgumentException.class, () -> graph.closure(hostile));
    }
    @Test void capacityBoundRejectsEmptyOversizedBackingStorage() {
        assertThrows(IllegalStateException.class, () -> graph.closure(new ArrayList<>(512)));
    }
    @Test void retainedMapEntryAndRemovedArrayRemainFencedAfterReacquisition() throws Exception {
        var map = new HashMap<String,Object>(); byte[] alias = {1}; map.put("key", alias);
        var entry = map.entrySet().iterator().next(); Object table = field(map, HashMap.class, "table");
        var ledger = new CustodyLedger(() -> true, 16); var boundary = new WriteBoundary(ledger, 4096);
        var resource = new Resource("jdk", "map"); boundary.bindGraph(map, List.of(resource), graph);
        Lease first = ledger.acquire("helper", List.of(resource));
        ledger.helperWrite(first, List.of(resource), () -> true, () -> {
            try (Write write = boundary.before(map, null, "clear map")) { map.clear(); }
        });
        assertTrue(ledger.validate(ledger.receipt(first))); ledger.release(first);
        Lease next = ledger.acquire("next", List.of(resource)); Receipt original = ledger.receipt(next);
        try (Write write = boundary.before(entry, alias, "old entry setValue")) {
            entry.setValue(alias); assertEquals(State.LOST, ledger.receipt(next).state());
        }
        assertFalse(ledger.validate(original)); ledger.release(next);
        next = ledger.acquire("third", List.of(resource));
        try (Write write = boundary.before(table, null, "old table identical write")) {
            ((Object[])table)[0] = ((Object[])table)[0]; assertEquals(State.LOST, ledger.receipt(next).state());
        }
    }
    @Test void treeifiedMapsFollowAllBootstrapNodeLinks() throws Exception {
        // Distinct strings with equal hashes trigger actual HashMap tree bins.
        List<String> keys = List.of("");
        for (int i = 0; i < 4; i++) {
            List<String> expanded = new ArrayList<>();
            for (String prefix : keys) { expanded.add(prefix + "Aa"); expanded.add(prefix + "BB"); }
            keys = expanded;
        }
        HashMap<String,Object> map = new HashMap<>(128);
        List<byte[]> aliases = new ArrayList<>();
        for (String key : keys) { byte[] alias = {1}; aliases.add(alias); map.put(key, alias); }
        assertTrue(map.entrySet().stream().anyMatch(entry -> entry.getClass().getName().equals("java.util.HashMap$TreeNode")));
        List<Object> closure = graph.closure(map);
        for (byte[] alias : aliases) assertTrue(containsIdentity(closure, alias));
    }
}

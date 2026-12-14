package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Fixed Java21 UUID registration dependency, NOT entity/world admission.
 * Compose in the complete binder's single bindAndAcquire supplier. Scan every
 * bucket and chain without map/entry/key callbacks. Values are identities only:
 * their mutable graphs must be bound separately. Even identical interpretation
 * stores under a helper permit revoke; no production coverage claim is made. */
final class JdkUuidRegistryPlan {
    private final Class<?> nodeType, arrayType;
    private final Field table, nextTable, sizeCtl, transferIndex, hash, key, val, next, most, least;
    private final int maxBuckets, maxEntries;
    private record Bits(long most, long least) {}

    JdkUuidRegistryPlan(int maxBuckets, int maxEntries) throws ReflectiveOperationException {
        if (maxBuckets <= 0 || maxEntries <= 0) throw new IllegalArgumentException("positive registry bounds required");
        this.maxBuckets = maxBuckets; this.maxEntries = maxEntries;
        nodeType = Class.forName("java.util.concurrent.ConcurrentHashMap$Node",false,null);
        arrayType = nodeType.arrayType();
        for (Class<?> type : List.of(ConcurrentHashMap.class,nodeType,arrayType,UUID.class))
            if (Runtime.version().feature() != 21 || type.getClassLoader() != null || type.getModule() != Object.class.getModule())
                throw new IllegalArgumentException("unsupported bootstrap UUID registry runtime");
        table = field(ConcurrentHashMap.class,"table",arrayType);
        nextTable = field(ConcurrentHashMap.class,"nextTable",arrayType);
        sizeCtl = field(ConcurrentHashMap.class,"sizeCtl",int.class);
        transferIndex = field(ConcurrentHashMap.class,"transferIndex",int.class);
        hash = field(nodeType,"hash",int.class); key = field(nodeType,"key",Object.class);
        val = field(nodeType,"val",Object.class); next = field(nodeType,"next",nodeType);
        most = field(UUID.class,"mostSigBits",long.class); least = field(UUID.class,"leastSigBits",long.class);
    }

    BindingPlan read(Object map, UUID expectedKey, Object expectedValue, Set<Resource> consumers) {
        exact(map,ConcurrentHashMap.class); exact(expectedKey,UUID.class);
        if (expectedValue == null) throw new IllegalArgumentException("nonnull registered identity required");
        Set<Resource> resources = Set.copyOf(consumers);
        if (resources.isEmpty()) throw new IllegalArgumentException("registry dependency needs consumers");
        if ((Integer)get(sizeCtl,map) <= 0 || get(nextTable,map) != null || (Integer)get(transferIndex,map) != 0)
            throw new IllegalArgumentException("registry initializing/resizing");
        Object raw = get(table,map); exact(raw,arrayType);
        Object[] buckets = (Object[])raw;
        if (buckets.length == 0 || buckets.length > maxBuckets || (buckets.length & (buckets.length-1)) != 0)
            throw new IllegalArgumentException("unsupported registry capacity");
        Bits wanted = bits(expectedKey);
        List<BindingPlan.Edge> edges = new ArrayList<>();
        for (Field f : List.of(table,nextTable,sizeCtl,transferIndex)) edges.add(new BindingPlan.Edge(map,f,resources,null));
        List<BindingPlan.FixedStorage> fixed = new ArrayList<>();
        // Whole-map attempts include equal puts and preexisting bootstrap
        // views/iterators/MapEntry.setValue; terminal table edges alone cannot
        // observe those uninstrumented JDK method bodies.
        fixed.add(new BindingPlan.FixedStorage(map,resources));
        fixed.add(new BindingPlan.FixedStorage(buckets,resources));
        Set<Object> uuids = Collections.newSetFromMap(new IdentityHashMap<>());
        uuids.add(expectedKey); fixed.add(new BindingPlan.FixedStorage(expectedKey,resources));
        Set<Object> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        Set<Bits> keys = new HashSet<>(); boolean found = false;
        for (int bucket = 0; bucket < buckets.length; bucket++) {
            for (Object node = buckets[bucket]; node != null; node = get(next,node)) {
                exact(node,nodeType); // Reject TreeBin, TreeNode, forwarding and reservation nodes.
                if (!seen.add(node) || seen.size() > maxEntries)
                    throw new IllegalArgumentException("unsupported registry chain or entry bound");
                Object uuid = get(key,node); exact(uuid,UUID.class);
                Bits bits = bits(uuid); int spread = spread(bits);
                Object registered = get(val,node);
                if ((Integer)get(hash,node) != spread || (spread & (buckets.length-1)) != bucket
                        || !keys.add(bits) || registered == null)
                    throw new IllegalArgumentException("invalid registry hash/key/value placement");
                if (bits.equals(wanted)) {
                    if (registered != expectedValue) throw new IllegalArgumentException("registered identity replaced");
                    found = true;
                }
                for (Field f : List.of(hash,key,val,next)) edges.add(new BindingPlan.Edge(node,f,resources,null));
                if (uuids.add(uuid)) fixed.add(new BindingPlan.FixedStorage(uuid,resources));
            }
        }
        if (!found) throw new IllegalArgumentException("missing registered identity");
        return new BindingPlan(List.of(),edges,fixed);
    }
    private Bits bits(Object uuid) { return new Bits((Long)get(most,uuid),(Long)get(least,uuid)); }
    private static int spread(Bits bits) {
        long hilo = bits.most ^ bits.least;
        int h = (int)(hilo >>> 32) ^ (int)hilo;
        return (h ^ (h >>> 16)) & 0x7fffffff;
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(name);
        if (f.getType() != type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported registry field: "+f);
        return f;
    }
    private static Object get(Field field,Object owner) {
        try { return field.get(owner); }
        catch (IllegalAccessException e) { throw new IllegalStateException("registry storage inaccessible",e); }
    }
    private static void exact(Object value,Class<?> type) {
        if (value == null || value.getClass() != type)
            throw new IllegalArgumentException("exact bootstrap registry storage required: "+type.getName());
    }
}

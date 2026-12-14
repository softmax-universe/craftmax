package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Fixed registration projection of pinned Moonrise fullChunks/holder tables.
 * This is NOT registered-world admission. The owning world/cache/holder edges
 * and terminal storage must be composed in the SAME bindAndAcquire transaction.
 * Deliberately conservative: any structural write anywhere in this table loses
 * the selected registration. Chunk values are identities, never graph roots.
 * No map method, iterator, equals/hashCode or application callback is invoked. */
final class PaperLongRegistryPlan {
    private static final String NAME = "ca.spottedleaf.concurrentutil.map.ConcurrentLong2ReferenceChainedHashTable";
    private final Class<?> mapType, entryType, arrayType;
    private final Field table, threshold, key, value, next, resize;
    private final int maxBuckets, maxEntries;

    PaperLongRegistryPlan(Object map, int maxBuckets, int maxEntries) throws ReflectiveOperationException {
        if (maxBuckets <= 0 || maxEntries <= 0) throw new IllegalArgumentException("positive registry bounds required");
        this.maxBuckets = maxBuckets; this.maxEntries = maxEntries;
        ClassLoader loader = map.getClass().getClassLoader();
        mapType = Class.forName(NAME,false,loader);
        entryType = Class.forName(NAME+"$TableEntry",false,loader);
        NativeInputs.verify(mapType,"62949132c2bc42860c54f0a661d147ff3db035fed12d57a5c22094e90065a1d7");
        NativeInputs.verify(entryType,"6146a35e0b92dd8e496c759f23a5f24c219356e912c4c7bec30b0804dae2b233");
        NativeInputs.verify(Class.forName("ca.spottedleaf.concurrentutil.util.HashUtil",false,loader),
            "448eac1383cc17f1f1ac5c2eab3b559900c1d80f4132aa067fe822f9cbfcb872");
        if (map.getClass() != mapType) throw new IllegalArgumentException("exact pinned registry required");
        arrayType = Array.newInstance(entryType,0).getClass();
        table = field(mapType,"table",arrayType); threshold = field(mapType,"threshold",int.class);
        key = field(entryType,"key",long.class); value = field(entryType,"value",Object.class);
        next = field(entryType,"next",entryType); resize = field(entryType,"resize",boolean.class);
    }

    BindingPlan read(Object map, long expectedKey, Object expectedValue, Resource resource) {
        if (map.getClass() != mapType || expectedValue == null)
            throw new IllegalArgumentException("exact registry and nonnull registered identity required");
        int state = (Integer)get(threshold,map);
        // -1 is valid even below maximum capacity (very large load factor).
        if (state <= 0 && state != -1) throw new IllegalArgumentException("registry resizing or invalid threshold");
        Object raw = get(table,map);
        if (raw == null || raw.getClass() != arrayType) throw new IllegalArgumentException("missing registry table");
        Object[] buckets = (Object[])raw;
        if (buckets.length == 0 || buckets.length > maxBuckets || (buckets.length & (buckets.length-1)) != 0)
            throw new IllegalArgumentException("unsupported registry capacity");
        Set<Resource> resources = Set.of(resource);
        List<BindingPlan.Edge> edges = new ArrayList<>();
        edges.add(new BindingPlan.Edge(map,table,resources,null));
        edges.add(new BindingPlan.Edge(map,threshold,resources,null));
        Set<Object> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        Set<Long> keys = new HashSet<>(); boolean found = false;
        for (int bucket = 0; bucket < buckets.length; bucket++) {
            for (Object node = buckets[bucket]; node != null; node = get(next,node)) {
                if (node.getClass() != entryType || !seen.add(node) || seen.size() > maxEntries)
                    throw new IllegalArgumentException("unsupported registry chain or entry bound");
                if (Boolean.TRUE.equals(get(resize,node)))
                    throw new IllegalArgumentException("registry forwarding marker");
                long k = (Long)get(key,node); Object registered = get(value,node);
                if (!keys.add(k) || registered == null || bucket(k,buckets.length) != bucket)
                    throw new IllegalArgumentException("invalid registry key/value placement");
                if (k == expectedKey) {
                    if (registered != expectedValue) throw new IllegalArgumentException("registered identity replaced");
                    found = true;
                }
                for (Field f : List.of(key,value,next,resize)) edges.add(new BindingPlan.Edge(node,f,resources,null));
            }
        }
        if (!found) throw new IllegalArgumentException("missing registered identity");
        return new BindingPlan(List.of(),edges,List.of(new BindingPlan.FixedStorage(buckets,resources)));
    }
    // Pinned getHash is (int)HashUtil.mix(long), not mix(int) or MurmurHash.
    static int bucket(long key, int capacity) {
        long h = key * -7046029254386353131L;
        h ^= h >>> 32; h ^= h >>> 16;
        return ((int)h) & (capacity-1);
    }
    private static Field field(Class<?> owner,String name,Class<?> type) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(name);
        if (f.getType()!=type || Modifier.isStatic(f.getModifiers()) || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported registry field: "+f);
        return f;
    }
    private static Object get(Field f,Object owner) {
        try { return f.get(owner); }
        catch (IllegalAccessException e) { throw new IllegalStateException("registry field inaccessible",e); }
    }
}

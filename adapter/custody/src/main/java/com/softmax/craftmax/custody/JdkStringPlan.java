package com.softmax.craftmax.custody;

import java.lang.reflect.*;
import java.nio.ByteOrder;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Bounded Java21 String interpretation storage. This is a fixed dependency,
 * not a mutable terminal graph. Read inside bindAndAcquire's supplier together
 * with all consumers; no content snapshots or String hash callbacks establish
 * custody. Normal bootstrap hash-cache population is harmless, but an external
 * attempted cache/value/coder/backing store (even equal) must revoke. */
final class JdkStringPlan {
    private final Field value, coder, hash, hashIsZero, compact, high, low;
    private final int maxStrings, maxBytes;

    JdkStringPlan(int maxStrings, int maxBytes) throws ReflectiveOperationException {
        if (maxStrings <= 0 || maxBytes <= 0) throw new IllegalArgumentException("positive String bounds required");
        this.maxStrings = maxStrings; this.maxBytes = maxBytes;
        if (Runtime.version().feature() != 21 || String.class.getClassLoader() != null)
            throw new IllegalArgumentException("unsupported String runtime");
        value = field(String.class,"value",byte[].class,false);
        coder = field(String.class,"coder",byte.class,false);
        hash = field(String.class,"hash",int.class,false);
        hashIsZero = field(String.class,"hashIsZero",boolean.class,false);
        compact = field(String.class,"COMPACT_STRINGS",boolean.class,true);
        Class<?> utf16 = Class.forName("java.lang.StringUTF16",true,null);
        high = field(utf16,"HI_BYTE_SHIFT",int.class,true);
        low = field(utf16,"LO_BYTE_SHIFT",int.class,true);
    }

    BindingPlan read(String[] strings, Set<Resource> consumers) {
        Objects.requireNonNull(strings);
        Set<Resource> resources = Set.copyOf(consumers);
        if (resources.isEmpty()) throw new IllegalArgumentException("String dependency needs consumers");
        // Bound input work as well as unique identities; repeated references
        // must not create an unbounded preflight loop.
        if (strings.length > maxStrings) throw new IllegalArgumentException("String count bound exceeded");
        boolean compactStrings = (Boolean)get(compact,null);
        int hi = (Integer)get(high,null), lo = (Integer)get(low,null);
        int nativeHi = ByteOrder.nativeOrder() == ByteOrder.BIG_ENDIAN ? 8 : 0;
        if (hi != nativeHi || lo != 8-nativeHi)
            throw new IllegalArgumentException("unsupported String UTF16 interpretation");
        Set<Object> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        Set<Object> arrays = Collections.newSetFromMap(new IdentityHashMap<>());
        List<BindingPlan.FixedStorage> fixed = new ArrayList<>();
        long bytes = 0;
        for (String string : strings) {
            if (string == null) throw new IllegalArgumentException("null String dependency");
            if (!seen.add(string)) continue;
            byte[] storage = (byte[])get(value,string);
            byte encoding = (Byte)get(coder,string);
            if (storage == null || encoding < 0 || encoding > 1 || (!compactStrings && encoding != 1)
                    || (encoding == 1 && (storage.length & 1) != 0))
                throw new IllegalArgumentException("unsupported String storage/coder");
            // Charge before scanning. Shared byte arrays are projected once but
            // scanned per distinct String (each has its own coder/cache).
            bytes += storage.length;
            if (bytes > maxBytes) throw new IllegalArgumentException("String byte-work bound exceeded");
            int expectedHash = 0;
            boolean wide = false;
            for (int i=0; i<storage.length; i += 1 << encoding) {
                int ch = storage[i] & 255;
                if (encoding == 1) ch = (ch << hi) | ((storage[i+1] & 255) << lo);
                wide |= ch > 255;
                expectedHash = 31 * expectedHash + ch;
            }
            if (compactStrings && encoding == 1 && !wide)
                throw new IllegalArgumentException("noncanonical compact String coder");
            int cached = (Integer)get(hash,string);
            boolean zero = (Boolean)get(hashIsZero,string);
            if ((cached != 0 && cached != expectedHash) || (zero && (expectedHash != 0 || cached != 0)))
                throw new IllegalArgumentException("String hash cache disagrees with backing bytes");
            fixed.add(new BindingPlan.FixedStorage(string,resources));
            if (arrays.add(storage)) fixed.add(new BindingPlan.FixedStorage(storage,resources));
        }
        return new BindingPlan(List.of(),List.of(
            new BindingPlan.Edge(String.class,compact,resources,null),
            new BindingPlan.Edge(high.getDeclaringClass(),high,resources,null),
            new BindingPlan.Edge(low.getDeclaringClass(),low,resources,null)),fixed);
    }

    private static Field field(Class<?> owner,String name,Class<?> type,boolean statik) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(name);
        if (f.getType() != type || Modifier.isStatic(f.getModifiers()) != statik || !f.trySetAccessible())
            throw new IllegalArgumentException("unsupported String field: "+f);
        return f;
    }
    private static Object get(Field field,Object owner) {
        try { return field.get(owner); }
        catch (IllegalAccessException e) { throw new IllegalStateException("String storage inaccessible",e); }
    }
}

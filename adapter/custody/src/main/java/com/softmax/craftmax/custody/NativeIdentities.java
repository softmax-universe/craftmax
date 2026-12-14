package com.softmax.craftmax.custody;

import java.lang.ref.*;
import java.util.*;

/** Stable server-assigned identities without retaining failed-admission roots.
 * IDs are monotonic and never recycled, including after retirement or refusal. */
final class NativeIdentities {
    private final ReferenceQueue<Object> queue=new ReferenceQueue<>();
    private final Map<Key,Long> values=new HashMap<>();
    private final int capacity;
    private long next;
    private static final class Key extends WeakReference<Object> {
        private final int hash;
        Key(Object value,ReferenceQueue<Object> queue) { super(Objects.requireNonNull(value),queue);hash=System.identityHashCode(value); }
        @Override public int hashCode() { return hash; }
        @Override public boolean equals(Object other) {
            if(this==other) return true;
            Object value=get();return value!=null && other instanceof Key key && value==key.get();
        }
    }
    NativeIdentities(int capacity) {
        if(capacity<=0) throw new IllegalArgumentException("positive native identity capacity required");
        this.capacity=capacity;
    }
    synchronized long identity(Object value) {
        Objects.requireNonNull(value);clean();Long old=values.get(new Key(value,null));if(old!=null) return old;
        if(values.size()>=capacity) throw new IllegalStateException("native identity capacity exhausted");
        long id=Math.incrementExact(next);values.put(new Key(value,queue),id);next=id;return id;
    }
    private void clean() { Reference<?> key;while((key=queue.poll())!=null) values.remove(key); }
}

package com.softmax.craftmax.custody.fixture;
import java.util.*;
public final class MapAliasWriter {
    public static void removeCollection(Collection<?> receiver,Object key) { receiver.remove(key); }
    public static void removeMap(Map<?,?> receiver,Object key) { receiver.remove(key); }
    public static void removeIterator(Iterator<?> receiver) { receiver.remove(); }
    public static void setEntry(Map.Entry<Object,Object> receiver,Object value) { receiver.setValue(value); }
    public static void putFirst(SequencedMap<Object,Object> receiver,Object key,Object value) { receiver.putFirst(key,value); }
    public static void putLast(SequencedMap<Object,Object> receiver,Object key,Object value) { receiver.putLast(key,value); }
    public static void pollFirstEntry(SequencedMap<?,?> receiver) { receiver.pollFirstEntry(); }
    public static void pollLastEntry(SequencedMap<?,?> receiver) { receiver.pollLastEntry(); }
    public static Runnable retainedPoll(SequencedMap<?,?> receiver) { return receiver::pollFirstEntry; }
}

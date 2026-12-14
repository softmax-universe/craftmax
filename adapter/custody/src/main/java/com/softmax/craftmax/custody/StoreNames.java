package com.softmax.craftmax.custody;

import java.util.Set;

/** Bootstrap-only names shared by reflection and ordinary invocation barriers. */
final class StoreNames {
    private static final Set<String> COLLECTION = Set.of(
        "add", "addAll", "set", "remove", "removeAll", "removeIf", "retainAll", "clear",
        "put", "putAll", "putIfAbsent", "replace", "replaceAll", "compute", "computeIfAbsent",
        "computeIfPresent", "merge", "sort", "setValue", "poll", "pollFirst", "pollLast",
        "offer", "offerFirst", "offerLast", "push", "pop", "addFirst", "addLast",
        "removeFirst", "removeLast", "removeFirstOccurrence", "removeLastOccurrence",
        "putFirst", "putLast", "pollFirstEntry", "pollLastEntry", "ensureCapacity", "trimToSize");
    private static final Set<String> BULK = Set.of("copy", "fill", "sort", "parallelSort", "setAll",
        "parallelSetAll", "shuffle", "swap", "rotate", "reverse", "replaceAll", "addAll");
    static boolean collectionWrite(String method) { return COLLECTION.contains(method); }
    static boolean bulkWrite(String method) { return BULK.contains(method); }
    private StoreNames() {}
}

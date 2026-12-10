package com.softmax.craftmax.adapter.core;

import java.util.Map;
import java.util.Set;
import java.util.function.BooleanSupplier;

/** Optional, host-owned recipe jobs in the body's ordinary task slot. */
public interface RecipeWork {
    Set<String> OPS = Set.of("mc.craft", "mc.smelt");
    interface Port { RecipeWork start(Action action); }
    /** Null means still cooking. The host must fence every read/write and callback. */
    Result tick(long now, BooleanSupplier active);
    default Map<String,Object> evidence() { return Map.of(); }
    default void cancel() {}
}

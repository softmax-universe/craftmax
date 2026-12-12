package com.softmax.craftmax.adapter.core;

/** Bounded plain observation data, never an instruction or authority. */
public final class EntityNames {
    private EntityNames() {}
    public static String observed(String name) {
        return name.codePoints().filter(c -> !Character.isISOControl(c)).limit(128)
            .collect(StringBuilder::new, StringBuilder::appendCodePoint, StringBuilder::append).toString();
    }
}

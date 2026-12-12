package com.softmax.craftmax.adapter.core;

/** Bounded plain observation data, never an instruction or authority. */
public final class EntityNames {
    private EntityNames() {}
    public static String observed(String name) {
        // A per-row UTF-8 budget keeps even 128 densely named entities within
        // the wire frame cap, including JSON escaping and terminal receipt fields.
        var out = new StringBuilder(); int bytes = 0;
        for (int c : name.codePoints().toArray()) {
            if (Character.isISOControl(c)) continue;
            int size = c <= 0x7f ? 1 : c <= 0x7ff ? 2 : c <= 0xffff ? 3 : 4;
            if (bytes + size > 64) break;
            out.appendCodePoint(c); bytes += size;
        }
        return out.toString();
    }
}

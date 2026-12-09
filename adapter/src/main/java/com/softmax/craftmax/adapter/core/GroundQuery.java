package com.softmax.craftmax.adapter.core;

import java.util.LinkedHashMap;
import java.util.Map;

/** Bounded local support observation, not a natural-terrain or excavation-floor oracle. */
public final class GroundQuery {
    public static final int MAX_DEPTH = 16;
    private GroundQuery() {}

    public interface Port {
        /** Must check loaded cells and claims before any native block read. */
        boolean available(int x, int y, int z);
        /** Resource ID for a solid block, or null for air, fluids and non-solid blocks. */
        String solidBlock(int x, int y, int z);
        /** Normal eye ray visibility; an occluded first solid must not reveal deeper blocks. */
        boolean visible(int x, int y, int z);
    }

    /** Starts immediately below the helper's feet voxel, in the same X/Z column. */
    public static Map<String,Object> observe(int x, int feetY, int z, Port port) {
        Map<String,Object> evidence = new LinkedHashMap<>();
        evidence.put("what", "ground");
        evidence.put("ground", null);
        for (int depth = 1; depth <= MAX_DEPTH; depth++) {
            long candidate = (long)feetY - depth;
            if (candidate < Integer.MIN_VALUE) break;
            int y = (int)candidate;
            if (!port.available(x, y, z)) break;
            String block = port.solidBlock(x, y, z);
            if (block == null) continue;
            if (port.visible(x, y, z)) evidence.put("ground",
                Map.of("pos", Map.of("x", x, "y", y, "z", z), "block", block));
            break;
        }
        return evidence;
    }
}

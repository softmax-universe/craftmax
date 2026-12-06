package com.softmax.craftmax.adapter.core;

import java.util.Map;

/** Inclusive block boxes; no server API. The demo caps the clipped volume at 96 cells. */
public final class RegionSelection {
    private RegionSelection() {}
    public record Point(int x, int y, int z) {
        public Map<String, Object> wire() { return Map.of("x", x, "y", y, "z", z); }
    }
    public record Box(Point min, Point max) {
        public Map<String, Object> wire() { return Map.of("min", min.wire(), "max", max.wire()); }
    }
    public static Box clip(Point a, Point b, Box claim) {
        Point min = new Point(Math.max(Math.min(a.x, b.x), claim.min.x),
            Math.max(Math.min(a.y, b.y), claim.min.y), Math.max(Math.min(a.z, b.z), claim.min.z));
        Point max = new Point(Math.min(Math.max(a.x, b.x), claim.max.x),
            Math.min(Math.max(a.y, b.y), claim.max.y), Math.min(Math.max(a.z, b.z), claim.max.z));
        if (min.x > max.x || min.y > max.y || min.z > max.z) return null;
        long dx = (long) max.x - min.x + 1, dy = (long) max.y - min.y + 1, dz = (long) max.z - min.z + 1;
        if (dx > 96 || dy > 96 || dz > 96) return null; // Bound before multiplying, including extreme coordinates.
        return dx * dy * dz <= 96 ? new Box(min, max) : null;
    }
}

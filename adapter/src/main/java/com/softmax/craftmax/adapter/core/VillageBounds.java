package com.softmax.craftmax.adapter.core;

/** Inclusive staff-configured block cells. No world reads or implicit authority expansion. */
public record VillageBounds(int minX, int minY, int minZ, int maxX, int maxY, int maxZ) {
    public VillageBounds {
        if (minX > maxX || minY > maxY || minZ > maxZ
            || (long)maxX-minX > 128 || (long)maxY-minY > 64 || (long)maxZ-minZ > 128
            || minX < -10000 || maxX > 10000 || minZ < -10000 || maxZ > 10000
            || minY < -64 || maxY > 319) throw new IllegalArgumentException("invalid village bounds");
    }
    public boolean contains(Vec3 p) {
        return Double.isFinite(p.x()) && Double.isFinite(p.y()) && Double.isFinite(p.z())
            && p.x() >= minX && p.x() < maxX+1.0 && p.y() >= minY && p.y() < maxY+1.0
            && p.z() >= minZ && p.z() < maxZ+1.0;
    }
    /** Fence the whole body footprint, not just its centre at a perimeter edge. */
    public boolean contains(Vec3 p, double halfWidth) {
        return contains(p) && p.x()-halfWidth >= minX && p.x()+halfWidth < maxX+1.0
            && p.z()-halfWidth >= minZ && p.z()+halfWidth < maxZ+1.0;
    }
}

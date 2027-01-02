package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.Vec3;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.world.phys.AABB;

/** Where a new helper appears: the usual spot when free, else nearby on the player's side of any wall. */
final class HelperSpawnSpot {
    private static final int RADIUS = 3;
    private static final double PLAYER_WIDTH = .6;
    private static final List<int[]> COLUMNS = columns();

    private HelperSpawnSpot() {}

    /** Null when there is no room. {@code feet} is the player's position. Never loads a chunk. */
    static Vec3 find(FabricBody body, Vec3 feet) {
        double lift = body.walks() ? 0 : 1;
        Vec3 usual = new Vec3(feet.x() + 1, feet.y() + lift, feet.z());
        if (body.canRoam(usual) && !body.blocked(usual)) return usual;
        // At most one block above the player's feet, so that the search cannot climb over a two-block wall.
        int[] heights = body.walks() ? new int[] {0, -1, 1} : new int[] {1, 0};
        for (int[] column : COLUMNS) for (int dy : heights) {
            Vec3 spot = new Vec3(Math.floor(feet.x()) + column[0] + .5, feet.y() + dy,
                Math.floor(feet.z()) + column[1] + .5);
            if (loaded(body, spot, body.entity.getBoundingBox().getXsize()) && body.canRoam(spot) && !body.blocked(spot)
                && (!body.walks() || floored(body, spot)) && reachable(body, feet, spot)) return spot;
        }
        return null;
    }

    /** Nearest first. The player's own column is left out: a boxed-in player has no room. */
    private static List<int[]> columns() {
        List<int[]> columns = new ArrayList<>();
        for (int x = -RADIUS; x <= RADIUS; x++)
            for (int z = -RADIUS; z <= RADIUS; z++) {
                int square = x * x + z * z;
                if (square > 0 && square <= RADIUS * RADIUS) columns.add(new int[] {x, z});
            }
        columns.sort(Comparator.comparingInt(c -> c[0] * c[0] + c[1] * c[1]));
        return columns;
    }

    private static AABB box(FabricBody body, Vec3 at, double width) {
        double half = width / 2;
        return new AABB(at.x() - half, at.y(), at.z() - half,
            at.x() + half, at.y() + body.entity.getBoundingBox().getYsize(), at.z() + half);
    }

    /** Native collision reads treat an unloaded chunk as empty, so require the whole footprint. */
    private static boolean loaded(FabricBody body, Vec3 at, double width) {
        AABB box = box(body, at, width);
        for (double x : new double[] {box.minX, box.maxX})
            for (double z : new double[] {box.minZ, box.maxZ})
                if (!body.level().hasChunkAt(BlockPos.containing(x, at.y(), z))) return false;
        return true;
    }

    /** A golem has gravity: require something to stand on at most one block down. */
    private static boolean floored(FabricBody body, Vec3 at) {
        AABB box = box(body, at, body.entity.getBoundingBox().getXsize());
        return !body.level().noCollision(body.entity,
            new AABB(box.minX, at.y() - 1, box.minZ, box.maxX, at.y(), box.maxZ));
    }

    /**
     * Sweep up, across and down from the player. The swept box is no wider than a player, so that
     * standing against a wall does not count as being walled off from everything along it.
     */
    private static boolean reachable(FabricBody body, Vec3 feet, Vec3 spot) {
        double high = Math.max(feet.y(), spot.y());
        Vec3 up = new Vec3(feet.x(), high, feet.z()), over = new Vec3(spot.x(), high, spot.z());
        return sweep(body, feet, up) && sweep(body, up, over) && sweep(body, over, spot);
    }

    private static boolean sweep(FabricBody body, Vec3 from, Vec3 to) {
        double width = Math.min(body.entity.getBoundingBox().getXsize(), PLAYER_WIDTH);
        int steps = (int) Math.ceil(from.distance(to) / .25);
        for (int i = 1; i <= steps; i++) {
            double t = i / (double) steps;
            Vec3 at = new Vec3(from.x() + (to.x() - from.x()) * t, from.y() + (to.y() - from.y()) * t,
                from.z() + (to.z() - from.z()) * t);
            if (!loaded(body, at, width) || !body.canRoam(at) || !body.level().noCollision(body.entity, box(body, at, width))) return false;
        }
        return true;
    }
}

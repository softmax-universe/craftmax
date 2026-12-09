package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.BuildPreview.Cell;
import com.softmax.craftmax.adapter.core.BuildPreview.Pos;
import java.util.*;
import java.util.function.Function;
import org.bukkit.Material;

/** Draft readiness only: never substitutes for BlockWorld's atomic placement checks. */
final class GhostPreviewSupport {
    private static final int[][] FACES = {{0,-1,0},{0,1,0},{-1,0,0},{1,0,0},{0,0,-1},{0,0,1}};

    /** Every connected component must grow from an actual solid world frontier.
     * Planned solid cells may carry that frontier, but cannot seed a floating cycle.
     * Occupied conflicting destinations are conservatively not ready either. */
    static boolean supported(List<Cell> cells, Function<Pos,Material> world) {
        if (cells.isEmpty()) return false;
        var pending = new HashMap<Pos,Material>();
        var reached = new HashSet<Pos>();
        var frontier = new ArrayDeque<Pos>();
        for (Cell cell : cells) {
            Material desired = Material.matchMaterial(cell.block());
            if (desired == null || !desired.isSolid()) return false;
            Pos p = cell.pos();
            Material actual = world.apply(p);
            if (actual == null || (!actual.isAir() && actual != desired)) return false;
            pending.put(p, desired);
            if (actual.isSolid() || neighbors(p).stream().map(world).anyMatch(m -> m != null && m.isSolid())) {
                reached.add(p);
                frontier.add(p);
            }
        }
        while (!frontier.isEmpty()) {
            for (Pos next : neighbors(frontier.removeFirst())) {
                if (pending.containsKey(next) && reached.add(next)) frontier.addLast(next);
            }
        }
        return reached.size() == pending.size();
    }

    private static List<Pos> neighbors(Pos p) {
        var result = new ArrayList<Pos>(6);
        for (int[] d : FACES) {
            long x = (long)p.x()+d[0], y = (long)p.y()+d[1], z = (long)p.z()+d[2];
            if (x >= Integer.MIN_VALUE && x <= Integer.MAX_VALUE && y >= Integer.MIN_VALUE
                    && y <= Integer.MAX_VALUE && z >= Integer.MIN_VALUE && z <= Integer.MAX_VALUE)
                result.add(new Pos((int)x, (int)y, (int)z));
        }
        return result;
    }

    private GhostPreviewSupport() {}
}

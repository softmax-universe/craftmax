package com.softmax.craftmax.adapter.paper;

import java.util.*;
import org.bukkit.*;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.util.BoundingBox;

/** Where a new helper appears: never inside a block. Reads loaded chunks only. */
final class HelperSpawnSpot {
    private static final int RADIUS = 3;
    private static final List<int[]> COLUMNS = columns();

    /** Mob box of the spawned body; golems are scaled by {@link GolemVisual}. */
    private record Shape(double width, double height, boolean walks) {}
    private static final Shape ALLAY = new Shape(.35, .6, false);
    private static final Shape GOLEM = new Shape(1.4 * GolemVisual.SCALE, 2.7 * GolemVisual.SCALE, true);

    private HelperSpawnSpot() {}

    /** The usual spot beside the player, else a nearby open one; null after saying there is none. */
    static Location find(Player player, String kind, CommandSender reply) {
        Shape shape = kind.equals("golem") ? GOLEM : ALLAY;
        Location feet = player.getLocation();
        Location usual = feet.clone().add(2, shape.walks() ? 0 : 1, 0);
        if (fits(shape, usual)) return usual;
        for (int[] column : COLUMNS) for (int dy : new int[] {0, -1, 1}) {
            Location spot = new Location(feet.getWorld(), feet.getBlockX() + column[0] + .5, usual.getY() + dy,
                feet.getBlockZ() + column[1] + .5, feet.getYaw(), feet.getPitch());
            if (fits(shape, spot) && reachable(shape, feet, spot)) return spot;
        }
        String refusal = "helper: no room to spawn here; move to open space and try again";
        reply.sendMessage(refusal);
        if (reply != player) player.sendMessage(refusal);
        return null;
    }

    /** Nearest first; the player's own column last, so the helper usually does not appear inside them. */
    private static List<int[]> columns() {
        List<int[]> columns = new ArrayList<>();
        for (int x = -RADIUS; x <= RADIUS; x++)
            for (int z = -RADIUS; z <= RADIUS; z++) if (x != 0 || z != 0) columns.add(new int[] {x, z});
        columns.sort(Comparator.comparingInt(c -> c[0] * c[0] + c[1] * c[1]));
        columns.add(new int[] {0, 0});
        return columns;
    }

    private static boolean fits(Shape shape, Location at) {
        if (!clear(shape, at) || !at.getWorld().getWorldBorder().isInside(at)) return false;
        if (!shape.walks()) return true;
        // A golem has gravity: require a floor at most one block down.
        double half = shape.width() / 2;
        return at.getWorld().hasCollisionsIn(new BoundingBox(at.getX() - half, at.getY() - 1, at.getZ() - half,
            at.getX() + half, at.getY(), at.getZ() + half));
    }

    private static boolean clear(Shape shape, Location at) {
        World world = at.getWorld();
        double half = shape.width() / 2;
        if (at.getY() < world.getMinHeight() || at.getY() + shape.height() >= world.getMaxHeight()) return false;
        for (int x = (int) Math.floor(at.getX() - half) >> 4; x <= (int) Math.floor(at.getX() + half) >> 4; x++)
            for (int z = (int) Math.floor(at.getZ() - half) >> 4; z <= (int) Math.floor(at.getZ() + half) >> 4; z++)
                if (!world.isChunkLoaded(x, z)) return false;
        return !world.hasCollisionsIn(new BoundingBox(at.getX() - half, at.getY() + .001, at.getZ() - half,
            at.getX() + half, at.getY() + shape.height(), at.getZ() + half));
    }

    /** An alternative must not be behind a wall: sweep the body up, across and down from the player. */
    private static boolean reachable(Shape shape, Location from, Location to) {
        double high = Math.max(from.getY(), to.getY());
        Location a = from.clone(), b = to.clone();
        a.setY(high); b.setY(high);
        return sweep(shape, from, a) && sweep(shape, a, b) && sweep(shape, b, to);
    }

    private static boolean sweep(Shape shape, Location from, Location to) {
        int steps = (int) Math.ceil(from.distance(to) / .25);
        for (int i = 1; i <= steps; i++) {
            var offset = to.toVector().subtract(from.toVector()).multiply(i / (double) steps);
            if (!clear(shape, from.clone().add(offset))) return false;
        }
        return true;
    }
}

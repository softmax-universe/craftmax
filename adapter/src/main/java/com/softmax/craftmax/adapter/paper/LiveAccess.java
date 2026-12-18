package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import java.util.function.Predicate;
import org.bukkit.Location;
import org.bukkit.entity.Mob;

/** Revalidate the live host before a block lookup can load a chunk or expose state. */
final class LiveAccess {
    private LiveAccess() {}
    static String block(Mob body, Action action, Predicate<Location> claimed) {
        if (!body.isValid()) return "body_gone";
        var world = body.getWorld();
        int x = ((Number)action.args().get("x")).intValue();
        int y = ((Number)action.args().get("y")).intValue();
        int z = ((Number)action.args().get("z")).intValue();
        if (y < world.getMinHeight() || y >= world.getMaxHeight()
            || !claimed.test(new Location(world, x, y, z))) return "not_in_claim";
        return world.isChunkLoaded(x >> 4, z >> 4) ? null : "out_of_reach";
    }
}

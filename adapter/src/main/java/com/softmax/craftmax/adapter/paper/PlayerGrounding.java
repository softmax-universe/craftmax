package com.softmax.craftmax.adapter.paper;

import java.util.LinkedHashMap;
import java.util.Map;
import org.bukkit.FluidCollisionMode;
import org.bukkit.Location;
import org.bukkit.entity.Player;
import com.softmax.craftmax.adapter.core.RegionSelection;

/** Shared read-only owner grounding for chat, click and job-menu events. */
final class PlayerGrounding {
    private PlayerGrounding() {}
    private static RegionSelection.Point point(Location l) {
        return new RegionSelection.Point(l.getBlockX(), l.getBlockY(), l.getBlockZ());
    }
    static Map<String,Object> capture(Player player, String playerId, String dataClass) {
        Map<String,Object> data = new LinkedHashMap<>();
        data.put("player", playerId); data.put("data_class", dataClass);
        data.put("owner_pos", point(player.getLocation()).wire());
        var ray = player.rayTraceBlocks(6, FluidCollisionMode.NEVER);
        var hit = ray == null ? null : ray.getHitBlock();
        Map<String,Object> looking = hit == null ? null : new LinkedHashMap<>(point(hit.getLocation()).wire());
        if (looking != null) looking.put("block", hit.getType().getKey().toString());
        data.put("looking_at", looking); return data;
    }
}

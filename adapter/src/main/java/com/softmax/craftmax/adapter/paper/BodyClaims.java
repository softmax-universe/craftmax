package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.RegionSelection;
import java.util.UUID;
import org.bukkit.World;
import org.bukkit.entity.Mob;
import org.bukkit.configuration.file.YamlConfiguration;

/** Live claim geometry, never an observation cache. */
final class BodyClaims {
    private BodyClaims() {}
    static boolean contains(Mob entity, YamlConfiguration index, UUID owner, int r, boolean enforced, org.bukkit.Location l) {
        if (l.getWorld() == null || !l.getWorld().equals(entity.getWorld())) return false;
        if (!enforced) return true;
        var box = box(entity, index, owner, r);
        return box != null && l.getBlockX() >= box.min().x() && l.getBlockX() <= box.max().x()
            && l.getBlockZ() >= box.min().z() && l.getBlockZ() <= box.max().z();
    }
    static RegionSelection.Box box(Mob entity, YamlConfiguration index, UUID owner, int r) {
        String path = "claims." + owner; World w = entity.getWorld();
        if (!w.getUID().toString().equals(index.getString(path + ".world"))) return null;
        int x = index.getInt(path + ".x"), z = index.getInt(path + ".z");
        return new RegionSelection.Box(new RegionSelection.Point(x-r, w.getMinHeight(), z-r),
            new RegionSelection.Point(x+r-1, w.getMaxHeight()-1, z+r-1));
    }
}

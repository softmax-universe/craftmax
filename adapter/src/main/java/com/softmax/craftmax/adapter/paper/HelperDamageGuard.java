package com.softmax.craftmax.adapter.paper;

import org.bukkit.NamespacedKey;
import org.bukkit.entity.Entity;
import org.bukkit.entity.LivingEntity;
import org.bukkit.entity.Player;
import org.bukkit.entity.Projectile;
import org.bukkit.entity.Tameable;
import org.bukkit.entity.Villager;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.Plugin;

/** Defence in depth for damage originating from server-marked helper bodies. */
final class HelperDamageGuard implements Listener {
    private final NamespacedKey helperKey;

    HelperDamageGuard(Plugin plugin) {
        this(new NamespacedKey(plugin, "helper_id"));
    }

    HelperDamageGuard(NamespacedKey helperKey) {
        this.helperKey = helperKey;
    }

    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onDamage(EntityDamageByEntityEvent event) {
        if (event.isCancelled()) return;
        Entity source = event.getDamager();
        if (source instanceof Projectile projectile) {
            if (!(projectile.getShooter() instanceof Entity shooter)) return;
            source = shooter;
        }
        if (source.getPersistentDataContainer().has(helperKey, PersistentDataType.STRING)
                && protectedTarget(event.getEntity())) event.setCancelled(true);
    }

    private static boolean protectedTarget(Entity target) {
        return target instanceof Player || target instanceof Villager
            || target instanceof Tameable tameable && tameable.isTamed()
            || target instanceof LivingEntity && target.customName() != null;
    }
}

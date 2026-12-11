package com.softmax.craftmax.adapter.paper;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import net.kyori.adventure.text.Component;
import org.bukkit.Bukkit;
import org.bukkit.Color;
import org.bukkit.Location;
import org.bukkit.NamespacedKey;
import org.bukkit.entity.Display;
import org.bukkit.entity.Entity;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;
import org.bukkit.entity.TextDisplay;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.EntityDeathEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerTeleportEvent;
import org.bukkit.event.world.EntitiesLoadEvent;
import org.bukkit.event.world.EntitiesUnloadEvent;
import org.bukkit.persistence.PersistentDataType;

/** Ephemeral, private head labels. All entry points run on the server thread. */
final class HelperBubbles implements Listener {
    private final AdapterPlugin plugin;
    private final NamespacedKey key;
    private final Map<UUID, Bubble> bubbles = new HashMap<>();
    private boolean running;

    private record Bubble(Mob body, UUID owner, TextDisplay display) {}

    HelperBubbles(AdapterPlugin plugin) {
        this.plugin = plugin;
        key = new NamespacedKey(plugin, "helper_bubble");
    }

    void start() {
        sweepWorlds(true);
        running = true;
        plugin.getServer().getPluginManager().registerEvents(this, plugin);
    }

    void update(Mob body, Player owner, String status, String externalStatus, boolean enabled) {
        if (!body.isValid() || body.isDead()) { remove(body); return; }
        if (owner != null && owner.isOnline() && owner.getWorld().equals(body.getWorld()))
            lookAtOwner(body, owner, externalStatus);
        String text = enabled ? HelperHud.bubbleText(status) : "";
        if (text.isEmpty() || owner == null || !owner.isOnline() || !owner.getWorld().equals(body.getWorld())) {
            remove(body);
            return;
        }
        UUID id = body.getUniqueId();
        Bubble bubble = bubbles.get(id);
        if (bubble != null && (!bubble.display().isValid() || !bubble.owner().equals(owner.getUniqueId()))) {
            remove(body);
            bubble = null;
        }
        // Place cleanly above the entity's custom nameplate (~height + 0.5, i.e. eye + 0.74 for Allay)
        // so 2-line bubbles never occlude "[AI] Pip" even when viewed from above.
        Location at = body.getEyeLocation().add(0, 1.25, 0);
        if (bubble == null) {
            // Privacy and non-persistence must be configured before the spawn packet.
            TextDisplay display = body.getWorld().spawn(at, TextDisplay.class, d -> {
                d.setVisibleByDefault(false);
                d.setPersistent(false);
                d.getPersistentDataContainer().set(key, PersistentDataType.STRING, id.toString());
                d.setBillboard(Display.Billboard.CENTER);
                d.setBackgroundColor(Color.fromARGB(160, 15, 23, 42));
                d.setLineWidth(180);
                d.setShadowed(false);
                d.text(Component.text(text));
            });
            bubble = new Bubble(body, owner.getUniqueId(), display);
            bubbles.put(id, bubble);
            owner.showEntity(plugin, display);
        } else {
            bubble.display().teleport(at);
            bubble.display().text(Component.text(text));
        }
    }

    static boolean isListening(String status) {
        return status != null && (status.equals("Listening…") || status.equals("Listening...") || status.startsWith("Listening:"));
    }

    static boolean isThinking(String externalStatus) {
        if (externalStatus == null) return false;
        String trimmed = externalStatus.trim();
        if (trimmed.isEmpty() || trimmed.equalsIgnoreCase("waiting for orders.") || isListening(trimmed)) return false;
        return true;
    }

    static void animateIdle(Mob body, Location anchor, String externalStatus, long ticks) {
        if (isThinking(externalStatus)) {
            Location anim = anchor.clone().add(0, Math.sin(ticks * 0.15) * 0.12, 0);
            var block = anim.getBlock();
            if (block != null && block.getType() != null && block.getType().isSolid()) anim = anchor.clone();
            anim.setYaw(body.getLocation().getYaw());
            anim.setPitch(body.getLocation().getPitch());
            body.teleport(anim);
        } else if (body.getLocation().distanceSquared(anchor) > 0.0001) {
            body.teleport(anchor);
        }
    }

    private static void lookAtOwner(Mob body, Player owner, String status) {
        if (!isListening(status)) return;
        Location eye = body.getEyeLocation();
        Location target = owner.getEyeLocation();
        if (eye.distanceSquared(target) > 64) return;
        var direction = target.toVector().subtract(eye.toVector());
        if (direction.lengthSquared() < 1.0e-8) return;
        eye.setDirection(direction);
        body.setRotation(eye.getYaw(), eye.getPitch());
    }

    void remove(Entity body) {
        Bubble bubble = bubbles.remove(body.getUniqueId());
        if (bubble != null) bubble.display().remove();
    }

    private void reveal(Player owner) {
        if (!running || !owner.isOnline()) return;
        for (Bubble b : bubbles.values())
            if (b.owner().equals(owner.getUniqueId()) && b.body().isValid() && b.display().isValid()
                && b.display().getWorld().equals(owner.getWorld())) owner.showEntity(plugin, b.display());
    }

    @EventHandler public void joined(PlayerJoinEvent event) { reveal(event.getPlayer()); }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void teleported(PlayerTeleportEvent event) {
        // The event is pre-teleport; re-track after the client's world/chunks change.
        Player owner = event.getPlayer();
        plugin.getServer().getScheduler().runTask(plugin, () -> reveal(owner));
    }

    @EventHandler public void died(EntityDeathEvent event) { remove(event.getEntity()); }

    @EventHandler public void loaded(EntitiesLoadEvent event) { sweep(event.getEntities(), false); }

    @EventHandler public void unloaded(EntitiesUnloadEvent event) {
        for (Entity entity : event.getEntities()) remove(entity);
        sweep(event.getEntities(), true);
        sweepWorlds(false);
    }

    private void sweep(List<Entity> entities, boolean all) {
        for (Entity entity : entities) {
            if (!(entity instanceof TextDisplay)) continue;
            String id = entity.getPersistentDataContainer().get(key, PersistentDataType.STRING);
            if (id == null) continue;
            boolean live = !all && bubbles.values().stream().anyMatch(b -> b.display() == entity && b.body().isValid());
            if (!live) entity.remove();
        }
    }

    private void sweepWorlds(boolean all) {
        for (var world : Bukkit.getWorlds()) sweep(world.getEntities(), all);
    }

    void shutdown() {
        running = false;
        for (Bubble b : bubbles.values()) b.display().remove();
        bubbles.clear();
        sweepWorlds(true);
    }
}

package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.HelperMood;

import org.bukkit.Location;
import org.bukkit.Particle;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;

/** Tick-clock presentation state, owned by one Body (never persisted or replayed). */
final class HelperPresence {
    private final com.softmax.craftmax.adapter.core.HelperPresenceState state = new com.softmax.craftmax.adapter.core.HelperPresenceState();
    private HelperMood requested;
    private long since;
    private boolean burst;

    HelperMood mood(HelperMood next, long tick) {
        if (next != requested) { requested = next; since = tick; burst = false; }
        return state.mood(next, tick);
    }

    static com.softmax.craftmax.adapter.core.HelperPresenceState.Pose pose(HelperMood mood, long age) {
        return com.softmax.craftmax.adapter.core.HelperPresenceState.pose(mood, age);
    }

    static boolean sameWorldOwner(Mob body, Player owner) {
        return owner != null && owner.isOnline() && owner.getWorld().equals(body.getWorld());
    }

    void subtitle(HelperBodies.Body body, boolean enabled, String text) {
        Player owner = body.player();
        if (enabled && body.entity.isValid() && !body.entity.isDead() && body.presentable(owner))
            HelperHud.renderSubtitle(owner, text);
    }

    void present(HelperBodies.Body body, boolean presentable, boolean hudEnabled, long tick, HelperBubbles bubbles) {
        if (!presentable) body.clearPresence();
        boolean active = body.runner.activeId() != null;
        present(body.entity, body.player(), body.anchor, body.externalMood, body.walker(), active,
            presentable && hudEnabled, tick, bubbles, HelperHud.status(active, body.statusText, body.externalStatus));
    }

    void present(Mob body, Player owner, Location anchor, HelperMood explicitMood,
                 boolean walker, boolean active, boolean enabled, long tick, HelperBubbles bubbles, String status) {
        HelperMood current = tick(body, owner, anchor,
            explicitMood != null ? explicitMood : HelperMood.infer(status), walker, active, enabled, tick);
        bubbles.update(body, owner, status, current, enabled);
    }

    HelperMood tick(Mob body, Player owner, Location anchor, HelperMood next,
                    boolean walker, boolean active, boolean enabled, long tick) {
        HelperMood current = mood(next, tick);
        // This guard includes facing and particles, not just translation. TaskRunner owns active flight.
        if (walker || active || !body.isValid() || body.isDead()) { burst = true; return current; }
        boolean visible = enabled && owner != null && owner.isOnline() && owner.getWorld().equals(body.getWorld());
        var pose = pose(visible ? current : HelperMood.IDLE, tick - since);
        Location at = anchor.clone().add(0, pose.height(), 0);
        if (!body.getWorld().equals(at.getWorld())) return current;
        Location from = body.getLocation();
        // Sweep the complete body volume, not only the destination's feet block (ceilings/slabs too).
        double half = body.getWidth() / 2;
        var box = new org.bukkit.util.BoundingBox(from.getX() - half, from.getY(), from.getZ() - half,
            from.getX() + half, from.getY() + body.getHeight(), from.getZ() + half);
        var swept = box.clone().union(box.clone().shift(at.toVector().subtract(from.toVector())));
        if (body.getWorld().hasCollisionsIn(swept)) return current;
        at.setYaw(anchor.getYaw() + pose.yaw());
        if (from.distanceSquared(at) > 0.0001 || from.getYaw() != at.getYaw() || from.getPitch() != at.getPitch())
            body.teleport(at);
        if (visible && current == HelperMood.LISTENING) HelperBubbles.lookAtOwner(body, owner);
        if (!burst) {
            burst = true; // A completion is a single burst, never replayed when the owner returns.
            if (visible && current == HelperMood.DONE) {
                Location eye = body.getEyeLocation();
                owner.spawnParticle(Particle.HAPPY_VILLAGER, eye, 6, 0.25, 0.25, 0.25, 0);
                owner.spawnParticle(Particle.NOTE, eye, 3, 0.2, 0.2, 0.2, 0);
            }
        }
        return current;
    }
}

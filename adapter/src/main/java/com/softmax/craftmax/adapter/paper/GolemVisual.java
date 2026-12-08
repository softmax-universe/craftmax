package com.softmax.craftmax.adapter.paper;

import java.util.*;
import org.bukkit.*;
import org.bukkit.attribute.Attribute;
import org.bukkit.entity.*;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.Plugin;
import org.bukkit.util.Transformation;
import org.joml.Quaternionf;
import org.joml.Vector3f;

/** Cosmetic only: no passengers, collision, inventory, tickets or wire identity.
 * Displays are deliberately nonpersistent. The mob is the sole durable authority;
 * old tagged displays are swept on chunk load before bodies are adopted.
 */
final class GolemVisual {
    // Vanilla IronGolem is 1.4 wide / 2.7 tall. 0.55 is NOT doorway-sized.
    static final double SCALE = 0.4;
    enum Mode {
        DISPLAY, SCALED_IRON;
        static Mode parse(String value) {
            return switch (value) {
                case "display" -> DISPLAY;
                case "scaled-iron" -> SCALED_IRON;
                default -> throw new IllegalArgumentException("golem.visual must be display or scaled-iron");
            };
        }
    }
    record Part(String key, Material block, float x, float y, float z, float w, float h, float d, int swing) {}
    // Coordinates in blocks, front is +Z. Ten vanilla block displays, 0.6 x 1.75 silhouette.
    static final List<Part> PARTS = List.of(
        new Part("body", Material.SMOOTH_QUARTZ, -.22f, .5f, -.16f, .44f, .56f, .32f, 0),
        new Part("head", Material.SMOOTH_QUARTZ, -.24f, 1.12f, -.2f, .48f, .5f, .4f, 0),
        new Part("left_leg", Material.SMOOTH_QUARTZ, -.22f, 0, -.1f, .19f, .5f, .2f, 1),
        new Part("right_leg", Material.SMOOTH_QUARTZ, .03f, 0, -.1f, .19f, .5f, .2f, -1),
        new Part("left_arm", Material.SMOOTH_QUARTZ, -.3f, .56f, -.1f, .08f, .5f, .2f, -1),
        new Part("right_arm", Material.SMOOTH_QUARTZ, .22f, .56f, -.1f, .08f, .5f, .2f, 1),
        new Part("eye", Material.OBSERVER, -.16f, 1.25f, .12f, .32f, .22f, .1f, 0),
        new Part("visor", Material.LIGHT_BLUE_STAINED_GLASS, -.22f, 1.22f, .22f, .44f, .28f, .04f, 0),
        new Part("belt", Material.REDSTONE_BLOCK, -.225f, .75f, -.165f, .45f, .06f, .33f, 0),
        new Part("circuit", Material.CUT_COPPER, -.14f, 1.63f, -.12f, .28f, .12f, .24f, 0));
    private final IronGolem base;
    private final NamespacedKey idKey, partKey;
    private final List<BlockDisplay> displays = new ArrayList<>();
    private Location previous;
    private float phase;
    private int workTicks;
    private int walkTicks;
    // GroundNavigation advances every 200ms (four server ticks).
    static final int STEP_TICKS = 4;

    static void configure(IronGolem base, Mode mode) {
        var scale = base.getAttribute(Attribute.SCALE);
        if (scale == null) throw new IllegalStateException("Paper SCALE attribute unavailable");
        scale.setBaseValue(SCALE);
        base.setInvisible(mode == Mode.DISPLAY);
    }
    static boolean isPart(Entity e, NamespacedKey partKey) {
        return e instanceof BlockDisplay && e.getPersistentDataContainer().has(partKey, PersistentDataType.STRING);
    }
    GolemVisual(Plugin plugin, IronGolem base, String id, Mode mode) {
        this.base = base;
        idKey = new NamespacedKey(plugin, "helper_id");
        partKey = new NamespacedKey(plugin, "golem_part");
        previous = base.getLocation();
        if (mode == Mode.SCALED_IRON) return;
        try {
            for (Part part : PARTS) {
                BlockDisplay display = base.getWorld().spawn(origin(), BlockDisplay.class, d -> {
                    d.setPersistent(false); d.setGravity(false); d.setInvulnerable(true);
                    d.getPersistentDataContainer().set(idKey, PersistentDataType.STRING, id);
                    d.getPersistentDataContainer().set(partKey, PersistentDataType.STRING, part.key());
                    var block = part.block().createBlockData();
                    if (block instanceof org.bukkit.block.data.Directional directional) directional.setFacing(org.bukkit.block.BlockFace.SOUTH);
                    d.setBlock(block);
                    d.setTeleportDuration(STEP_TICKS); d.setInterpolationDuration(2);
                    d.setTransformation(transform(part, 0));
                });
                displays.add(display);
            }
        } catch (RuntimeException e) { close(); throw e; }
    }
    private Location origin() {
        Location at = base.getLocation(); at.setPitch(0); return at;
    }
    static Transformation transform(Part part, float angle) {
        // Rotate at the top of each limb, not at the block corner.
        Quaternionf rotation = new Quaternionf().rotateX(angle);
        Vector3f offset = new Vector3f(0, -part.h(), 0).rotate(rotation);
        return new Transformation(new Vector3f(part.x(), part.y() + part.h(), part.z()).add(offset),
            rotation, new Vector3f(part.w(), part.h(), part.d()), new Quaternionf());
    }
    void tick(boolean working) {
        if (displays.isEmpty()) return;
        Location at = origin();
        boolean moving = !at.getWorld().equals(previous.getWorld()) || at.distanceSquared(previous) > .00001;
        if (moving) walkTicks = STEP_TICKS;
        if (walkTicks > 0 || working) phase += .5f;
        if (working) workTicks = 5;
        float walk = walkTicks > 0 ? (float)Math.sin(phase) * .32f : 0;
        if (walkTicks > 0) walkTicks--;
        float arm = workTicks > 0 ? -.7f + (float)Math.sin(phase) * .35f : walk;
        if (workTicks > 0) workTicks--;
        for (int i = 0; i < displays.size(); i++) {
            BlockDisplay d = displays.get(i);
            Part part = PARTS.get(i);
            if (moving || at.getYaw() != previous.getYaw()) d.teleport(at);
            d.setInterpolationDelay(0);
            d.setTransformation(transform(part, part.swing() * (part.key().endsWith("arm") ? arm : walk)));
        }
        previous = at;
    }
    void close() { for (BlockDisplay d : displays) d.remove(); displays.clear(); }
}

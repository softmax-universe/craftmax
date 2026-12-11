package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;
import java.util.function.Predicate;
import java.util.function.Supplier;
import java.util.function.ToDoubleFunction;
import org.bukkit.Location;
import org.bukkit.attribute.Attribute;
import org.bukkit.attribute.AttributeModifier;
import org.bukkit.entity.Enemy;
import org.bukkit.entity.Entity;
import org.bukkit.entity.LivingEntity;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.Damageable;

/** Optional `mc.attack`: the helper stays where it is and strikes one hostile mob within a
 * player's melee reach, like a player swinging the best weapon it carries (or its fist).
 * Only an unnamed, unleashed, unmounted hostile of the requested kind, in sight and inside
 * the owner's claim, is ever hit: never a player, animal, pet, villager or golem.
 * Ticked once per server tick through SurvivalWork until it returns a result. */
final class HelperCombat {
    static final double REACH = 3;
    static final long SWING_MILLIS = 600;
    private final AdapterPlugin plugin;
    private final Mob body;
    private final HelperInventory inventory;
    private final Supplier<Player> owner;
    private final Predicate<Location> claimed;
    private final Predicate<Entity> visible;
    private final LongSupplier clock;
    private final ToDoubleFunction<ItemStack> damage;
    private Action action;
    private LivingEntity target;
    private int hits;
    private long nextSwing;

    HelperCombat(AdapterPlugin plugin, Mob body, HelperInventory inventory, Supplier<Player> owner,
                 Predicate<Location> claimed, Predicate<Entity> visible) {
        this(plugin, body, inventory, owner, claimed, visible, () -> System.nanoTime() / 1_000_000L, HelperCombat::attackDamage);
    }
    HelperCombat(AdapterPlugin plugin, Mob body, HelperInventory inventory, Supplier<Player> owner,
                 Predicate<Location> claimed, Predicate<Entity> visible, LongSupplier clock, ToDoubleFunction<ItemStack> damage) {
        this.plugin = plugin; this.body = body; this.inventory = inventory; this.owner = owner;
        this.claimed = claimed; this.visible = visible; this.clock = clock; this.damage = damage;
    }
    /** A player's hit with this item: one for the fist plus the item's own attack damage. Enchantments are not counted. */
    static double attackDamage(ItemStack item) {
        double total = 1;
        for (AttributeModifier modifier : item.getType().getDefaultAttributeModifiers(EquipmentSlot.HAND).get(Attribute.ATTACK_DAMAGE))
            if (modifier.getOperation() == AttributeModifier.Operation.ADD_NUMBER) total += modifier.getAmount();
        return total;
    }
    private boolean eligible(Entity e, String kind) {
        return e instanceof Enemy && e instanceof LivingEntity living && !(e instanceof Player)
            && e.getType().getKey().toString().equals(kind) && e.customName() == null && !living.isLeashed()
            && !e.isInsideVehicle() && e.getPassengers().isEmpty()
            && e.getWorld().equals(body.getWorld()) && claimed.test(e.getLocation());
    }
    private boolean inReach(Entity e) { return e.getLocation().distanceSquared(body.getLocation()) <= REACH * REACH; }
    private LivingEntity nearest(String kind) {
        Location at = body.getLocation();
        return body.getNearbyEntities(REACH, REACH, REACH).stream()
            .filter(e -> eligible(e, kind) && inReach(e) && !e.isDead() && visible.test(e))
            .min(Comparator.comparingDouble((Entity e) -> e.getLocation().distanceSquared(at)).thenComparing(e -> e.getUniqueId().toString()))
            .map(e -> (LivingEntity)e).orElse(null);
    }
    private int weapon(ItemStack[] slots) {
        int best = -1; double most = 1;
        for (int i = 0; i < slots.length; i++) if (!HelperInventory.empty(slots[i]) && damage.applyAsDouble(slots[i]) > most) { best = i; most = damage.applyAsDouble(slots[i]); }
        return best;
    }
    Map<String,Object> evidence(Action a) {
        Map<String,Object> evidence = new LinkedHashMap<>();
        evidence.put("mob", a.args().get("mob")); evidence.put("killed", false);
        return evidence;
    }
    private Result lost(Action a, String note) { return new Result("failed", "interrupted", note, evidence(a)); }
    /** Null while the fight continues. The enclosing task's deadline and Stop bound it. */
    Result tick(Action a, BooleanSupplier active) {
        if (a != action) { action = a; target = null; hits = 0; nextSwing = 0; }
        if (!active.getAsBoolean()) return null;
        String kind = (String)a.args().get("mob");
        if (owner.get() == null && plugin.getConfig().getBoolean("require-owner-online", true)) return Result.rejected("no_owner_online", "owner unavailable");
        if (target == null) {
            target = nearest(kind);
            if (target == null) return Result.rejected("none_found", "no permitted hostile of that kind in sight within reach");
        }
        // Disappearance is not a kill: only a death caused by our own hit below counts.
        if (target.isDead() || !target.isValid()) return lost(a, "target gone without a confirmed kill");
        if (!eligible(target, kind)) return lost(a, "target is no longer a permitted hostile");
        // Knocked back or behind cover: wait for it to return rather than chase it.
        if (!inReach(target) || !visible.test(target)) return null;
        long now = clock.getAsLong();
        if (now < nextSwing || target.getNoDamageTicks() > target.getMaximumNoDamageTicks() / 2) return null;
        ItemStack[] before = inventory.snapshot();
        int weapon = weapon(before);
        double health = target.getHealth();
        nextSwing = now + SWING_MILLIS;
        // Fires the server's ordinary entity-damage event with the helper as attacker.
        target.damage(weapon < 0 ? 1 : damage.applyAsDouble(before[weapon]), body);
        if (!active.getAsBoolean() || !body.isValid()) return null;
        boolean dead = target.isDead();
        if (!dead && target.getHealth() >= health)
            return hits == 0 ? Result.rejected("protected", "the server refused the hit") : lost(a, "the server refused a later hit");
        hits++;
        if (weapon >= 0 && Arrays.equals(before, inventory.snapshot())) {
            ItemStack[] after = HelperInventory.cloneSlots(before);
            after[weapon] = worn(after[weapon]); inventory.write(after);
        }
        if (!dead && !Boolean.FALSE.equals(a.args().get("kill"))) return null;
        Map<String,Object> evidence = evidence(a); evidence.put("killed", dead);
        return new Result("done", "attacked", "", evidence);
    }
    private static ItemStack worn(ItemStack weapon) {
        int durability = weapon.getType().getMaxDurability();
        if (durability <= 0 || !(weapon.getItemMeta() instanceof Damageable wear) || wear.isUnbreakable()) return weapon;
        if (wear.getDamage() + 1 >= durability) return null;
        wear.setDamage(wear.getDamage() + 1); weapon.setItemMeta(wear);
        return weapon;
    }
}

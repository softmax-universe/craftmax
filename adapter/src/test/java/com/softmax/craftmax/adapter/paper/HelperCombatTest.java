package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.softmax.craftmax.adapter.core.Action;
import com.softmax.craftmax.adapter.core.Result;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import net.kyori.adventure.text.Component;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.Damageable;
import org.junit.jupiter.api.Test;

class HelperCombatTest {
    private final World world = mock(World.class);
    private final Mob body = mock(Allay.class);
    private final Player owner = mock(Player.class);
    private final HelperInventory inventory = mock(HelperInventory.class);
    private final YamlConfiguration config = new YamlConfiguration();
    private final List<Entity> nearby = new ArrayList<>();
    private final Set<Entity> hidden = new HashSet<>();
    private final AtomicBoolean active = new AtomicBoolean(true), claimed = new AtomicBoolean(true), ownerOnline = new AtomicBoolean(true);
    private final Map<Entity, double[]> health = new HashMap<>();
    private ItemStack[] slots = {null};
    private long now;
    // Stand-in materials: the real enum's isAir() and durability need a running server registry.
    private final Material swordType = mock(Material.class), dirtType = mock(Material.class);
    private final HelperCombat combat;

    HelperCombatTest() {
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        when(plugin.getConfig()).thenReturn(config);
        when(body.getWorld()).thenReturn(world);
        when(body.isValid()).thenReturn(true);
        when(body.getLocation()).thenAnswer(call -> new Location(world, 0, 64, 0));
        when(body.getNearbyEntities(anyDouble(), anyDouble(), anyDouble())).thenAnswer(call -> List.copyOf(nearby));
        when(inventory.snapshot()).thenAnswer(call -> slots.clone());
        doAnswer(call -> { slots = ((ItemStack[])call.getArgument(0)).clone(); return null; }).when(inventory).write(any());
        combat = new HelperCombat(plugin, body, inventory, () -> ownerOnline.get() ? owner : null, at -> claimed.get(),
            e -> !hidden.contains(e), () -> now, item -> item.getType() == swordType ? 6 : 1);
    }

    private <T extends LivingEntity> T mob(Class<T> kind, EntityType type, double x, double hp) {
        T e = mock(kind);
        double[] state = {hp, 1};
        health.put(e, state);
        when(e.getType()).thenReturn(type);
        when(e.getWorld()).thenReturn(world);
        when(e.getUniqueId()).thenReturn(UUID.randomUUID());
        when(e.getLocation()).thenAnswer(call -> new Location(world, x, 64, 0));
        when(e.isValid()).thenAnswer(call -> state[1] > 0 && state[0] > 0);
        when(e.isDead()).thenAnswer(call -> state[0] <= 0);
        when(e.getHealth()).thenAnswer(call -> Math.max(0, state[0]));
        when(e.getMaximumNoDamageTicks()).thenReturn(20);
        when(e.getPassengers()).thenReturn(List.of());
        doAnswer(call -> { state[0] -= call.<Double>getArgument(0); return null; }).when(e).damage(anyDouble(), any(Entity.class));
        nearby.add(e);
        return e;
    }
    private static Action attack(Map<String,Object> args) { return new Action("a", "mc.attack", "h_1", 30, args); }
    private Result fight(Action a, int ticks) {
        Result result = null;
        for (int i = 0; i < ticks && result == null; i++) { result = combat.tick(a, active::get); now += 50; }
        return result;
    }

    @Test void killsTheNearestRequestedHostileWithFistBlowsAtASwingCadence() {
        Zombie far = mob(Zombie.class, EntityType.ZOMBIE, 2.5, 3), near = mob(Zombie.class, EntityType.ZOMBIE, 1.5, 3);
        Result result = fight(attack(Map.of("mob", "minecraft:zombie")), 100);
        assertEquals("attacked", result.code());
        assertEquals(Map.of("mob", "minecraft:zombie", "killed", true), result.evidence());
        verify(near, times(3)).damage(1.0, body);
        verify(far, never()).damage(anyDouble(), any(Entity.class));
        assertEquals(2 * HelperCombat.SWING_MILLIS, now - 50, "three swings, one per cooldown");
    }

    @Test void singleHitModeStopsAfterOneConfirmedHit() {
        Zombie zombie = mob(Zombie.class, EntityType.ZOMBIE, 1.5, 20);
        Result result = fight(attack(Map.of("mob", "minecraft:zombie", "kill", false)), 5);
        assertEquals(Map.of("mob", "minecraft:zombie", "killed", false), result.evidence());
        verify(zombie, times(1)).damage(1.0, body);
    }

    @Test void neverStrikesPlayersAnimalsVillagersGolemsOrNamedLeashedMountedHostiles() {
        Player player = mob(Player.class, EntityType.PLAYER, 1, 20);
        Cow cow = mob(Cow.class, EntityType.COW, 1, 10);
        Villager villager = mob(Villager.class, EntityType.VILLAGER, 1, 20);
        IronGolem golem = mob(IronGolem.class, EntityType.IRON_GOLEM, 1, 100);
        Wolf pet = mob(Wolf.class, EntityType.WOLF, 1, 8);
        Zombie named = mob(Zombie.class, EntityType.ZOMBIE, 1, 20), leashed = mob(Zombie.class, EntityType.ZOMBIE, 1, 20),
            rider = mob(Zombie.class, EntityType.ZOMBIE, 1, 20), mount = mob(Zombie.class, EntityType.ZOMBIE, 1, 20),
            outside = mob(Zombie.class, EntityType.ZOMBIE, 3.5, 20), unseen = mob(Zombie.class, EntityType.ZOMBIE, 1, 20);
        when(named.customName()).thenReturn(Component.text("Bob"));
        when(leashed.isLeashed()).thenReturn(true);
        when(rider.isInsideVehicle()).thenReturn(true);
        when(mount.getPassengers()).thenReturn(List.of(rider));
        hidden.add(unseen);
        for (String kind : List.of("minecraft:player", "minecraft:cow", "minecraft:villager", "minecraft:iron_golem", "minecraft:wolf", "minecraft:zombie", "minecraft:skeleton")) {
            Result result = fight(attack(Map.of("mob", kind)), 3);
            assertEquals("rejected", result.status(), kind);
            assertEquals("none_found", result.code(), kind);
        }
        for (Entity e : nearby) verify((LivingEntity)e, never()).damage(anyDouble(), any(Entity.class));
        // The same zombie in reach and sight is refused while it stands outside the owner's claim.
        Zombie plain = mob(Zombie.class, EntityType.ZOMBIE, 1.5, 20);
        claimed.set(false);
        assertEquals("none_found", fight(attack(Map.of("mob", "minecraft:zombie")), 3).code());
        verify(plain, never()).damage(anyDouble(), any(Entity.class));
    }

    @Test void usesAndWearsTheBestCarriedWeapon() {
        ItemStack sword = mock(ItemStack.class); Damageable meta = mock(Damageable.class);
        when(swordType.getMaxDurability()).thenReturn((short)250); when(meta.getDamage()).thenReturn(7);
        when(sword.getType()).thenReturn(swordType); when(sword.getAmount()).thenReturn(1);
        when(sword.clone()).thenReturn(sword); when(sword.getItemMeta()).thenReturn(meta);
        ItemStack dirt = mock(ItemStack.class);
        when(dirt.getType()).thenReturn(dirtType); when(dirt.getAmount()).thenReturn(4); when(dirt.clone()).thenReturn(dirt);
        slots = new ItemStack[] {dirt, sword};
        Zombie zombie = mob(Zombie.class, EntityType.ZOMBIE, 1.5, 12);
        Result result = fight(attack(Map.of("mob", "minecraft:zombie")), 100);
        assertEquals(true, result.evidence().get("killed"));
        verify(zombie, times(2)).damage(6.0, body);
        verify(inventory, times(2)).write(any());
        verify(meta, times(2)).setDamage(8);
        assertSame(sword, slots[1]); assertSame(dirt, slots[0]);
    }

    @Test void aRefusedHitIsProtectedAndADisappearanceIsNeverAKill() {
        Zombie shielded = mob(Zombie.class, EntityType.ZOMBIE, 1.5, 20);
        doNothing().when(shielded).damage(anyDouble(), any(Entity.class));
        Result refused = fight(attack(Map.of("mob", "minecraft:zombie")), 3);
        assertEquals("rejected", refused.status()); assertEquals("protected", refused.code());
        nearby.clear();
        Zombie zombie = mob(Zombie.class, EntityType.ZOMBIE, 1.5, 20);
        Action a = attack(Map.of("mob", "minecraft:zombie"));
        assertNull(fight(a, 1));
        health.get(zombie)[1] = 0; // despawned, not dead
        Result gone = fight(a, 20);
        assertEquals("failed", gone.status()); assertEquals("interrupted", gone.code());
        assertEquals(false, gone.evidence().get("killed"));
    }

    @Test void waitsOutInvulnerabilityAndCoverAndHonoursStopAndOwnerPolicy() {
        Zombie zombie = mob(Zombie.class, EntityType.ZOMBIE, 1.5, 20);
        Action a = attack(Map.of("mob", "minecraft:zombie"));
        assertNull(fight(a, 1));
        when(zombie.getNoDamageTicks()).thenReturn(15);
        assertNull(fight(a, 40));
        when(zombie.getNoDamageTicks()).thenReturn(0);
        hidden.add(zombie);
        assertNull(fight(a, 40));
        verify(zombie, times(1)).damage(anyDouble(), any(Entity.class));
        hidden.clear(); active.set(false);
        assertNull(fight(a, 40));
        verify(zombie, times(1)).damage(anyDouble(), any(Entity.class));
        active.set(true); ownerOnline.set(false);
        assertEquals("no_owner_online", fight(attack(Map.of("mob", "minecraft:zombie")), 1).code());
        config.set("require-owner-online", false);
        assertNull(fight(attack(Map.of("mob", "minecraft:zombie")), 1));
        verify(zombie, times(2)).damage(anyDouble(), any(Entity.class));
    }
}

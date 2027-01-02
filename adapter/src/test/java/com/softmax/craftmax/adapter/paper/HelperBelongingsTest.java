package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.*;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.entity.Entity;
import org.bukkit.entity.Allay;
import org.bukkit.entity.IronGolem;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.entity.EntityDeathEvent;
import org.bukkit.event.world.EntitiesUnloadEvent;
import org.bukkit.inventory.EntityEquipment;
import org.bukkit.inventory.ItemStack;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.junit.jupiter.api.*;
import org.mockito.MockedStatic;

// behavior: helpers.no-loot-carried-drop-once
// behavior: helpers.dismiss-explains-nothing
// behavior: helpers.death-tells-owner
class HelperBelongingsTest extends HelperBodiesFixture {
    private final ItemStack held = stack(), reserve = stack();
    private MockedStatic<ItemStack> items;

    @BeforeEach void decode() {
        items = mockStatic(ItemStack.class);
        items.when(() -> ItemStack.deserializeBytes(any())).thenReturn(reserve);
    }
    @AfterEach void close() { items.close(); }

    private static ItemStack stack() {
        ItemStack item = mock(ItemStack.class);
        when(item.getType()).thenReturn(mock(Material.class));
        when(item.getAmount()).thenReturn(1);
        when(item.clone()).thenReturn(item);
        return item;
    }

    /** A spawned golem with one stack in its hand and one in a reserve slot. */
    private Mob loaded(HelperBodies helpers) {
        command(helpers, owner, "spawn", "Dot", "golem");
        Mob golem = spawned.getLast();
        ItemStack[] hand = {held};
        EntityEquipment equipment = mock(EntityEquipment.class);
        when(equipment.getItemInMainHand()).thenAnswer(c -> hand[0]);
        doAnswer(c -> { hand[0] = c.getArgument(0); return null; }).when(equipment).setItemInMainHand(any());
        when(golem.getEquipment()).thenReturn(equipment);
        PersistentDataContainer data = golem.getPersistentDataContainer();
        NamespacedKey slot = new NamespacedKey(plugin, "inventory_1");
        boolean[] full = {true};
        when(data.get(eq(slot), eq(PersistentDataType.BYTE_ARRAY))).thenAnswer(c -> full[0] ? new byte[] {1} : null);
        doAnswer(c -> { full[0] = false; return null; }).when(data).remove(slot);
        return golem;
    }

    /** Deliver the event as Paper does: to whatever handlers the registered listener declares. */
    private static void die(HelperBodies helpers, EntityDeathEvent event) throws Exception {
        for (var method : HelperBodies.class.getMethods())
            if (method.isAnnotationPresent(EventHandler.class) && method.getParameterTypes()[0] == EntityDeathEvent.class)
                method.invoke(helpers, event);
    }

    private static EntityDeathEvent death(Mob entity, List<ItemStack> drops) {
        EntityDeathEvent event = mock(EntityDeathEvent.class);
        when(event.getEntity()).thenReturn(entity);
        when(event.getDrops()).thenReturn(drops);
        return event;
    }

    @Test void golemDeathDropsOnlyWhatItCarriedAndOnlyOnce() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        Mob golem = loaded(helpers);
        List<ItemStack> drops = new ArrayList<>(List.of(stack()));
        EntityDeathEvent event = death(golem, drops);
        die(helpers, event);
        assertEquals(List.of(held, reserve), drops);
        verify(event).setDroppedExp(0);
        List<ItemStack> again = new ArrayList<>();
        die(helpers, death(golem, again));
        assertTrue(again.isEmpty());
        command(helpers, owner, "dismiss");
        verify(world, never()).dropItemNaturally(any(Location.class), any(ItemStack.class));
    }

    /** Put the owner online (or not) and the world under a name, after spawning. */
    private void present(boolean online) {
        when(world.getName()).thenReturn("world");
        bukkit.when(() -> org.bukkit.Bukkit.getPlayer(owner.getUniqueId())).thenReturn(online ? owner : null);
        clearInvocations(owner);
    }

    @Test void onlineOwnerHearsWhereTheHelperDiedWithItsItems() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        Mob golem = loaded(helpers);
        Player other = player("00000000-0000-0000-0000-000000000003");
        present(true);
        when(golem.getLocation()).thenReturn(new Location(world, -3.5, 64.9, 12.2));
        die(helpers, death(golem, new ArrayList<>()));
        verify(owner).sendMessage("helper: Dot died at x -4, y 64, z 12 in world; its items are there");
        verify(owner).sendMessage(anyString());
        verifyNoInteractions(other);
    }

    @Test void onlineOwnerOfAnEmptyHandedHelperHearsNoItems() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip");
        Mob allay = spawned.getLast();
        present(true);
        Location at = allay.getLocation();
        die(helpers, death(allay, new ArrayList<>()));
        verify(owner).sendMessage("helper: Pip died at x " + at.getBlockX() + ", y " + at.getBlockY()
            + ", z " + at.getBlockZ() + " in world");
        verify(owner).sendMessage(anyString());
    }

    @Test void offlineOwnerHearsNothing() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        Mob golem = loaded(helpers);
        present(false);
        List<ItemStack> drops = new ArrayList<>();
        die(helpers, death(golem, drops));
        assertEquals(List.of(held, reserve), drops);
        verify(owner, never()).sendMessage(anyString());
    }

    @Test void dismissSaysNothingAboutDeath() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        loaded(helpers);
        present(true);
        command(helpers, owner, "dismiss");
        verify(owner).sendMessage("helper: dismissed");
        verify(owner).sendMessage(anyString());
    }

    @Test void otherGolemsKeepTheirLoot() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        IronGolem wild = mock(IronGolem.class);
        when(wild.getPersistentDataContainer()).thenReturn(mock(PersistentDataContainer.class));
        ItemStack iron = stack();
        List<ItemStack> drops = new ArrayList<>(List.of(iron));
        EntityDeathEvent event = death(wild, drops);
        present(true);
        die(helpers, event);
        assertEquals(List.of(iron), drops);
        verify(event, never()).setDroppedExp(anyInt());
        verifyNoInteractions(owner);
    }

    @Test void dismissDropsCarriedStacksBeforeRemovingTheHelper() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        Mob golem = loaded(helpers);
        command(helpers, owner, "dismiss");
        var order = inOrder(world, golem);
        order.verify(world).dropItemNaturally(any(Location.class), same(held));
        order.verify(world).dropItemNaturally(any(Location.class), same(reserve));
        order.verify(golem).remove();
        verify(world, times(2)).dropItemNaturally(any(Location.class), any(ItemStack.class));
    }

    @Test void allayDeathUsesTheHandAlreadyInPaperDropsAndDrainsReserves() throws Exception {
        config.set("allay-inventory-stacks", 3);
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip");
        Mob allay = spawned.getLast();
        assertInstanceOf(Allay.class, allay);
        var data = allay.getPersistentDataContainer();
        NamespacedKey slot = new NamespacedKey(plugin, "inventory_2");
        boolean[] full = {true};
        when(data.get(eq(slot), eq(PersistentDataType.BYTE_ARRAY))).thenAnswer(c -> full[0] ? new byte[] {1} : null);
        doAnswer(c -> { full[0] = false; return null; }).when(data).remove(slot);
        // Allay.dropEquipment has already emptied the hand before EntityDeathEvent.
        List<ItemStack> drops = new ArrayList<>(List.of(held));
        EntityDeathEvent event = death(allay, drops);
        die(helpers, event);
        assertEquals(List.of(held, reserve), drops);
        verify(event).setDroppedExp(0);
        List<ItemStack> again = new ArrayList<>();
        die(helpers, death(allay, again));
        assertTrue(again.isEmpty());
    }

    @Test void dismissEmptyHelperMakesNoItemsAndRepeatedDismissCannotDuplicate() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip");
        command(helpers, owner, "dismiss");
        command(helpers, owner, "dismiss");
        verify(spawned.getFirst()).remove();
        verify(world, never()).dropItemNaturally(any(Location.class), any(ItemStack.class));
        verify(owner).sendMessage("helper: you have no helper to dismiss");
    }

    @Test void dismissWithNothingLoadedSaysWhy() throws Exception {
        HelperBodies helpers = new HelperBodies(plugin);
        command(helpers, owner, "dismiss");
        verify(owner).sendMessage("helper: you have no helper to dismiss");
        command(helpers, owner, "spawn", "Pip", "golem");
        helpers.unloaded(new EntitiesUnloadEvent(mock(org.bukkit.Chunk.class), new ArrayList<Entity>(spawned)));
        command(helpers, owner, "dismiss");
        verify(owner).sendMessage("helper: Pip is not loaded, so it cannot be dismissed; go near x 8, z 8 and try again");
        verify(spawned.getFirst(), never()).remove();
    }
}

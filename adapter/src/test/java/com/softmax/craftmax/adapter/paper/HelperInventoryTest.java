package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.*;
import org.bukkit.NamespacedKey;
import org.bukkit.World;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Allay;
import org.bukkit.entity.IronGolem;
import org.bukkit.entity.Mob;
import org.bukkit.inventory.EntityEquipment;
import org.bukkit.inventory.ItemStack;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.junit.jupiter.api.Test;

class HelperInventoryTest {
    private final YamlConfiguration config = new YamlConfiguration();
    private final Map<NamespacedKey, byte[]> stored = new HashMap<>();
    private final PersistentDataContainer data = mock(PersistentDataContainer.class);
    private final EntityEquipment equipment = mock(EntityEquipment.class);

    private HelperInventory inventory(Class<? extends Mob> kind) {
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        when(plugin.getConfig()).thenReturn(config);
        when(plugin.getName()).thenReturn("CraftmaxAdapter");
        when(plugin.namespace()).thenReturn("craftmaxadapter");
        Mob body = mock(kind);
        World world = mock(World.class);
        when(world.getPlayers()).thenReturn(List.of());
        when(body.getWorld()).thenReturn(world);
        when(body.getEquipment()).thenReturn(equipment);
        when(body.getPersistentDataContainer()).thenReturn(data);
        when(data.get(any(NamespacedKey.class), eq(PersistentDataType.BYTE_ARRAY))).thenAnswer(c -> stored.get(c.getArgument(0)));
        doAnswer(c -> { stored.put(c.getArgument(0), c.getArgument(2)); return null; })
            .when(data).set(any(NamespacedKey.class), eq(PersistentDataType.BYTE_ARRAY), any(byte[].class));
        doAnswer(c -> { stored.remove(c.getArgument(0)); return null; }).when(data).remove(any(NamespacedKey.class));
        return new HelperInventory(plugin, body);
    }

    @Test void allayCarriesOneStackUnlessTheHostConfiguresMore() {
        assertEquals(1, inventory(Allay.class).size());
        assertEquals(1, inventory(Allay.class).snapshot().length);
        config.set("allay-inventory-stacks", 4);
        assertEquals(4, inventory(Allay.class).size());
        assertEquals(4, inventory(Allay.class).snapshot().length);
    }

    @Test void configuredCountIsClampedAndNeverChangesTheGolem() {
        assertEquals(1, HelperInventory.stacks(false, 0));
        assertEquals(1, HelperInventory.stacks(false, -3));
        assertEquals(9, HelperInventory.stacks(false, 64));
        assertEquals(5, HelperInventory.stacks(false, 5));
        for (int configured : List.of(1, 3, 64)) {
            config.set("allay-inventory-stacks", configured);
            assertEquals(9, inventory(IronGolem.class).size());
        }
    }

    @Test void reserveSlotsPersistOnTheEntityAndSlotZeroStaysTheHand() {
        config.set("allay-inventory-stacks", 3);
        HelperInventory inventory = inventory(Allay.class);
        ItemStack hand = stack(new byte[] {1}), ore = stack(new byte[] {2});
        inventory.write(new ItemStack[] {hand, null, ore});
        verify(equipment).setItemInMainHand(any(ItemStack.class));
        // Only the occupied reserve is stored, under the same key a golem uses for that slot.
        assertEquals(1, stored.size());
        assertArrayEquals(new byte[] {2}, stored.get(new NamespacedKey("craftmaxadapter", "inventory_2")));
        inventory.write(new ItemStack[] {hand, null, null});
        assertTrue(stored.isEmpty());
        assertThrows(IllegalArgumentException.class, () -> inventory.write(new ItemStack[] {hand}));
        assertThrows(IllegalArgumentException.class, () -> inventory.write(new ItemStack[9]));
    }

    private static ItemStack stack(byte[] bytes) {
        ItemStack item = mock(ItemStack.class);
        // A stand-in material: the real enum's isAir() needs a running server registry.
        when(item.getType()).thenReturn(mock(org.bukkit.Material.class));
        when(item.getAmount()).thenReturn(1);
        when(item.clone()).thenReturn(item);
        when(item.serializeAsBytes()).thenReturn(bytes);
        return item;
    }
}

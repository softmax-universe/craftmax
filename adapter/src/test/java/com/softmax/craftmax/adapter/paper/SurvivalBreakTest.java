package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.BlockState;
import org.bukkit.block.Chest;
import org.bukkit.block.data.BlockData;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Entity;
import org.bukkit.entity.Mob;
import org.bukkit.inventory.EntityEquipment;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.Damageable;
import org.junit.jupiter.api.Test;

class SurvivalBreakTest {
    private final Material material = mock(Material.class);
    private final BlockData data = mock(BlockData.class);
    private final Block block = mock(Block.class);
    private final Entity breaker = mock(Entity.class);

    SurvivalBreakTest() {
        when(material.getHardness()).thenReturn(1.5f);
        when(block.getType()).thenReturn(material);
        when(block.getBlockData()).thenReturn(data);
        when(block.getState(false)).thenReturn(mock(BlockState.class));
    }

    private ItemStack item(Material type, int amount, int stack) {
        ItemStack item = mock(ItemStack.class);
        when(item.getType()).thenReturn(type);
        when(item.getAmount()).thenReturn(amount);
        when(item.getMaxStackSize()).thenReturn(stack);
        when(item.clone()).thenReturn(item);
        when(item.isSimilar(any())).thenAnswer(call -> call.getArgument(0) == item);
        return item;
    }
    private ItemStack tool(float speed, boolean preferred, int durability, int damage) {
        Material type = mock(Material.class);
        when(type.getMaxDurability()).thenReturn((short)durability);
        ItemStack tool = item(type, 1, 1);
        Damageable meta = mock(Damageable.class);
        int[] worn = {damage};
        when(meta.getDamage()).thenAnswer(call -> worn[0]);
        doAnswer(call -> { worn[0] = call.getArgument(0); return null; }).when(meta).setDamage(anyInt());
        when(tool.getItemMeta()).thenReturn(meta);
        when(block.getDestroySpeed(tool, true)).thenReturn(speed);
        when(block.isPreferredTool(tool)).thenReturn(preferred);
        return tool;
    }

    @Test void refusesAirFluidIndestructibleAndBlocksStillHoldingItems() {
        assertTrue(SurvivalBreak.breakable(block));
        when(material.getHardness()).thenReturn(-1f);
        assertFalse(SurvivalBreak.breakable(block), "bedrock, barrier, end portal frame");
        when(material.getHardness()).thenReturn(1.5f);
        when(block.isLiquid()).thenReturn(true);
        assertFalse(SurvivalBreak.breakable(block));
        when(block.isLiquid()).thenReturn(false);
        when(material.isAir()).thenReturn(true);
        assertFalse(SurvivalBreak.breakable(block));
        when(material.isAir()).thenReturn(false);
        Chest chest = mock(Chest.class); Inventory contents = mock(Inventory.class);
        when(chest.getInventory()).thenReturn(contents);
        when(block.getState(false)).thenReturn(chest);
        when(contents.isEmpty()).thenReturn(false);
        assertFalse(SurvivalBreak.breakable(block), "a full chest would spill what the helper cannot carry");
        when(contents.isEmpty()).thenReturn(true);
        assertTrue(SurvivalBreak.breakable(block));
    }

    @Test void picksTheCarriedToolThatMakesTheBlockDropThenTheFastest() {
        when(data.requiresCorrectToolForDrops()).thenReturn(true);
        ItemStack dirt = item(mock(Material.class), 12, 64);
        when(block.getDestroySpeed(dirt, true)).thenReturn(1f);
        ItemStack shovel = tool(8, false, 250, 0), wooden = tool(2, true, 59, 0), iron = tool(6, true, 250, 0);
        assertEquals(-1, SurvivalBreak.tool(block, new ItemStack[] {dirt, null}));
        assertEquals(1, SurvivalBreak.tool(block, new ItemStack[] {dirt, shovel}), "faster, though it still yields no drop");
        assertEquals(2, SurvivalBreak.tool(block, new ItemStack[] {shovel, dirt, wooden}), "a drop beats speed");
        assertEquals(1, SurvivalBreak.tool(block, new ItemStack[] {wooden, iron, shovel}));
        // Time follows the same choice: 5 s per hardness without the right tool, 1.5 s with it.
        assertEquals(7500, SurvivalBreak.millis(block, new ItemStack[] {dirt}, 1));
        assertEquals(938, SurvivalBreak.millis(block, new ItemStack[] {dirt, shovel}, 1));
        assertEquals(375, SurvivalBreak.millis(block, new ItemStack[] {wooden, iron}, 1));
        when(data.requiresCorrectToolForDrops()).thenReturn(false);
        assertEquals(2250, SurvivalBreak.millis(block, new ItemStack[] {dirt}, 1));
        assertEquals(4500, SurvivalBreak.millis(block, new ItemStack[] {dirt}, 2));
    }

    @Test void bareHandOnAToolBlockDropsNothingAndNeverAsksTheServerToIgnoreTheTool() {
        when(data.requiresCorrectToolForDrops()).thenReturn(true);
        ItemStack[] after = SurvivalBreak.proposal(block, new ItemStack[] {null}, breaker);
        assertArrayEquals(new ItemStack[] {null}, after);
        verify(block, never()).getDrops(any(), any());
    }

    @Test void dropsComeFromTheServerForTheChosenToolAndTheToolWears() {
        when(data.requiresCorrectToolForDrops()).thenReturn(true);
        ItemStack pick = tool(6, true, 250, 10);
        ItemStack cobble = item(mock(Material.class), 1, 64);
        when(block.getDrops(pick, breaker)).thenReturn(List.of(cobble));
        ItemStack[] after = SurvivalBreak.proposal(block, new ItemStack[] {pick, null}, breaker);
        assertNotNull(after);
        assertSame(pick, after[0]);
        assertEquals(11, ((Damageable)pick.getItemMeta()).getDamage());
        assertNotNull(after[1]);
    }

    @Test void refusesWholeBreakWhenAnyDropDoesNotFit() {
        ItemStack held = item(mock(Material.class), 64, 64);
        ItemStack sand = item(mock(Material.class), 1, 64);
        when(block.getDrops(null, breaker)).thenReturn(List.of(sand));
        assertNull(SurvivalBreak.proposal(block, new ItemStack[] {held}, breaker));
        assertNotNull(SurvivalBreak.proposal(block, new ItemStack[] {held, null}, breaker));
    }

    @Test void lastUseBreaksTheToolAndUnbreakableOrPlainItemsAreLeftAlone() {
        assertNull(SurvivalBreak.worn(tool(6, true, 250, 249)));
        ItemStack unbreakable = tool(6, true, 250, 249);
        when(((Damageable)unbreakable.getItemMeta()).isUnbreakable()).thenReturn(true);
        assertSame(unbreakable, SurvivalBreak.worn(unbreakable));
        ItemStack stick = item(mock(Material.class), 3, 64);
        assertSame(stick, SurvivalBreak.worn(stick));
        // An instant block (hardness 0) costs no durability.
        when(material.getHardness()).thenReturn(0f);
        ItemStack shears = tool(15, true, 238, 5);
        when(block.getDrops(shears, breaker)).thenReturn(List.of());
        SurvivalBreak.proposal(block, new ItemStack[] {shears}, breaker);
        assertEquals(5, ((Damageable)shears.getItemMeta()).getDamage());
    }

    @Test void switchIsOffByDefaultAndNeverWidensCreativeOrPlacement() {
        World world = mock(World.class); Mob mob = mock(Mob.class);
        when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(world.getBlockAt(0, 64, 0)).thenReturn(block);
        when(block.getLocation()).thenAnswer(call -> new Location(world, 0, 64, 0));
        when(mob.getWorld()).thenReturn(world);
        when(mob.isValid()).thenReturn(true);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(mob.getLocation()).thenAnswer(call -> new Location(world, 1.5, 64, .5));
        when(mob.getEyeLocation()).thenAnswer(call -> new Location(world, 1.5, 64.5, .5));
        EntityEquipment equipment = mock(EntityEquipment.class);
        when(equipment.getItemInMainHand()).thenReturn(mock(ItemStack.class));
        when(mob.getEquipment()).thenReturn(equipment);
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        YamlConfiguration config = new YamlConfiguration(); config.set("require-owner-online", false);
        when(plugin.getConfig()).thenReturn(config);
        HelperInventory inventory = mock(HelperInventory.class);
        when(inventory.snapshot()).thenReturn(new ItemStack[] {null});
        BlockWorld port = new BlockWorld(plugin, mob, inventory, () -> null, at -> true, UUID::toString, id -> "adult", null, null, null);
        var dig = new com.softmax.craftmax.adapter.core.Action("d", "mc.dig", "h_one", 10, Map.of("x", 0, "y", 64, "z", 0));
        assertEquals("unbreakable", port.check(dig, null), "off by default: not on the fixed list");
        config.set("survival-breaking", true);
        assertNull(port.check(dig, null));
        assertEquals(2250, port.breakMillis(dig));
        when(material.getHardness()).thenReturn(-1f);
        assertEquals("unbreakable", port.check(dig, null));
        when(material.getHardness()).thenReturn(1.5f);
        var place = new com.softmax.craftmax.adapter.core.Action("p", "mc.place", "h_one", 10, Map.of("x", 0, "y", 64, "z", 0, "block", "minecraft:dirt"));
        assertEquals("no_item", port.check(place, null), "placing still needs the carried block");
    }
}

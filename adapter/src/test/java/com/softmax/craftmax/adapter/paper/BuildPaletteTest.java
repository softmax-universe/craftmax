package com.softmax.craftmax.adapter.paper;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.softmax.craftmax.adapter.core.Action;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Mob;
import org.bukkit.inventory.EntityEquipment;
import org.bukkit.inventory.ItemStack;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class BuildPaletteTest {
    @Test void packagedPaletteExactlyMatchesMindsSourceAndHasOnlyKnownSolidBlocks() throws Exception {
        Path source = Path.of(System.getProperty("craftmax.spec")).resolve("../../minds/core/build-palette.json").normalize();
        try (var in = BuildPalette.class.getResourceAsStream("/build-palette.json")) {
            assertNotNull(in);
            assertArrayEquals(Files.readAllBytes(source), in.readAllBytes(), "packaged palette must not drift");
        }
        var data = new ObjectMapper().readTree(Files.readString(source)).get("blocks");
        assertEquals(data.size(), BuildPalette.BLOCKS.size());
        for (var material : BuildPalette.BLOCKS) {
            assertTrue(data.has(material.getKey().toString()), material.name());
        }
        for (String colour : "WHITE ORANGE MAGENTA LIGHT_BLUE YELLOW LIME PINK GRAY LIGHT_GRAY CYAN PURPLE BLUE BROWN GREEN RED BLACK".split(" "))
            for (String family : List.of("WOOL", "CONCRETE", "TERRACOTTA"))
                assertTrue(BuildPalette.allows(Material.valueOf(colour + "_" + family)));
        for (Material excluded : List.of(Material.OAK_LOG, Material.OAK_SLAB, Material.SAND,
            Material.RED_CONCRETE_POWDER, Material.CHEST, Material.QUARTZ_PILLAR))
            assertFalse(BuildPalette.allows(excluded));
    }

    @Test void survivalCheckAdmitsEveryPaletteBlockOnlyWithMatchingPlainStock() {
        var plugin = mock(AdapterPlugin.class);
        when(plugin.getConfig()).thenReturn(new YamlConfiguration()); // creative-helper defaults false
        World world = mock(World.class);
        Mob mob = mock(Mob.class);
        Block target = mock(Block.class), support = mock(Block.class);
        var location = new Location(world, 0.5, 78.5, 0.5);
        when(mob.getWorld()).thenReturn(world);
        when(mob.isValid()).thenReturn(true);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(mob.getLocation()).thenReturn(location);
        when(mob.getEyeLocation()).thenReturn(location);
        var equipment = mock(EntityEquipment.class);
        when(mob.getEquipment()).thenReturn(equipment);
        ItemStack empty = mock(ItemStack.class);
        when(empty.getType()).thenReturn(Material.AIR);
        when(equipment.getItemInMainHand()).thenReturn(empty);
        when(world.getMinHeight()).thenReturn(-64);
        when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(world.getBlockAt(0,78,0)).thenReturn(target);
        when(target.getLocation()).thenAnswer(call -> new Location(world,0,78,0));
        Material occupied = mock(Material.class);
        when(target.getType()).thenReturn(occupied); // next guard after policy + stock
        when(target.getY()).thenReturn(78);
        when(target.getRelative(any(org.bukkit.block.BlockFace.class))).thenReturn(support);
        when(support.getType()).thenReturn(Material.STONE);
        when(world.getNearbyEntities(any(org.bukkit.util.BoundingBox.class), any(java.util.function.Predicate.class)))
            .thenReturn(List.of());
        var inventory = mock(HelperInventory.class);
        var port = new BlockWorld(plugin,mob,inventory,()->mock(org.bukkit.entity.Player.class),p->true,
            Object::toString,id->"adult",null,null,null);
        // Material.isAir needs a running Paper registry. Isolate only that
        // platform detail; find still checks real enum identity and plain metadata.
        try (var helpers = mockStatic(HelperInventory.class, CALLS_REAL_METHODS)) {
        helpers.when(() -> HelperInventory.empty(any())).thenAnswer(call -> {
            ItemStack stack = call.getArgument(0);
            return stack == null || stack.getAmount() <= 0;
        });
        for (Material material : BuildPalette.BLOCKS) {
            var action = new Action("test", "mc.place", "body", 10, Map.of("x",0,"y",78,"z",0,"block",material.getKey().toString()));
            when(inventory.snapshot()).thenReturn(new ItemStack[]{null});
            assertEquals("no_item", port.check(action,null), material.name());
            ItemStack item = mock(ItemStack.class);
            when(item.getType()).thenReturn(material); when(item.getAmount()).thenReturn(1);
            when(inventory.snapshot()).thenReturn(new ItemStack[]{item});
            assertEquals("occupied", port.check(action,null), material.name());
            when(item.hasItemMeta()).thenReturn(true);
            assertEquals("no_item",port.check(action,null),"custom components stay refused: " + material);
        }
        }
    }
}

package com.softmax.craftmax.adapter.paper;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.bukkit.FluidCollisionMode;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Mob;
import org.bukkit.util.RayTraceResult;
import org.bukkit.util.Vector;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class BlockWorldTest {
    @Test
    void logGuardRechecksEveryFaceIncludingPreviouslyOccludedMarkers() {
        Block log = mock(Block.class), neighbor = mock(Block.class);
        when(log.getType()).thenReturn(Material.OAK_LOG);
        for (var face : List.of(org.bukkit.block.BlockFace.DOWN, org.bukkit.block.BlockFace.UP,
            org.bukkit.block.BlockFace.NORTH, org.bukkit.block.BlockFace.SOUTH,
            org.bukkit.block.BlockFace.EAST, org.bukkit.block.BlockFace.WEST)) {
            Block air = mock(Block.class);
            when(air.getType()).thenReturn(Material.AIR);
            when(log.getRelative(face)).thenReturn(air);
        }
        assertFalse(BlockWorld.protectedLog(log));
        when(log.getRelative(org.bukkit.block.BlockFace.EAST)).thenReturn(neighbor);
        for (Material marker : List.of(Material.OAK_PLANKS, Material.STONE_SLAB, Material.OAK_STAIRS,
            Material.OAK_DOOR, Material.TORCH, Material.WALL_TORCH, Material.GLASS,
            Material.RED_STAINED_GLASS, Material.GLASS_PANE, Material.CHEST)) {
            when(neighbor.getType()).thenReturn(marker);
            assertTrue(BlockWorld.protectedLog(log), marker.name());
        }
        when(neighbor.getType()).thenReturn(Material.OAK_LEAVES);
        assertFalse(BlockWorld.protectedLog(log));
        when(neighbor.getType()).thenReturn(Material.GLASS);
        assertTrue(BlockWorld.protectedLog(log), "prior safe observation never authorizes a later unsafe commit");
    }
    @Test
    void onlyNearestBlocksReportsVisibleAirBesideLogsAndRecentMutations() {
        World world = mock(World.class);
        Mob mob = mock(Mob.class);
        Location eye = new Location(world, -2.5, 64.5, .5);
        when(mob.getWorld()).thenReturn(world);
        when(mob.getEyeLocation()).thenReturn(eye);
        when(mob.getLocation()).thenReturn(eye);
        when(world.getMinHeight()).thenReturn(64);
        when(world.getMaxHeight()).thenReturn(65);
        when(world.isChunkLoaded(anyInt(), anyInt())).thenReturn(true);
        Block log = block(world, 0, 0, Material.OAK_LOG);
        Block nextToLog = block(world, -1, 0, Material.CAVE_AIR);
        Block recent = block(world, -2, 1, Material.AIR);
        Block occluded = block(world, 1, 0, Material.AIR);
        Block air = mock(Block.class);
        when(air.getType()).thenReturn(Material.AIR);
        when(world.getBlockAt(anyInt(), eq(64), anyInt())).thenAnswer(call -> {
            int x = call.getArgument(0), z = call.getArgument(2);
            if (z == 0 && x == 0) return log;
            if (z == 0 && x == -1) return nextToLog;
            if (z == 0 && x == 1) return occluded;
            if (z == 1 && x == -2) return recent;
            if (x == 0 && Math.abs(z) == 1) return block(world, x, z, Material.AIR);
            return air;
        });
        when(world.rayTraceBlocks(eq(eye), any(Vector.class), anyDouble(), eq(FluidCollisionMode.ALWAYS), eq(false)))
            .thenAnswer(call -> {
                Vector ray = call.getArgument(1);
                double distance = call.getArgument(2);
                return ray.getZ() == 0 && distance >= 3
                    ? new RayTraceResult(new Vector(.5, 64.5, .5), log, org.bukkit.block.BlockFace.WEST)
                    : null;
            });
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        when(plugin.getConfig()).thenReturn(new YamlConfiguration());
        BlockWorld port = new BlockWorld(plugin, mob, null, () -> null, loc -> true,
            UUID::toString, id -> "adult", null, null, null);
        List<?> before = (List<?>)port.query("nearest_blocks").get("blocks");
        assertFalse(before.contains(wire(-2, 1, "minecraft:air")));
        port.rememberMutation(recent);
        port.rememberMutation(occluded);
        List<?> blocks = (List<?>)port.query("nearest_blocks").get("blocks");
        assertTrue(blocks.contains(wire(-1, 0, "minecraft:air")));
        assertTrue(blocks.contains(wire(-2, 1, "minecraft:air")));
        assertEquals(blocks.size(), blocks.stream().distinct().count());
        assertFalse(blocks.contains(wire(1, 0, "minecraft:air")));
        assertFalse(blocks.contains(wire(-2, 0, "minecraft:air")));
        assertEquals(List.of(wire(0, 0, "minecraft:oak_log")), port.stateScan());
        assertEquals(port.stateScan(), port.near());

        for (int x = 32; x < 64; x++) port.rememberMutation(block(world, x, 0, Material.AIR));
        assertFalse(((List<?>)port.query("nearest_blocks").get("blocks")).contains(wire(-2, 1, "minecraft:air")));
        verify(world, never()).getBlockAt(eq(32), anyInt(), anyInt());
    }

    @Test
    void interiorStonePruningRequiresSixLoadedFullStoneFacesAndAnExternalEye() {
        World world=mock(World.class);
        when(world.getMinHeight()).thenReturn(-64);
        when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        Block b=block(world,0,0,Material.STONE);
        when(b.getWorld()).thenReturn(world);
        var faces=List.of(org.bukkit.block.BlockFace.DOWN,org.bukkit.block.BlockFace.UP,
            org.bukkit.block.BlockFace.NORTH,org.bukkit.block.BlockFace.SOUTH,
            org.bukkit.block.BlockFace.EAST,org.bukkit.block.BlockFace.WEST);
        for(var face:faces) {
            Block neighbor=mock(Block.class);when(neighbor.getType()).thenReturn(Material.STONE);
            when(b.getRelative(face)).thenReturn(neighbor);
        }
        Location eye=new Location(world,5,68,.5);
        assertTrue(BlockWorld.enclosedStone(b,eye));
        for(var face:faces) {
            Block neighbor=b.getRelative(face);
            for(Material exposed:List.of(Material.AIR,Material.DIRT,Material.STONE_SLAB,Material.WATER)) {
                when(neighbor.getType()).thenReturn(exposed);
                assertFalse(BlockWorld.enclosedStone(b,eye),face+"/"+exposed);
            }
            when(neighbor.getType()).thenReturn(Material.STONE);
        }
        assertFalse(BlockWorld.enclosedStone(b,new Location(world,.5,64.5,.5)));
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(false);
        assertFalse(BlockWorld.enclosedStone(b,eye));
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(world.getMinHeight()).thenReturn(64);
        assertFalse(BlockWorld.enclosedStone(b,eye));
    }

    private static Block block(World world, int x, int z, Material material) {
        Block block = mock(Block.class);
        when(block.getX()).thenReturn(x);
        when(block.getY()).thenReturn(64);
        when(block.getZ()).thenReturn(z);
        when(block.getType()).thenReturn(material);
        when(block.getLocation()).thenAnswer(call -> new Location(world, x, 64, z));
        return block;
    }

    private static Map<String, Object> wire(int x, int z, String block) {
        return Map.of("pos", Map.of("x", x, "y", 64, "z", z), "block", block);
    }
}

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
    @Test void candidateObservationUsesHypotheticalEyeAndBothReachGatesWithoutMoving() {
        World world=mock(World.class);Mob mob=mock(Mob.class);
        when(mob.getWorld()).thenReturn(world);
        when(mob.isValid()).thenReturn(true);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(mob.getLocation()).thenReturn(new Location(world,20,64,0));
        when(mob.getEyeHeight()).thenReturn(.4);
        when(world.getMinHeight()).thenReturn(-64);when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        Block target=block(world,0,0,Material.STONE),occluder=mock(Block.class);
        when(world.getBlockAt(0,64,0)).thenReturn(target);
        AdapterPlugin plugin=mock(AdapterPlugin.class);
        var config=new YamlConfiguration();config.set("require-owner-online",false);
        when(plugin.getConfig()).thenReturn(config);
        var port=new BlockWorld(plugin,mob,null,()->null,loc->true,UUID::toString,id->"adult",null,null,null);
        var action=new com.softmax.craftmax.adapter.core.Action("a","mc.dig","h_one",10,Map.of("x",0,"y",64,"z",0));
        var feet=new com.softmax.craftmax.adapter.core.Vec3(2.5,65.1,.5);
        Location eye=new Location(world,2.5,65.5,.5);
        when(world.rayTraceBlocks(eq(eye),any(Vector.class),anyDouble(),eq(FluidCollisionMode.ALWAYS),eq(false)))
            .thenReturn(new RayTraceResult(new Vector(1,65,.5),occluder,org.bukkit.block.BlockFace.WEST));
        assertEquals("out_of_reach",port.observeCheckFrom(action,feet));
        when(world.rayTraceBlocks(eq(eye),any(Vector.class),anyDouble(),eq(FluidCollisionMode.ALWAYS),eq(false)))
            .thenReturn(new RayTraceResult(new Vector(.5,64.5,.5),target,org.bukkit.block.BlockFace.UP));
        assertNull(port.observeCheckFrom(action,feet));
        assertEquals("out_of_reach",port.observeCheck(action));
        // Feet in range is not sufficient if the hypothetical eye is outside reach.
        assertEquals("out_of_reach",port.observeCheckFrom(action,new com.softmax.craftmax.adapter.core.Vec3(.5,68.4,.5)));
        // Eye in range does not authorize feet outside reach either.
        assertEquals("out_of_reach",port.observeCheckFrom(action,new com.softmax.craftmax.adapter.core.Vec3(.5,60.4,.5)));
        verify(mob,never()).teleport(any(Location.class));
        verify(target,never()).getType();
        assertFalse(port.creativeClear());config.set("creative-helper",true);assertTrue(port.creativeClear());
    }
    @Test void unloadedBlockChecksNeverAcquireTarget() {
        World world=mock(World.class);Mob mob=mock(Mob.class);when(mob.getWorld()).thenReturn(world);
        when(world.getMinHeight()).thenReturn(-64);when(world.getMaxHeight()).thenReturn(320);
        var port=new BlockWorld(null,mob,null,()->null,p->true,UUID::toString,id->"adult",null,null,null);
        var action=new com.softmax.craftmax.adapter.core.Action("a","mc.dig","h_one",10,Map.of("x",0,"y",64,"z",0));
        assertEquals("out_of_reach",port.check(action,null));
        port.progress(action,0); // Stop/unwind must not reload the disappeared chunk.
        assertEquals("out_of_reach",port.observeCheckFrom(action,new com.softmax.craftmax.adapter.core.Vec3(.5,65,.5)));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }
    @Test void candidateClaimAndHeightRefusalsPrecedeAnyTargetWorldRead() {
        World world=mock(World.class);Mob mob=mock(Mob.class);
        when(mob.getWorld()).thenReturn(world);
        when(mob.isValid()).thenReturn(true);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(world.getMinHeight()).thenReturn(-64);when(world.getMaxHeight()).thenReturn(320);
        var port=new BlockWorld(null,mob,null,()->null,loc->false,UUID::toString,id->"adult",null,null,null);
        for(int y:List.of(64,400)) {
            var action=new com.softmax.craftmax.adapter.core.Action("a","mc.dig","h_one",10,Map.of("x",0,"y",y,"z",0));
            assertEquals("not_in_claim",port.observeCheckFrom(action,new com.softmax.craftmax.adapter.core.Vec3(.5,65,.5)));
        }
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        verify(world,never()).rayTraceBlocks(any(Location.class),any(Vector.class),anyDouble(),any(FluidCollisionMode.class),anyBoolean());
    }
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
        String logState = "minecraft:oak_log[axis=x]";
        when(log.getBlockData().getAsString(true)).thenReturn(logState);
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
        var plainLog = wire(0, 0, "minecraft:oak_log");
        assertTrue(blocks.contains(plainLog));
        assertEquals(blocks, port.query("nearest_blocks", Map.of("include_state", false)).get("blocks"));
        var enrichedLog = new java.util.HashMap<>(plainLog);
        enrichedLog.put("state", logState);
        var expected = blocks.stream().map(row -> row.equals(plainLog) ? enrichedLog : row).toList();
        assertEquals(expected, port.query("nearest_blocks", Map.of("include_state", true)).get("blocks"));
        assertEquals(List.of(plainLog), port.stateScan());
        assertEquals(port.stateScan(), port.near());

        for (int x = 32; x < 64; x++) port.rememberMutation(block(world, x, 0, Material.AIR));
        assertFalse(((List<?>)port.query("nearest_blocks").get("blocks")).contains(wire(-2, 1, "minecraft:air")));
        verify(world, never()).getBlockAt(eq(32), anyInt(), anyInt());
    }

    @Test void supportedLogAdjacentAndRecentAirShareOnePrioritizedWitness() {
        World world = mock(World.class); Mob mob = mock(Mob.class);
        Location eye = new Location(world, -2.5, 64.5, .5);
        when(mob.getWorld()).thenReturn(world);
        when(mob.getEyeLocation()).thenReturn(eye); when(mob.getLocation()).thenReturn(eye);
        when(world.getMinHeight()).thenReturn(63); when(world.getMaxHeight()).thenReturn(65);
        when(world.isChunkLoaded(anyInt(), anyInt())).thenReturn(true);
        Block support = block(world, 0, 0, Material.STONE);
        when(support.getY()).thenReturn(63);
        when(support.getLocation()).thenAnswer(call -> new Location(world, 0, 63, 0));
        Block log = block(world, 1, 0, Material.OAK_LOG);
        Block target = block(world, 0, 0, Material.AIR);
        Block otherAir = mock(Block.class); when(otherAir.getType()).thenReturn(Material.AIR);
        when(world.getBlockAt(anyInt(), anyInt(), anyInt())).thenAnswer(call -> {
            int x = call.getArgument(0), y = call.getArgument(1), z = call.getArgument(2);
            if (z == 0 && x == 0 && y == 63) return support;
            if (z == 0 && x == 0 && y == 64) return target;
            if (z == 0 && x == 1 && y == 64) return log;
            Block air = block(world, x, z, Material.AIR);
            when(air.getY()).thenReturn(y);
            when(air.getLocation()).thenAnswer(ignored -> new Location(world, x, y, z));
            return air;
        });
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        when(plugin.getConfig()).thenReturn(new YamlConfiguration());
        BlockWorld port = new BlockWorld(plugin, mob, null, () -> null, loc -> true,
            UUID::toString, id -> "adult", null, null, null);
        for (boolean remembered : List.of(false, true)) {
            if (remembered) port.rememberMutation(target);
            List<?> blocks = (List<?>)port.query("nearest_blocks").get("blocks");
            assertEquals(1, blocks.stream().filter(wire(0, 0, "minecraft:air")::equals).count());
            assertEquals(blocks.size(), blocks.stream().distinct().count());
            if (remembered) assertEquals(wire(0, 0, "minecraft:air"), blocks.getFirst());
        }
    }

    @Test void denseFloorRetainsBothSupportedAirAndStoneWithinBoundedScan() {
        World world = mock(World.class); Mob mob = mock(Mob.class);
        Location eye = new Location(world, .5, 64.5, .5);
        when(mob.getWorld()).thenReturn(world);
        when(mob.getEyeLocation()).thenReturn(eye); when(mob.getLocation()).thenReturn(eye);
        when(world.getMinHeight()).thenReturn(63); when(world.getMaxHeight()).thenReturn(65);
        when(world.isChunkLoaded(anyInt(), anyInt())).thenReturn(true);
        Map<String, Block> cells = new java.util.HashMap<>();
        when(world.getBlockAt(anyInt(), anyInt(), anyInt())).thenAnswer(call -> {
            int x = call.getArgument(0), y = call.getArgument(1), z = call.getArgument(2);
            return cells.computeIfAbsent(x + ":" + y + ":" + z, ignored -> {
                Block cell = block(world, x, z, y == 63 ? Material.STONE : Material.AIR);
                when(cell.getY()).thenReturn(y);
                when(cell.getLocation()).thenAnswer(unused -> new Location(world, x, y, z));
                return cell;
            });
        });
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        when(plugin.getConfig()).thenReturn(new YamlConfiguration());
        BlockWorld port = new BlockWorld(plugin, mob, null, () -> null, loc -> true,
            UUID::toString, id -> "adult", null, null, null);
        List<?> blocks = (List<?>)port.query("nearest_blocks").get("blocks");
        assertEquals(256, blocks.size(), "exercise the real truncation boundary");
        assertTrue(blocks.contains(wire(0, 0, "minecraft:air")), "keep observed target air");
        assertTrue(blocks.contains(Map.of("pos", Map.of("x", 0, "y", 63, "z", 0),
            "block", "minecraft:stone")), "keep its adjacent support, not only air");
        assertEquals(blocks.size(), blocks.stream().distinct().count());
    }

    private static Block block(World world, int x, int z, Material material) {
        Block block = mock(Block.class);
        when(block.getX()).thenReturn(x);
        when(block.getY()).thenReturn(64);
        when(block.getZ()).thenReturn(z);
        when(block.getType()).thenReturn(material);
        var data = mock(org.bukkit.block.data.BlockData.class);
        when(data.getAsString(true)).thenReturn(material.getKey().toString());
        when(block.getBlockData()).thenReturn(data);
        when(block.getLocation()).thenAnswer(call -> new Location(world, x, 64, z));
        return block;
    }

    private static Map<String, Object> wire(int x, int z, String block) {
        return Map.of("pos", Map.of("x", x, "y", 64, "z", z), "block", block);
    }
}

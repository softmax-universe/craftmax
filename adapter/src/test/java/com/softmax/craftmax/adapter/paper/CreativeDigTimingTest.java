package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Mob;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class CreativeDigTimingTest {
    private final YamlConfiguration config = new YamlConfiguration();
    private final Block target = mock(Block.class);
    private final BlockWorld timing;

    CreativeDigTimingTest() {
        AdapterPlugin plugin = mock(AdapterPlugin.class);
        when(plugin.getConfig()).thenReturn(config);
        World world = mock(World.class);
        when(world.getMinHeight()).thenReturn(-64);
        when(world.getMaxHeight()).thenReturn(320);
        when(world.getBlockAt(anyInt(), anyInt(), anyInt())).thenReturn(target);
        Mob mob = mock(Mob.class);
        when(mob.getWorld()).thenReturn(world);
        timing = new BlockWorld(plugin, mob, null, () -> null, p -> true,
            UUID::toString, id -> "adult", null, null, null);
    }

    private static Action dig() {
        return new Action("dig", "mc.dig", "helper", 60, Map.of("x",0,"y",64,"z",0));
    }

    // Only timing is Paper-backed here; the in-memory port records actual core commits.
    private BlockWork.Port port(List<Action> commits) {
        BlockWork.Port port = mock(BlockWork.Port.class);
        when(port.block(any())).thenReturn("minecraft:stone");
        when(port.snapshot(any())).thenReturn("minecraft:stone");
        when(port.breakMillis(any())).thenAnswer(call -> timing.breakMillis(call.getArgument(0)));
        when(port.commit(any(), any(), any())).thenAnswer(call -> {
            Action a = call.getArgument(0);
            if (!((java.util.function.BooleanSupplier)call.getArgument(2)).getAsBoolean())
                return new Result("failed", "interrupted", "inactive", Map.of());
            commits.add(a);
            return new Result("done", "broken", "", Map.of("changed", List.of(Map.of(
                "pos", a.args(), "from", "minecraft:stone", "to", "minecraft:air"))));
        });
        return port;
    }

    @Test void semanticPlacementOrientationIsExplicitlyUnsupported() {
        Action place = new Action("orient", "mc.place", "helper", 10,
            Map.of("x",0,"y",64,"z",0,"block","minecraft:oak_stairs","orient",Map.of("ascend","east")));
        assertEquals("unsupported", timing.check(place, null));
        verify(target, never()).setBlockData(any());
    }

    @Test void configuredCreativeStoneDigCommitsOnNextTickNotAdmission() {
        config.set("creative-helper", true);
        config.set("break-time-multiplier", 100);
        when(target.getType()).thenReturn(Material.STONE);
        assertEquals(1, timing.breakMillis(dig()), "same duration as placement, regardless of hardness multiplier");
        List<Action> commits = new ArrayList<>();
        BlockWork work = new BlockWork(port(commits), dig(), 0);
        assertNull(work.tick(0, () -> true));
        assertTrue(commits.isEmpty());
        assertEquals("broken", work.tick(50, () -> true).code());
        assertEquals(1, commits.size());
    }

    @Test void configuredCreativeStoneClearCommitsAtMostOneCellPerTick() {
        config.set("creative-helper", true);
        when(target.getType()).thenReturn(Material.STONE);
        List<Action> commits = new ArrayList<>();
        BodyPort body = mock(BodyPort.class);
        when(body.position()).thenReturn(new Vec3(.5, 64, .5));
        when(body.maxAreaCells()).thenReturn(96);
        when(body.claimedBlock(any())).thenReturn(true);
        BlockWork.Port blocks = port(commits);
        when(body.blocks()).thenReturn(blocks);
        AreaWork work = new AreaWork(body, new Action("clear", "mc.clear_area", "helper", 60,
            Map.of("x",0,"y",64,"z",0,"x2",6,"y2",64,"z2",6)));
        assertNull(work.tick(0, () -> true));
        assertTrue(commits.isEmpty());
        for (int tick = 1; tick <= 49; tick++) {
            Result result = work.tick(tick * 50L, () -> true);
            assertEquals(tick, commits.size());
            if (tick < 49) assertNull(result);
            else {
                assertEquals("area_cleared", result.code());
                assertEquals(49, result.evidence().get("completed"));
            }
        }
    }

    @Test void fastCreativeDigStillRechecksGateBeforeCommit() {
        config.set("creative-helper", true);
        when(target.getType()).thenReturn(Material.STONE);
        List<Action> commits = new ArrayList<>();
        BlockWork.Port port = port(commits);
        BlockWork work = new BlockWork(port, dig(), 0);
        assertNull(work.tick(0, () -> true));
        when(port.check(any(), any())).thenReturn("not_in_claim");
        assertEquals("not_in_claim", work.tick(50, () -> true).note());
        assertTrue(commits.isEmpty());
    }

    @Test void missingOrFalseCreativeConfigPreservesSurvivalHardnessAndMultiplier() {
        // Material.getHardness uses the running Paper registry; isolate that API detail.
        Material material = mock(Material.class);
        when(material.getHardness()).thenReturn(1.5f);
        when(target.getType()).thenReturn(material);
        for (Boolean creative : Arrays.asList(null, false)) {
            config.set("creative-helper", creative);
            config.set("break-time-multiplier", null);
            assertEquals(2250, timing.breakMillis(dig()));
            config.set("break-time-multiplier", 2);
            assertEquals(4500, timing.breakMillis(dig()));
            config.set("break-time-multiplier", 0);
            assertEquals(23, timing.breakMillis(dig()));
        }
    }
}

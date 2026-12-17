package com.softmax.craftmax.adapter.fabric;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.*;
import java.nio.file.Path;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

/** Native air no-op path: empty upper parcels must not make a helper fly to every cell. */
class ClearAirTest {
    @TempDir Path dir;
    NativePortTest f;
    @BeforeAll static void bootstrap() { NativePortTest.bootstrap(); }
    @BeforeEach void setup() throws Exception {
        f = new NativePortTest(); f.dir = dir; f.setup();
    }
    @AfterEach void cleanup() throws Exception { f.cleanup(); }
    Action probe(BlockPos p) {
        return new Action("air", "mc.dig", f.body.helper.id(), 30,
            Map.of("x", p.getX(), "y", p.getY(), "z", p.getZ()));
    }
    @Test void emptyUpperParcelCompletesWithoutApproachOrWrites() {
        // 96-cell parcel above the populated terrain. All cells are loaded and
        // claimed but outside the helper's reach; no movement is simulated.
        var action = new Action("upper", "mc.clear_area", f.body.helper.id(), 30,
            Map.of("x", -4, "y", 90, "z", -6, "x2", 3, "y2", 90, "z2", 5));
        var work = new AreaWork(f.body, action);
        var result = work.tick(0, () -> true);
        assertNotNull(result, "empty upper parcel must not spend ticks flying between air cells");
        assertEquals("done", result.status());
        assertEquals(0, result.evidence().get("completed"));
        var skipped = (List<?>) result.evidence().get("skipped");
        assertEquals(96, skipped.size());
        assertTrue(skipped.stream().allMatch(s -> "already_air".equals(((Map<?,?>) s).get("code"))));
        verify(f.entity, never()).setPos(anyDouble(), anyDouble(), anyDouble());
        verify(f.level, never()).setBlock(any(), any(), anyInt());
        verify(f.body, never()).observeCheckFrom(any(), any());
    }
    @Test void onlyAirIsANoopAndNonAirStillNeedsReach() {
        var p = new BlockPos(1, 90, 0);
        for (var air : List.of(Blocks.AIR, Blocks.CAVE_AIR, Blocks.VOID_AIR)) {
            when(f.level.getBlockState(p)).thenReturn(air.defaultBlockState());
            assertTrue(f.body.clearAir(probe(p)));
        }
        when(f.level.getBlockState(p)).thenReturn(Blocks.STONE.defaultBlockState());
        assertFalse(f.body.clearAir(probe(p)));
        assertEquals("out_of_reach", f.body.observeCheck(probe(p)));
        verify(f.level, never()).setBlock(any(), any(), anyInt());
    }
    @Test void deniedOrUnloadedCellsAreNotRead() {
        var p = new BlockPos(1, 90, 0);
        var a = probe(p);
        doReturn("killed").when(f.body).workRefusal();
        assertFalse(f.body.clearAir(a));
        doReturn(null).when(f.body).workRefusal();
        when(f.level.hasChunkAt(p)).thenReturn(false);
        assertFalse(f.body.clearAir(a));
        when(f.level.hasChunkAt(p)).thenReturn(true);
        when(f.level.getWorldBorder().isWithinBounds(p)).thenReturn(false);
        assertFalse(f.body.clearAir(a));
        when(f.level.getWorldBorder().isWithinBounds(p)).thenReturn(true);
        when(f.level.mayInteract(any(), eq(p))).thenReturn(false);
        assertFalse(f.body.clearAir(a));
        var foreign = new BlockPos(32, 90, 0);
        assertFalse(f.body.clearAir(probe(foreign)));
        verify(f.level, never()).getBlockState(p);
        verify(f.level, never()).getBlockState(foreign);
    }
}

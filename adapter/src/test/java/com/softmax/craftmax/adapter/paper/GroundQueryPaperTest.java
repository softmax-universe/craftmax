package com.softmax.craftmax.adapter.paper;

import java.util.*;
import java.util.function.Predicate;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.entity.Mob;
import org.bukkit.util.RayTraceResult;
import org.bukkit.util.Vector;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class GroundQueryPaperTest {
    final World world = mock(World.class);
    final Mob mob = mock(Mob.class);
    final Location eye = new Location(world,-1.75,66,.25);
    GroundQueryPaperTest() {
        when(mob.getWorld()).thenReturn(world);
        when(mob.getLocation()).thenReturn(new Location(world,-1.75,65,.25));
        when(mob.getEyeLocation()).thenReturn(eye);
        when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(-1,0)).thenReturn(true);
        when(world.getBlockAt(anyInt(),anyInt(),anyInt())).thenAnswer(call ->
            block(call.getArgument(0),call.getArgument(1),call.getArgument(2),Material.AIR));
    }
    Block block(int x,int y,int z,Material material) {
        Block b=mock(Block.class);
        Material type=mock(Material.class);
        when(type.isSolid()).thenReturn(Set.of(Material.OAK_PLANKS,Material.STONE,Material.DIRT,Material.GLASS).contains(material));
        when(type.getKey()).thenReturn(material.getKey());
        when(b.getType()).thenReturn(type);
        when(b.getLocation()).thenAnswer(call -> new Location(world,x,y,z));
        return b;
    }
    BlockWorld port(Predicate<Location> claimed) {
        return new BlockWorld(null,mob,null,()->null,claimed,UUID::toString,id->"adult",null,null,null);
    }
    @Test void reportsRoofUsingFeetColumnAndDoesNotReadBelowIt() {
        Block roof=block(-2,64,0,Material.OAK_PLANKS);
        when(world.getBlockAt(-2,64,0)).thenReturn(roof);
        var result=port(loc->true).query("ground");
        assertEquals(Map.of("what","ground","ground",Map.of("pos",Map.of("x",-2,"y",64,"z",0),
            "block","minecraft:oak_planks")),result);
        verify(world,never()).getBlockAt(-2,63,0);
        verify(world).rayTraceBlocks(eq(eye),any(Vector.class),anyDouble(),eq(FluidCollisionMode.ALWAYS),eq(false));
        verify(roof,never()).setType(any(),anyBoolean());
    }
    @Test void deniedAndUnloadedCellsAreNotRead() {
        assertNull(port(loc->false).query("ground").get("ground"));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        when(world.isChunkLoaded(-1,0)).thenReturn(false);
        assertNull(port(loc->true).query("ground").get("ground"));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }
    @Test void solidButOccludedIsNullWithoutLookingThroughIt() {
        Block roof=block(-2,64,0,Material.STONE), blocker=block(-2,65,0,Material.GLASS);
        when(world.getBlockAt(-2,64,0)).thenReturn(roof);
        when(world.rayTraceBlocks(any(),any(Vector.class),anyDouble(),any(),anyBoolean()))
            .thenReturn(new RayTraceResult(new Vector(-1.5,65,.5),blocker,org.bukkit.block.BlockFace.UP));
        assertNull(port(loc->true).query("ground").get("ground"));
        verify(world,never()).getBlockAt(-2,63,0);
    }
    @Test void skipsFluidsAndNonSolidPlantsAndStopsAtWorldMinimum() {
        Block water=block(-2,64,0,Material.WATER), plant=block(-2,63,0,Material.SHORT_GRASS), dirt=block(-2,62,0,Material.DIRT);
        when(world.getBlockAt(-2,64,0)).thenReturn(water);
        when(world.getBlockAt(-2,63,0)).thenReturn(plant);
        when(world.getBlockAt(-2,62,0)).thenReturn(dirt);
        assertNotNull(port(loc->true).query("ground").get("ground"));
        when(world.getMinHeight()).thenReturn(65);
        clearInvocations(world);
        assertNull(port(loc->true).query("ground").get("ground"));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }
}

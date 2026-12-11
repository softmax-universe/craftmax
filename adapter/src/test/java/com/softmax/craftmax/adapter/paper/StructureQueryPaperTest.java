package com.softmax.craftmax.adapter.paper;

import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.entity.Mob;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Native port wiring, without starting Paper or a model. Shared BFS tests run here too. */
class StructureQueryPaperTest {
    final World world=mock(World.class);
    final Mob mob=mock(Mob.class);
    final Block block=mock(Block.class);
    final Material solid=mock(Material.class),air=mock(Material.class);
    final AtomicReference<Material> current=new AtomicReference<>();
    java.util.function.Predicate<Location> claim=p->true;
    java.util.function.Predicate<Location> occupied=p->p.getBlockX()>=0 && p.getBlockX()<30
        && p.getBlockZ()>=0 && p.getBlockZ()<20 && p.getBlockY()==65;
    StructureQueryPaperTest() {
        when(mob.getWorld()).thenReturn(world);when(mob.getLocation()).thenReturn(new Location(world,0,65,0));
        when(world.getMinHeight()).thenReturn(-64);when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(solid.isSolid()).thenReturn(true);when(solid.getKey()).thenReturn(NamespacedKey.minecraft("stone_bricks"));
        when(air.isSolid()).thenReturn(false);when(block.getType()).thenAnswer(i->current.get());
        when(world.getBlockAt(anyInt(),anyInt(),anyInt())).thenAnswer(i->{
            int x=i.getArgument(0),y=i.getArgument(1),z=i.getArgument(2);
            assertTrue(world.isChunkLoaded(x>>4,z>>4));assertTrue(y>64,"read excluded ground");
            assertTrue(claim.test(new Location(world,x,y,z)),"read outside claim");
            current.set(occupied.test(new Location(world,x,y,z))?solid:air);return block;
        });
    }
    Map<String,Object> query() {
        var port=new BlockWorld(null,mob,null,()->null,p->claim.test(p),UUID::toString,id->"adult",null,null,null);
        return port.query("structure",Map.of("seed",Map.of("x",0,"y",65,"z",0),"floor_y",64));
    }
    @Test void entireThirtyByTwentyRoofIsReadOnlyAndNotClippedAtSixteen() {
        var r=query();assertEquals(600,r.get("block_count"));assertEquals(false,r.get("truncated"));
        assertEquals(Map.of("min",Map.of("x",0,"y",65,"z",0),"max",Map.of("x",29,"y",65,"z",19)),r.get("bounds"));
        assertEquals(65,r.get("roof_y"));verify(block,never()).setType(any(),anyBoolean());
        verify(world,never()).rayTraceBlocks(any(),any(),anyDouble(),any(),anyBoolean());
    }
    @Test void unavailableChunkAndDeniedClaimAreNeverRead() {
        when(world.isChunkLoaded(eq(1),anyInt())).thenReturn(false);
        var r=query();assertEquals(320,r.get("block_count"));assertEquals(true,r.get("truncated"));
        verify(world,never()).getBlockAt(eq(16),anyInt(),anyInt());
        claim=p->false;clearInvocations(world);assertEquals(false,query().get("found"));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }
    @Test void capTruncatesDenseComponent() {
        occupied=p->true;var r=query();assertEquals(true,r.get("truncated"));
        assertTrue((int)r.get("block_count")<=8192);
        verify(world,atMost(8193)).getBlockAt(anyInt(),anyInt(),anyInt());
    }
}

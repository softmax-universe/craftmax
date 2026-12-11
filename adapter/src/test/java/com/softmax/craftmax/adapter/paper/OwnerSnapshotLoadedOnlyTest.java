package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.*;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.entity.Player;
import org.bukkit.util.RayTraceResult;
import org.bukkit.util.Vector;
import org.junit.jupiter.api.Test;

/** Bukkit boundary-contract tests; the stateful world records accidental chunk loads. */
class OwnerSnapshotLoadedOnlyTest {
    @Test void borderRaysStopBeforeUnknownShapeNeighboursAndLeaveNeighbourUnloaded() {
        var f = new Fixture(12.5,8.5,-90);
        var snapshot = f.capture();
        assertNull(snapshot.get("looking_at"));
        assertNull(snapshot.get("entity"));
        assertEquals(2.5-1e-5,f.blockRange,1e-10);
        assertEquals(f.blockRange,f.entityRange,1e-10);
        assertFalse(f.world.isChunkLoaded(1,0));
        assertEquals(Set.of("0,0"),f.loaded,"neither native ray nor shape neighbours may load a chunk");
        verify(f.player,never()).rayTraceBlocks(anyDouble(),any());
    }

    @Test void unknownOriginAndUnknownUnderFeetNeverCallLoadingApis() {
        var f = new Fixture(8.5,8.5,0);
        f.loaded.clear();
        var snapshot = f.capture();
        assertNull(snapshot.get("looking_at"));
        assertNull(snapshot.get("entity"));
        assertNull(snapshot.get("under_feet"));
        assertEquals(-1,f.blockRange);
        assertEquals(-1,f.entityRange);
        verify(f.world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
        assertTrue(f.loaded.isEmpty());
    }

    @Test void nativeViewPrefixKeepsLoadedTargetBesideUnknownNeighbour() {
        var f = new Fixture(15.5,8.5,0);
        for (int cz = 1; cz <= 5; cz++) f.loaded.add("0," + cz);
        assertEquals(OwnerSnapshot.MAX_RAY,OwnerSnapshot.loadedRayDistance(f.world,f.player.getEyeLocation(),
            f.player.getEyeLocation().getDirection(),0));
        assertFalse(f.world.isChunkLoaded(1,0));
        verify(f.world,never()).getBlockAt(anyInt(),anyInt(),anyInt());
    }

    @Test void unqualifiedApiFallbackRequiresLoadedShapeNeighbour() {
        var f = new Fixture(15.5,8.5,0);
        var snapshot = f.capture();
        assertNull(snapshot.get("looking_at"));
        assertEquals(-1,f.blockRange);
        assertEquals(-1,f.entityRange);
        assertFalse(f.world.isChunkLoaded(1,0));
        assertEquals(Set.of("0,0"),f.loaded);
        assertNotNull(snapshot.get("under_feet"),"material-only feet read needs no shape halo");
    }

    @Test void negativeBorderUsesFloorAndStopsAtFirstUnknownRatherThanSkippingIt() {
        var f = new Fixture(-12.5,-8.5,90);
        f.loaded.clear(); f.loaded.add("-1,-1"); f.loaded.add("-3,-1");
        f.capture();
        assertEquals(2.5-1e-5,f.blockRange,1e-10);
        assertEquals(f.blockRange,f.entityRange,1e-10);
        assertFalse(f.world.isChunkLoaded(-2,-1));
        assertEquals(Set.of("-1,-1","-3,-1"),f.loaded);
    }

    @Test void integralStartIncludesNativeBackwardsNudgeAndItsShapeNeighbours() {
        var f = new Fixture(1,8.5,-90);
        f.capture();
        assertEquals(-1,f.blockRange);
        assertEquals(-1,f.entityRange);
        assertFalse(f.world.isChunkLoaded(-1,0));
        assertEquals(Set.of("0,0"),f.loaded);
    }

    @Test void diagonalBroadphaseRectangleRequiresOffRayCornerChunk() {
        var f = new Fixture(13.5,14.5,-45);
        f.loaded.add("0,1"); f.loaded.add("1,1"); // (1,0) is off this ray but inside its AABB.
        f.capture();
        assertTrue(f.blockRange>0 && f.blockRange<3);
        assertFalse(f.world.isChunkLoaded(1,0));
        assertEquals(Set.of("0,0","0,1","1,1"),f.loaded);
    }

    @Test void sixBlockEndpointHaloIsCheckedBeforeNativeTraversal() {
        var f = new Fixture(9,8.5,-90);
        f.capture();
        assertEquals(6-1e-5,f.blockRange,1e-10);
        assertFalse(f.world.isChunkLoaded(1,0));
        assertEquals(Set.of("0,0"),f.loaded);
    }

    @Test void endpointNudgeCannotEnterUncheckedShapeHaloJustBeyondSixBlocks() {
        var f = new Fixture(9-5e-7,8.5,-90);
        f.capture();
        assertTrue(f.blockRange<6);
        assertFalse(f.world.isChunkLoaded(1,0));
        assertEquals(Set.of("0,0"),f.loaded);
    }

    @Test void selectableNonCollidingBlockKeepsNativeOutlineFaceAndOcclusion() {
        var f = new Fixture(8.5,8.5,0);
        for (int cx = -1; cx <= 1; cx++) for (int cz = -1; cz <= 5; cz++) f.loaded.add(cx + "," + cz);
        Block flower = mock(Block.class);
        when(flower.getType()).thenReturn(Material.DANDELION);
        when(flower.getX()).thenReturn(8); when(flower.getY()).thenReturn(78); when(flower.getZ()).thenReturn(10);
        when(f.world.rayTraceBlocks(any(Location.class),any(Vector.class),eq(OwnerSnapshot.MAX_RAY),eq(FluidCollisionMode.NEVER),eq(false)))
            .thenReturn(new RayTraceResult(new Vector(8.5,78.62,10),flower,BlockFace.NORTH));
        var snapshot = f.capture();
        var target = (Map<?,?>)snapshot.get("looking_at");
        assertEquals("minecraft:dandelion",target.get("block"));
        assertEquals("north",target.get("face"));
        assertEquals(1.5,((Number)target.get("distance")).doubleValue(),1e-10);
        assertEquals(1.5,f.entityRange,1e-10);
        verify(f.world).rayTraceBlocks(any(Location.class),any(Vector.class),eq(OwnerSnapshot.MAX_RAY),eq(FluidCollisionMode.NEVER),eq(false));
        verify(flower,never()).getCollisionShape();
        verify(flower,never()).isPassable();
        verify(flower,never()).getBoundingBox();
    }

    private static final class Fixture {
        final Player player = mock(Player.class);
        final World world = mock(World.class);
        final Set<String> loaded = new HashSet<>(Set.of("0,0"));
        double blockRange = -1, entityRange = -1;
        Fixture(double x,double z,float yaw) {
            Location feet = new Location(world,x,77,z,yaw,0);
            when(player.getLocation()).thenReturn(feet);
            when(player.getEyeLocation()).thenReturn(feet.clone().add(0,1.62,0));
            when(player.getWorld()).thenReturn(world);
            when(world.getMinHeight()).thenReturn(-64); when(world.getMaxHeight()).thenReturn(320);
            when(world.isChunkLoaded(anyInt(),anyInt())).thenAnswer(c -> loaded.contains(key(c.getArgument(0),c.getArgument(1))));
            when(world.getBlockAt(anyInt(),anyInt(),anyInt())).thenAnswer(c -> {
                int bx=c.getArgument(0), by=c.getArgument(1), bz=c.getArgument(2);
                loaded.add(key(bx>>4,bz>>4));
                Block b=mock(Block.class);
                when(b.getX()).thenReturn(bx); when(b.getY()).thenReturn(by); when(b.getZ()).thenReturn(bz);
                when(b.getType()).thenReturn(Material.AIR); return b;
            });
            when(world.rayTraceBlocks(any(Location.class),any(Vector.class),anyDouble(),any(),anyBoolean())).thenAnswer(c -> {
                blockRange=c.getArgument(2);
                recordNativeReads(c.getArgument(0),c.getArgument(1),blockRange,true);
                return null;
            });
            // The old unrestricted player API must also expose accidental loads in this fixture.
            when(player.rayTraceBlocks(anyDouble(),any())).thenAnswer(c -> world.rayTraceBlocks(
                player.getEyeLocation(),player.getEyeLocation().getDirection(),c.getArgument(0),c.getArgument(1),false));
            when(world.getNearbyEntities(any(org.bukkit.util.BoundingBox.class),any())).thenAnswer(c -> {
                var bounds=(org.bukkit.util.BoundingBox)c.getArgument(0);
                var look=player.getEyeLocation().getDirection();
                entityRange=Math.abs(look.getX())>.5?(bounds.getWidthX()-2)/Math.abs(look.getX()):
                    (bounds.getWidthZ()-2)/Math.abs(look.getZ());
                // Native entity indexes do not load AABB corner chunks.
                return List.of();
            });
        }
        Map<String,Object> capture() { return OwnerSnapshot.capture(player,e -> "e_target"); }
        // Model the native traversal endpoint nudge + immediate shape-neighbour reads,
        // or the entity broadphase AABB. Loading these chunks makes regressions observable.
        void recordNativeReads(Location eye,Vector look,double distance,boolean shape) {
            Vector from=eye.toVector().subtract(look.clone().multiply(shape ? distance*1e-7 : 0));
            Vector end=eye.toVector().add(look.clone().multiply(distance*(shape ? 1+1e-7 : 1)));
            int halo=shape ? 1 : 0;
            int minX=((int)Math.floor(Math.min(from.getX(),end.getX()))-halo)>>4;
            int maxX=((int)Math.floor(Math.max(from.getX(),end.getX()))+halo)>>4;
            int minZ=((int)Math.floor(Math.min(from.getZ(),end.getZ()))-halo)>>4;
            int maxZ=((int)Math.floor(Math.max(from.getZ(),end.getZ()))+halo)>>4;
            for(int cx=minX;cx<=maxX;cx++) for(int cz=minZ;cz<=maxZ;cz++) loaded.add(key(cx,cz));
        }
        static String key(int x,int z) { return x+","+z; }
    }
}

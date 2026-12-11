package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.entity.*;
import org.bukkit.util.RayTraceResult;
import org.bukkit.util.Vector;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.softmax.craftmax.adapter.wire.Schemas;

class OwnerSnapshotTest {
    @Test void idleStateIgnoresOnlyCaptureTimeWithoutMutatingEmittedEvidence() {
        Map<String,Object> first=Map.of("owner",Map.of("snapshot",Map.of("captured_at",1L,"yaw",0)));
        Map<String,Object> later=Map.of("owner",Map.of("snapshot",Map.of("captured_at",2L,"yaw",0)));
        Map<String,Object> turned=Map.of("owner",Map.of("snapshot",Map.of("captured_at",2L,"yaw",90)));
        assertTrue(OwnerSnapshot.sameState(first,later));assertFalse(OwnerSnapshot.sameState(first,turned));
        assertFalse(OwnerSnapshot.sameState(first,null));
        assertEquals(1L,((Map<?,?>)((Map<?,?>)first.get("owner")).get("snapshot")).get("captured_at"));
    }
    @Test void freshNativePoseBlockFaceDistanceAndFeetPassStrictSchema() {
        Player p=mock(Player.class); World w=mock(World.class);
        Location feet=new Location(w,-112.25,77,-46.5,90,20);
        when(p.getLocation()).thenAnswer(c->feet.clone()); when(p.getEyeLocation()).thenAnswer(c->feet.clone().add(0,1.62,0));
        when(p.getWorld()).thenReturn(w); when(w.getMinHeight()).thenReturn(-64);when(w.getMaxHeight()).thenReturn(320);
        when(w.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        Block below=block(-113,76,-47,Material.GRASS_BLOCK); when(w.getBlockAt(-113,76,-47)).thenReturn(below);
        Block log=block(-114,78,-47,Material.OAK_LOG);
        when(w.rayTraceBlocks(any(Location.class),any(Vector.class),eq(OwnerSnapshot.MAX_RAY),eq(FluidCollisionMode.NEVER),eq(false)))
            .thenReturn(new RayTraceResult(new Vector(-114,78.5,-46.5),log,BlockFace.EAST));
        var a=OwnerSnapshot.capture(p,e->"e_target");
        var mapper=new ObjectMapper();var schemas=Schemas.load();
        assertEquals(List.of(),schemas.validate("defs.json#/$defs/owner_snapshot",mapper.valueToTree(a)));
        assertEquals(Map.of("x",-112.25,"y",77.0,"z",-46.5),a.get("pos"));
        assertEquals(90.0,((Number)a.get("yaw")).doubleValue());assertEquals(20.0,a.get("pitch"));
        var target=(Map<?,?>)a.get("looking_at");assertEquals("east",target.get("face"));
        assertEquals("minecraft:oak_log",target.get("block"));assertTrue(((Number)target.get("distance")).doubleValue()>1);
        assertEquals(Map.of("x",-113,"y",76,"z",-47,"block","minecraft:grass_block"),a.get("under_feet"));
        assertNull(a.get("entity"));
        feet.setYaw(-40);feet.setPitch(-60);
        when(w.rayTraceBlocks(any(Location.class),any(Vector.class),eq(OwnerSnapshot.MAX_RAY),eq(FluidCollisionMode.NEVER),eq(false))).thenReturn(null);
        var b=OwnerSnapshot.capture(p,e->"e_target");assertNull(b.get("looking_at"));
        assertNotEquals(a.get("look"),b.get("look"));assertEquals(-40.0,((Number)b.get("yaw")).doubleValue());
        assertEquals(List.of(),schemas.validate("defs.json#/$defs/owner_snapshot",mapper.valueToTree(b)));
        assertEquals("east",target.get("face")); // Fresh capture never mutates earlier command context.
        feet.setY(2050);var high=OwnerSnapshot.capture(p,e->"e_target");assertNull(high.get("under_feet"));
        assertEquals(List.of(),schemas.validate("defs.json#/$defs/owner_snapshot",mapper.valueToTree(high)));
        for(float yaw:new float[]{Math.nextDown(180f),Math.nextUp(-180f)}) {
            feet.setYaw(yaw);assertEquals((double)yaw,((Number)OwnerSnapshot.capture(p,e->"e_target").get("yaw")).doubleValue());
        }
    }
    @Test void entityRayIsCappedByOccludingBlockAndContainsOnlyIdentityTypeDistance() {
        Player p=mock(Player.class);World w=mock(World.class);var at=new Location(w,0,77,0,0,0);
        when(p.getLocation()).thenReturn(at);when(p.getEyeLocation()).thenReturn(at.clone().add(0,1.62,0));
        when(p.getWorld()).thenReturn(w);when(w.getMinHeight()).thenReturn(-64);when(w.getMaxHeight()).thenReturn(320);
        when(w.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        var below=block(0,76,0,Material.STONE);var target=block(0,78,2,Material.STONE);
        when(w.getBlockAt(0,76,0)).thenReturn(below);
        var hit=new Vector(0,78.62,2);
        when(w.rayTraceBlocks(any(Location.class),any(Vector.class),eq(OwnerSnapshot.MAX_RAY),eq(FluidCollisionMode.NEVER),eq(false)))
            .thenReturn(new RayTraceResult(hit,target,BlockFace.NORTH));
        LivingEntity e=mock(LivingEntity.class);when(e.getType()).thenReturn(EntityType.COW);
        when(p.canSee(e)).thenReturn(true);
        LivingEntity invisible=mock(LivingEntity.class);when(invisible.isInvisible()).thenReturn(true);when(p.canSee(invisible)).thenReturn(true);
        Player spectator=mock(Player.class);when(spectator.getGameMode()).thenReturn(GameMode.SPECTATOR);when(p.canSee(spectator)).thenReturn(true);
        when(e.getBoundingBox()).thenReturn(new org.bukkit.util.BoundingBox(-.5,78,1,.5,79,1.5));
        when(w.getNearbyEntities(any(org.bukkit.util.BoundingBox.class),any())).thenAnswer(c->{
            java.util.function.Predicate<Entity> filter=c.getArgument(1);
            assertFalse(filter.test(spectator));assertFalse(filter.test(invisible));assertTrue(filter.test(e));
            return List.of(e);
        });
        var snapshot=OwnerSnapshot.capture(p,x->"e_cow");
        assertEquals(Map.of("id","e_cow","type","minecraft:cow","distance",1.0),snapshot.get("entity"));
        verify(w).getNearbyEntities(any(org.bukkit.util.BoundingBox.class),any());
        when(e.getBoundingBox()).thenReturn(new org.bukkit.util.BoundingBox(-1,78,-1,1,79,2));
        var inside=OwnerSnapshot.entityRay(w,new Location(w,0,78.62,0),new Vector(0,0,1),.5,x->x==e);
        assertNotNull(inside);assertEquals(0,inside.getHitPosition().distance(new Vector(0,78.62,0)));
        when(e.getBoundingBox()).thenReturn(new org.bukkit.util.BoundingBox(-1,78,.5,1,79,2));
        assertNull(OwnerSnapshot.entityRay(w,new Location(w,0,78.62,0),new Vector(0,0,1),.5,x->x==e));
    }
    private static Block block(int x,int y,int z,Material type) {
        var b=mock(Block.class);when(b.getX()).thenReturn(x);when(b.getY()).thenReturn(y);when(b.getZ()).thenReturn(z);when(b.getType()).thenReturn(type);return b;
    }
}

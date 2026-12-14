package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import com.softmax.craftmax.adapter.core.HazardWork.Cell;
import java.util.function.Predicate;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.block.BlockState;
import org.bukkit.block.data.BlockData;
import org.bukkit.entity.Mob;
import org.bukkit.entity.Player;
import org.junit.jupiter.api.Test;

class HazardWorldTest {
    final World world=mock(World.class);
    final Mob mob=mock(Mob.class);
    final Player owner=mock(Player.class);
    final Block block=mock(Block.class);
    final Material material=mock(Material.class);
    final BlockWorld blocks=mock(BlockWorld.class);
    final HelperInventory inventory=mock(HelperInventory.class);
    boolean claim=true;
    final Predicate<Location> claimed=p->claim;
    final HazardWorld port=new HazardWorld(mock(AdapterPlugin.class),mob,inventory,()->owner,claimed,blocks);
    HazardWorldTest() {
        when(mob.getWorld()).thenReturn(world);when(mob.isValid()).thenReturn(true);
        when(mob.getLocation()).thenReturn(new Location(world,.5,80,.5));
        when(mob.getEyeLocation()).thenReturn(new Location(world,.5,80.5,.5));
        when(owner.getWorld()).thenReturn(world);when(owner.isOnline()).thenReturn(true);
        when(world.getMinHeight()).thenReturn(-64);when(world.getMaxHeight()).thenReturn(320);
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);
        when(world.getBlockAt(anyInt(),anyInt(),anyInt())).thenReturn(block);
        when(block.getType()).thenReturn(material);when(material.isSolid()).thenReturn(true);when(block.getBlockData()).thenReturn(mock(BlockData.class));
        when(block.getState()).thenReturn(mock(BlockState.class));
        when(block.getLocation()).thenReturn(new Location(world,0,79,0));
        when(block.getBoundingBox()).thenReturn(new org.bukkit.util.BoundingBox(0,79,0,1,80,1));
        when(blocks.survivalVisible(any(),anyDouble())).thenReturn(true);
    }
    @Test void cancelledUnclaimedUnloadedAndAbsentOwnerNeverReadBlocks() {
        assertNull(port.see(new Cell(0,80,0),()->false));
        claim=false;assertNull(port.see(new Cell(0,80,0),()->true));
        claim=true;when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(false);assertNull(port.see(new Cell(0,80,0),()->true));
        when(world.isChunkLoaded(anyInt(),anyInt())).thenReturn(true);when(owner.isOnline()).thenReturn(false);assertNull(port.see(new Cell(0,80,0),()->true));
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());verifyNoInteractions(inventory);
    }
    @Test void fluidsGravityAndDeepDropsStopSafetyBeforeMutation() {
        Cell c=new Cell(0,79,0);assertTrue(port.safeDig(c,()->true));
        when(block.isLiquid()).thenReturn(true);assertFalse(port.safeDig(c,()->true));
        when(block.isLiquid()).thenReturn(false);when(material.hasGravity()).thenReturn(true);assertFalse(port.safeDig(c,()->true));
        when(material.hasGravity()).thenReturn(false);when(material.isSolid()).thenReturn(false);assertFalse(port.safeDig(c,()->true));
        verify(block,never()).setBlockData(any(),anyBoolean());verifyNoInteractions(inventory);
    }
    @Test void unseenTargetsAreNotDisclosedAndCancelledStepNeverMoves() {
        when(blocks.survivalVisible(any(),anyDouble())).thenReturn(false);
        assertNull(port.see(new Cell(0,79,0),()->true));
        assertFalse(port.step(new Cell(0,80,0),new Cell(1,80,0),()->false));
        verify(mob,never()).teleport(any(Location.class));verifyNoInteractions(inventory);
    }
    @Test void refusedSealNeverReadsOrChangesInventory() {
        claim=false;assertEquals("not_in_claim",port.seal(new Cell(1,80,0),"lava","minecraft:dirt",()->true).code());
        verify(world,never()).getBlockAt(anyInt(),anyInt(),anyInt());verifyNoInteractions(inventory);
    }
    @Test void nativeTeleportCallbackRechecksStopAndChangedSupportBeforeMovement() throws Exception {
        for(boolean stop:java.util.List.of(true,false)) {
            java.util.concurrent.atomic.AtomicBoolean active=new java.util.concurrent.atomic.AtomicBoolean(true);
            java.util.concurrent.atomic.AtomicBoolean support=new java.util.concurrent.atomic.AtomicBoolean(true);
            when(mob.getX()).thenReturn(.5);when(mob.getY()).thenReturn(80.);when(mob.getZ()).thenReturn(.5);
            when(mob.getWidth()).thenReturn(.6);when(mob.getHeight()).thenReturn(.6);
            when(mob.getPathfinder()).thenReturn(mock(com.destroystokyo.paper.entity.Pathfinder.class));
            when(world.getBlockAt(anyInt(),anyInt(),anyInt())).thenAnswer(call->{
                int x=call.getArgument(0),y=call.getArgument(1),z=call.getArgument(2);
                Block b=mock(Block.class);Material m=mock(Material.class);
                boolean floor=y<80 && support.get();
                when(m.isSolid()).thenReturn(floor);when(m.isAir()).thenReturn(!floor);
                when(m.getKey()).thenReturn(NamespacedKey.minecraft(floor?"stone":"air"));
                when(b.getType()).thenReturn(m);when(b.isPassable()).thenReturn(!floor);
                when(b.getBlockData()).thenReturn(mock(BlockData.class));
                when(b.getLocation()).thenReturn(new Location(world,x,y,z));
                when(b.getBoundingBox()).thenReturn(new org.bukkit.util.BoundingBox(x,y,z,x+1,y+1,z+1));
                return b;
            });
            var manager=mock(org.bukkit.plugin.PluginManager.class);
            org.bukkit.plugin.EventExecutor[] executor={null};org.bukkit.event.Listener[] listener={null};
            doAnswer(call->{listener[0]=call.getArgument(1);executor[0]=call.getArgument(3);return null;})
                .when(manager).registerEvent(any(),any(),any(),any(),any(),anyBoolean());
            when(mob.teleport(any(Location.class))).thenAnswer(call->{
                if(stop)active.set(false);else support.set(false);
                var event=new org.bukkit.event.entity.EntityTeleportEvent(mob,mob.getLocation(),call.getArgument(0));
                executor[0].execute(listener[0],event);
                assertTrue(event.isCancelled(),"late callback must deny native movement");
                return !event.isCancelled();
            });
            try(var bukkit=mockStatic(Bukkit.class)) {
                bukkit.when(Bukkit::getPluginManager).thenReturn(manager);
                assertFalse(port.step(new Cell(0,80,0),new Cell(1,80,0),active::get));
                assertNotNull(executor[0],"exercise the actual native callback guard");
            }
        }
    }

}

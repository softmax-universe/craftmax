package com.softmax.craftmax.adapter.paper;

import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.bukkit.Chunk;
import org.bukkit.block.Block;
import org.bukkit.block.data.BlockData;
import org.bukkit.block.data.type.Observer;
import org.bukkit.event.block.BlockIgniteEvent;
import org.bukkit.event.block.BlockPhysicsEvent;
import org.bukkit.event.block.TNTPrimeEvent;
import org.bukkit.plugin.Plugin;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class InteractionPulsesTest {
    Plugin plugin=mock(Plugin.class);
    Chunk chunk=mock(Chunk.class);
    List<Runnable> scheduled=new ArrayList<>();
    ChunkTickets tickets=new ChunkTickets(plugin);
    InteractionPulses pulses=new InteractionPulses(tickets,(r,t)->scheduled.add(r));
    BlockData off=mock(BlockData.class),on=mock(BlockData.class);
    Block block=mock(Block.class);
    AtomicReference<BlockData> current=new AtomicReference<>(off);
    InteractionPulsesTest() {
        when(off.clone()).thenReturn(off);when(on.clone()).thenReturn(on);
        when(block.getChunk()).thenReturn(chunk);
        when(block.getBlockData()).thenAnswer(i->current.get());
        doAnswer(i->{current.set(i.getArgument(0));return null;}).when(block).setBlockData(any(),eq(true));
    }
    @Test void pinsBeforeActivationAndReleasesAfterReset() {
        pulses.start(block,off,on,2);
        var order=inOrder(chunk,block);
        order.verify(chunk).addPluginChunkTicket(plugin);order.verify(block).setBlockData(on,true);
        assertSame(on,current.get());scheduled.getFirst().run();assertSame(off,current.get());
        order.verify(block).getBlockData();order.verify(block).setBlockData(off,true);
        order.verify(chunk).removePluginChunkTicket(plugin);
        scheduled.getFirst().run();verify(block,times(1)).setBlockData(off,true);
    }
    @Test void disableResetsBeforeSchedulerCancellationAndRejectsNewPulses() {
        pulses.start(block,off,on,20);pulses.shutdown();assertSame(off,current.get());
        verify(chunk).removePluginChunkTicket(plugin);
        assertThrows(IllegalStateException.class,()->pulses.start(block,off,on,2));
        scheduled.getFirst().run();verify(block,times(1)).setBlockData(off,true);
    }
    @Test void sharedChunkKeepsTicketUntilLastReleaseAndPreservesReplacements() {
        pulses.start(block,off,on,2);
        Block other=mock(Block.class);when(other.getChunk()).thenReturn(chunk);when(other.getBlockData()).thenReturn(on);
        pulses.start(other,off,on,2);verify(chunk,times(1)).addPluginChunkTicket(plugin);
        current.set(mock(BlockData.class));scheduled.getFirst().run();
        verify(block,never()).setBlockData(off,true);verify(chunk,never()).removePluginChunkTicket(plugin);
        scheduled.getLast().run();verify(other).setBlockData(off,true);verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void pulseReleasePreservesHelpersSharedTicket() {
        tickets.acquire(chunk); // Same service used by HelperBodies.trackChunk().
        tickets.acquire(chunk); // A second helper shares the chunk.
        pulses.start(block,off,on,20);
        scheduled.getFirst().run();
        assertSame(off,current.get());
        verify(chunk,times(1)).addPluginChunkTicket(plugin);
        verify(chunk,never()).removePluginChunkTicket(plugin);
        tickets.release(chunk);
        verify(chunk,never()).removePluginChunkTicket(plugin);
        tickets.release(chunk);
        verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void helperUntrackingCannotDropPendingPulseTicket() {
        tickets.acquire(chunk);
        pulses.start(block,off,on,20);
        tickets.release(chunk); // Helper moves away or owner goes offline.
        verify(chunk,never()).removePluginChunkTicket(plugin);
        scheduled.getFirst().run();
        assertSame(off,current.get());
        verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void supersededResetCannotCutIdenticalNewPulseShort() {
        pulses.start(block,off,on,20);
        current.set(off); // Another authorized interaction turns it off.
        pulses.start(block,off,on,20);
        scheduled.getFirst().run();
        assertSame(on,current.get());
        verify(block,never()).setBlockData(off,true);
        verify(chunk,never()).removePluginChunkTicket(plugin);
        scheduled.getLast().run();
        assertSame(off,current.get());
        verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void identicalReplacementAfterBreakCannotBeResetByOldPulse() {
        pulses.start(block,off,on,20);
        var event=mock(org.bukkit.event.block.BlockBreakEvent.class);when(event.getBlock()).thenReturn(block);
        pulses.onBreak(event);
        current.set(on); // Replacement has byte-identical block data.
        scheduled.getFirst().run();
        assertSame(on,current.get());verify(block,never()).setBlockData(off,true);
        verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void externalRedstoneReactivationSupersedesReleaseEvenWithIdenticalFinalData() {
        pulses.start(block,off,on,20);
        pulses.onRedstone(new org.bukkit.event.block.BlockRedstoneEvent(block,15,0));
        current.set(on);
        scheduled.getFirst().run();
        assertSame(on,current.get());verify(block,never()).setBlockData(off,true);
        verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void identicalPlacedReplacementInvalidatesRelease() {
        pulses.start(block,off,on,20);
        var event=mock(org.bukkit.event.block.BlockPlaceEvent.class);when(event.getBlock()).thenReturn(block);
        pulses.onPlace(event);scheduled.getFirst().run();
        assertSame(on,current.get());verify(block,never()).setBlockData(off,true);
        verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void ownPhysicsEdgeDoesNotDiscardReleaseOwnership() {
        var neighbor=mock(Block.class);
        pulses=new InteractionPulses(tickets,(r,t)->scheduled.add(r),(b,d)->{
            current.set(d);
            pulses.onPhysics(new BlockPhysicsEvent(neighbor,off,b));
            pulses.onRedstone(new org.bukkit.event.block.BlockRedstoneEvent(b,d==on?0:15,d==on?15:0));
        });
        pulses.start(block,off,on,20);
        pulses.onPhysics(new BlockPhysicsEvent(neighbor,off,block));
        scheduled.getFirst().run();
        assertSame(off,current.get());verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void nativeNeighborPhysicsObservesRemovalBeforeIdenticalReplacement() {
        pulses.start(block,off,on,20);
        current.set(mock(BlockData.class));
        pulses.onPhysics(new BlockPhysicsEvent(mock(Block.class),off,block));
        current.set(on);
        scheduled.getFirst().run();
        assertSame(on,current.get());verify(block,never()).setBlockData(off,true);
        verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void observerWriteGuardsNativeIgnitionOnBothEdgesOnly() {
        Observer inactive=mock(Observer.class),powered=mock(Observer.class);
        when(inactive.clone()).thenReturn(inactive);when(powered.clone()).thenReturn(powered);
        var prime=mock(TNTPrimeEvent.class);
        var fire=mock(BlockIgniteEvent.class);
        pulses=new InteractionPulses(tickets,(r,t)->scheduled.add(r),(b,d)->{
            current.set(d);
            pulses.onPrime(prime);
            pulses.onIgnite(fire);
        });
        pulses.start(block,inactive,powered,2);
        scheduled.getFirst().run();
        pulses.onPrime(prime);
        pulses.onIgnite(fire);
        verify(prime,times(2)).setCancelled(true);
        verify(fire,times(2)).setCancelled(true);
        assertSame(inactive,current.get());
    }
    @Test void observerFiltersDelayedSchedulingOnlyInsideBothNativeWrites() {
        Observer inactive=mock(Observer.class),powered=mock(Observer.class);
        when(inactive.clone()).thenReturn(inactive);when(powered.clone()).thenReturn(powered);
        var repeater=mock(org.bukkit.block.data.type.Repeater.class);
        var comparator=mock(org.bukkit.block.data.type.Comparator.class);
        var piston=mock(org.bukkit.block.data.type.Piston.class);
        var dispenser=mock(BlockData.class);
        when(dispenser.getMaterial()).thenReturn(org.bukkit.Material.DISPENSER);
        var torch=mock(BlockData.class);when(torch.getMaterial()).thenReturn(org.bukkit.Material.REDSTONE_TORCH);
        var wallTorch=mock(BlockData.class);when(wallTorch.getMaterial()).thenReturn(org.bukkit.Material.REDSTONE_WALL_TORCH);
        var dust=mock(org.bukkit.block.data.type.RedstoneWire.class);
        List<BlockPhysicsEvent> events=new ArrayList<>();
        Runnable notify=()->{
            for(BlockData data:List.of(repeater,comparator,dispenser,piston,torch,wallTorch,dust,off)) {
                Block target=mock(Block.class);when(target.getBlockData()).thenReturn(data);
                var event=new BlockPhysicsEvent(target,data,block);
                pulses.onObserverPhysics(event);events.add(event);
            }
        };
        pulses=new InteractionPulses(tickets,(r,t)->scheduled.add(r),(b,d)->{
            current.set(d);notify.run();
        });
        notify.run(); // Ordinary world updates before admission.
        pulses.start(block,inactive,powered,2);
        notify.run(); // Pending release is not authority to filter world updates.
        scheduled.getFirst().run();
        notify.run(); // Ordinary updates after release.
        for(int batch=0;batch<5;batch++) for(int target=0;target<8;target++)
            assertEquals((batch==1 || batch==3) && target<6,
                events.get(batch*8+target).isCancelled(),"batch="+batch+" target="+target);
    }
    @Test void observerDustCommitFiltersShapeFanoutButNotPowerNotification() {
        Observer inactive=mock(Observer.class),powered=mock(Observer.class);
        when(inactive.clone()).thenReturn(inactive);when(powered.clone()).thenReturn(powered);
        var dust=mock(org.bukkit.block.data.type.RedstoneWire.class);
        Block target=mock(Block.class);when(target.getBlockData()).thenReturn(dust);
        List<BlockPhysicsEvent> events=new ArrayList<>();
        Runnable notify=()->{
            for(Block source:List.of(block,target)) {
                var event=new BlockPhysicsEvent(target,dust,source);
                pulses.onObserverPhysics(event);events.add(event);
            }
        };
        pulses=new InteractionPulses(tickets,(r,t)->scheduled.add(r),(b,d)->{current.set(d);notify.run();});
        notify.run();pulses.start(block,inactive,powered,2);notify.run();
        scheduled.getFirst().run();notify.run();
        for(int batch=0;batch<5;batch++) for(int kind=0;kind<2;kind++)
            assertEquals((batch==1 || batch==3) && kind==1,events.get(batch*2+kind).isCancelled());
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.EnumSource(value=org.bukkit.Material.class,
            names={"REDSTONE_LAMP","COPPER_BULB","IRON_TRAPDOOR","STONE"})
    void observerStateCommitFiltersOnlyShapeFanoutOnBothEdges(org.bukkit.Material material) {
        Observer inactive=mock(Observer.class),powered=mock(Observer.class);
        when(inactive.clone()).thenReturn(inactive);when(powered.clone()).thenReturn(powered);
        var lamp=mock(BlockData.class);when(lamp.getMaterial()).thenReturn(material);
        Block target=mock(Block.class);when(target.getBlockData()).thenReturn(lamp);
        List<BlockPhysicsEvent> events=new ArrayList<>();
        Runnable notify=()->{
            for(Block source:List.of(block,target)) {
                var event=new BlockPhysicsEvent(target,lamp,source);
                pulses.onObserverPhysics(event);events.add(event);
            }
        };
        pulses=new InteractionPulses(tickets,(r,t)->scheduled.add(r),(b,d)->{current.set(d);notify.run();});
        notify.run();pulses.start(block,inactive,powered,2);notify.run();
        scheduled.getFirst().run();notify.run();
        for(int batch=0;batch<5;batch++) for(int kind=0;kind<2;kind++)
            assertEquals((batch==1 || batch==3) && kind==1,events.get(batch*2+kind).isCancelled());
    }
    @Test void nonObserverPulseDoesNotFilterDiodes() {
        Block target=mock(Block.class);
        var repeater=mock(org.bukkit.block.data.type.Repeater.class);
        when(target.getBlockData()).thenReturn(repeater);
        var event=new BlockPhysicsEvent(target,repeater,block);
        pulses=new InteractionPulses(tickets,(r,t)->scheduled.add(r),(b,d)->{
            current.set(d);pulses.onObserverPhysics(event);
        });
        pulses.start(block,off,on,2);scheduled.getFirst().run();
        assertFalse(event.isCancelled());
    }
    @Test void schedulerFailureStillResetsAndDropsTicket() {
        pulses=new InteractionPulses(tickets,(r,t)->{throw new IllegalStateException("off");});
        assertThrows(IllegalStateException.class,()->pulses.start(block,off,on,2));
        assertSame(off,current.get());verify(chunk).removePluginChunkTicket(plugin);
    }
}

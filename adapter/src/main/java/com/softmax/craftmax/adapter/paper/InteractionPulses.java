package com.softmax.craftmax.adapter.paper;

import java.util.*;
import java.util.function.BiConsumer;
import org.bukkit.Chunk;
import org.bukkit.block.Block;
import org.bukkit.block.data.BlockData;
import org.bukkit.block.data.type.Observer;
import org.bukkit.event.*;
import org.bukkit.event.block.*;

/** Owns admitted release, independently of helper/task lifetime, on the server thread. */
final class InteractionPulses implements Listener {
    interface Port { void start(Block block, BlockData before, BlockData powered, long ticks); }
    private final ChunkTickets tickets;
    private final BiConsumer<Runnable,Long> scheduler;
    private final BiConsumer<Block,BlockData> writer;
    private final Set<Runnable> pending = new LinkedHashSet<>();
    private record Release(Runnable reset, BlockData powered) {}
    private final Map<Block,Release> latest = new HashMap<>();
    private final Set<Block> writing = new HashSet<>();
    private int observerWrites;
    private boolean closed;

    InteractionPulses(ChunkTickets tickets, BiConsumer<Runnable,Long> scheduler) {
        this(tickets,scheduler,InteractionPhysics::write);
    }
    InteractionPulses(ChunkTickets tickets, BiConsumer<Runnable,Long> scheduler, BiConsumer<Block,BlockData> writer) {
        this.tickets=tickets; this.scheduler=scheduler; this.writer=writer;
    }
    void start(Block block, BlockData before, BlockData powered, long ticks) {
        if(closed) throw new IllegalStateException("pulse manager closed");
        Chunk chunk=block.getChunk();
        tickets.acquire(chunk);
        BlockData original=before.clone(), written=powered.clone();
        Runnable reset=new Runnable() {
            public void run() {
                if(!pending.remove(this)) return;
                try {
                    // A release never overwrites another actor's replacement state.
                    if(latest.remove(block,new Release(this,written)) && block.getBlockData().equals(written))
                        write(block,original);
                } finally {
                    tickets.release(chunk);
                }
            }
        };
        pending.add(reset);
        latest.put(block,new Release(reset,written));
        try {
            write(block,powered);
            if(closed) reset.run(); else scheduler.accept(reset,ticks);
        } catch(RuntimeException e) { reset.run(); throw e; }
    }
    private void write(Block block,BlockData data) {
        boolean nested=!writing.add(block);
        boolean observer=data instanceof Observer;
        if(observer) observerWrites++;
        try { writer.accept(block,data); }
        finally {
            if(observer) observerWrites--;
            if(!nested) writing.remove(block);
        }
    }
    // Native observer propagation can synchronously reach TNT through other
    // blocks. The event's immediate source need not be the observer.
    @EventHandler(priority=EventPriority.HIGHEST)
    public void onPrime(TNTPrimeEvent event) {
        if(observerWrites>0) event.setCancelled(true);
    }
    @EventHandler(priority=EventPriority.HIGHEST)
    public void onIgnite(BlockIgniteEvent event) {
        if(observerWrites>0) event.setCancelled(true);
    }

    // Paper NeighborUpdater.executeUpdate fires this event before invoking
    // handleNeighborChanged (and hence DiodeBlock.checkTickOnNeighbor). Stop
    // delayed diode/piston/torch edges while still inside this observer write; dust and
    // supporting solids retain their immediate native updates. A self-sourced
    // dust/lamp event is Level.notifyAndUpdatePhysics after the state commit: cancel
    // only its shape fan-out, which would schedule observing blocks. Ordinary
    // neighbour-to-dust events must still compute and commit native power. No later tick or
    // unrelated player/world update is filtered by the pending pulse lifetime.
    @EventHandler(priority=EventPriority.HIGHEST,ignoreCancelled=true)
    public void onObserverPhysics(BlockPhysicsEvent event) {
        if(observerWrites==0) return;
        BlockData target=event.getBlock().getBlockData();
        if(target instanceof org.bukkit.block.data.type.Repeater
                || target instanceof org.bukkit.block.data.type.Comparator
                || target instanceof org.bukkit.block.data.type.Piston
                || target.getMaterial()==org.bukkit.Material.DISPENSER
                || target.getMaterial()==org.bukkit.Material.REDSTONE_TORCH
                || target.getMaterial()==org.bukkit.Material.REDSTONE_WALL_TORCH
                || ((target instanceof org.bukkit.block.data.type.RedstoneWire
                    || target.getMaterial()==org.bukkit.Material.REDSTONE_LAMP)
                    && event.getBlock().equals(event.getSourceBlock())))
            event.setCancelled(true);
    }

    @EventHandler(priority=EventPriority.MONITOR)
    public void onPhysics(BlockPhysicsEvent event) {
        observePhysics(event.getSourceBlock());
        observePhysics(event.getBlock());
    }
    private void observePhysics(Block block) {
        Release release=latest.get(block);
        // setblock can report the changed position as the source of a
        // neighbour update. Observe the intermediate state before it can ABA.
        // Queued notifications alone do not revoke an unchanged powered block.
        if(release!=null && !block.getBlockData().equals(release.powered()))
            latest.remove(block,release);
    }
    // Explicit player replacement or native redstone edges transfer release ownership.
    // Keep the pending callback solely to release its chunk ticket at its original deadline.
    @EventHandler(priority=EventPriority.MONITOR,ignoreCancelled=true)
    public void onBreak(BlockBreakEvent event) { latest.remove(event.getBlock()); }
    @EventHandler(priority=EventPriority.MONITOR,ignoreCancelled=true)
    public void onPlace(BlockPlaceEvent event) { latest.remove(event.getBlock()); }
    @EventHandler(priority=EventPriority.MONITOR)
    public void onRedstone(BlockRedstoneEvent event) {
        if(event.getOldCurrent()!=event.getNewCurrent() && !writing.contains(event.getBlock()))
            latest.remove(event.getBlock());
    }
    void shutdown() {
        closed=true;
        for(Runnable reset:List.copyOf(pending)) reset.run();
    }
}

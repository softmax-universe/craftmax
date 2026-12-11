package com.softmax.craftmax.adapter.paper;

import java.util.*;
import java.util.function.BiConsumer;
import org.bukkit.Chunk;
import org.bukkit.block.Block;
import org.bukkit.block.data.BlockData;
import org.bukkit.event.*;
import org.bukkit.event.block.*;

/** Owns admitted release, independently of helper/task lifetime, on the server thread. */
final class InteractionPulses implements Listener {
    interface Port { void start(Block block, BlockData before, BlockData powered, long ticks); }
    private final ChunkTickets tickets;
    private final BiConsumer<Runnable,Long> scheduler;
    private final BiConsumer<Block,BlockData> writer;
    private final Set<Runnable> pending = new LinkedHashSet<>();
    private final Map<Block,Runnable> latest = new HashMap<>();
    private final Set<Block> writing = new HashSet<>();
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
                    if(latest.remove(block,this) && block.getBlockData().equals(written)) write(block,original);
                } finally {
                    tickets.release(chunk);
                }
            }
        };
        pending.add(reset);
        latest.put(block,reset);
        try {
            write(block,powered);
            if(closed) reset.run(); else scheduler.accept(reset,ticks);
        } catch(RuntimeException e) { reset.run(); throw e; }
    }
    private void write(Block block,BlockData data) {
        boolean nested=!writing.add(block);
        try { writer.accept(block,data); }
        finally { if(!nested) writing.remove(block); }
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

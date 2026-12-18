package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Provenance;
import com.softmax.craftmax.adapter.core.Provenance.Cell;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;
import org.bukkit.Bukkit;
import org.bukkit.Chunk;
import org.bukkit.NamespacedKey;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.BlockFace;
import org.bukkit.block.data.Directional;
import org.bukkit.event.Event;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.*;
import org.bukkit.event.entity.EntityChangeBlockEvent;
import org.bukkit.event.entity.EntityExplodeEvent;
import org.bukkit.event.world.ChunkUnloadEvent;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.Plugin;

/**
 * Paper binding for {@link Provenance}: stores each chunk's ledger in its PersistentDataContainer and
 * records real human placements at MONITOR. The adapter's own synthetic protection events are fenced out
 * by {@link #fire}; helper commits are recorded explicitly by the caller. Server thread only.
 */
final class ProvenanceLedger implements Listener {
    private final NamespacedKey key;
    private final Function<UUID, String> playerId;
    private final Provenance ledger;
    private int synthetic;
    private java.util.function.Consumer<Provenance.Change> changed = change -> {};

    void onChange(java.util.function.Consumer<Provenance.Change> consumer) { changed = consumer; }
    java.util.Map<Cell, String> entries(Chunk chunk) {
        return ledger.entries(chunk.getWorld().getUID().toString(), chunk.getX(), chunk.getZ());
    }

    ProvenanceLedger(Plugin plugin, Function<UUID, String> playerId) {
        this.key = new NamespacedKey(plugin, "provenance");
        this.playerId = playerId;
        this.ledger = new Provenance(new Provenance.Store() {
            public String read(String world, int cx, int cz) {
                Chunk c = chunk(world, cx, cz);
                return c == null ? null : c.getPersistentDataContainer().get(key, PersistentDataType.STRING);
            }
            public void write(String world, int cx, int cz, String encoded) {
                Chunk c = chunk(world, cx, cz);
                if (c == null) return;
                if (encoded == null) c.getPersistentDataContainer().remove(key);
                else c.getPersistentDataContainer().set(key, PersistentDataType.STRING, encoded);
            }
        }, change -> changed.accept(change));
    }

    private static Chunk chunk(String world, int cx, int cz) {
        World w = Bukkit.getWorld(UUID.fromString(world));
        return w == null || !w.isChunkLoaded(cx, cz) ? null : w.getChunkAt(cx, cz);
    }

    static Cell cell(Block b) {
        return new Cell(b.getWorld().getUID().toString(), b.getX(), b.getY(), b.getZ());
    }

    /** Call a synthetic event (the adapter acting for its owner) without it being recorded as a human act. */
    void fire(Event event) {
        synthetic++;
        try { Bukkit.getPluginManager().callEvent(event); }
        finally { synthetic--; }
    }

    String by(Block b) { return ledger.by(cell(b)); }
    void placedByHelper(Block b, String bodyId, String ownerId) { ledger.place(cell(b), Provenance.helper(bodyId, ownerId)); }
    void cleared(Block b) { ledger.clear(cell(b)); }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onPlace(BlockPlaceEvent e) {
        if (synthetic > 0 || !e.canBuild()) return;
        String by = Provenance.human(playerId.apply(e.getPlayer().getUniqueId()));
        ledger.place(cell(e.getBlockPlaced()), by);
        if (e instanceof BlockMultiPlaceEvent multi)
            for (var state : multi.getReplacedBlockStates()) ledger.place(cell(state.getBlock()), by);
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onBreak(BlockBreakEvent e) { if (synthetic == 0) ledger.clear(cell(e.getBlock())); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onBurn(BlockBurnEvent e) { ledger.clear(cell(e.getBlock())); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onFluid(BlockFromToEvent e) { ledger.clear(cell(e.getToBlock())); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onEntityChange(EntityChangeBlockEvent e) { ledger.clear(cell(e.getBlock())); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onExplode(BlockExplodeEvent e) { for (Block b : e.blockList()) ledger.clear(cell(b)); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onExplode(EntityExplodeEvent e) { for (Block b : e.blockList()) ledger.clear(cell(b)); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onExtend(BlockPistonExtendEvent e) { push(e.getBlocks(), e.getBlock(), false); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onRetract(BlockPistonRetractEvent e) { push(e.getBlocks(), e.getBlock(), true); }
    @EventHandler public void onUnload(ChunkUnloadEvent e) {
        ledger.evict(e.getWorld().getUID().toString(), e.getChunk().getX(), e.getChunk().getZ());
    }

    private void push(List<Block> blocks, Block piston, boolean retract) {
        if (blocks.isEmpty()) return;
        BlockFace facing = piston.getBlockData() instanceof Directional d ? d.getFacing() : BlockFace.UP;
        BlockFace move = retract ? facing.getOppositeFace() : facing;
        List<Cell> from = new ArrayList<>(), to = new ArrayList<>();
        for (Block b : blocks) { from.add(cell(b)); to.add(cell(b.getRelative(move))); }
        ledger.move(from, to);
    }
}

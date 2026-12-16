package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.event.*;
import org.bukkit.event.block.*;
import org.bukkit.persistence.PersistentDataType;

/** Server-thread provenance, separate from protection/veto callbacks and terminal receipts. */
final class ServerEvidence implements Listener {
    private final NamespacedKey placedKey;
    private final AuditEvents events;
    final ActionAudit audit;
    private final Map<AuditEvents.Position, AuditEvents.Binding> tables = new HashMap<>();
    void start(AdapterPlugin plugin) { plugin.getServer().getPluginManager().registerEvents(this, plugin); }
    static ActionAudit audit(AdapterPlugin plugin, ActionLog log) {
        return new ActionAudit((a, owner, session, result) -> log.record(System.currentTimeMillis(), session, a, owner, result),
            e -> plugin.getLogger().log(java.util.logging.Level.SEVERE, "action audit failed; helpers locked until restart", e));
    }
    static ServerEvidence create(AdapterPlugin plugin, ActionLog log) {
        ActionAudit audit = audit(plugin, log);
        return new ServerEvidence(plugin, new AuditEvents(row -> audit.attempt(() -> log.event(row))), audit);
    }
    ServerEvidence(AdapterPlugin plugin, AuditEvents events) { this(plugin, events, null); }
    private ServerEvidence(AdapterPlugin plugin, AuditEvents events, ActionAudit audit) {
        placedKey = new NamespacedKey(plugin, "evidence_placed"); this.events = events; this.audit = audit;
    }
    static AuditEvents.Binding binding(String actor, Object connection) {
        if (!(connection instanceof Session s) || s.policyRevision().isEmpty()) return null;
        return new AuditEvents.Binding(actor, s.nonce(), s.policyRevision());
    }
    static AuditEvents.Position position(Block b) {
        return new AuditEvents.Position(b.getWorld().getUID().toString(), b.getX(), b.getY(), b.getZ());
    }
    private String cell(Block b) { return b.getX() + ":" + b.getY() + ":" + b.getZ(); }
    private Set<String> placed(Block b) {
        String value = b.getChunk().getPersistentDataContainer().get(placedKey, PersistentDataType.STRING);
        return value == null ? new HashSet<>() : new HashSet<>(Arrays.asList(value.split(",")));
    }
    private void markPlaced(Block b) {
        Set<String> cells = placed(b); cells.add(cell(b));
        b.getChunk().getPersistentDataContainer().set(placedKey, PersistentDataType.STRING, String.join(",", cells));
        tables.remove(position(b));
    }
    // Protection callbacks may subsequently refuse the helper transaction. Conservatively
    // marking such a cell non-natural cannot create false credit.
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void placed(BlockPlaceEvent event) { markPlaced(event.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void broken(BlockBreakEvent event) { tables.remove(position(event.getBlock())); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void extended(BlockPistonExtendEvent event) { moved(event.getBlocks(), facing(event.getBlock())); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void retracted(BlockPistonRetractEvent event) { moved(event.getBlocks(), facing(event.getBlock()).getOppositeFace()); }
    private org.bukkit.block.BlockFace facing(Block piston) {
        return piston.getBlockData() instanceof org.bukkit.block.data.Directional d ? d.getFacing() : org.bukkit.block.BlockFace.UP;
    }
    private void moved(List<Block> blocks, org.bukkit.block.BlockFace direction) {
        // Conservatively retire every touched cell, including destinations that were
        // never player-placed. Neither moved blocks nor later replacements earn credit.
        for (Block block : blocks) { markPlaced(block); markPlaced(block.getRelative(direction)); }
    }
    void place(AuditEvents.Binding binding, Block block) {
        markPlaced(block);
        if (binding != null && block.getType() == Material.CRAFTING_TABLE) tables.put(position(block), binding);
        events.record(binding, "place", Map.of("block", block.getType().getKey().toString(), "position", position(block).wire()));
    }
    void mined(AuditEvents.Binding binding, Block block, Material original, int cobblestone) {
        events.record(binding, "break", Map.of("position", position(block).wire()));
        tables.remove(position(block));
        if (cobblestone > 0) events.record(binding, "pickup", Map.of("item", "minecraft:cobblestone", "count", cobblestone,
            "position", position(block).wire(), "source", original == Material.STONE && !placed(block).contains(cell(block)) ? "natural_stone" : "unknown"));
    }
    void pickup(AuditEvents.Binding binding, String item, int count) {
        // Loose entities have no trustworthy natural-stone chain (including player drops).
        events.record(binding, "pickup", Map.of("item", item, "count", count, "source", "unknown"));
    }
    void craft(AuditEvents.Binding binding, Block station, String item, int count) {
        Map<String,Object> data = new LinkedHashMap<>(); data.put("item", item); data.put("count", count);
        data.put("ownTable", binding != null && station != null && station.getType() == Material.CRAFTING_TABLE
            && binding.equals(tables.get(position(station))));
        if (station != null) data.put("position", position(station).wire());
        events.record(binding, "craft", data);
    }
}

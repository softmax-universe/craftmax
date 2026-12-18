package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Provenance;
import com.softmax.craftmax.adapter.core.Provenance.Cell;
import io.papermc.paper.event.packet.PlayerChunkLoadEvent;
import io.papermc.paper.event.packet.PlayerChunkUnloadEvent;
import java.io.*;
import java.util.*;
import org.bukkit.Chunk;
import org.bukkit.entity.Player;
import org.bukkit.event.*;
import org.bukkit.event.player.*;
import org.bukkit.plugin.Plugin;

/** Optional projection of committed ledger rows. No placement store; server thread only.
 * Encoding: coworld-minecraft-api AgentBlocks.java, wire section (big endian, Java UTF).
 * Only helper body ids become names; the owner suffix and all human rows stay private.
 */
final class AgentBlockBroadcast implements Listener, AutoCloseable {
    static final String CHANNEL = "softmax:agent_blocks";
    private final Plugin plugin;
    private final ProvenanceLedger ledger;
    private final Map<String, Integer> agents = new HashMap<>();
    private final Map<UUID, Set<Integer>> definitions = new HashMap<>();

    AgentBlockBroadcast(Plugin plugin, ProvenanceLedger ledger) {
        this.plugin = plugin;
        this.ledger = ledger;
        plugin.getServer().getMessenger().registerOutgoingPluginChannel(plugin, CHANNEL);
        plugin.getServer().getPluginManager().registerEvents(this, plugin);
        ledger.onChange(this::changed);
        for (Player p : plugin.getServer().getOnlinePlayers()) {
            reset(p);
            for (Chunk c : p.getSentChunks()) snapshot(p, c);
        }
    }

    interface Writer { void write(DataOutputStream out) throws IOException; }
    static byte[] message(Writer writer) {
        try {
            var bytes = new ByteArrayOutputStream();
            writer.write(new DataOutputStream(bytes));
            return bytes.toByteArray();
        } catch (IOException e) { throw new UncheckedIOException(e); }
    }
    static long pack(Cell c) {
        return ((long) (c.x() & 0x3ffffff) << 38) | ((long) (c.z() & 0x3ffffff) << 12) | (c.y() & 0xfff);
    }
    static String helper(String by) {
        if (by == null || !by.startsWith("helper:")) return null;
        int slash = by.indexOf('/', 7);
        return slash > 7 ? by.substring(7, slash) : null;
    }
    private boolean listens(Player p) { return p.getListeningPluginChannels().contains(CHANNEL); }
    private void send(Player p, byte[] message) { p.sendPluginMessage(plugin, CHANNEL, message); }
    private void reset(Player p) {
        definitions.remove(p.getUniqueId());
        if (listens(p)) send(p, new byte[]{0});
    }
    private void add(Player p, Cell cell, String name) {
        int id = agents.computeIfAbsent(name, ignored -> agents.size());
        if (definitions.computeIfAbsent(p.getUniqueId(), ignored -> new HashSet<>()).add(id))
            send(p, message(o -> { o.writeByte(1); o.writeInt(id); o.writeUTF(name); }));
        send(p, message(o -> { o.writeByte(2); o.writeInt(1); o.writeLong(pack(cell)); o.writeInt(id << 1); }));
    }
    private void snapshot(Player p, Chunk chunk) {
        if (!listens(p) || !chunk.isLoaded() || !p.getWorld().equals(chunk.getWorld())) return;
        ledger.entries(chunk).forEach((cell, by) -> {
            String name = helper(by);
            if (name != null) add(p, cell, name);
        });
    }
    private void changed(Provenance.Change change) {
        String name = helper(change.after());
        if (name == null && helper(change.before()) == null) return;
        Cell cell = change.cell();
        var world = plugin.getServer().getWorld(UUID.fromString(cell.world()));
        if (world == null) return;
        for (Player p : world.getPlayers()) {
            if (!listens(p) || !p.isChunkSent(Chunk.getChunkKey(cell.x() >> 4, cell.z() >> 4))) continue;
            if (name != null) add(p, cell, name);
            else send(p, message(o -> { o.writeByte(3); o.writeInt(1); o.writeLong(pack(cell)); }));
        }
    }
    @EventHandler public void onRegister(PlayerRegisterChannelEvent e) {
        if (!CHANNEL.equals(e.getChannel())) return;
        Player p = e.getPlayer();
        reset(p);
        for (Chunk c : p.getSentChunks()) snapshot(p, c);
    }
    @EventHandler public void onUnregister(PlayerUnregisterChannelEvent e) {
        if (CHANNEL.equals(e.getChannel())) definitions.remove(e.getPlayer().getUniqueId());
    }
    @EventHandler public void onLoad(PlayerChunkLoadEvent e) { snapshot(e.getPlayer(), e.getChunk()); }
    @EventHandler public void onUnload(PlayerChunkUnloadEvent e) {
        if (listens(e.getPlayer())) send(e.getPlayer(), message(o -> {
            o.writeByte(4); o.writeInt(e.getChunk().getX()); o.writeInt(e.getChunk().getZ());
        }));
    }
    @EventHandler public void onWorld(PlayerChangedWorldEvent e) { reset(e.getPlayer()); }
    @EventHandler public void onRespawn(PlayerRespawnEvent e) { reset(e.getPlayer()); }
    @EventHandler public void onQuit(PlayerQuitEvent e) { definitions.remove(e.getPlayer().getUniqueId()); }
    @Override public void close() {
        for (Player p : plugin.getServer().getOnlinePlayers()) reset(p);
        ledger.onChange(change -> {});
        HandlerList.unregisterAll(this);
        plugin.getServer().getMessenger().unregisterOutgoingPluginChannel(plugin, CHANNEL);
        definitions.clear();
        agents.clear();
    }
}

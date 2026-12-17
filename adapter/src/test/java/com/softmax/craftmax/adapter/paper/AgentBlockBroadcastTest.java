package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import com.softmax.craftmax.adapter.core.Provenance;
import java.io.*;
import java.util.*;
import java.util.function.Consumer;
import org.bukkit.*;
import org.bukkit.entity.Player;
import org.bukkit.event.player.PlayerRegisterChannelEvent;
import org.bukkit.plugin.Plugin;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class AgentBlockBroadcastTest {
    @Test void committedChangesUseSiblingEncodingAndNeverLeakOwnerOrHuman() throws Exception {
        Plugin plugin = mock(Plugin.class, RETURNS_DEEP_STUBS);
        ProvenanceLedger ledger = mock(ProvenanceLedger.class);
        Player player = mock(Player.class);
        World world = mock(World.class);
        UUID worldId = UUID.randomUUID();
        when(plugin.getServer().getWorld(worldId)).thenReturn(world);
        when(world.getPlayers()).thenReturn(List.of(player));
        when(player.getUniqueId()).thenReturn(UUID.randomUUID());
        when(player.getListeningPluginChannels()).thenReturn(Set.of(AgentBlockBroadcast.CHANNEL));
        when(player.isChunkSent(anyLong())).thenReturn(true);
        var broadcast = new AgentBlockBroadcast(plugin, ledger);
        @SuppressWarnings("unchecked") ArgumentCaptor<Consumer<Provenance.Change>> callback = ArgumentCaptor.forClass(Consumer.class);
        verify(ledger).onChange(callback.capture());
        var cell = new Provenance.Cell(worldId.toString(), -17, -64, 33);
        callback.getValue().accept(new Provenance.Change(cell, null, "helper:body-1/PRIVATE_OWNER"));
        callback.getValue().accept(new Provenance.Change(cell, "helper:body-1/PRIVATE_OWNER", "human:PRIVATE_HUMAN"));
        callback.getValue().accept(new Provenance.Change(cell, null, "human:PRIVATE_HUMAN"));
        var payload = ArgumentCaptor.forClass(byte[].class);
        verify(player, times(3)).sendPluginMessage(eq(plugin), eq(AgentBlockBroadcast.CHANNEL), payload.capture());
        var def = new DataInputStream(new ByteArrayInputStream(payload.getAllValues().get(0)));
        assertEquals(1, def.readByte()); assertEquals(0, def.readInt()); assertEquals("body-1", def.readUTF()); assertEquals(0, def.available());
        var add = new DataInputStream(new ByteArrayInputStream(payload.getAllValues().get(1)));
        assertEquals(2, add.readByte()); assertEquals(1, add.readInt());
        assertEquals(((long)(-17 & 0x3ffffff) << 38) | (33L << 12) | (-64 & 0xfff), add.readLong());
        assertEquals(0, add.readInt()); assertEquals(0, add.available());
        var remove = new DataInputStream(new ByteArrayInputStream(payload.getAllValues().get(2)));
        assertEquals(3, remove.readByte()); assertEquals(1, remove.readInt()); assertEquals(AgentBlockBroadcast.pack(cell), remove.readLong());
        assertNull(AgentBlockBroadcast.helper("human:PRIVATE_HUMAN"));
        // No registration (or an unseen chunk) grants publication authority.
        when(player.getListeningPluginChannels()).thenReturn(Set.of("softmax:agent_block"));
        callback.getValue().accept(new Provenance.Change(cell, null, "helper:body-2/owner"));
        when(player.getListeningPluginChannels()).thenReturn(Set.of(AgentBlockBroadcast.CHANNEL));
        when(player.isChunkSent(anyLong())).thenReturn(false);
        callback.getValue().accept(new Provenance.Change(cell, null, "helper:body-2/owner"));
        verify(player, times(3)).sendPluginMessage(any(), anyString(), any());
        broadcast.onRegister(new PlayerRegisterChannelEvent(player, "wrong:channel"));
        verifyNoMoreInteractions(ledger);
    }

    @Test void registrationSnapshotsOnlySentLoadedChunksAndLifecycleResets() throws Exception {
        Plugin plugin = mock(Plugin.class, RETURNS_DEEP_STUBS);
        ProvenanceLedger ledger = mock(ProvenanceLedger.class);
        Player p = mock(Player.class); World world = mock(World.class);
        Chunk sent = mock(Chunk.class), unloaded = mock(Chunk.class);
        when(p.getUniqueId()).thenReturn(UUID.randomUUID());
        when(p.getWorld()).thenReturn(world);
        when(p.getListeningPluginChannels()).thenReturn(Set.of(AgentBlockBroadcast.CHANNEL));
        when(p.getSentChunks()).thenReturn(Set.of(sent, unloaded));
        when(sent.isLoaded()).thenReturn(true); when(sent.getWorld()).thenReturn(world);
        var cell = new Provenance.Cell(UUID.randomUUID().toString(), 0, 78, 0);
        when(ledger.entries(sent)).thenReturn(Map.of(cell, "helper:body/secret"));
        var broadcast = new AgentBlockBroadcast(plugin, ledger);
        broadcast.onRegister(new PlayerRegisterChannelEvent(p, AgentBlockBroadcast.CHANNEL));
        verify(ledger).entries(sent); verify(ledger, never()).entries(unloaded);
        var payload = ArgumentCaptor.forClass(byte[].class);
        verify(p, times(3)).sendPluginMessage(eq(plugin), eq(AgentBlockBroadcast.CHANNEL), payload.capture());
        assertArrayEquals(new byte[]{0}, payload.getAllValues().get(0));
        broadcast.onUnload(new io.papermc.paper.event.packet.PlayerChunkUnloadEvent(sent, p));
        verify(p, times(4)).sendPluginMessage(eq(plugin), eq(AgentBlockBroadcast.CHANNEL), payload.capture());
        assertEquals(4, payload.getValue()[0]);
        var server = plugin.getServer();
        doReturn(List.of(p)).when(server).getOnlinePlayers();
        broadcast.close();
        verify(p, times(5)).sendPluginMessage(eq(plugin), eq(AgentBlockBroadcast.CHANNEL), payload.capture());
        assertArrayEquals(new byte[]{0}, payload.getValue());
        verify(world, never()).getChunkAt(anyInt(), anyInt());
    }

    @Test void ledgerNotifiesAfterWriteAndSkipsDuplicatesAndEmptyClears() {
        var writes = new ArrayList<String>();
        var changes = new ArrayList<Provenance.Change>();
        var ledger = new Provenance(new Provenance.Store() {
            public String read(String w, int x, int z) { return null; }
            public void write(String w, int x, int z, String text) { writes.add(text); }
        }, change -> { assertEquals(changes.size() + 1, writes.size()); changes.add(change); });
        var c = new Provenance.Cell("world", 1, 2, 3);
        ledger.clear(c);
        ledger.place(c, Provenance.helper("body", "owner"));
        ledger.place(c, Provenance.helper("body", "owner"));
        assertEquals(1, ledger.entries("world", 0, 0).size());
        ledger.clear(c); ledger.clear(c);
        assertEquals(2, changes.size());
        assertNull(changes.get(0).before()); assertNull(changes.get(1).after());
    }
}

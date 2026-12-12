package com.softmax.craftmax.adapter.paper;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.bukkit.Chunk;
import org.bukkit.Server;
import org.bukkit.World;
import org.bukkit.scheduler.BukkitScheduler;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class StartupHoldTest {
    private final AdapterPlugin plugin = mock(AdapterPlugin.class);
    private final Server server = mock(Server.class);
    private final BukkitScheduler scheduler = mock(BukkitScheduler.class);
    private final Chunk chunk = mock(Chunk.class);
    private final World world = mock(World.class);
    private final List<Runnable> deadlines = new ArrayList<>();
    private final ChunkTickets tickets = new ChunkTickets(plugin);
    private final StartupHold hold;
    StartupHoldTest() {
        when(plugin.getServer()).thenReturn(server);
        when(server.getScheduler()).thenReturn(scheduler);
        when(plugin.chunkTickets()).thenReturn(tickets);
        when(chunk.getWorld()).thenReturn(world);
        when(world.getUID()).thenReturn(UUID.randomUUID());
        doAnswer(call -> { deadlines.add(call.getArgument(1)); return null; })
            .when(scheduler).runTaskLater(eq(plugin), any(Runnable.class), eq(400L));
        hold = new StartupHold(plugin);
    }
    @Test void earlyAttachmentWaitsForEntityAdoptionAndDeduplicatesChunk() {
        hold.hold(chunk); hold.hold(chunk); hold.attached();
        verify(chunk, times(1)).addPluginChunkTicket(plugin);
        verify(chunk, never()).removePluginChunkTicket(plugin);
        assertEquals(1, deadlines.size());
        // Native load/adoption callback, not connector open, completes the barrier.
        hold.loaded(chunk);
        verify(chunk).removePluginChunkTicket(plugin);
        hold.loaded(chunk); hold.attached(); deadlines.get(0).run();
        verify(chunk, times(1)).removePluginChunkTicket(plugin);
    }
    @Test void adoptionBeforeAttachRetainsUntilAttach() {
        hold.hold(chunk); hold.loaded(chunk);
        verify(chunk, never()).removePluginChunkTicket(plugin);
        hold.attached();
        verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void missingConnectorOrOfflineOwnerCannotCreateUnboundedTicket() {
        hold.hold(chunk); hold.loaded(chunk); deadlines.get(0).run();
        verify(chunk).removePluginChunkTicket(plugin);
        hold.attached(); deadlines.get(0).run();
        verify(chunk, times(1)).removePluginChunkTicket(plugin);
    }
    @Test void delayedLoadTimeoutAlsoReleasesWithoutAttach() {
        hold.hold(chunk); deadlines.get(0).run(); hold.loaded(chunk); hold.attached();
        verify(chunk, times(1)).removePluginChunkTicket(plugin);
    }
    @Test void adoptedBodyReferenceSurvivesStartupReleaseAndTimeout() {
        hold.hold(chunk); hold.attached();
        tickets.acquire(chunk); // Adoption establishes an independent body reference first.
        hold.loaded(chunk); deadlines.get(0).run();
        verify(chunk, never()).removePluginChunkTicket(plugin);
        tickets.release(chunk);
        verify(chunk).removePluginChunkTicket(plugin);
    }
    @Test void alreadyLoadedChunkIsSweptBeforeAttachment() {
        when(chunk.isEntitiesLoaded()).thenReturn(true);
        hold.hold(chunk); hold.attached();
        verify(chunk).removePluginChunkTicket(plugin);
    }
}

package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Session;
import com.softmax.craftmax.adapter.wire.Endpoint;
import java.util.function.Predicate;
import org.bukkit.Location;
import org.bukkit.command.ConsoleCommandSender;
import org.bukkit.util.BoundingBox;
import org.bukkit.configuration.file.YamlConfiguration;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class HelperBodiesSpawnTest extends HelperBodiesFixture {
    @Test void cancelledNativeSpawnDoesNotPublishOrConsumeSlot() throws Exception {
        var helpers = new HelperBodies(plugin);
        var endpoint = mock(Endpoint.class);
        var connection = new Session(helpers);
        setField(helpers, "endpoint", endpoint);
        setField(helpers, "connection", connection);
        when(endpoint.connected(connection)).thenReturn(true);
        mobSpawnValid = false;
        command(helpers, owner, "spawn", "Pip");
        assertEquals(1, spawned.size());
        verify(owner).sendMessage("helper: spawn unavailable");
        verify(owner, never()).sendMessage("helper: spawned Pip");
        verify(endpoint, never()).event(eq("body.appeared"), anyString(), anyMap());
        assertNull(persisted().getConfigurationSection("helpers"));

        mobSpawnValid = true;
        command(helpers, owner, "spawn", "Pip");
        verify(owner).sendMessage("helper: spawned Pip");
        verify(endpoint).event(eq("body.appeared"), anyString(), anyMap());
        assertEquals(1, persisted().getConfigurationSection("helpers").getKeys(false).size());
    }

    // behavior: helpers.spawn-needs-room
    @Test void freeUsualSpotIsKept() throws Exception {
        var helpers = new HelperBodies(plugin);
        command(helpers, owner, "spawn", "Pip");
        assertEquals(new Location(world, 2, 78, 0), spawned.getFirst().getLocation());
    }

    @Test void golemKeepsTheFreeUsualSpot() throws Exception {
        command(new HelperBodies(plugin), owner, "spawn", "Pip", "golem");
        assertEquals(new Location(world, 2, 77, 0), spawned.getFirst().getLocation());
    }

    @Test void blockedUsualSpotMovesTheHelperToOpenSpaceOnThePlayersSideOfTheWall() throws Exception {
        walls(box -> box.getMaxX() > 1); // Solid from x=1 on, which covers the usual spot at x=2.
        command(new HelperBodies(plugin), owner, "spawn", "Pip");
        assertEquals(new Location(world, -.5, 78, .5), spawned.getFirst().getLocation());
        verify(owner).sendMessage("helper: spawned Pip");
    }

    @Test void openSpaceBehindAWallIsNotUsed() throws Exception {
        // A shaft around the player's own column, with open air beyond its one-block walls.
        when(owner.getLocation()).thenReturn(new Location(world, .5, 77, .5));
        walls(box -> inRing(box.getMinX(), box.getMaxX(), box.getMinZ(), box.getMaxZ()) || box.getMaxX() > 2);
        command(new HelperBodies(plugin), owner, "spawn", "Pip");
        var at = spawned.getFirst().getLocation();
        assertEquals(.5, at.getX());
        assertEquals(.5, at.getZ());
    }

    @Test void golemIsNotPutOverADrop() throws Exception {
        // The floor ends at x=1; the usual spot is free but unsupported.
        doAnswer(call -> {
            BoundingBox box = call.getArgument(0);
            return box.getMinY() < 77 && box.getMinX() < 1;
        }).when(world).hasCollisionsIn(any());
        command(new HelperBodies(plugin), owner, "spawn", "Pip", "golem");
        assertEquals(new Location(world, -.5, 77, .5), spawned.getFirst().getLocation());
    }

    @Test void noRoomRefusesWithoutAnEntityOrAUsedSlot() throws Exception {
        var helpers = new HelperBodies(plugin);
        var endpoint = mock(Endpoint.class);
        var connection = new Session(helpers);
        setField(helpers, "endpoint", endpoint);
        setField(helpers, "connection", connection);
        when(endpoint.connected(connection)).thenReturn(true);
        walls(box -> true);
        command(helpers, owner, "spawn", "Pip");
        verify(owner).sendMessage("helper: no room to spawn here; move to open space and try again");
        assertTrue(spawned.isEmpty());
        assertNull(persisted().getConfigurationSection("helpers"));
        verify(endpoint, never()).event(eq("body.appeared"), anyString(), anyMap());

        walls(box -> false);
        command(helpers, owner, "spawn", "Pip");
        verify(owner).sendMessage("helper: spawned Pip");
    }

    @Test void unloadedChunksAreNotUsed() throws Exception {
        when(world.isChunkLoaded(anyInt(), anyInt())).thenReturn(false);
        command(new HelperBodies(plugin), owner, "spawn", "Pip");
        assertTrue(spawned.isEmpty());
        verify(world, never()).hasCollisionsIn(any());
    }

    @Test void consoleSpawnRefusalAlsoTellsThePlayer() {
        var console = mock(ConsoleCommandSender.class);
        walls(box -> true);
        assertNull(HelperSpawnSpot.find(owner, "allay", console));
        verify(console).sendMessage("helper: no room to spawn here; move to open space and try again");
        verify(owner).sendMessage("helper: no room to spawn here; move to open space and try again");
    }

    /** Replace the fixture's floor with solid space wherever the predicate says, above the floor. */
    private void walls(Predicate<BoundingBox> solid) {
        doAnswer(call -> {
            BoundingBox box = call.getArgument(0);
            return box.getMinY() < 77 || solid.test(box);
        }).when(world).hasCollisionsIn(any());
    }

    private static boolean inRing(double minX, double maxX, double minZ, double maxZ) {
        boolean inside = minX >= 0 && maxX <= 1 && minZ >= 0 && maxZ <= 1;
        boolean beyond = maxX <= -1 || minX >= 2 || maxZ <= -1 || minZ >= 2;
        return !inside && !beyond;
    }

    private YamlConfiguration persisted() {
        return YamlConfiguration.loadConfiguration(directory.resolve("bodies.yml").toFile());
    }

    private static void setField(HelperBodies helpers, String name, Object value) throws ReflectiveOperationException {
        var field = HelperBodies.class.getDeclaredField(name);
        field.setAccessible(true);
        field.set(helpers, value);
    }
}

package com.softmax.craftmax.adapter.paper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import net.kyori.adventure.text.Component;
import org.bukkit.*;
import org.bukkit.entity.*;
import org.bukkit.event.entity.EntityDeathEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerTeleportEvent;
import org.bukkit.event.world.EntitiesLoadEvent;
import org.bukkit.event.world.EntitiesUnloadEvent;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.junit.jupiter.api.*;
import org.mockito.ArgumentCaptor;
import org.mockito.MockedStatic;

class HelperBubblesTest {
    private AdapterPlugin plugin;
    private World world;
    private Mob body;
    private Player owner, stranger;
    private HelperBubbles hud;
    private NamespacedKey key;
    private MockedStatic<Bukkit> bukkit;
    private final List<Entity> entities = new ArrayList<>();
    private final List<TextDisplay> displays = new ArrayList<>();

    @BeforeEach @SuppressWarnings("unchecked") void setup() {
        plugin = mock(AdapterPlugin.class, RETURNS_DEEP_STUBS);
        when(plugin.getName()).thenReturn("CraftmaxAdapter");
        when(plugin.namespace()).thenReturn("craftmaxadapter");
        world = mock(World.class);
        when(world.getEntities()).thenAnswer(c -> List.copyOf(entities));
        body = mock(Allay.class);
        when(body.getUniqueId()).thenReturn(UUID.randomUUID());
        when(body.getWorld()).thenReturn(world);
        when(body.isValid()).thenReturn(true);
        when(body.getEyeLocation()).thenAnswer(c -> new Location(world, 1, 70, 2));
        owner = player(); stranger = player();
        bukkit = mockStatic(Bukkit.class);
        bukkit.when(Bukkit::getWorlds).thenReturn(List.of(world));
        doAnswer(c -> {
            TextDisplay display = display(true);
            Consumer<TextDisplay> configure = c.getArgument(2);
            configure.accept(display);
            // The private spawn consumer has run before publishing the entity.
            verify(display).setVisibleByDefault(false);
            verify(display).setPersistent(false);
            displays.add(display);
            return display;
        }).when(world).spawn(any(Location.class), eq(TextDisplay.class), any(Consumer.class));
        hud = new HelperBubbles(plugin);
        key = new NamespacedKey(plugin, "helper_bubble");
        hud.start();
    }

    @AfterEach void cleanup() { bukkit.close(); }

    private Player player() {
        Player p = mock(Player.class);
        when(p.getUniqueId()).thenReturn(UUID.randomUUID());
        when(p.isOnline()).thenReturn(true);
        when(p.getWorld()).thenReturn(world);
        when(p.getEyeLocation()).thenReturn(new Location(world, 4, 72, 6));
        return p;
    }

    private TextDisplay display(boolean tagged) {
        TextDisplay display = mock(TextDisplay.class);
        when(display.getUniqueId()).thenReturn(UUID.randomUUID());
        when(display.getWorld()).thenReturn(world);
        when(display.isValid()).thenReturn(true);
        var data = mock(PersistentDataContainer.class);
        Map<NamespacedKey, String> values = new HashMap<>();
        if (tagged) values.put(new NamespacedKey(plugin, "helper_bubble"), body.getUniqueId().toString());
        when(data.get(any(NamespacedKey.class), eq(PersistentDataType.STRING))).thenAnswer(c -> values.get(c.getArgument(0)));
        doAnswer(c -> { values.put(c.getArgument(0), c.getArgument(2)); return null; })
            .when(data).set(any(NamespacedKey.class), eq(PersistentDataType.STRING), anyString());
        when(display.getPersistentDataContainer()).thenReturn(data);
        doAnswer(c -> { entities.remove(display); when(display.isValid()).thenReturn(false); return null; }).when(display).remove();
        entities.add(display);
        return display;
    }

    private void status(String text) { hud.update(body, owner, text, text, true); }

    @Test void privateFromSpawnAndOnlyOneDisplayFollowingHead() {
        status("Building unicorn · 45%");
        TextDisplay display = displays.getFirst();
        verify(owner).showEntity(plugin, display);
        verify(stranger, never()).showEntity(any(), any());
        verify(display).setBillboard(Display.Billboard.CENTER);
        verify(display).setBackgroundColor(Color.fromARGB(160, 15, 23, 42));
        verify(display).setLineWidth(180);
        verify(display.getPersistentDataContainer()).set(key, PersistentDataType.STRING, body.getUniqueId().toString());
        var at = ArgumentCaptor.forClass(Location.class);
        verify(world).spawn(at.capture(), eq(TextDisplay.class), any(Consumer.class));
        assertEquals(71.25, at.getValue().getY(), 1.0e-6);
        when(body.getEyeLocation()).thenReturn(new Location(world, 7, 72, 9));
        status("Almost done");
        assertEquals(1, displays.size());
        verify(display).text(Component.text("Almost done"));
        verify(display).teleport(new Location(world, 7, 73.25, 9));
    }

    @Test void idleAndDisabledAndAbsentOwnerRemoveCompletely() {
        status("Listening…");
        status("waiting for orders.");
        assertTrue(entities.isEmpty());
        status("Thinking");
        hud.update(body, owner, "Thinking", "", false);
        assertTrue(entities.isEmpty());
        status("Thinking");
        hud.update(body, null, "Thinking", "", true);
        assertTrue(entities.isEmpty());
        hud.update(body, owner, "waiting for orders.", "", true);
        assertEquals(3, displays.size());
    }

    @Test void statusPriorityAndCompactUnicodeFormatting() {
        assertEquals("Listening…", HelperHud.status(true, "Digging", "Listening…"));
        assertEquals("Digging", HelperHud.status(true, "Digging", ""));
        assertEquals("", HelperHud.bubbleText(HelperHud.status(false, "Digging", "")));
        assertEquals("", HelperHud.bubbleText(" \n waiting for orders. \t"));
        for (String text : List.of("Building unicorn · 45%", "hello\n\nworld\tprogress", "x".repeat(200), "🐝".repeat(100))) {
            String label = HelperHud.bubbleText(text);
            assertTrue(label.codePointCount(0, label.length()) <= 28, label);
            assertTrue(label.lines().count() <= 2, label);
            assertFalse(label.contains("\n\n"));
        }
        assertEquals("Listening…", HelperHud.bubbleText("Listening…"));
        assertTrue(HelperHud.bubbleText("x".repeat(200)).endsWith("…"));
        assertTrue(HelperBubbles.isThinking("Thinking…"));
        assertTrue(HelperBubbles.isThinking("Build large furnished house"));
        assertFalse(HelperBubbles.isThinking("Listening…"));
        assertFalse(HelperBubbles.isThinking("Listening: build a house"));
        assertFalse(HelperBubbles.isThinking("waiting for orders."));
        assertFalse(HelperBubbles.isThinking(""));
        assertFalse(HelperBubbles.isThinking(null));
    }

    @Test void dismissDeathAndUnloadLeaveNoDisplayEvenAcrossChunks() {
        status("Working");
        hud.remove(body); hud.remove(body);
        assertTrue(entities.isEmpty());
        status("Working");
        EntityDeathEvent death = mock(EntityDeathEvent.class);
        when(death.getEntity()).thenReturn(body);
        hud.died(death);
        assertTrue(entities.isEmpty());
        status("Working");
        TextDisplay orphan = display(true), unrelated = display(false);
        Chunk chunk = mock(Chunk.class);
        hud.unloaded(new EntitiesUnloadEvent(chunk, List.of(body)));
        assertEquals(List.of(unrelated), entities);
        verify(orphan).remove();
        verify(unrelated, never()).remove();
    }

    @Test void enableLoadAndDisableSweepTaggedGhostsAcrossWorlds() {
        World other = mock(World.class);
        TextDisplay orphan = display(true), unrelated = display(false);
        when(other.getEntities()).thenReturn(List.of(orphan, unrelated));
        bukkit.when(Bukkit::getWorlds).thenReturn(List.of(world, other));
        hud.start();
        verify(orphan, atLeastOnce()).remove();
        TextDisplay loaded = display(true);
        hud.loaded(new EntitiesLoadEvent(mock(Chunk.class), List.of(loaded, unrelated)));
        verify(loaded).remove();
        status("Working");
        TextDisplay lateGhost = display(true);
        hud.shutdown();
        verify(displays.getFirst()).remove();
        verify(lateGhost).remove();
        verify(unrelated, never()).remove();
    }

    @Test void joiningAndTeleportingReshowOnlyToOwnerAfterTeleport() {
        status("Working");
        TextDisplay display = displays.getFirst();
        clearInvocations(owner);
        hud.joined(new PlayerJoinEvent(stranger, Component.empty()));
        verify(stranger, never()).showEntity(any(), any());
        hud.joined(new PlayerJoinEvent(owner, Component.empty()));
        verify(owner).showEntity(plugin, display);
        clearInvocations(owner);
        hud.teleported(new PlayerTeleportEvent(owner, owner.getEyeLocation(), owner.getEyeLocation()));
        var task = ArgumentCaptor.forClass(Runnable.class);
        verify(plugin.getServer().getScheduler()).runTask(eq(plugin), task.capture());
        verify(owner, never()).showEntity(any(), any());
        task.getValue().run();
        verify(owner).showEntity(plugin, display);
    }

    @Test void listeningRotatesFromBodyEyesToNearbyOwnerEyesOnly() {
        for (String text : List.of("Listening…", "Listening: build a unicorn", "Listening...")) {
            status(text);
            var yaw = ArgumentCaptor.forClass(Float.class);
            var pitch = ArgumentCaptor.forClass(Float.class);
            verify(body).setRotation(yaw.capture(), pitch.capture());
            Location actual = new Location(world, 0, 0, 0, yaw.getValue(), pitch.getValue());
            var expected = owner.getEyeLocation().toVector().subtract(body.getEyeLocation().toVector()).normalize();
            assertEquals(0, actual.getDirection().distance(expected), 1.0e-6);
            clearInvocations(body);
        }
        status("Thinking");
        when(owner.getEyeLocation()).thenReturn(new Location(world, 100, 70, 0));
        status("Listening…");
        when(owner.getWorld()).thenReturn(mock(World.class));
        status("Listening…");
        verify(body, never()).setRotation(anyFloat(), anyFloat());
        assertTrue(entities.isEmpty());
    }
}

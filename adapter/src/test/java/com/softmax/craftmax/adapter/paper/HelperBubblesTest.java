package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.HelperMood;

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
        when(body.getLocation()).thenAnswer(c -> new Location(world, 1, 69.5, 2));
        when(body.getWidth()).thenReturn(0.35);
        when(body.getHeight()).thenReturn(0.6);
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

    private void status(String text) { hud.update(body, owner, text, HelperMood.infer(text), true); }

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
        hud.update(body, owner, "Thinking", HelperMood.THINKING, false);
        assertTrue(entities.isEmpty());
        status("Thinking");
        hud.update(body, null, "Thinking", HelperMood.THINKING, true);
        assertTrue(entities.isEmpty());
        hud.update(body, owner, "waiting for orders.", HelperMood.IDLE, true);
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

    @Test void explicitMoodParsingAndLegacyFallbackRemainIndependentOfText() {
        for (HelperMood mood : HelperMood.values()) {
            var parsed = HelperCommand.parseHud(new String[]{"hud", "h_1", "--mood", mood.name().toLowerCase(java.util.Locale.ROOT), "Any", "text"});
            assertEquals(mood, parsed.mood());
            assertEquals("Any text", parsed.text());
        }
        var legacy = HelperCommand.parseHud(new String[]{"hud", "h_1", "Listening…"});
        assertNull(legacy.mood());
        assertEquals(HelperMood.LISTENING, HelperMood.infer(legacy.text()));
        assertEquals(HelperMood.THINKING, HelperMood.infer("Thinking about it"));
        assertEquals(HelperMood.REVISING, HelperMood.infer("Replanning the roof"));
        assertEquals(HelperMood.SNAG, HelperMood.infer("Retrying the build"));
        assertEquals(HelperMood.DONE, HelperMood.infer("Done!"));
        assertEquals(HelperMood.WORKING, HelperMood.infer("Almost done"));
        assertEquals(HelperMood.IDLE, HelperMood.infer("waiting for orders."));
        assertEquals(new HelperCommand.HudStatus("", null), HelperCommand.parseHud(new String[]{"hud", "h_1"}));
        assertEquals(new HelperCommand.HudStatus("", null), HelperCommand.parseHud(new String[]{"hud", "h_1", "--mood", "done", "clear"}));
        assertEquals(100, HelperCommand.parseHud(new String[]{"hud", "h_1", "x".repeat(200)}).text().length());
        for (String[] bad : List.of(new String[]{"hud"}, new String[]{"hud", "h_1", "--mood"},
                new String[]{"hud", "h_1", "--mood", "thinking"}, new String[]{"hud", "h_1", "--mood", "bogus", "text"}))
            assertThrows(IllegalArgumentException.class, () -> HelperCommand.parseHud(bad));
    }

    @Test void unauthorizedAndInvalidMoodCommandsCannotMutateStatus() {
        var sender = mock(org.bukkit.command.CommandSender.class);
        var updates = new ArrayList<HelperCommand.HudStatus>();
        java.util.function.BiFunction<String, HelperMood, String> set = (text, mood) -> { updates.add(new HelperCommand.HudStatus(text, mood)); return null; };
        HelperHud.handleCommand(sender, new String[]{"hud", "h_1", "--mood", "done", "Finished"}, set);
        assertTrue(updates.isEmpty());
        when(sender.hasPermission("craftmax.staff")).thenReturn(true);
        HelperHud.handleCommand(sender, new String[]{"hud", "h_1", "--mood", "bogus", "Finished"}, set);
        assertTrue(updates.isEmpty());
        HelperHud.handleCommand(sender, new String[]{"hud", "h_1", "--mood", "done", "Finished"}, set);
        assertEquals(List.of(new HelperCommand.HudStatus("Finished", HelperMood.DONE)), updates);
    }

    @Test void bubblesUseMoodColorsAndIdleRemovesTheLabel() {
        for (HelperMood mood : HelperMood.values()) {
            if (mood == HelperMood.IDLE) continue;
            hud.update(body, owner, "Planning", mood, true);
            verify(displays.getFirst(), atLeastOnce()).setBackgroundColor(Color.fromARGB(mood.backgroundArgb()));
        }
        assertEquals(Color.fromARGB(160, 15, 23, 42), Color.fromARGB(HelperMood.WORKING.backgroundArgb()));
        assertEquals(Color.fromARGB(160, 38, 65, 86), Color.fromARGB(HelperMood.LISTENING.backgroundArgb()));
        assertEquals(Color.fromARGB(190, 130, 78, 20), Color.fromARGB(HelperMood.SNAG.backgroundArgb()));
        assertNotEquals(Color.fromARGB(HelperMood.THINKING.backgroundArgb()), Color.fromARGB(HelperMood.REVISING.backgroundArgb()));
        assertEquals(1, displays.size());
        hud.update(body, owner, "Planning", HelperMood.IDLE, true);
        assertTrue(entities.isEmpty());
    }

    @Test void bounceSpinAndHeadShakeAreBoundedAndSnagStopsWobbling() {
        assertEquals(0, HelperPresence.pose(HelperMood.THINKING, 0).height());
        assertTrue(HelperPresence.pose(HelperMood.THINKING, 10).height() > 0);
        assertTrue(HelperPresence.pose(HelperMood.REVISING, 10).yaw() > HelperPresence.pose(HelperMood.THINKING, 10).yaw());
        assertTrue(HelperPresence.pose(HelperMood.SNAG, 2).yaw() > 0);
        assertTrue(HelperPresence.pose(HelperMood.SNAG, 6).yaw() < 0);
        assertEquals(0, HelperPresence.pose(HelperMood.SNAG, 16).yaw());
        assertEquals(0, HelperPresence.pose(HelperMood.SNAG, 200).yaw());
        for (HelperMood mood : HelperMood.values()) for (long age = 0; age < 30; age++) {
            var pose = HelperPresence.pose(mood, age);
            assertTrue(pose.height() >= 0 && pose.height() <= 0.32);
            assertTrue(Math.abs(pose.yaw()) < 360);
        }
        var state = new HelperPresence();
        state.mood(HelperMood.THINKING, 0);
        state.mood(HelperMood.SNAG, 10);
        assertEquals(HelperMood.REVISING, state.mood(HelperMood.REVISING, 11));
    }

    @Test void animationUsesAnchorNotAccumulatedOffsetsAndSweepsWholeBody() {
        var state = new HelperPresence();
        Location anchor = body.getLocation();
        state.tick(body, owner, anchor, HelperMood.THINKING, false, false, true, 0);
        when(body.getLocation()).thenReturn(anchor.clone().add(0, 0.1, 0));
        state.tick(body, owner, anchor, HelperMood.THINKING, false, false, true, 10);
        var at = ArgumentCaptor.forClass(Location.class);
        verify(body).teleport(at.capture());
        assertEquals(anchor.getY() + HelperPresence.pose(HelperMood.THINKING, 10).height(), at.getValue().getY(), 1e-9);
        assertEquals(30, at.getValue().getYaw());
        assertEquals(69.5, anchor.getY());
        clearInvocations(body, world);
        when(world.hasCollisionsIn(any())).thenReturn(true);
        state.tick(body, owner, anchor, HelperMood.THINKING, false, false, true, 20);
        verify(body, never()).teleport(any(Location.class));
        var swept = ArgumentCaptor.forClass(org.bukkit.util.BoundingBox.class);
        verify(world).hasCollisionsIn(swept.capture());
        assertEquals(69.5 + 0.14 + 0.6, swept.getValue().getMaxY(), 1e-9);
        assertEquals(0.35, swept.getValue().getWidthX(), 1e-9);
    }

    @Test void walkingAndActiveBodiesNeverMoveFaceOrCelebrate() {
        for (HelperMood mood : HelperMood.values()) {
            new HelperPresence().tick(body, owner, body.getLocation(), mood, true, false, true, 0);
            new HelperPresence().tick(body, owner, body.getLocation(), mood, false, true, true, 0);
        }
        verify(body, never()).teleport(any(Location.class));
        verify(body, never()).setRotation(anyFloat(), anyFloat());
        verify(world, never()).hasCollisionsIn(any());
        verify(owner, never()).spawnParticle(any(Particle.class), any(Location.class), anyInt(), anyDouble(), anyDouble(), anyDouble(), anyDouble());
    }

    @Test void doneDoubleHopCelebratesOnlyOwnerOnceAndSettlesAfterThirtyTicks() {
        var state = new HelperPresence();
        var position = new java.util.concurrent.atomic.AtomicReference<>(body.getLocation());
        Location anchor = position.get().clone();
        when(body.getLocation()).thenAnswer(c -> position.get().clone());
        doAnswer(c -> { position.set(((Location)c.getArgument(0)).clone()); return true; }).when(body).teleport(any(Location.class));
        for (int tick = 0; tick < 30; tick++) {
            HelperMood mood = state.tick(body, owner, anchor, HelperMood.DONE, false, false, true, tick);
            assertEquals(HelperMood.DONE, mood);
            hud.update(body, owner, "Finished!", mood, true);
            if (tick == 7 || tick == 22) assertTrue(position.get().getY() > anchor.getY() + 0.3);
            if (tick == 15) assertEquals(anchor.getY(), position.get().getY(), 1e-9);
        }
        HelperMood settled = state.tick(body, owner, anchor, HelperMood.DONE, false, false, true, 30);
        assertEquals(HelperMood.IDLE, settled);
        hud.update(body, owner, "Finished!", settled, true);
        assertTrue(entities.isEmpty());
        assertEquals(anchor, position.get());
        assertEquals(HelperMood.IDLE, state.tick(body, owner, anchor, HelperMood.DONE, false, false, true, 100));
        verify(owner).spawnParticle(eq(Particle.HAPPY_VILLAGER), any(Location.class), eq(6), anyDouble(), anyDouble(), anyDouble(), eq(0.0));
        verify(owner).spawnParticle(eq(Particle.NOTE), any(Location.class), eq(3), anyDouble(), anyDouble(), anyDouble(), eq(0.0));
        verifyNoInteractions(stranger);
        verify(world, never()).spawnParticle(any(Particle.class), any(Location.class), anyInt());
        assertEquals(HelperMood.WORKING, state.mood(HelperMood.WORKING, 101));
        assertEquals(HelperMood.DONE, state.mood(HelperMood.DONE, 102));
    }

    @Test void disabledAbsentOwnerAndActiveCompletionDoNotReplayParticles() {
        for (int mode = 0; mode < 3; mode++) {
            var state = new HelperPresence();
            state.tick(body, mode == 0 ? null : owner, body.getLocation(), HelperMood.DONE, false, mode == 1, mode != 2, 0);
            state.tick(body, owner, body.getLocation(), HelperMood.DONE, false, false, true, 1);
        }
        verify(owner, never()).spawnParticle(any(Particle.class), any(Location.class), anyInt(), anyDouble(), anyDouble(), anyDouble(), anyDouble());
    }

    @Test void listeningRotatesFromBodyEyesToNearbyOwnerEyesOnly() {
        for (String text : List.of("Listening…", "Listening: build a unicorn", "Listening...")) {
            new HelperPresence().tick(body, owner, body.getLocation(), HelperMood.infer(text), false, false, true, 0);
            var yaw = ArgumentCaptor.forClass(Float.class);
            var pitch = ArgumentCaptor.forClass(Float.class);
            verify(body).setRotation(yaw.capture(), pitch.capture());
            Location actual = new Location(world, 0, 0, 0, yaw.getValue(), pitch.getValue());
            var expected = owner.getEyeLocation().toVector().subtract(body.getEyeLocation().toVector()).normalize();
            assertEquals(0, actual.getDirection().distance(expected), 1.0e-6);
            clearInvocations(body);
        }
        when(owner.getEyeLocation()).thenReturn(new Location(world, 100, 70, 0));
        new HelperPresence().tick(body, owner, body.getLocation(), HelperMood.LISTENING, false, false, true, 0);
        when(owner.getWorld()).thenReturn(mock(World.class));
        new HelperPresence().tick(body, owner, body.getLocation(), HelperMood.LISTENING, false, false, true, 0);
        verify(body, never()).setRotation(anyFloat(), anyFloat());
        assertTrue(entities.isEmpty());
    }
}

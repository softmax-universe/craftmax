package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import java.util.Map;
import net.kyori.adventure.text.Component;
import org.bukkit.entity.Player;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

class HelperHudTest {
    @Test void silentModeSuppressesWorkingAndClearRestoresIt() {
        assertEquals("", HelperHud.status(true, "Working", "off"));
        assertEquals("", HelperHud.status(false, "", "off"));
        assertEquals("Working", HelperHud.status(true, "Working", ""));
        assertEquals("Hello", HelperHud.status(true, "Working", "Hello"));
    }

    private static Action action(String op, Map<String, Object> args) {
        return new Action("hud", op, "h_1", 5, args);
    }

    @Test void movementOpsSuppressOverheadBubble() {
        assertEquals("", HelperHud.describeAction(action("mc.goto", Map.of("x", 1, "y", 80, "z", 2))));
        assertEquals("", HelperHud.describeAction(action("mc.goto", Map.of())));
        assertEquals("", HelperHud.describeAction(action("mc.goto", Map.of("player", "p_owner"))));
        assertEquals("", HelperHud.describeAction(action("mc.follow", Map.of("entity", "e_dot"))));
        assertEquals("", HelperHud.describeAction(action("mc.follow", Map.of())));
        assertEquals("", HelperHud.bubbleText(HelperHud.status(true, HelperHud.describeAction(action("mc.goto", Map.of())), "")));
    }

    @Test void activeWorkOpsShowOnlyWorking() {
        for (String op : java.util.List.of("mc.dig", "mc.place", "mc.fill_area", "mc.clear_area", "mc.blueprint",
                "mc.collect", "mc.take", "mc.store", "mc.pickup", "mc.view_container"))
            assertEquals("Working", HelperHud.describeAction(action(op, Map.of("block", "minecraft:oak_planks", "shape", "tower"))), op);
        assertEquals("", HelperHud.describeAction(action("mc.query", Map.of())));
        assertEquals("Working", HelperHud.status(true, "Working", ""));
    }

    @Test void explicitHighLevelStatesRenderUnchanged() {
        for (String state : java.util.List.of("Listening", "Thinking", "Planning", "Revising", "Paused", "Working"))
            assertEquals(state, HelperHud.bubbleText(HelperHud.status(true, "", state)));
        assertEquals(com.softmax.craftmax.adapter.core.HelperMood.THINKING, com.softmax.craftmax.adapter.core.HelperMood.infer("Planning"));
        assertEquals(com.softmax.craftmax.adapter.core.HelperMood.SNAG, com.softmax.craftmax.adapter.core.HelperMood.infer("Paused"));
    }

    @Test void presenceKeepsPrivateBubblesWithoutWritingOverSubtitles() {
        Player owner = mock(Player.class);
        var mob = mock(org.bukkit.entity.Mob.class);
        var bubbles = mock(HelperBubbles.class);
        var moving = new HelperPresence();
        var idle = new HelperPresence();
        String[] subtitles = {"🎙️ ▌", "🎙️ build a ▌", "🎙️ build a tower", ""};
        var ordered = inOrder(owner);
        for (String subtitle : subtitles) {
            HelperHud.renderSubtitle(owner, subtitle);
            for (long tick = 1; tick <= 40; tick++) {
                moving.present(mob, owner, null, null, false, true, true, tick, bubbles, "Moving");
                idle.present(mob, owner, null, null, true, false, true, tick, bubbles, "waiting for orders.");
            }
            ordered.verify(owner).sendActionBar(subtitle.isEmpty() ? Component.empty() : Component.text(subtitle));
        }
        verifyNoMoreInteractions(owner);
        verify(bubbles, times(160)).update(mob, owner, "Moving",
            com.softmax.craftmax.adapter.core.HelperMood.WORKING, true);
    }
}

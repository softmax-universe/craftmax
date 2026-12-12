package com.softmax.craftmax.adapter.paper;

import com.softmax.craftmax.adapter.core.Action;
import java.util.Map;
import net.kyori.adventure.text.Component;
import org.bukkit.entity.Player;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

class HelperHudTest {
    private static Action action(String op, Map<String, Object> args) {
        return new Action("hud", op, "h_1", 5, args);
    }

    @Test void coordinateGotoHasStableHumanLabel() {
        assertEquals("Moving", HelperHud.describeAction(action("mc.goto", Map.of("x", 1, "y", 80, "z", 2))));
        assertEquals("Moving", HelperHud.describeAction(action("mc.goto", Map.of("x", 9, "y", 81, "z", 4))));
    }

    @Test void ownerGotoKeepsHumanLabel() {
        assertEquals("Coming to you", HelperHud.describeAction(action("mc.goto", Map.of())));
        assertEquals("Moving", HelperHud.describeAction(action("mc.goto", Map.of("player", "p_owner"))));
        assertEquals("Following target", HelperHud.describeAction(action("mc.follow", Map.of("entity", "e_dot"))));
        assertEquals("Following you", HelperHud.describeAction(action("mc.follow", Map.of())));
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

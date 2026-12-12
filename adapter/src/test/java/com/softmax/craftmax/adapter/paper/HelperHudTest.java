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
        Player owner = mock(Player.class);
        String first = HelperHud.describeAction(action("mc.goto", Map.of("x", 1, "y", 80, "z", 2)));
        String next = HelperHud.describeAction(action("mc.goto", Map.of("x", 9, "y", 81, "z", -4)));
        assertEquals("Moving", first);
        assertEquals(first, next);
        String last = HelperHud.renderStatus(owner, "Pip", true, first, "", "", 1);
        assertEquals(last, HelperHud.renderStatus(owner, "Pip", true, next, "", last, 2));
        verify(owner, times(1)).sendActionBar(Component.text("[AI] Pip: Moving"));
        verifyNoMoreInteractions(owner);
    }

    @Test void ownerGotoKeepsHumanLabel() {
        assertEquals("Coming to you", HelperHud.describeAction(action("mc.goto", Map.of())));
        assertEquals("Moving", HelperHud.describeAction(action("mc.goto", Map.of("player", "p_owner"))));
        assertEquals("Following target", HelperHud.describeAction(action("mc.follow", Map.of("entity", "e_dot"))));
        assertEquals("Following you", HelperHud.describeAction(action("mc.follow", Map.of())));
    }

    @Test void externalStatusWinsOverMovementAndQueryWithoutFlashing() {
        Player owner = mock(Player.class);
        String external = "Clearing the grey horse";
        String last = HelperHud.renderStatus(owner, "Pip", true,
            HelperHud.describeAction(action("mc.goto", Map.of("x", 1, "y", 80, "z", 2))), external, "", 1);
        assertEquals(external, last);
        assertEquals(external, HelperHud.renderStatus(owner, "Pip", true,
            HelperHud.describeAction(action("mc.query", Map.of("what", "inventory"))), external, last, 2));
        assertEquals(external, HelperHud.renderStatus(owner, "Pip", false, "", external, last, 3));
        verify(owner, times(1)).sendActionBar(Component.text("[AI] Pip: " + external));
        verifyNoMoreInteractions(owner);
    }

    @Test void queryDescriptionsNeverExposeTransientObservationText() {
        Player owner = mock(Player.class);
        String idle = "waiting for orders.";
        for (String what : new String[] {"inventory", "owner", "ground", "blocks"}) {
            String query = HelperHud.describeAction(action("mc.query", Map.of("what", what)));
            assertEquals("", query);
            // Normally synchronous queries never become active; even an empty
            // active label must not flash a blank ActionBar before returning idle.
            assertEquals(idle, HelperHud.renderStatus(owner, "Pip", true, query, "", idle, 1));
            assertEquals(idle, HelperHud.renderStatus(owner, "Pip", false, query, "", idle, 2));
        }
        verifyNoInteractions(owner);
    }

    @Test void clearingExternalStatusRestoresActionOrIdle() {
        Player owner = mock(Player.class);
        assertEquals("Moving", HelperHud.renderStatus(owner, "Pip", true, "Moving", "", "Building a tower", 1));
        assertEquals("waiting for orders.",
            HelperHud.renderStatus(owner, "Pip", false, "Moving", "", "Moving", 2));
        verify(owner).sendActionBar(Component.text("[AI] Pip: Moving"));
        verify(owner).sendActionBar(Component.text("[AI] Pip: waiting for orders."));
        verifyNoMoreInteractions(owner);
    }

    @Test void unchangedExternalStatusStillRefreshesOnNormalCadence() {
        Player owner = mock(Player.class);
        String external = "Listening: build a tower";
        assertEquals(external, HelperHud.renderStatus(owner, "Pip", true, "Moving", external, external, 20));
        verify(owner).sendActionBar(Component.text("[AI] Pip: " + external));
        verifyNoMoreInteractions(owner);
    }
}
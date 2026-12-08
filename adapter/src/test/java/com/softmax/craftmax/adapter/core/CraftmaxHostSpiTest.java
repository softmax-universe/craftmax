package com.softmax.craftmax.adapter.core;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class CraftmaxHostSpiTest {
    private static final Vec3 TARGET = new Vec3(1, 80, 2);

    @Test void defaultsNeverGrantAuthority() {
        for (CraftmaxHostSpi spi : List.of(new CraftmaxHostSpi(), new CraftmaxHostSpi(null, null, null, null, null))) {
            assertFalse(spi.claims().allows("owner", "world", TARGET));
            assertEquals("minor", spi.ageClasses().dataClass("owner"));
            assertTrue(spi.moderator().moderate("Hello.", "adult").dropped());
            assertFalse(spi.mesh().handoff("helper", "a", "b"));
            assertDoesNotThrow(() -> spi.killSwitchListener().changed("all", true));
        }
    }

    @Test void customPoliciesReceivePlatformFreeContext() {
        List<String> changes = new ArrayList<>();
        CraftmaxHostSpi spi = new CraftmaxHostSpi(
            (owner, world, point) -> owner.equals("owner") && world.equals("world") && point.equals(TARGET),
            (text, dataClass) -> new Moderator.Decision(text + ":" + dataClass, "rewritten"),
            owner -> owner.equals("adult-owner") ? "adult" : "unknown",
            (helper, killed) -> changes.add(helper + ":" + killed),
            (helper, source, target) -> helper.equals("helper") && source.equals("a") && target.equals("b"));
        assertTrue(spi.claims().allows("owner", "world", TARGET));
        assertFalse(spi.claims().allows("other", "world", TARGET));
        assertEquals("adult", spi.ageClasses().dataClass("adult-owner"));
        assertEquals("minor", spi.ageClasses().dataClass("other"));
        assertEquals("Hello.:minor", spi.moderator().moderate("Hello.", "unknown").text());
        assertEquals("Hello.:adult", spi.moderator().moderate("Hello.", "adult").text());
        spi.killSwitchListener().changed("helper", true);
        spi.killSwitchListener().changed("all", false);
        assertEquals(List.of("helper:true", "all:false"), changes);
        assertTrue(spi.mesh().handoff("helper", "a", "b"));
        assertFalse(spi.mesh().handoff("other", "a", "b"));
    }

    @Test void policyFailuresDenyWithoutRetryAndKillNotificationFailureIsVisible() {
        AtomicInteger meshCalls = new AtomicInteger();
        IllegalStateException failure = new IllegalStateException("host unavailable");
        CraftmaxHostSpi spi = new CraftmaxHostSpi(
            (owner, world, target) -> { throw failure; },
            (text, dataClass) -> { throw failure; },
            owner -> { throw failure; },
            (helper, killed) -> { throw failure; },
            (helper, source, target) -> { meshCalls.incrementAndGet(); throw failure; });
        assertFalse(spi.claims().allows("owner", "world", TARGET));
        assertEquals("minor", spi.ageClasses().dataClass("owner"));
        assertEquals(new Moderator.Decision(null, "dropped"), spi.moderator().moderate("Hello.", "adult"));
        assertFalse(spi.mesh().handoff("helper", "a", "b"));
        assertEquals(1, meshCalls.get());
        assertSame(failure, assertThrows(IllegalStateException.class, () -> spi.killSwitchListener().changed("all", true)));
    }

    @Test void invalidContextNeverReachesPermissiveHost() {
        AtomicInteger calls = new AtomicInteger();
        CraftmaxHostSpi spi = new CraftmaxHostSpi(
            (owner, world, target) -> { calls.incrementAndGet(); return true; },
            (text, dataClass) -> { calls.incrementAndGet(); return new Moderator.Decision(text, "passed"); },
            owner -> { calls.incrementAndGet(); return "adult"; }, null,
            (helper, source, target) -> { calls.incrementAndGet(); return true; });
        assertFalse(spi.claims().allows(null, "world", TARGET));
        assertFalse(spi.claims().allows("owner", " ", TARGET));
        assertFalse(spi.claims().allows("owner", "world", null));
        for (double bad : new double[] {Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY}) {
            assertFalse(spi.claims().allows("owner", "world", new Vec3(bad, 80, 0)));
            assertFalse(spi.claims().allows("owner", "world", new Vec3(0, bad, 0)));
            assertFalse(spi.claims().allows("owner", "world", new Vec3(0, 80, bad)));
        }
        assertEquals("minor", spi.ageClasses().dataClass(null));
        assertEquals("minor", spi.ageClasses().dataClass(" "));
        assertTrue(spi.moderator().moderate(null, "adult").dropped());
        assertTrue(spi.moderator().moderate(" ", "adult").dropped());
        assertFalse(spi.mesh().handoff(null, "a", "b"));
        assertFalse(spi.mesh().handoff("helper", "", "b"));
        assertFalse(spi.mesh().handoff("helper", "a", null));
        assertFalse(spi.mesh().handoff("helper", "a", "a"));
        assertEquals(0, calls.get());
    }

    @Test void unknownAgeAndMalformedModerationResponsesFailClosed() {
        for (String value : new String[] {null, "", "ADULT", "unknown", "minor"}) {
            CraftmaxHostSpi spi = new CraftmaxHostSpi(null, null, owner -> value, null, null);
            assertEquals("minor", spi.ageClasses().dataClass("owner"));
        }
        for (Moderator.Decision decision : new Moderator.Decision[] {null,
                new Moderator.Decision(null, "passed"), new Moderator.Decision("", "passed"),
                new Moderator.Decision("Hello.", null), new Moderator.Decision("Hello.", "unknown"),
                new Moderator.Decision("Hello.", "dropped")}) {
            CraftmaxHostSpi spi = new CraftmaxHostSpi(null, (text, dataClass) -> decision, null, null, null);
            assertEquals(new Moderator.Decision(null, "dropped"), spi.moderator().moderate("Hello.", "adult"));
        }
        CraftmaxHostSpi spi = new CraftmaxHostSpi(null,
            (text, dataClass) -> new Moderator.Decision(text, "passed"), null, null, null);
        assertEquals(new Moderator.Decision("Hello.", "passed"), spi.moderator().moderate("Hello.", "minor"));
    }
}

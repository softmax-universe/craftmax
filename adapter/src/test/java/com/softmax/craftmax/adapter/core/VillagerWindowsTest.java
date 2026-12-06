package com.softmax.craftmax.adapter.core;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import java.util.concurrent.atomic.*;

class VillagerWindowsTest {
    final AtomicLong now = new AtomicLong();
    final AtomicInteger ids = new AtomicInteger(), fallback = new AtomicInteger();
    final Object session = new Object();
    final VillagerWindows windows = new VillagerWindows(now::get, () -> "click-" + ids.incrementAndGet(), 3000);
    String open(String player, Object s) { return windows.open("v",player,s,fallback::incrementAndGet); }
    @Test void exactDeadlineIsLateEvenBeforeTick() {
        String c=open("p",session); now.set(2999); assertTrue(windows.eligible(c,"v","p",session));
        now.set(3000); assertFalse(windows.consume(c,"v","p",session)); assertEquals(1,fallback.get());
        windows.expire(); assertEquals(1,fallback.get()); assertEquals(0,windows.size());
    }
    @Test void singleReplyConsumesWindow() {
        String c=open("p",session); assertTrue(windows.consume(c,"v","p",session));
        assertFalse(windows.consume(c,"v","p",session)); now.set(4000); windows.expire(); assertEquals(0,fallback.get());
    }
    @Test void mismatchesCannotStealClick() {
        String c=open("p",session);
        assertFalse(windows.consume(c,"other","p",session)); assertFalse(windows.consume(c,"v","other",session));
        assertFalse(windows.consume(c,"v","p",new Object())); assertFalse(windows.consume(c,"v","p",null));
        assertTrue(windows.consume(c,"v","p",session));
    }
    @Test void twoPlayersAndOverlappingClicksStayIndependent() {
        String a=open("p",session),b=open("q",session),c=open("p",session);
        assertTrue(windows.consume(a,"v","p",session)); assertTrue(windows.consume(c,"v","p",session));
        assertFalse(windows.consume(b,"v","p",session)); now.set(3000); windows.expire(); assertEquals(1,fallback.get());
    }
    @Test void disconnectedAndReplacedWindowsStillFallBack() {
        String a=open("p",session),b=open("q",null);
        assertFalse(windows.consume(a,"v","p",new Object())); assertFalse(windows.consume(b,"v","q",null));
        now.set(3001); windows.expire(); assertEquals(2,fallback.get());
    }
    @Test void rejectedModerationDoesNotConsumeAndClearDoesNotSpeak() {
        String c=open("p",session); assertTrue(windows.eligible(c,"v","p",session));
        now.set(3001); windows.expire(); assertEquals(1,fallback.get());
        open("q",session); windows.clear(); now.set(7000); windows.expire(); assertEquals(1,fallback.get());
    }
    @Test void logoutRemovesOnlyThatPlayersPendingData() {
        String a=open("p",session), b=open("q",session); windows.cancelPlayer("p");
        assertEquals(1,windows.size()); assertFalse(windows.consume(a,"v","p",session));
        assertTrue(windows.eligible(b,"v","q",session));
        now.set(3000); windows.expire(); assertEquals(1,fallback.get());
    }
    @Test void monotonicWrapIsSafeForShortWindow() {
        now.set(Long.MAX_VALUE-1000); String c=open("p",session);
        now.addAndGet(2999); assertTrue(windows.eligible(c,"v","p",session));
        now.incrementAndGet(); assertFalse(windows.consume(c,"v","p",session)); assertEquals(1,fallback.get());
    }
}

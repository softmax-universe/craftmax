package com.softmax.craftmax.adapter.paper;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PreviewDeadlineTest {
    @Test void projectsRemainingMonotonicLifetimeAsUnixMilliseconds() {
        long epoch=1_800_000_000_000L, monotonic=9_000_000L;
        assertEquals(epoch+120_000,GhostPreviews.epochDeadline(monotonic+120_000,monotonic,epoch));
        assertEquals(epoch+1_000,GhostPreviews.epochDeadline(monotonic+1_000,monotonic,epoch));
        assertEquals(epoch,GhostPreviews.epochDeadline(monotonic-1,monotonic,epoch));
        // Advancing both clocks preserves the absolute client-visible expiry.
        assertEquals(epoch+120_000,GhostPreviews.epochDeadline(monotonic+120_000,monotonic+10_000,epoch+10_000));
    }
}

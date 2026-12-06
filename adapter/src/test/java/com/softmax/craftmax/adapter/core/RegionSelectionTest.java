package com.softmax.craftmax.adapter.core;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static com.softmax.craftmax.adapter.core.RegionSelection.*;

class RegionSelectionTest {
    final Box claim = new Box(new Point(-8, -64, -8), new Point(7, 319, 7));
    @Test void normalizesAndClipsAllAxes() {
        assertEquals(new Box(new Point(6, -64, 6), new Point(7, -63, 7)),
            clip(new Point(10, -70, 10), new Point(6, -63, 6), claim));
    }
    @Test void emptyIntersectionAndOversizeAreRefused() {
        assertNull(clip(new Point(9, 78, 0), new Point(10, 79, 1), claim));
        assertNull(clip(new Point(-8, 78, -8), new Point(7, 78, 7), claim));
    }
    @Test void extremeBoxDoesNotOverflow() {
        Point lo = new Point(Integer.MIN_VALUE, Integer.MIN_VALUE, Integer.MIN_VALUE);
        Point hi = new Point(Integer.MAX_VALUE, Integer.MAX_VALUE, Integer.MAX_VALUE);
        assertNull(clip(lo, hi, new Box(lo, hi)));
    }
    @Test void inclusiveVolume96Boundary() {
        assertNotNull(clip(new Point(-8, 78, -8), new Point(7, 78, -3), claim));
        assertNull(clip(new Point(-8, 78, -8), new Point(7, 78, -2), claim));
        assertEquals(new Box(new Point(0, 78, 0), new Point(0, 78, 0)),
            clip(new Point(0, 78, 0), new Point(0, 78, 0), claim));
    }
}

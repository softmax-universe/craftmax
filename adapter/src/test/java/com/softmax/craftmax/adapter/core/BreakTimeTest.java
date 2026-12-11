package com.softmax.craftmax.adapter.core;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class BreakTimeTest {
    @Test void bareHandMatchesTheExistingHardnessFormula() {
        assertEquals(750, BreakTime.millis(.5, 1, true, 1));      // dirt
        assertEquals(7500, BreakTime.millis(1.5, 1, false, 1));   // stone without a pickaxe
        assertEquals(2250, BreakTime.millis(1.5, 1, true, 1));
    }
    @Test void aToolDividesTheTimeAndTheHostMultiplierScalesIt() {
        assertEquals(1125, BreakTime.millis(1.5, 2, true, 1));    // wooden pickaxe on stone
        assertEquals(375, BreakTime.millis(1.5, 6, true, 1));     // iron pickaxe on stone
        assertEquals(750, BreakTime.millis(1.5, 6, true, 2));
        assertEquals(4, BreakTime.millis(1.5, 6, true, 0));       // multiplier floor of 0.01
        assertEquals(7500, BreakTime.millis(1.5, .5, false, 1));  // a speed below the bare hand never slows it
    }
    @Test void instantBlocksStillTakeOneMillisecondAndBedrockHasNoTime() {
        assertEquals(1, BreakTime.millis(0, 1, true, 1));
        assertThrows(IllegalArgumentException.class, () -> BreakTime.millis(-1, 1, true, 1));
    }
}

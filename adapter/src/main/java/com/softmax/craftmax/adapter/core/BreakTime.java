package com.softmax.craftmax.adapter.core;

/** How long a survival player takes to break a block, without platform types.
 * A block that yields to the tool in hand (or needs none) takes 1.5 s per point of hardness;
 * one that needs a tool the breaker lacks takes 5 s per point. The tool's speed divides either. */
public final class BreakTime {
    private BreakTime() {}
    public static long millis(double hardness, double speed, boolean harvestable, double multiplier) {
        if (hardness < 0) throw new IllegalArgumentException("indestructible block has no break time");
        double base = hardness * (harvestable ? 1500 : 5000) / Math.max(1, speed);
        return Math.max(1, (long)Math.ceil(base * Math.max(.01, multiplier)));
    }
}

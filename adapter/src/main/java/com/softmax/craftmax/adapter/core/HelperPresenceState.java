package com.softmax.craftmax.adapter.core;

/** Portable tick-clock presentation, with no actuator or task authority. */
public final class HelperPresenceState {
    private HelperMood requested;
    private long since;

    public HelperMood mood(HelperMood next, long tick) {
        if (next != requested) { requested = next; since = tick; }
        return next == HelperMood.DONE && tick - since >= 30 ? HelperMood.IDLE : next;
    }

    public record Pose(double height, float yaw) {}

    public static Pose pose(HelperMood mood, long age) {
        return switch (mood) {
            case LISTENING -> new Pose(0.025 * (1 - Math.cos(age * Math.PI / 40)), 0);
            case THINKING -> new Pose(0.07 * (1 - Math.cos(age * Math.PI / 20)), (age * 3) % 360);
            case REVISING -> new Pose(0.09 * (1 - Math.cos(age * Math.PI / 14)), (age * 5) % 360);
            case SNAG -> new Pose(0, age < 16 ? (float)(20 * Math.sin(age * Math.PI / 4) * (1 - age / 16.0)) : 0);
            // Two positive hops in 30 ticks (1.5s), exactly back at the anchor at the end.
            case DONE -> new Pose(0.32 * Math.pow(Math.sin(age * Math.PI / 15), 2), (age * 12) % 360);
            case IDLE, WORKING -> new Pose(0, 0);
        };
    }

}

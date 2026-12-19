package com.softmax.craftmax.adapter.core;

import java.util.Locale;

/** Presentation only: moods never grant movement or task authority. */
public enum HelperMood {
    IDLE, LISTENING, THINKING, REVISING, WORKING, SNAG, DONE;

    public static HelperMood parse(String value) {
        return valueOf(value.toUpperCase(Locale.ROOT));
    }

    /** Compatibility for older Face producers that only send a status string. */
    public static HelperMood infer(String text) {
        String s = text == null ? "" : text.strip().toLowerCase(Locale.ROOT);
        if (s.isEmpty() || s.equals("waiting for orders.")) return IDLE;
        if (s.startsWith("listening")) return LISTENING;
        if (s.startsWith("revising") || s.startsWith("replanning")) return REVISING;
        if (s.startsWith("thinking") || s.startsWith("planning")) return THINKING;
        if (s.startsWith("snag") || s.startsWith("paused") || s.startsWith("failed") || s.startsWith("retrying")) return SNAG;
        if (s.equals("done") || s.startsWith("done!") || s.startsWith("done.") || s.startsWith("done:")) return DONE;
        return WORKING;
    }

    private static int argb(int a, int r, int g, int b) { return (a << 24) | (r << 16) | (g << 8) | b; }

    public int backgroundArgb() {
        return switch (this) {
            case LISTENING -> argb(160, 38, 65, 86);
            case THINKING -> argb(160, 42, 48, 78);
            case REVISING -> argb(180, 87, 70, 100);
            case SNAG -> argb(190, 130, 78, 20);
            case DONE -> argb(160, 30, 90, 65);
            case IDLE, WORKING -> argb(160, 15, 23, 42);
        };
    }
}
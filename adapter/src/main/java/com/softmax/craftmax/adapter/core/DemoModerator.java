package com.softmax.craftmax.adapter.core;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/** Deterministic demo policy, not a production safety classifier. */
public final class DemoModerator implements Moderator {
    private final int minor, adult;
    private final List<String> blocked;
    private static final Pattern LINK = Pattern.compile("(?i)(https?://|www\\.|[a-z0-9-]+\\.(?:com|org|net|io|gg|co|edu|gov|uk|dev)(?:\\b|/))");
    public DemoModerator(int minor, int adult, List<String> blocked) {
        if (minor < 1 || adult < 1 || minor > 1000 || adult > 1000) throw new IllegalArgumentException("reply limits must be 1..1000");
        this.minor = minor; this.adult = adult;
        this.blocked = blocked.stream().map(s -> s.toLowerCase(Locale.ROOT)).filter(s -> !s.isBlank()).toList();
    }
    public int limit(String dataClass) { return "adult".equals(dataClass) ? adult : minor; }
    public Decision moderate(String text, String dataClass) {
        String lower = text.toLowerCase(Locale.ROOT);
        if (text.isBlank() || LINK.matcher(text).find() || blocked.stream().anyMatch(lower::contains)
            || text.codePoints().anyMatch(c -> Character.isISOControl(c) || c == 0x00a7))
            return new Decision(null, "dropped");
        int limit = limit(dataClass);
        if (text.length() <= limit) return new Decision(text, "passed");
        int end = limit;
        if (Character.isHighSurrogate(text.charAt(end - 1))) end--;
        String cut = text.substring(0, end);
        int sentence = Math.max(cut.lastIndexOf('.'), Math.max(cut.lastIndexOf('!'), cut.lastIndexOf('?')));
        if (sentence >= 0) cut = cut.substring(0, sentence + 1);
        cut = cut.strip();
        return cut.isEmpty() ? new Decision(null, "dropped") : new Decision(cut, "rewritten");
    }
}

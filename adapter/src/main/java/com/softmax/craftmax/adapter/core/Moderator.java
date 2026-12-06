package com.softmax.craftmax.adapter.core;

/** Server-owned moderation; never delegated to the helper mind. */
public interface Moderator {
    record Decision(String text, String status) {
        public boolean dropped() { return text == null; }
    }
    Decision moderate(String text, String dataClass);
}

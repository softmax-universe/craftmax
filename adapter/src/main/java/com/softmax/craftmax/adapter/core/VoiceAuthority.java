package com.softmax.craftmax.adapter.core;

import java.util.*;

/** Server-thread-only voice grants. Identity comes from the authenticated Player,
 * never browser fields. No grant survives disconnect, logout or plugin restart. */
public final class VoiceAuthority {
    public record Context(UUID player, UUID owner, String body, boolean authenticated,
                          boolean adult, boolean hostAllowed, boolean available) {
        public boolean allowed() {
            return player != null && player.equals(owner) && body != null && authenticated
                && adult && hostAllowed && available;
        }
    }
    public record Grant(UUID owner, String body, String nonce, long expiresAt) {}
    private final Map<UUID, Grant> grants = new HashMap<>();
    private final Set<String> active = new HashSet<>();
    public Grant begin(Context context, long now) {
        if (!context.allowed()) throw new IllegalArgumentException("voice authority denied");
        revoke(context.player());
        Grant g = new Grant(context.player(), context.body(), UUID.randomUUID().toString(), now + 300_000);
        grants.put(g.owner(), g); return g;
    }
    public boolean valid(Grant g, Context context, long now) {
        return g != null && grants.get(g.owner()) == g && now < g.expiresAt()
            && context.allowed() && g.owner().equals(context.player()) && g.body().equals(context.body());
    }
    public boolean activate(Grant g, Context context, long now) {
        if (!valid(g, context, now)) return false;
        active.add(g.nonce()); return true;
    }
    public Grant find(String nonce) {
        return grants.values().stream().filter(g -> g.nonce().equals(nonce)).findFirst().orElse(null);
    }
    public boolean turn(Grant g, Context context, long now) {
        return valid(g, context, now) && active.contains(g.nonce());
    }
    public Grant revoke(UUID owner) {
        Grant g = grants.remove(owner); if (g != null) active.remove(g.nonce()); return g;
    }
    public java.util.List<Grant> snapshot() { return java.util.List.copyOf(grants.values()); }
    public void clear() { grants.clear(); active.clear(); }
}

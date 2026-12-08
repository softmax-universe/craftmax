package com.softmax.craftmax.adapter.core;

import java.util.Objects;

/**
 * Programmatically registered, server-owned policy hooks. No platform types cross this boundary.
 * Hosts invoke these on their server thread and retain responsibility for authentication,
 * protection callbacks, persistence, task cancellation and final pre-effect revalidation.
 * This is not a runtime SDK: {@link BodyPort} remains the world-access port.
 *
 * <p>Missing policies deny claims/handoffs, drop replies and classify owners as minors.
 * Hook failures cannot grant authority. A failed/uncertain mesh call must never be retried
 * automatically. This bundle does not wire itself into a platform adapter.
 */
public final class CraftmaxHostSpi {
    @FunctionalInterface
    public interface ClaimPolicy {
        /** Check a target without reading a block; world and owner IDs are host-authenticated. */
        boolean allows(String ownerId, String worldId, Vec3 target);
    }

    @FunctionalInterface
    public interface AgeClassProvider {
        /** Only the exact value "adult" opts out of the conservative minor class. */
        String dataClass(String ownerId);
    }

    @FunctionalInterface
    public interface KillSwitchListener {
        /**
         * Notification after the host has persisted its latch and cancelled affected tasks.
         * "all" denotes the global latch. This callback cannot veto a kill or authorize release.
         * Exceptions propagate: hosts must report notification failure, not undo the latch.
         */
        void changed(String helperId, boolean killed);
    }

    @FunctionalInterface
    public interface MeshBridge {
        /**
         * Host-owned handoff, including custody, cargo and generation fencing. True means the
         * host confirmed completion; false includes uncertainty and must not trigger a retry.
         * This hook alone never authorizes spawning a destination body or deleting a source.
         */
        boolean handoff(String helperId, String sourceServer, String targetServer);
    }

    private static final Moderator.Decision DROPPED = new Moderator.Decision(null, "dropped");
    private final ClaimPolicy claims;
    private final Moderator moderator;
    private final AgeClassProvider ageClasses;
    private final KillSwitchListener killSwitchListener;
    private final MeshBridge mesh;

    public CraftmaxHostSpi() { this(null, null, null, null, null); }

    /** Null hooks use conservative defaults. Returned hooks contain the fail-closed boundary. */
    public CraftmaxHostSpi(ClaimPolicy claims, Moderator moderator, AgeClassProvider ageClasses,
                           KillSwitchListener killSwitchListener, MeshBridge mesh) {
        this.claims = (owner, world, target) -> {
            if (claims == null || !id(owner) || !id(world) || target == null
                || !Double.isFinite(target.x()) || !Double.isFinite(target.y()) || !Double.isFinite(target.z())) return false;
            try { return claims.allows(owner, world, target); }
            catch (RuntimeException failure) { return false; }
        };
        this.ageClasses = owner -> {
            if (ageClasses == null || !id(owner)) return "minor";
            try { return conservativeClass(ageClasses.dataClass(owner)); }
            catch (RuntimeException failure) { return "minor"; }
        };
        this.moderator = (text, dataClass) -> {
            if (moderator == null || text == null || text.isBlank()) return DROPPED;
            try {
                Moderator.Decision decision = moderator.moderate(text, conservativeClass(dataClass));
                if (decision == null || decision.dropped() || decision.text().isBlank()
                    || !("passed".equals(decision.status()) || "rewritten".equals(decision.status()))) return DROPPED;
                return decision;
            } catch (RuntimeException failure) { return DROPPED; }
        };
        this.killSwitchListener = killSwitchListener == null ? (helper, killed) -> {} : killSwitchListener;
        this.mesh = (helper, source, target) -> {
            if (mesh == null || !id(helper) || !id(source) || !id(target) || Objects.equals(source, target)) return false;
            try { return mesh.handoff(helper, source, target); }
            catch (RuntimeException failure) { return false; }
        };
    }

    private static boolean id(String value) { return value != null && !value.isBlank(); }
    private static String conservativeClass(String value) { return "adult".equals(value) ? "adult" : "minor"; }

    public ClaimPolicy claims() { return claims; }
    public Moderator moderator() { return moderator; }
    public AgeClassProvider ageClasses() { return ageClasses; }
    public KillSwitchListener killSwitchListener() { return killSwitchListener; }
    public MeshBridge mesh() { return mesh; }
}

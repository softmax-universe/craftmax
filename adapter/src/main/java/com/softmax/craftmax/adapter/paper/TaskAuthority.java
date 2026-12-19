package com.softmax.craftmax.adapter.paper;

import java.util.Objects;
import java.util.function.Supplier;

/** Server-owned task revision, independent of observations and wire credentials.
 * Mutation sites must invalidate even for same-value writes (including ABA).
 * Live fingerprints also catch edits made outside the normal host hooks. */
final class TaskAuthority {
    static String policy(org.bukkit.configuration.ConfigurationSection config,
                         org.bukkit.configuration.ConfigurationSection index, java.util.UUID owner,
                         org.bukkit.entity.Mob entity, org.bukkit.NamespacedKey ownerKey) {
        String path = "claims." + owner;
        // Freeze values, not mutable ConfigurationSection identities. No inventory contents:
        // consuming stock is normal work, not a capability-policy transition.
        return config.getValues(true).toString() + "|" + index.getString(path + ".world")
            + "|" + index.getInt(path + ".x") + "|" + index.getInt(path + ".z")
            + "|" + entity.getPersistentDataContainer().get(ownerKey, org.bukkit.persistence.PersistentDataType.STRING);
    }
    private final Supplier<String> policy;
    private final java.util.function.LongSupplier nextRevision;
    private String observed;
    private long generation;
    TaskAuthority(Supplier<String> policy, java.util.function.LongSupplier nextRevision) {
        this.policy = policy; this.nextRevision = nextRevision;
        observed = policy.get(); invalidate();
    }
    void invalidate() { generation = nextRevision.getAsLong(); }
    long generation() {
        String current = policy.get();
        if (!Objects.equals(observed, current)) { invalidate(); observed = current; }
        return generation;
    }
}

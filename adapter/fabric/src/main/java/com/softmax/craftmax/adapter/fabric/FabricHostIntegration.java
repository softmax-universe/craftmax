package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.CraftmaxHostSpi;
import java.util.Objects;
import java.util.ServiceLoader;

/** Server-owned integration registration. No hot swapping: policy changes cannot reauthorize
 * already admitted work. Explicit registration takes precedence over service discovery.
 */
public final class FabricHostIntegration {
    private static final Registry REGISTRY = new Registry();
    private FabricHostIntegration() {}
    public static void register(CraftmaxHostSpi policies) { REGISTRY.register(policies); }
    static CraftmaxHostSpi resolve(CraftmaxHostSpi reference) {
        return REGISTRY.resolve(reference, FabricHostProvider.class.getClassLoader());
    }
    static final class Registry {
        private CraftmaxHostSpi registered;
        private boolean frozen;
        synchronized void register(CraftmaxHostSpi policies) {
            Objects.requireNonNull(policies, "policies");
            if (frozen || registered != null) throw new IllegalStateException("CraftMax host policies already registered or started");
            registered = policies;
        }
        synchronized CraftmaxHostSpi resolve(CraftmaxHostSpi reference, ClassLoader loader) {
            if (frozen) throw new IllegalStateException("CraftMax host policies already resolved");
            frozen = true;
            if (registered != null) return registered;
            var providers = ServiceLoader.load(FabricHostProvider.class, loader).iterator();
            if (!providers.hasNext()) return Objects.requireNonNull(reference);
            CraftmaxHostSpi policies = Objects.requireNonNull(providers.next().policies(), "provider policies");
            if (providers.hasNext()) throw new IllegalStateException("Multiple CraftMax host providers: register one explicitly");
            return policies;
        }
    }
}

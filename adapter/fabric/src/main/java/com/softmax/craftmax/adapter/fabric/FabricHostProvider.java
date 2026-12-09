package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.CraftmaxHostSpi;

/** ServiceLoader entry point for a server mod. Evaluated once before the endpoint starts.
 * Register exactly one provider, or use FabricHostIntegration.register before SERVER_STARTED.
 * The bundle replaces the reference policies; omitted hooks retain core fail-closed defaults.
 */
public interface FabricHostProvider {
    CraftmaxHostSpi policies();
}

package com.softmax.craftmax.adapter.paper;

import static org.mockito.Mockito.*;
import io.papermc.paper.registry.RegistryAccess;
import org.bukkit.Registry;
import org.bukkit.attribute.Attribute;

/** Minimal Paper registry bootstrap for API-only Mockito tests (no server). */
final class PaperAttributes {
    private static boolean ready;
    static synchronized void initialize() {
        if (ready) return;
        try (var access = mockStatic(RegistryAccess.class)) {
            RegistryAccess provider = mock(RegistryAccess.class, call -> {
                if (!call.getMethod().getName().equals("getRegistry")) return null;
                boolean attributes = call.getArgument(0) == io.papermc.paper.registry.RegistryKey.ATTRIBUTE;
                return mock(Registry.class, lookup -> {
                    if (attributes && (lookup.getMethod().getName().equals("get") || lookup.getMethod().getName().equals("getOrThrow"))) return mock(Attribute.class);
                    return org.mockito.Answers.RETURNS_DEFAULTS.answer(lookup);
                });
            });
            access.when(RegistryAccess::registryAccess).thenReturn(provider);
            // Forces both Registry and Attribute initialization under the provider.
            org.junit.jupiter.api.Assertions.assertNotNull(Attribute.SCALE);
        }
        ready = true;
    }
}

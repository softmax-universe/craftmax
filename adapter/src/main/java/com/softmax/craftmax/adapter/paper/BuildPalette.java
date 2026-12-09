package com.softmax.craftmax.adapter.paper;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.Collections;
import java.util.EnumSet;
import java.util.Set;
import org.bukkit.Material;

/** Full-cube build policy shared as data with the pure reference validator. */
final class BuildPalette {
    static final Set<Material> BLOCKS = load();

    private static Set<Material> load() {
        try (var in = BuildPalette.class.getResourceAsStream("/build-palette.json")) {
            if (in == null) throw new IOException("missing build palette");
            var data = new ObjectMapper().readTree(in);
            if (data.path("version").asInt() != 1 || !data.path("blocks").isObject())
                throw new IOException("invalid build palette");
            var blocks = EnumSet.noneOf(Material.class);
            var names = data.get("blocks").fieldNames();
            while (names.hasNext()) {
                String name = names.next();
                Material material = Material.matchMaterial(name);
                if (material == null || !blocks.add(material))
                    throw new IOException("invalid/duplicate build material: " + name);
            }
            if (blocks.isEmpty()) throw new IOException("empty build palette");
            return Collections.unmodifiableSet(blocks);
        } catch (IOException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    static boolean allows(Material material) { return BLOCKS.contains(material); }
    private BuildPalette() {}
}

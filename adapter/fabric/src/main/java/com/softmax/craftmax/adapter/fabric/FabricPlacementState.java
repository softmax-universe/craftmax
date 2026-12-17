package com.softmax.craftmax.adapter.fabric;

import java.util.HashSet;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;

/** Strict single-cell block properties, never command syntax or block-entity NBT. */
final class FabricPlacementState {
    private FabricPlacementState() {}

    static BlockState apply(BlockState base, Object value) {
        if (value == null) return base;
        if (!(value instanceof String text) || text.isEmpty() || text.length() > 512)
            throw new IllegalArgumentException("invalid state");
        int bracket = text.indexOf('[');
        if (bracket < 0 || !text.endsWith("]")) throw new IllegalArgumentException("expected properties");
        String block = text.substring(0, bracket);
        if (!block.isEmpty() && !block.equals(BuiltInRegistries.BLOCK.getKey(base.getBlock()).toString()))
            throw new IllegalArgumentException("state block mismatch");
        String properties = text.substring(bracket + 1, text.length() - 1);
        if (properties.isEmpty()) throw new IllegalArgumentException("empty properties");
        var seen = new HashSet<String>();
        for (String entry : properties.split(",", -1)) {
            String[] pair = entry.split("=", -1);
            if (pair.length != 2 || !pair[0].matches("[a-z0-9_]+") || !pair[1].matches("[a-z0-9_]+")
                || !seen.add(pair[0])) throw new IllegalArgumentException("invalid property");
            Property<?> property = base.getBlock().getStateDefinition().getProperty(pair[0]);
            if (property == null) throw new IllegalArgumentException("unknown property");
            base = set(base, property, pair[1]);
        }
        return base;
    }

    private static <T extends Comparable<T>> BlockState set(BlockState base, Property<T> property, String value) {
        return base.setValue(property, property.getValue(value).orElseThrow(() -> new IllegalArgumentException("invalid value")));
    }
}

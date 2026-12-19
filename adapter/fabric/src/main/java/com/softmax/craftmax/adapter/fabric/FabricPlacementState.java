package com.softmax.craftmax.adapter.fabric;

import java.util.HashSet;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;

/** Strict single-cell block properties, never command syntax or block-entity NBT. */
final class FabricPlacementState {
    private FabricPlacementState() {}

    /** Semantic orientation is resolved before explicit non-facing properties. */
    static BlockState resolve(BlockState base, com.softmax.craftmax.adapter.core.Action a) {
        if (a.args().containsKey("orient")) {
            Object value = a.args().get("orient");
            if (!(value instanceof java.util.Map<?,?> orient) || orient.size() != 1)
                throw new IllegalArgumentException("invalid orient");
            if (a.args().get("state") instanceof String text && text.contains("facing="))
                throw new IllegalArgumentException("orient conflicts with facing");
            net.minecraft.core.Direction direction;
            if (orient.containsKey("ascend")) {
                if (!(base.getBlock() instanceof net.minecraft.world.level.block.StairBlock)
                    || !(orient.get("ascend") instanceof String name))
                    throw new IllegalArgumentException("ascend requires stairs");
                direction = switch (name) {
                    case "north" -> net.minecraft.core.Direction.NORTH;
                    case "south" -> net.minecraft.core.Direction.SOUTH;
                    case "east" -> net.minecraft.core.Direction.EAST;
                    case "west" -> net.minecraft.core.Direction.WEST;
                    default -> throw new IllegalArgumentException("invalid ascend");
                };
            } else {
                boolean toward = orient.containsKey("face_toward");
                if (!toward && !orient.containsKey("face_away_from")) throw new IllegalArgumentException("invalid orient");
                Object ref = orient.get(toward ? "face_toward" : "face_away_from");
                if (!(ref instanceof java.util.Map<?,?> pos) || pos.size() != 3)
                    throw new IllegalArgumentException("invalid orient position");
                long x = coordinate(pos.get("x"), -30000000, 30000000);
                coordinate(pos.get("y"), -2048, 2047);
                long z = coordinate(pos.get("z"), -30000000, 30000000);
                long dx = x - FabricBody.at(a).getX(), dz = z - FabricBody.at(a).getZ();
                if (dx == 0 && dz == 0) throw new IllegalArgumentException("zero horizontal delta");
                // Dominant axis, X wins ties. Y is intentionally ignored.
                direction = Math.abs(dx) >= Math.abs(dz)
                    ? (dx > 0 ? net.minecraft.core.Direction.EAST : net.minecraft.core.Direction.WEST)
                    : (dz > 0 ? net.minecraft.core.Direction.SOUTH : net.minecraft.core.Direction.NORTH);
                if (!toward) direction = direction.getOpposite();
            }
            var facing = net.minecraft.world.level.block.state.properties.BlockStateProperties.HORIZONTAL_FACING;
            if (!base.hasProperty(facing)) throw new IllegalArgumentException("horizontal facing required");
            base = base.setValue(facing, direction);
        }
        return apply(base, a.args().get("state"));
    }

    private static long coordinate(Object value, long low, long high) {
        if (!(value instanceof Number n) || !Double.isFinite(n.doubleValue())
            || n.doubleValue() != n.longValue() || n.longValue() < low || n.longValue() > high)
            throw new IllegalArgumentException("invalid coordinate");
        return n.longValue();
    }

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

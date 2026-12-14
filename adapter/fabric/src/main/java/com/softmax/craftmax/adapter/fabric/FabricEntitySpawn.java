package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.Function;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntitySpawnReason;
import net.minecraft.world.level.block.state.BlockState;

/** Bounded {@code mc.spawn_entity}: allowlisted passive/ambient animals only, grounded, claimed and near the helper. */
final class FabricEntitySpawn {
    static final Set<String> ALLOWED = Set.of("sheep","cow","pig","chicken","rabbit","horse","donkey","turtle","fox","cat",
        "wolf","parrot","bee","axolotl","goat","camel","llama","dolphin","frog");
    private static final Set<String> AQUATIC = Set.of("dolphin","axolotl","turtle");
    static final int MAX_COUNT = 8, RADIUS = 64, VERTICAL = 32;
    private FabricEntitySpawn() {}

    static Result spawn(FabricBody body, Action a) { return spawn(body, a, factoryFor(body)); }

    static Result spawn(FabricBody body, Action a, Function<String, Entity> factory) {
        long generation = body.generation(); Object session = body.runtime.connection;
        Map<String, Object> args = a.args();
        if (!(args.get("entity") instanceof String name) || !ALLOWED.contains(name)) return Result.rejected("bad_args", "entity not in passive-animal allowlist");
        if (!(args.get("count") instanceof Integer count) || count < 1 || count > MAX_COUNT) return Result.rejected("bad_args", "count must be 1..8");
        if (!(args.get("x") instanceof Integer x) || !(args.get("y") instanceof Integer y) || !(args.get("z") instanceof Integer z)) return Result.rejected("bad_args", "x,y,z required");
        BlockPos pos = new BlockPos(x, y, z);
        var level = body.level();
        if (!level.isInWorldBounds(pos) || !level.hasChunkAt(pos) || !body.claimed(pos) || !body.nativeInteraction(pos)) return Result.rejected("not_in_claim", "outside claim or native protection");
        var at = body.entity.blockPosition();
        if (Math.abs((long)x - at.getX()) > RADIUS || Math.abs((long)z - at.getZ()) > RADIUS || Math.abs((long)y - at.getY()) > VERTICAL) return Result.rejected("not_in_claim", "outside sandbox radius");
        if (!grounded(body, pos, AQUATIC.contains(name))) return Result.rejected("blocked", "target is not a free grounded cell");
        List<Map<String, Object>> spawned = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            Entity e = factory.apply(name);
            if (e == null) break;
            e.snapTo(x + .5, y, z + .5);
            if (!level.noCollision(e, e.getBoundingBox())) break;
            if (!body.custody(generation, session) || body.level() != level) break;
            if (!level.addFreshEntity(e)) break;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("entity", "e_" + e.getUUID()); row.put("kind", name); row.put("pos", Map.of("x", x + .5, "y", y, "z", z + .5));
            spawned.add(row);
        }
        if (spawned.isEmpty()) return Result.rejected("blocked", "spawn refused");
        return new Result("done", "spawned", "", Map.of("spawned", spawned));
    }

    static boolean grounded(FabricBody body, BlockPos pos, boolean aquatic) {
        var level = body.level();
        BlockState feet = level.getBlockState(pos), head = level.getBlockState(pos.above()), floor = level.getBlockState(pos.below());
        boolean waterFeet = feet.getFluidState().getType() == net.minecraft.world.level.material.Fluids.WATER;
        boolean waterHead = head.getFluidState().getType() == net.minecraft.world.level.material.Fluids.WATER;
        boolean freeFeet = feet.getCollisionShape(level, pos).isEmpty() && (feet.getFluidState().isEmpty() || aquatic && waterFeet);
        boolean freeHead = head.getCollisionShape(level, pos.above()).isEmpty() && (head.getFluidState().isEmpty() || aquatic && waterHead);
        boolean supported = floor.isFaceSturdy(level, pos.below(), Direction.UP) || aquatic && waterFeet;
        return freeFeet && freeHead && supported;
    }

    private static Function<String, Entity> factoryFor(FabricBody body) {
        return name -> {
            var type = BuiltInRegistries.ENTITY_TYPE.getValue(Identifier.parse("minecraft:" + name));
            return type == null ? null : type.create(body.level(), EntitySpawnReason.COMMAND);
        };
    }
}

package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import net.minecraft.core.BlockPos;

/** Host-ticked connected mining. No remote scan, chunk load, instant dig or protection bypass. */
final class FabricVeinWork {
    private final FabricBody body;
    private final Action action;
    private final BlockPos origin;
    private final int radius, max;
    private final ArrayDeque<BlockPos> pending = new ArrayDeque<>();
    private final Set<BlockPos> seen = new HashSet<>();
    private final List<Object> changed = new ArrayList<>();
    private String kind;
    private int mined;
    private BlockWork dig;
    private BlockPos current;
    private boolean cancelled;
    FabricVeinWork(FabricBody body, Action action) {
        this.body = body; this.action = action; origin = FabricBody.at(action);
        radius = Math.max(0, Math.min(FabricSurvival.VEIN_RADIUS, ((Number)action.args().getOrDefault("radius", 8)).intValue()));
        max = Math.max(1, Math.min(FabricSurvival.VEIN_MAX, ((Number)action.args().getOrDefault("max", 64)).intValue()));
        pending.add(origin); seen.add(origin);
    }
    boolean matches(Action candidate) { return action == candidate; }
    Map<String,Object> evidence() { return Map.of("changed", List.copyOf(changed)); }
    void cancel() { cancelled = true; if (dig != null) dig.cancel(); }
    private Action digAt(BlockPos p) {
        var args = new LinkedHashMap<String,Object>(FabricBody.pos(p));
        if (kind != null) args.put("expectedBlock", kind);
        return new Action(action.id(), "mc.dig", action.body(), action.deadlineS(), args, action.delegation());
    }
    Result tick(long now, BooleanSupplier active) {
        body.runtime.assertThread();
        BooleanSupplier live = () -> !cancelled && active.getAsBoolean();
        if (!live.getAsBoolean()) return null;
        if (dig == null) {
            while (!pending.isEmpty()) {
                BlockPos p = pending.removeFirst();
                // Check loadedness and authority before reading any material.
                if (!body.level().isInWorldBounds(p) || !body.level().hasChunkAt(p) || !body.claimed(p)) continue;
                String gate = body.access(p);
                if (!live.getAsBoolean()) return null;
                if (gate != null) { if (p.equals(origin)) return finish(gate); else continue; }
                String block = FabricBody.blockId(body.level().getBlockState(p));
                if (kind == null) kind = (String)action.args().getOrDefault("expectedBlock", block);
                if (!kind.equals(block)) continue;
                Action child = digAt(p);
                gate = body.check(child, null);
                if (!live.getAsBoolean()) return null;
                if (gate != null) return finish(gate);
                current = p; dig = new BlockWork(body, child, now); break;
            }
            if (dig == null) return finish(null);
        }
        Result result = dig.tick(now, live);
        if (result == null || !live.getAsBoolean()) return null;
        dig = null;
        if (!result.status().equals("done")) return finish(result.code());
        if (result.evidence().get("changed") instanceof List<?> rows) changed.addAll(rows);
        if (++mined >= max) return finish(null);
        // 26-neighbour BFS, expanded only after a confirmed dig. Hidden cells are not read.
        for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) for (int z=-1;z<=1;z++) {
            BlockPos n = current.offset(x,y,z);
            if (Math.max(Math.abs(n.getX()-origin.getX()), Math.max(Math.abs(n.getY()-origin.getY()),Math.abs(n.getZ()-origin.getZ()))) <= radius && seen.add(n)) pending.addLast(n);
        }
        return null;
    }
    private Result finish(String why) {
        if (why == null && changed.isEmpty()) why = "none_found";
        if (why != null) return new Result("failed", "interrupted", why, Map.of("changed", List.copyOf(changed)));
        var evidence = new LinkedHashMap<String,Object>(); evidence.put("changed", List.copyOf(changed)); evidence.put("held", body.held());
        return new Result("done", "vein_mined", "", evidence);
    }
}

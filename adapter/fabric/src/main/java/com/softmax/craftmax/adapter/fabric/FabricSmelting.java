package com.softmax.craftmax.adapter.fabric;

import com.softmax.craftmax.adapter.core.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.item.crafting.*;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.entity.FurnaceBlockEntity;

/** Detached timed furnace transaction. Automatically selects carried coal/charcoal, never
 * borrows shared furnace slots or gathers materials implicitly. Stop leaves no partial batch. */
final class FabricSmelting implements RecipeWork.Port {
    private final FabricBody body;
    private final FabricCargo cargo;
    FabricSmelting(FabricBody body) { this(body, body.cargo); }
    FabricSmelting(FabricBody body, FabricCargo cargo) { this.body = body; this.cargo = cargo; }
    public RecipeWork start(Action action) { return new Job(action); }

    record Plan(ItemStack[] slots, String refusal) {}
    static Plan plan(ItemStack[] before, ItemStack input, ItemStack output, int count) {
        ItemStack[] next = Arrays.stream(before).map(ItemStack::copy).toArray(ItemStack[]::new);
        int needed = count;
        for (ItemStack stack : next) if (ItemStack.isSameItemSameComponents(stack, input)) {
            int n = Math.min(needed, stack.getCount()); stack.shrink(n); needed -= n;
        }
        if (needed != 0) return new Plan(null, "missing_materials");
        // Coal and charcoal each cook eight items in an ordinary furnace. Consume fuel
        // after ingredients so an input that is itself fuel cannot be spent twice.
        int fuel = (count + 7) / 8;
        for (ItemStack stack : next) if (stack.is(Items.COAL) || stack.is(Items.CHARCOAL)) {
            int n = Math.min(fuel, stack.getCount()); stack.shrink(n); fuel -= n;
        }
        if (fuel != 0) return new Plan(null, "missing_materials");
        int produced = Math.multiplyExact(output.getCount(), count);
        if (produced < 1 || produced > 64 || FabricCargo.insert(next, output, produced) != produced)
            return new Plan(null, "inventory_full");
        return new Plan(next, null);
    }

    private final class Job implements RecipeWork {
        final Action action;
        BlockPos station;
        BlockState state;
        FurnaceBlockEntity furnace;
        ServerPlayer owner;
        ItemStack[] before;
        ItemStack output;
        Plan plan;
        int count, ticks;
        long until;
        boolean cancelled;
        Job(Action action) { this.action = action; }
        private Result refused(String code) { return Result.rejected(code, "smelting rule refused"); }
        private Result interrupted() { return new Result("failed", "interrupted", "smelting context changed", Map.of()); }
        private boolean idle() {
            if (body.access(station) != null || !body.level().getBlockState(station).equals(state)
                || body.level().getBlockEntity(station) != furnace || state.getValue(net.minecraft.world.level.block.state.properties.BlockStateProperties.LIT)) return false;
            return !furnace.isLocked() && furnace.isEmpty();
        }
        private boolean unchanged(BooleanSupplier active) {
            return !cancelled && active.getAsBoolean() && body.workRefusal() == null && body.owner() == owner
                && cargo.matches(before) && idle() && active.getAsBoolean();
        }
        public Result tick(long now, BooleanSupplier active) {
            body.runtime.assertThread();
            if (cancelled || !active.getAsBoolean()) return interrupted();
            String gate = body.workRefusal(); if (gate != null) return refused(gate);
            if (plan == null) {
                if (!action.op().equals("mc.smelt")) return refused("unsupported");
                count = ((Number)action.args().get("count")).intValue();
                if (count < 1 || count > 64) return refused("missing_materials");
                before = cargo.snapshot(); owner = body.owner();
                int slot = FabricCargo.select(before, (String)action.args().get("item"));
                if (slot < 0) return refused("missing_materials");
                var input = new SingleRecipeInput(before[slot].copyWithCount(1));
                var recipe = body.runtime.server.getRecipeManager().getRecipeFor(RecipeType.SMELTING, input, body.level());
                if (recipe.isEmpty() || !recipe.get().id().identifier().getNamespace().equals("minecraft")
                    || recipe.get().value().cookingTime() != 200) return refused("missing_materials");
                output = recipe.get().value().assemble(input);
                if (output.isEmpty()) return refused("missing_materials");
                plan = plan(before, input.item(), output, count);
                if (plan.refusal() != null) return refused(plan.refusal());
                // Bounded, loaded/claimed/reachable workstation discovery; no chunk loads.
                BlockPos origin = body.entity.blockPosition();
                for (BlockPos p : BlockPos.betweenClosed(origin.offset(-4,-4,-4), origin.offset(4,4,4))) {
                    if (body.access(p) != null || !active.getAsBoolean()) continue;
                    if (!body.level().getBlockState(p).is(Blocks.FURNACE)) continue;
                    if (!(body.level().getBlockEntity(p) instanceof FurnaceBlockEntity f)) continue;
                    station = p.immutable(); state = body.level().getBlockState(p); furnace = f;
                    if (idle()) break;
                    station = null;
                }
                if (station == null) return refused("no_workstation");
                if (!unchanged(active) || !body.useAllowed(station, Direction.UP) || !unchanged(active)) return interrupted();
                ticks = Math.multiplyExact(recipe.get().value().cookingTime(), count);
                until = now + ticks * 50L;
                return null;
            }
            if (!unchanged(active)) return interrupted();
            if (--ticks > 0 || now < until) return null;
            if (!body.useAllowed(station, Direction.UP) || !unchanged(active)) return interrupted();
            cargo.write(plan.slots());
            return new Result("done", "smelted", "", Map.of("item", FabricBody.itemId(output), "count", output.getCount() * count));
        }
        public void cancel() { cancelled = true; }
    }
}

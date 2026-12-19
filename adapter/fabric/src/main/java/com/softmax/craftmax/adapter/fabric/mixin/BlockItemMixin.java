package com.softmax.craftmax.adapter.fabric.mixin;

import com.softmax.craftmax.adapter.fabric.CraftmaxFabric;
import net.minecraft.core.BlockPos;
import net.minecraft.world.item.BlockItem;
import net.minecraft.world.item.context.BlockPlaceContext;
import net.minecraft.world.level.block.state.BlockState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Observes only: a successful BlockItem placement by a human player; never alters the result. */
@Mixin(BlockItem.class)
abstract class BlockItemMixin {
    @Unique private BlockState craftmaxBefore;

    @Inject(method = "placeBlock", at = @At("HEAD"))
    private void craftmaxBefore(BlockPlaceContext context, BlockState placed, CallbackInfoReturnable<Boolean> result) {
        craftmaxBefore = context.getPlayer() == null ? null : context.getLevel().getBlockState(context.getClickedPos());
    }

    @Inject(method = "placeBlock", at = @At("RETURN"))
    private void craftmaxAfter(BlockPlaceContext context, BlockState placed, CallbackInfoReturnable<Boolean> result) {
        BlockState before = craftmaxBefore; craftmaxBefore = null;
        if (before == null || !result.getReturnValueZ()) return;
        BlockPos pos = context.getClickedPos();
        CraftmaxFabric.playerEdit(context.getPlayer(), context.getLevel(), pos, before, context.getLevel().getBlockState(pos));
    }
}

package com.softmax.craftmax.adapter.fabric.mixin;

import net.minecraft.world.entity.animal.allay.Allay;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Only tagged CraftMax bodies: other mods' and wild Allays retain vanilla behavior. */
@Mixin(Allay.class)
abstract class AllayMixin {
    private boolean craftmaxBody() { return ((Allay)(Object)this).entityTags().contains("craftmax.helper"); }
    @Inject(method = "equipmentHasChanged", at = @At("HEAD"), cancellable = true)
    private void syncCounts(net.minecraft.world.item.ItemStack before, net.minecraft.world.item.ItemStack after, CallbackInfoReturnable<Boolean> result) {
        // Vanilla Allays compare only the offered item type; helper inventory counts
        // are real equipment and must be observable by unmodified tracking clients.
        if (craftmaxBody()) result.setReturnValue(!net.minecraft.world.item.ItemStack.matches(before,after));
    }
    @Inject(method = "canPickUpLoot", at = @At("HEAD"), cancellable = true)
    private void noPickup(CallbackInfoReturnable<Boolean> result) {
        if (craftmaxBody()) result.setReturnValue(false);
    }
    @Inject(method = "mobInteract", at = @At("HEAD"), cancellable = true)
    private void noInteraction(Player player, InteractionHand hand, CallbackInfoReturnable<InteractionResult> result) {
        if (craftmaxBody()) result.setReturnValue(InteractionResult.FAIL);
    }
}

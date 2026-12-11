package com.softmax.craftmax.adapter.fabric.mixin;

import net.minecraft.commands.ParseBox;
import com.softmax.craftmax.adapter.fabric.CraftmaxFabric;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Helper names are not vanilla player targets. Leave every other command untouched. */
@Mixin(Commands.class)
abstract class CommandsMixin {
    @Inject(method = "performCommand", at = @At("HEAD"), cancellable = true)
    private static void helperWhisper(CommandSourceStack source, ParseBox.Result parsed, String command, CallbackInfo result) {
        if (CraftmaxFabric.routeWhisper(source,command)) result.cancel();
    }
}

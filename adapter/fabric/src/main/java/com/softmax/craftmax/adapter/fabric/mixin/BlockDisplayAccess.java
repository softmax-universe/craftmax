package com.softmax.craftmax.adapter.fabric.mixin;

import net.minecraft.world.entity.Display;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Invoker;

@Mixin(Display.BlockDisplay.class)
public interface BlockDisplayAccess {
    @Invoker("setBlockState") void craftmax$block(net.minecraft.world.level.block.state.BlockState value);
}

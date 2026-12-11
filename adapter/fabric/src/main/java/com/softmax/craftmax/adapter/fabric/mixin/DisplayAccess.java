package com.softmax.craftmax.adapter.fabric.mixin;

import net.minecraft.world.entity.Display;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Invoker;

@Mixin(Display.class)
public interface DisplayAccess {
    @Invoker("setBillboardConstraints") void craftmax$billboard(Display.BillboardConstraints value);
    @Invoker("setTransformation") void craftmax$transform(com.mojang.math.Transformation value);
    @Invoker("setViewRange") void craftmax$viewRange(float value);
    @Invoker("setPosRotInterpolationDuration") void craftmax$positionInterpolation(int value);
}

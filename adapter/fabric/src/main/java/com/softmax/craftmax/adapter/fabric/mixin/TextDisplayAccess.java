package com.softmax.craftmax.adapter.fabric.mixin;

import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.Display;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Invoker;

@Mixin(Display.TextDisplay.class)
public interface TextDisplayAccess {
    @Invoker("setText") void craftmax$text(Component value);
    @Invoker("setBackgroundColor") void craftmax$background(int value);
    @Invoker("setLineWidth") void craftmax$lineWidth(int value);
    @Invoker("setFlags") void craftmax$flags(byte value);
}

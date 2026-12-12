package com.softmax.craftmax.adapter.fabric;

import java.lang.reflect.Modifier;
import java.util.Arrays;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.commands.Commands;
import net.minecraft.commands.ParseBox;
import org.junit.jupiter.api.Test;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import static org.junit.jupiter.api.Assertions.*;

/** Compilation alone does not apply mixins; catch native command signature drift. */
class CommandMixinSignatureTest {
    @Test void whisperHookMatchesNativeCommandEntryPoint() throws Exception {
        var nativeMethod = Commands.class.getDeclaredMethod("performCommand",
                CommandSourceStack.class, ParseBox.Result.class, String.class);
        var mixin = Class.forName("com.softmax.craftmax.adapter.fabric.mixin.CommandsMixin");
        var hook = mixin.getDeclaredMethod("helperWhisper", CommandSourceStack.class,
                ParseBox.Result.class, String.class, CallbackInfo.class);
        assertEquals(Modifier.isStatic(nativeMethod.getModifiers()), Modifier.isStatic(hook.getModifiers()));
        assertArrayEquals(nativeMethod.getParameterTypes(),
                Arrays.copyOf(hook.getParameterTypes(), hook.getParameterCount() - 1));
        assertEquals(void.class, hook.getReturnType());
    }
}

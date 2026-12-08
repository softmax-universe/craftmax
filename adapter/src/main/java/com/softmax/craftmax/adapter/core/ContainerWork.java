package com.softmax.craftmax.adapter.core;

import java.util.Set;
import java.util.function.BooleanSupplier;

/** Host commits a bounded transfer on the server thread after protection callbacks. */
public final class ContainerWork {
    private ContainerWork() {}
    public static boolean supports(String op) {
        return Set.of("mc.take", "mc.store", "mc.give", "mc.view_container", "mc.pickup").contains(op);
    }
    public interface Port {
        String check(Action action);
        Result commit(Action action, BooleanSupplier active);
    }
}

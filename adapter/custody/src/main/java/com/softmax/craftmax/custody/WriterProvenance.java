package com.softmax.craftmax.custody;

import java.lang.StackWalker.StackFrame;
import java.util.*;

/**
 * Validate the whole call path from the injected boundary to an exact commit
 * anchor. A thread-local permit alone is insufficient: Bukkit callbacks execute
 * synchronously on the very same thread. Class identity includes the loader.
 */
final class WriterProvenance implements CustodyLedger.WriterCheck {
    private static final StackWalker WALKER = StackWalker.getInstance(Set.of(
        StackWalker.Option.RETAIN_CLASS_REFERENCE, StackWalker.Option.SHOW_HIDDEN_FRAMES,
        StackWalker.Option.SHOW_REFLECT_FRAMES));
    private final Class<?> anchorClass;
    private final String anchorMethod, anchorDescriptor;
    private final Set<Class<?>> nativeClasses;
    WriterProvenance(Class<?> anchorClass, String anchorMethod, String anchorDescriptor,
                     Collection<Class<?>> nativeClasses) {
        this.anchorClass = Objects.requireNonNull(anchorClass);
        this.anchorMethod = Objects.requireNonNull(anchorMethod);
        this.anchorDescriptor = Objects.requireNonNull(anchorDescriptor);
        this.nativeClasses = Set.copyOf(nativeClasses);
    }
    @Override public boolean authorized() {
        return WALKER.walk(frames -> {
            Iterator<StackFrame> cursor = frames.iterator();
            boolean sawBoundary = false;
            while (cursor.hasNext()) {
                StackFrame frame = cursor.next(); Class<?> type = frame.getDeclaringClass();
                if (!sawBoundary) {
                    if (type == BoundaryHooks.class && (frame.getMethodName().equals("before")
                            || frame.getMethodName().equals("beforeField")
                            || frame.getMethodName().equals("semantic")
                            || frame.getMethodName().equals("targetedSemantic"))) sawBoundary = true;
                    continue;
                }
                if (type == anchorClass && frame.getMethodName().equals(anchorMethod)
                        && frame.getDescriptor().equals(anchorDescriptor)) return true;
                if (type == BoundaryHooks.class) continue; // static/reflection/outlined array bridge
                // JDK internals may invoke the native commit, but any plugin or
                // adapter callback on that path still appears as its own frame.
                if (type.getClassLoader() == null && type.getModule() == Object.class.getModule()) continue;
                if (!nativeClasses.contains(type)) return false;
            }
            return false;
        });
    }
}

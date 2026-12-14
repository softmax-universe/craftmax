package com.softmax.craftmax.custody;

import java.lang.StackWalker.StackFrame;
import java.util.*;

/**
 * Exact boundary-to-private-anchor paths, in innermost-first order. No package,
 * class-wide or bootstrap-module exemption is implied. This checks provenance,
 * not native operation footprints or completeness of an admission binding.
 */
final class ExactWriterProvenance implements CustodyLedger.WriterCheck {
    record Frame(Class<?> owner, String method, String descriptor) {
        Frame {
            Objects.requireNonNull(owner);
            Objects.requireNonNull(method);
            Objects.requireNonNull(descriptor);
            if (method.isEmpty() || !descriptor.startsWith("("))
                throw new IllegalArgumentException("exact method coordinate required");
        }
        boolean matches(StackFrame frame) {
            return owner == frame.getDeclaringClass() && method.equals(frame.getMethodName())
                && descriptor.equals(frame.getDescriptor());
        }
    }
    private static final StackWalker WALKER = StackWalker.getInstance(Set.of(
        StackWalker.Option.RETAIN_CLASS_REFERENCE, StackWalker.Option.SHOW_HIDDEN_FRAMES,
        StackWalker.Option.SHOW_REFLECT_FRAMES));
    private final List<List<Frame>> paths;

    ExactWriterProvenance(Collection<? extends List<Frame>> paths) {
        Objects.requireNonNull(paths);
        if (paths.isEmpty() || paths.size() > 256)
            throw new IllegalArgumentException("bounded nonempty writer paths required");
        List<List<Frame>> copy = new ArrayList<>();
        for (List<Frame> path : paths) {
            if (path.isEmpty() || path.size() > 128)
                throw new IllegalArgumentException("bounded nonempty writer path required");
            List<Frame> frozen = List.copyOf(path);
            Frame anchor = frozen.getLast();
            // A callback-taking transaction/session wrapper is not an anchor.
            // Require the actual private mutation method rather than an arbitrary
            // caller-selected public entry. Reflecting metadata executes no code.
            boolean privateAnchor = Arrays.stream(anchor.owner().getDeclaredMethods()).anyMatch(method ->
                method.getName().equals(anchor.method())
                && java.lang.invoke.MethodType.methodType(method.getReturnType(), method.getParameterTypes())
                    .descriptorString().equals(anchor.descriptor())
                && java.lang.reflect.Modifier.isPrivate(method.getModifiers()));
            if (!privateAnchor) throw new IllegalArgumentException("exact private writer anchor required");
            copy.add(frozen);
        }
        this.paths = List.copyOf(copy);
    }

    @Override public boolean authorized() {
        return WALKER.walk(frames -> {
            Iterator<StackFrame> cursor = frames.iterator();
            boolean boundary = false;
            while (cursor.hasNext()) {
                StackFrame frame = cursor.next();
                if (frame.getDeclaringClass() == BoundaryHooks.class && isBoundary(frame)) {
                    boundary = true;
                    break;
                }
            }
            if (!boundary) return false;
            List<List<Frame>> candidates = new ArrayList<>(paths);
            int position = 0;
            while (cursor.hasNext() && !candidates.isEmpty()) {
                StackFrame frame = cursor.next();
                int index = position++;
                candidates.removeIf(path -> !path.get(index).matches(frame));
                for (List<Frame> path : candidates) if (path.size() == position) return true;
            }
            return false;
        });
    }

    private static boolean isBoundary(StackFrame frame) {
        String name = frame.getMethodName(), descriptor = frame.getDescriptor();
        return (name.equals("before") && descriptor.equals("(Ljava/lang/Object;Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;"))
            || (name.equals("beforeField") && descriptor.equals("(Ljava/lang/Object;Ljava/lang/Class;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;"))
            || (name.equals("semantic") && descriptor.equals("(Ljava/lang/String;)Ljava/lang/Object;"))
            || (name.equals("targetedSemantic") && descriptor.equals("([Ljava/lang/Object;Ljava/lang/String;)Ljava/lang/Object;"));
    }
}

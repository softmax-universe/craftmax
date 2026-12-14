package com.softmax.craftmax.custody;

import java.io.*;
import java.util.*;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.Opcodes;

/** Resolve verifier frame joins from bytes, without defining server/plugin classes. */
final class BytecodeHierarchy {
    private record Shape(String parent, List<String> interfaces, boolean isInterface) {}
    private final ClassLoader loader;
    private final Map<String, Shape> shapes = new HashMap<>();
    BytecodeHierarchy(ClassLoader loader, byte[] current) {
        this.loader = loader;
        ClassReader reader = new ClassReader(current);
        shapes.put(reader.getClassName(), shape(reader));
    }
    String common(String left, String right) {
        if (left.equals(right)) return left;
        if (assignable(left, right)) return left;
        if (assignable(right, left)) return right;
        if (left.startsWith("[") && right.startsWith("[")) {
            String a = component(left), b = component(right);
            if (referenceComponent(left) && referenceComponent(right)) {
                String component = common(a, b);
                return "[" + (component.startsWith("[") ? component : "L" + component + ";");
            }
            return "java/lang/Object";
        }
        if (left.startsWith("[") || right.startsWith("[")) return "java/lang/Object";
        if (get(left).isInterface() || get(right).isInterface()) return "java/lang/Object";
        String parent = get(left).parent();
        while (parent != null) {
            if (assignable(parent, right)) return parent;
            parent = get(parent).parent();
        }
        throw new IllegalArgumentException("invalid class hierarchy: " + left + ", " + right);
    }
    private boolean assignable(String target, String value) {
        if (target.equals(value) || target.equals("java/lang/Object")) return true;
        if (value.startsWith("[")) {
            if (target.equals("java/lang/Cloneable") || target.equals("java/io/Serializable")) return true;
            return target.startsWith("[") && referenceComponent(target) && referenceComponent(value)
                && assignable(component(target), component(value));
        }
        if (target.startsWith("[")) return false;
        ArrayDeque<String> pending = new ArrayDeque<>(); Set<String> seen = new HashSet<>();
        pending.add(value);
        while (!pending.isEmpty()) {
            String name = pending.removeFirst();
            if (!seen.add(name)) continue;
            if (target.equals(name)) return true;
            Shape shape = get(name);
            if (shape.parent() != null) pending.add(shape.parent());
            pending.addAll(shape.interfaces());
        }
        return false;
    }
    private Shape get(String name) {
        Shape cached = shapes.get(name); if (cached != null) return cached;
        try (InputStream in = resource(name + ".class")) {
            if (in == null) throw new IllegalArgumentException("class bytes unavailable for frame join: " + name);
            Shape shape = shape(new ClassReader(in)); shapes.put(name, shape); return shape;
        } catch (IOException e) { throw new IllegalArgumentException("cannot read hierarchy " + name, e); }
    }
    private InputStream resource(String path) {
        // Bukkit's plugin resource lookup is intentionally jar-local. Class
        // resolution still delegates to its parents, so resource lookup must
        // walk that same ancestry without defining any of those classes.
        for (ClassLoader current = loader; current != null; current = current.getParent()) {
            InputStream in = current.getResourceAsStream(path);
            if (in != null) return in;
        }
        InputStream bootstrap = Object.class.getResourceAsStream("/" + path);
        return bootstrap != null ? bootstrap : ClassLoader.getSystemResourceAsStream(path);
    }
    private static Shape shape(ClassReader reader) {
        return new Shape(reader.getSuperName(), List.of(reader.getInterfaces()), (reader.getAccess() & Opcodes.ACC_INTERFACE) != 0);
    }
    private static boolean referenceComponent(String array) { return array.charAt(1) == '[' || array.charAt(1) == 'L'; }
    private static String component(String array) {
        String rest = array.substring(1);
        return rest.startsWith("L") ? rest.substring(1, rest.length() - 1) : rest;
    }
}

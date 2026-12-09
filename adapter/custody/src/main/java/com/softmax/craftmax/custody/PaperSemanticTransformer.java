package com.softmax.craftmax.custody;

import java.io.*;
import java.security.*;
import java.util.*;
import org.objectweb.asm.*;

/** Pinned semantic attempt fences. This partial catalogue alone MUST NOT enable
 * production grants: raw aliases and helper integration are not qualified.
 * Runs BEFORE StoreTransformer, which still guards stores inside these bodies.
 */
final class PaperSemanticTransformer {
    record Entry(String sha256, Set<String> methods, Map<String, List<Integer>> targets) {
        Entry(String sha256, Set<String> methods) { this(sha256, methods, Map.of()); }
        Entry {
            methods = Set.copyOf(methods);
            Map<String, List<Integer>> copy = new HashMap<>();
            targets.forEach((method, indices) -> copy.put(method, List.copyOf(indices)));
            targets = Map.copyOf(copy);
            if (!methods.containsAll(targets.keySet())) throw new IllegalArgumentException("unknown target method");
        }
    }
    private final Map<String, Entry> catalogue;
    PaperSemanticTransformer() { this(load()); }
    PaperSemanticTransformer(Map<String, Entry> catalogue) { this.catalogue = Map.copyOf(catalogue); }
    Set<String> owners() { return catalogue.keySet(); }
    private static Map<String, Entry> load() {
        Properties properties = new Properties();
        try (Reader input = new StringReader(PaperSemanticCatalogue.INPUTS)) {
            properties.load(input);
        } catch (IOException e) { throw new UncheckedIOException(e); }
        Map<String, Entry> result = new TreeMap<>();
        for (String key : properties.stringPropertyNames()) if (key.endsWith(".sha256")) {
            String owner = key.substring(0, key.length() - 7);
            Set<String> methods = Set.of(properties.getProperty(owner + ".methods").split("\\|"));
            Map<String, List<Integer>> targets = new HashMap<>();
            for (String method : methods) {
                String name = method.substring(0, method.indexOf('('));
                String spec = properties.getProperty(owner + ".targets." + name, "-1");
                targets.put(method, Arrays.stream(spec.split(",")).map(Integer::parseInt).toList());
            }
            result.put(owner, new Entry(properties.getProperty(key), methods, targets));
        }
        if (result.isEmpty()) throw new IllegalStateException("empty native attempt catalogue");
        return Map.copyOf(result);
    }
    byte[] transform(String owner, byte[] bytes, ClassLoader loader) {
        Entry entry = catalogue.get(owner);
        if (entry == null) return bytes;
        String hash;
        try { hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException e) { throw new AssertionError(e); }
        if (!hash.equals(entry.sha256())) throw new IllegalStateException("unrecognized native bytes: " + owner);
        ClassReader reader = new ClassReader(bytes);
        if (!reader.getClassName().equals(owner)) throw new IllegalStateException("native class identity mismatch");
        BytecodeHierarchy hierarchy = new BytecodeHierarchy(loader, bytes);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_FRAMES) {
            @Override protected String getCommonSuperClass(String a, String b) { return hierarchy.common(a, b); }
        };
        Set<String> remaining = new HashSet<>(entry.methods());
        reader.accept(new ClassVisitor(Opcodes.ASM9, writer) {
            @Override public MethodVisitor visitMethod(int access, String name, String descriptor,
                                                       String signature, String[] exceptions) {
                MethodVisitor output = super.visitMethod(access, name, descriptor, signature, exceptions);
                if (!remaining.remove(name + descriptor)) return output;
                List<Integer> targets = entry.targets().get(name + descriptor);
                if (targets == null)
                    return new OpaqueMethod(output, owner, access, name, descriptor, signature, exceptions, "semantic");
                return new OpaqueMethod(output, owner, access, name, descriptor, signature, exceptions,
                    "targetedSemantic", locals(access, descriptor, targets));
            }
        }, ClassReader.EXPAND_FRAMES);
        if (!remaining.isEmpty()) throw new IllegalStateException("missing native attempt methods: " + owner + remaining);
        return writer.toByteArray();
    }
    // -1 is the receiver; nonnegative values are descriptor argument indices,
    // NOT JVM local slots (long/double consume two slots).
    private static int[] locals(int access, String descriptor, List<Integer> targets) {
        if (targets.isEmpty() || targets.size() > 16) throw new IllegalArgumentException("invalid native target count");
        Type[] arguments = Type.getArgumentTypes(descriptor);
        boolean isStatic = (access & Opcodes.ACC_STATIC) != 0;
        int[] result = new int[targets.size()];
        for (int i = 0; i < result.length; i++) {
            int index = targets.get(i);
            if (index == -1) {
                if (isStatic) throw new IllegalArgumentException("static native method has no receiver");
                result[i] = 0;
            } else {
                if (index < 0 || index >= arguments.length
                    || (arguments[index].getSort() != Type.OBJECT && arguments[index].getSort() != Type.ARRAY))
                    throw new IllegalArgumentException("native target must name a reference argument");
                int slot = isStatic ? 0 : 1;
                for (int j = 0; j < index; j++) slot += arguments[j].getSize();
                result[i] = slot;
            }
        }
        return result;
    }
}
